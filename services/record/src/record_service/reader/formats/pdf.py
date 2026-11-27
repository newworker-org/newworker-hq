"""PDF with a text layer, read page by page with pypdf (BSD-3). Real page numbers.

Headings come from letter size: a short line in letters clearly larger than the body text,
or a short bold line when the body is not bold. A page that has a picture and almost no text
is a scan. It is listed for text recognition (OCR) and the other pages are still read.

A word split by a hyphen at a line end is put back together ("gecik-" + "meler" becomes
"gecikmeler"), so it can be found by searching. This happens before the text is laid down,
so the text and every offset into it stay one thing. The hyphen is kept when the same
compound is written with a hyphen elsewhere in the file ("long-term").

Not here: tables are not found as tables (a row stays on its line), and two columns may
come out mixed. Layout is left to the reader that does text recognition.
"""

import math
import re
from collections import Counter
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any

from pypdf import PageObject, PdfReader, apply_configuration
from pypdf.errors import DependencyError, LimitReachedError, PyPdfError
from pypdf.generic import DictionaryObject

from ..passages import Block, Draft, PageDraft
from ..result import Clock, Limits, Skip
from ..tidy import tidy

_SCAN_MAX_LETTERS = 25
_HEADING_RATIO = 1.12
_HEADING_MAX = 150
_BOLD = re.compile(r"bold|black|heavy|semibold|demi", re.IGNORECASE)
_PDF_DAY = re.compile(r"D:(\d{4})(\d{2})(\d{2})")
_BROKEN_WORD = re.compile(r"([^\W\d_]{2,})[-\u2010\u00ad]$")
_COMPOUND = re.compile(r"[^\W\d_]+-[^\W\d_]+")


@dataclass(frozen=True, slots=True)
class _Line:
    text: str
    size: float
    bold: bool


def _lines(page: PageObject) -> list[_Line]:
    """The lines of one page, each with the letter size and weight most of it is set in."""
    lines: list[_Line] = []
    chars: list[str] = []
    sizes: Counter[float] = Counter()
    bold = 0

    def end_line() -> None:
        nonlocal bold
        # A font can map a letter to a control sign, NUL included. They go, as in every format.
        text = tidy("".join(chars)).replace("\n", " ").strip()
        if text:
            size = sizes.most_common(1)[0][0] if sizes else 0.0
            lines.append(_Line(text, size, bold * 2 > sum(sizes.values())))
        chars.clear()
        sizes.clear()
        bold = 0

    def visit(text: Any, cm: Any, tm: Any, font: Any, size: Any) -> None:
        nonlocal bold
        if not isinstance(text, str) or not text:
            return
        try:
            scale = math.hypot(float(tm[0]), float(tm[1])) * math.hypot(float(cm[0]), float(cm[1]))
            height = round(float(size) * scale * 2) / 2
            name = str(font.get("/BaseFont", "")) if font is not None else ""
        except (TypeError, ValueError, IndexError, AttributeError):
            height, name = 0.0, ""
        is_bold = bool(_BOLD.search(name))
        for index, piece in enumerate(text.split("\n")):
            if index:
                end_line()
            chars.append(piece)
            letters = len(piece) - piece.count(" ")
            sizes[height] += letters
            bold += letters if is_bold else 0

    page.extract_text(visitor_text=visit)
    end_line()
    return lines


def _has_picture(page: PageObject) -> bool:
    """Does the page draw a picture? Looks at the page's own list, one level into forms."""
    try:
        resources = page.get("/Resources")
        todo = [resources.get_object()] if resources is not None else []
        for _ in range(2):
            forms = []
            for holder in todo:
                objects = holder.get("/XObject")
                for reference in list((objects.get_object() if objects else {}).values())[:200]:
                    thing = reference.get_object()
                    if thing.get("/Subtype") == "/Image":
                        return True
                    if thing.get("/Resources") is not None:
                        forms.append(thing["/Resources"].get_object())
            todo = forms
    except Exception:  # a broken list of pictures is not worth losing the page for
        return False
    return False


def _facts(reader: PdfReader) -> tuple[str | None, str | None, date | None]:
    try:
        info = reader.metadata
        if info is None:
            return None, None, None
        title = str(info.get("/Title") or "").strip() or None
        author = str(info.get("/Author") or "").strip() or None
        written = str(info.get("/CreationDate") or info.get("/ModDate") or "")
    except Exception:  # the facts sheet is optional and often broken
        return None, None, None
    day = None
    if found := _PDF_DAY.search(written):
        try:
            day = date(int(found[1]), int(found[2]), int(found[3]))
        except ValueError:
            day = None
    return title, author, day


def _join_broken_words(lines: list[str], compounds: frozenset[str]) -> list[str]:
    """Undo hyphenation at line ends. The rest of the word moves up to the line it began on."""
    out = list(lines)
    for index in range(len(out) - 1):
        broken = _BROKEN_WORD.search(out[index])
        following = out[index + 1]
        if not broken or not broken[1][-1].islower() or not following[:1].islower():
            continue
        rest_of_word, _, rest_of_line = following.partition(" ")
        letters = _COMPOUND.match(f"{broken[1]}-{rest_of_word}".lower())
        keep = not out[index].endswith("\u00ad") and letters and letters[0] in compounds
        out[index] = out[index][:-1] + ("-" if keep else "") + rest_of_word
        out[index + 1] = rest_of_line
    return [line for line in out if line]


