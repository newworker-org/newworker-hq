"""read_file: one kept file in, text with page numbers and passages out.

The file is hostile until shown otherwise. The reader opens no network connection, starts no
program, and works out nothing the file asks for. What is inside the file is data: it can
change what the result says, never what the reader does.
"""

import hashlib
import re
from datetime import date
from pathlib import Path

from . import detect as kinds
from .ai_addressed import MAX_LINES, merge, scan, scan_html
from .formats.html import decode_html, read_html
from .formats.ooxml import Kind, Package
from .formats.pdf import pdf_page_count, read_pdf
from .formats.sheets import read_sheets, view_sheets
from .formats.slides import read_slides, view_slides
from .formats.table import read_csv, view_csv
from .formats.text import read_markdown, read_text
from .formats.word import read_word, view_markup
from .lang import guess_lang
from .passages import Draft, assemble
from .result import Clock, DateBasis, Limits, Page, PageCount, Passage, ReadResult, Skip, State
from .tidy import one_line
from .view import View, grid_view, html_view, slides_view

_SNIFF = 8192
_OFFICE: dict[str, Kind] = {kinds.DOCX: "docx", kinds.PPTX: "pptx", kinds.XLSX: "xlsx"}
_NOT_READ = {
    kinds.ZIP: "a zip file",
    kinds.ODS: "this kind of sheet is not read yet",
    kinds.OLD_OFFICE: "an old Office file (.doc, .xls, .ppt) or an Office file with a password",
    "application/rtf": "an RTF file",
    kinds.UNKNOWN: "not text and not a known document type",
}


_JUNK_TITLE = re.compile(
    r"^(untitled|başlıksız|adsız|document\d*|belge\d*|presentation\d*|sunu\d*|book\d*|kitap\d*)$"
    r"|^microsoft (word|excel|powerpoint) - |^powerpoint (presentation|sunusu)$"
    r"|\.(docx?|xlsx?|pptx?|pdf|rtf|odt|txt|tmp|indd|dvi|tex|html?)$",
    re.IGNORECASE,
)


def _title(draft: Draft, file_name: str) -> str:
    """The title the file states, unless it is junk. Then the first heading, then the name."""
    # The name is the sender's text too: tidied like a title, and never empty.
    stem = one_line(Path(file_name).stem) or one_line(file_name) or "(no name)"
    stated = one_line(draft.title or "")
    if stated and not _JUNK_TITLE.search(stated) and stated.lower() != stem.lower():
        return stated
    for page in draft.pages:
        for block in page.blocks:
            heading = one_line(block.title or block.text)
            if block.kind == "heading" and 0 < len(heading) <= 200:
                return heading
    return stem


def _hash_of(path: Path) -> tuple[str, bytes, bytes]:
    """The SHA-256 of a file, and its first and last 8 KB, in one pass."""
    digest = hashlib.sha256()
    with path.open("rb") as file:
        head = file.read(_SNIFF)
        digest.update(head)
        tail = head
        while chunk := file.read(1024 * 1024):
            digest.update(chunk)
            tail = (tail + chunk)[-_SNIFF:]
    return digest.hexdigest(), head, tail


def count_pages(
    path: Path,
    *,
    mime: str | None = None,
    name: str | None = None,
    limits: Limits | None = None,
) -> PageCount:
    """The SHA-256 of a file, what kind it is and, for a PDF, the page count it states. Nothing
    is read for text. Never raises: a file that is not a PDF this reader can open gives 0 pages,
    and is then read whole, which says why it cannot be read."""
    limits = limits or Limits()
    size = 0
    sha256: str | None = None
    kind = kinds.UNKNOWN
    pages = 0
    try:
        facts = path.stat()
        size = facts.st_size
        if not path.is_file() or size > limits.max_bytes or size == 0:
            return PageCount(0, kind, None, size)
        sha256, head, tail = _hash_of(path)
        kind = kinds.detect(head, tail, name or path.name, mime)
        if kind == kinds.PDF:
            pages = pdf_page_count(path, limits)
    except Exception:  # a count is a hint: whatever goes wrong, the whole read says why
        pages = 0
    return PageCount(pages, kind, sha256, size)


