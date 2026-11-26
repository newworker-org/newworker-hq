"""read_file: one kept file in, text with page numbers and passages out.

The file is hostile until shown otherwise. The reader opens no network connection, starts no
program, and works out nothing the file asks for. What is inside the file is data: it can
change what the result says, never what the reader does.
"""

import hashlib
from datetime import UTC, date, datetime
from pathlib import Path

from . import detect as kinds
from .formats.pdf import read_pdf
from .formats.table import read_csv
from .formats.text import read_markdown, read_text
from .lang import guess_lang
from .passages import Draft, assemble
from .result import Clock, DateBasis, Limits, Page, Passage, ReadResult, Skip, State

_SNIFF = 8192
_NOT_YET = {
    kinds.DOCX: "Word files",
    kinds.PPTX: "PowerPoint files",
    kinds.XLSX: "Excel files",
    kinds.HTML: "HTML pages",
}
_NOT_READ = {
    kinds.ZIP: "a zip file",
    kinds.OLD_OFFICE: "an old Office file (.doc, .xls, .ppt) or an Office file with a password",
    "application/rtf": "an RTF file",
    kinds.UNKNOWN: "not text and not a known document type",
}


def _numbers(pages: tuple[int, ...]) -> str:
    shown = ", ".join(str(page) for page in pages[:20])
    return shown + (f" and {len(pages) - 20} more" if len(pages) > 20 else "")


def read_file(
    path: Path,
    *,
    mime: str | None = None,
    name: str | None = None,
    limits: Limits | None = None,
) -> ReadResult:
    """Read one file. Never raises for a bad file: the result says `skipped` and why.

    `mime` is what the sender said the file is and `name` is its original file name. Both are
    hints. `name` also opens the context line when the file states no title of its own.
    """
    limits = limits or Limits()
    shown_name = name or path.name
    size = 0
    sha256: str | None = None
    kind = kinds.UNKNOWN
    day: date | None = None
    basis: DateBasis = "none"

    built: tuple[str, tuple[Page, ...], tuple[Passage, ...]] = ("", (), ())
    draft: Draft | None = None
    slow: tuple[int, ...] = ()
    count = 0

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
            title=draft.title if draft else None,
            author=draft.author if draft else None,
            lang=lang,
            lang_sure=sure,
            doc_date=stated or day,
            doc_date_basis="stated" if stated else basis,
            pages_count=count,
            bytes=size,
            sha256=sha256,
            mime=kind,
            encoding=draft.encoding if draft else None,
        )

    try:
        facts = path.stat()
        if not path.is_file():
            raise Skip("not a file")
        size = facts.st_size
        day, basis = datetime.fromtimestamp(facts.st_mtime, UTC).date(), "file"
        if size > limits.max_bytes:
            # Refused on its size alone. Not one byte of it is read.
            raise Skip(
                f"too large: {size / 1_048_576:.1f} MB, the limit is "
                f"{limits.max_bytes / 1_048_576:g} MB"
            )
        digest = hashlib.sha256()
        with path.open("rb") as file:
            head = file.read(_SNIFF)
            digest.update(head)
            tail = head
            while chunk := file.read(1024 * 1024):
                digest.update(chunk)
                tail = (tail + chunk)[-_SNIFF:]
        sha256 = digest.hexdigest()
        if size == 0:
            raise Skip("empty: the file has no content")
        kind = kinds.detect(head, tail, shown_name, mime)
        clock = Clock(limits.max_seconds)

        if kind.startswith("image/"):
            slow, count = (1,), 1
            return result(
                "needs_slow_reader", "a picture: its text needs the slow reader (text recognition)"
            )
        if kind in _NOT_YET:
            raise Skip(f"a kind we do not read yet: {_NOT_YET[kind]}")
        if kind in _NOT_READ:
            raise Skip(f"a kind we do not read: {_NOT_READ[kind]}")

        if kind == kinds.PDF:
            draft = read_pdf(path, limits, clock)
        elif kind == kinds.CSV:
            draft = read_csv(path.read_bytes(), limits, clock)
        elif kind == kinds.MARKDOWN:
            draft = read_markdown(path.read_bytes(), limits)
        else:
            draft = read_text(path.read_bytes(), limits)
        slow, count = draft.slow_pages, len(draft.pages)
        root = draft.title or Path(shown_name).stem or shown_name
        built = assemble(draft.pages, root, limits, clock)

        if not built[0].strip():
            if slow:
                return result(
                    "needs_slow_reader",
                    "a scan: no page has text, all need the slow reader (text recognition)",
                )
            built = ("", (), ())
            raise Skip("empty: the file has no text")
        if slow:
            return result(
                "needs_slow_reader",
                f"pages without text: {_numbers(slow)}. They need the slow reader "
                "(text recognition). The other pages are read",
            )
        return result("parsed", None)
    except Skip as skip:
        return result("skipped", str(skip))
    except OSError as error:
        return result("skipped", f"cannot be opened: {error.strerror or type(error).__name__}")
    except (MemoryError, RecursionError):
        return result("skipped", "too large: nested too deep, or it needs too much memory")
    except Exception as error:  # a reader must not fall over a bad file, whatever it holds
        return result("skipped", f"damaged: the file cannot be read ({type(error).__name__})")