def _blocks(
    lines: list[_Line],
    body: float,
    levels: dict[float, int],
    bold_level: int,
    compounds: frozenset[str],
) -> list[Block]:
    blocks: list[Block] = []
    text: list[str] = []
    heading: list[_Line] = []

    def flush() -> None:
        if text:
            blocks.append(Block("text", "\n".join(_join_broken_words(text, compounds))))
            text.clear()
        if heading:
            level = levels.get(heading[0].size, bold_level)
            blocks.append(Block("heading", " ".join(line.text for line in heading), level=level))
            heading.clear()

    for line in lines:
        short = len(line.text) <= _HEADING_MAX and any(char.isalpha() for char in line.text)
        larger = short and line.size >= body * _HEADING_RATIO and line.size in levels
        bold = short and bold_level > 0 and line.bold and not line.text.endswith((".", ",", ";"))
        if larger or bold:
            if text or (heading and heading[0].size != line.size):
                flush()
            heading.append(line)
        else:
            if heading:
                flush()
            text.append(line.text)
    flush()
    return blocks


def read_pdf(path: Path, limits: Limits, clock: Clock) -> Draft:
    # pypdf's own limits stay on. One thing is switched off: it may hand picture data
    # to a "jbig2dec" program when the machine has one. A file must not start a program.
    # The walk through the list of pages stops soon after the page limit, so a file that
    # lies about its page count cannot keep the reader busy.
    with apply_configuration(
        jbig2dec_binary=None,
        disable_legacy_handling=True,
        page_tree_maximum_entries=limits.max_pages * 2 + 100,
    ):
        return _read(path, limits, clock)


def _stated_pages(reader: PdfReader) -> int:
    """The page count the file states. Cheap to read, and not to be trusted when it is small."""
    try:
        tree = reader.root_object["/Pages"].get_object()
        return int(tree.get("/Count", 0)) if isinstance(tree, DictionaryObject) else 0
    except Exception:
        return 0


def _read(path: Path, limits: Limits, clock: Clock) -> Draft:
    try:
        reader = PdfReader(path, strict=False)
        if reader.is_encrypted:
            # Many PDFs are locked against editing only and open without a password.
            try:
                opened = bool(reader.decrypt(""))
            except (DependencyError, PyPdfError, NotImplementedError):
                opened = False
            if not opened:
                raise Skip("password-protected: this PDF does not open without a password")
        stated = _stated_pages(reader)
        if stated > limits.max_pages:
            raise Skip(f"too large: {stated:,} pages, the limit is {limits.max_pages:,}")
        count = len(reader.pages)
    except Skip:
        raise
    except LimitReachedError as error:
        raise Skip(
            f"too large: more than {limits.max_pages:,} pages, or pages nested too deep"
        ) from error
    except Exception as error:
        raise Skip(f"damaged: this PDF cannot be opened ({type(error).__name__})") from error
    if count == 0:
        raise Skip("empty: this PDF has no pages")
    if count > limits.max_pages:
        raise Skip(f"too large: {count:,} pages, the limit is {limits.max_pages:,}")

    pages: list[list[_Line]] = []
    slow: list[int] = []
    failed = 0
    letters = 0
    for number in range(1, count + 1):
        clock.check()
        try:
            page = reader.pages[number - 1]
            lines = _lines(page)
            found = sum(len(line.text) for line in lines)
            if found < _SCAN_MAX_LETTERS and _has_picture(page):
                slow.append(number)
        except Skip:
            raise
        except Exception:
            lines, found = [], 0
            failed += 1
            slow.append(number)
        letters += found
        if letters > limits.max_chars:
            raise Skip(f"too large: more than {limits.max_chars:,} characters of text")
        pages.append(lines)
    if failed == count:
        raise Skip("damaged: no page of this PDF can be read")

    sizes: Counter[float] = Counter()
    bold = 0
    for lines in pages:
        for line in lines:
            sizes[line.size] += len(line.text)
            bold += len(line.text) if line.bold else 0
    body = sizes.most_common(1)[0][0] if sizes else 0.0
    larger = sorted(
        (size for size in sizes if body and size >= body * _HEADING_RATIO), reverse=True
    )
    levels = {size: min(rank, 5) for rank, size in enumerate(larger, start=1)}
    # Bold lines count as headings only when bold is the exception, not the rule.
    bold_level = min(len(larger), 5) + 1 if bold * 5 < sum(sizes.values()) else 0

    compounds = frozenset(
        found for lines in pages for line in lines for found in _COMPOUND.findall(line.text.lower())
    )
    title, author, day = _facts(reader)
    drafts = tuple(
        PageDraft(number, tuple(_blocks(lines, body, levels, bold_level, compounds)))
        for number, lines in enumerate(pages, start=1)
    )
    return Draft(pages=drafts, title=title, author=author, doc_date=day, slow_pages=tuple(slow))