def read_file(
    path: Path,
    *,
    mime: str | None = None,
    name: str | None = None,
    limits: Limits | None = None,
    file_date: date | None = None,
    web: bool = False,
    pages: tuple[int, int] | None = None,
) -> ReadResult:
    """Read one file. Never raises for a bad file: the result says `skipped` and why.

    `pages` is a range of a long PDF, (first, last), 1-based and inclusive: only those pages
    are read, numbered by their place in the whole file. The page count in the result is the
    range's own. Only a PDF has ranges.

    `mime` is what the sender said the file is and `name` is its original file name. Both are
    hints. `name` also opens the context line when the file states no title of its own.

    `file_date` is the date the file had where it came from, given by the caller. It is used
    when the file states no date of its own. The date of the kept copy on disk is never used:
    after an upload or a download it is only the day the copy was made.

    `web` is set for a fetched web page: its HTML is reduced to its main text, and text that
    addresses an AI is noted (`ai_lines`), never removed.
    """
    limits = limits or Limits()
    shown_name = name or path.name
    size = 0
    sha256: str | None = None
    kind = kinds.UNKNOWN
    basis: DateBasis = "file" if file_date else "none"

    built: tuple[str, tuple[Page, ...], tuple[Passage, ...]] = ("", (), ())
    draft: Draft | None = None
    slow: tuple[int, ...] = ()
    count = 0
    title: str | None = None
    ai: list[str] = []
    ai_hidden = False
    view: View | None = None
    view_why: str | None = None

    def result(state: State, reason: str | None) -> ReadResult:
        text, pages, passages = built
        lang, sure = guess_lang(text)
        stated = draft.doc_date if draft else None
        return ReadResult(
            state=state,
            reason=reason,
            pages=pages,
            text=text,
            passages=passages,
            slow_pages=slow,
            title=title,
            author=(one_line(draft.author or "") or None) if draft else None,
            lang=lang,
            lang_sure=sure,
            doc_date=stated or file_date,
            doc_date_basis="stated" if stated else basis,
            pages_count=count,
            bytes=size,
            sha256=sha256,
            mime=kind,
            encoding=draft.encoding if draft else None,
            cut=draft.cut if draft and state != "skipped" else (),
            ai_lines=tuple(ai[:MAX_LINES]),
            ai_hidden=ai_hidden,
            view=(view.ext, view.body) if view and state == "parsed" else None,
            view_why=view_why if state == "parsed" else None,
        )

    try:
        facts = path.stat()
        if not path.is_file():
            raise Skip("not a file")
        size = facts.st_size
        if size > limits.max_bytes:
            # Refused on its size alone. Not one byte of it is read.
            raise Skip(
                f"too large: {size / 1_048_576:.1f} MB, the limit is "
                f"{limits.max_bytes / 1_048_576:g} MB"
            )
        sha256, head, tail = _hash_of(path)
        if size == 0:
            raise Skip("empty: the file has no content")
        kind = kinds.detect(head, tail, shown_name, mime)
        if kind == kinds.ZIP:
            kind = kinds.office_kind_listed(path) or kind
        clock = Clock(limits.max_seconds)

        if kind.startswith("image/"):
            slow, count = (1,), 1
            return result("needs_ocr", "a picture: its text needs text recognition (OCR)")
        if kind in _NOT_READ:
            raise Skip(f"a kind we do not read: {_NOT_READ[kind]}")
        if kind != kinds.PDF and size > limits.max_whole_bytes:
            # Only a PDF is read from the file. The rest is held whole in memory.
            raise Skip(
                f"too large: {size / 1_048_576:.1f} MB, the limit for this kind is "
                f"{limits.max_whole_bytes / 1_048_576:g} MB"
            )
        if pages is not None and kind != kinds.PDF:
            raise Skip("a kind we do not read in ranges: only a PDF")

        if kind in _OFFICE:
            # The gate: zip bombs, DTDs and parts too large for a library stop here.
            package = Package(path, limits, clock, _OFFICE[kind])
            try:
                if kind == kinds.DOCX:
                    draft = read_word(path, package, limits, clock)
                elif kind == kinds.PPTX:
                    draft = read_slides(package, limits, clock)
                else:
                    draft = read_sheets(path, package, limits, clock)
                try:
                    if kind == kinds.DOCX:
                        view = html_view(view_markup(path))
                    elif kind == kinds.PPTX:
                        view = slides_view(view_slides(package, limits, clock))
                    else:
                        view = grid_view(view_sheets(path, clock))
                except Exception as error:  # a view never fails the reading
                    view_why = type(error).__name__
            finally:
                package.close()
        elif kind == kinds.HTML:
            raw_page = path.read_bytes()
            if web:
                # The whole page, hidden parts and comments too: what a person never sees is
                # where text meant for a model is hidden.
                found_ai, ai_hidden = scan_html(decode_html(raw_page)[0])
                ai.extend(found_ai)
            draft = read_html(raw_page, limits, clock, web)
        elif kind == kinds.PDF:
            draft = read_pdf(path, limits, clock, pages)
        elif kind == kinds.CSV:
            data = path.read_bytes()
            draft = read_csv(data, limits, clock)
            try:
                view = grid_view(view_csv(data, limits, clock))
            except Exception as error:  # a view never fails the reading
                view_why = type(error).__name__
        elif kind == kinds.MARKDOWN:
            draft = read_markdown(path.read_bytes(), limits)
        else:
            draft = read_text(path.read_bytes(), limits)
        slow, count = draft.slow_pages, len(draft.pages)
        title = _title(draft, shown_name)
        # Only a PDF, a slide deck and a workbook have pages (a page, a slide, a sheet).
        paged = kind in (kinds.PDF, kinds.PPTX, kinds.XLSX)
        built = assemble(draft.pages, title, limits, clock, paged=paged)
        if web:
            ai[:] = merge(ai, scan(built[0]))

        if slow and len(slow) == count:
            return result(
                "needs_ocr",
                "a scan: no page has text of its own, all need text recognition (OCR)",
            )
        if not built[0].strip():
            built = ("", (), ())
            raise Skip("empty: the file has no text")
        # Pages that still need text recognition are listed in slow_pages. The rest is read.
        return result("parsed", None)
    except Skip as skip:
        return result("skipped", str(skip))
    except OSError as error:
        return result("skipped", f"cannot be opened: {error.strerror or type(error).__name__}")
    except (MemoryError, RecursionError):
        return result("skipped", "too large: nested too deep, or it needs too much memory")
    except Exception as error:  # a reader must not fall over a bad file, whatever it holds
        return result("skipped", f"damaged: the file cannot be read ({type(error).__name__})")
