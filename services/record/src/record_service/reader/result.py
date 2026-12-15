"""What the reader gives back, and the limits it works inside. No database, no network."""

import time
from dataclasses import dataclass
from datetime import date
from typing import Literal

State = Literal["parsed", "needs_ocr", "skipped"]
"""`needs_ocr` is the file drop contract's word: no text to read yet, it waits for text
recognition (OCR)."""
Lang = Literal["tr", "en", "unknown"]
DateBasis = Literal["stated", "file", "none"]


@dataclass(frozen=True, slots=True)
class Page:
    """One page of the file. `text[start_char:end_char]` of the result is this page's text."""

    number: int
    text: str
    start_char: int
    end_char: int


@dataclass(frozen=True, slots=True)
class Passage:
    """A stretch of text a claim can point at. `text[start_char:end_char] == body`, always."""

    page: int | None
    """The page the passage starts on, from 1 (a PDF's page, a slide's number, a sheet's
    place). None for a file with no pages: a text file, a web page, a Word file."""
    start_char: int
    end_char: int
    body: str
    context: str
    page_last: int | None = None
    """The page the passage's last character is on, only when it is a later page than `page`."""
    page_char: int | None = None
    """Where the passage starts in its page's text, in characters (code points) from 0. None
    when `page` is None."""


@dataclass(frozen=True, slots=True)
class ReadResult:
    state: State
    reason: str | None
    """Why the file was skipped or needs text recognition, in plain words. None when parsed."""
    pages: tuple[Page, ...]
    text: str
    """The pages joined by a blank line. All offsets point into this."""
    passages: tuple[Passage, ...]
    slow_pages: tuple[int, ...]
    """Page numbers that have a picture but no text. Text recognition (OCR) takes them later.
    The state stays `parsed` when other pages were read. It is `needs_ocr` when none was."""
    title: str | None
    """What the file states, unless that is junk. Else its first heading, else its file name."""
    author: str | None
    lang: Lang
    lang_sure: float
    """How sure the language test is, from 0 to 1."""
    doc_date: date | None
    doc_date_basis: DateBasis
    pages_count: int
    bytes: int
    sha256: str | None
    """None only when the file was refused for its size before it was read."""
    mime: str
    """What the content looks like. The file name is only a hint."""
    encoding: str | None
    """For text files: how the bytes were turned into letters."""
    cut: tuple[str, ...] = ()
    """What was left out because of a limit, in plain words. Empty when everything was read."""
    ai_lines: tuple[str, ...] = ()
    """Only for a fetched web page: lines that address an AI (at most five, short). The text
    stays in the page; this only points at it."""
    ai_hidden: bool = False
    """Some of those lines sat in hidden text or a comment."""
    view: tuple[str, str] | None = None
    """The file's view for the Dosyalar screen: (`html` or `json`, the body). None: no view."""
    view_why: str | None = None
    """Why a view that should have been made was not (an error class, never the file's words)."""


@dataclass(frozen=True, slots=True)
class Limits:
    max_bytes: int = 2 * 1024 * 1024 * 1024
    """The largest file: 2 GiB (`MAX_FILE_BYTES` in packages/contracts). A file that large is
    sent in parts (docs/contracts/intake.md) and only a PDF is read at that size: it is read
    from the file, never held whole."""
    max_whole_bytes: int = 50 * 1024 * 1024
    """The largest file of a kind that is read whole into memory (text, a web page, a table,
    an Office file): 50 MB, as before. Only a PDF may be larger."""
    max_pages: int = 5_000
    max_line_chars: int = 1_000_000
    """A longer line in a text file is not something a person wrote."""
    max_chars: int = 60_000_000
    """The most text one file may turn into."""
    max_seconds: float = 120.0
    max_zip_members: int = 10_000
    """Office files are zip archives. A real one has a few hundred parts."""
    max_unpacked_bytes: int = 512 * 1024 * 1024
    """The most an Office file may say it unpacks to."""
    max_zip_ratio: int = 100
    """Unpacked size over packed size. Office XML packs 5 to 30 times. A zip bomb, 1,000 times."""
    zip_ratio_from_bytes: int = 16 * 1024 * 1024
    """The ratio is judged only above this unpacked size: small files can pack very well."""
    max_part_bytes: int = 48 * 1024 * 1024
    """The most one part of a Word or PowerPoint file may unpack to: it is held in memory whole."""
    max_xml_tags: int = 1_500_000
    """Tags in the XML of one Word file, or of one part that is held in memory whole.

    Memory follows the count of tags, not the bytes: Word files cost about 400 bytes a tag.
    A plain 4,000-page report has about 650,000.
    """
    max_streamed_tags: int = 6_000_000
    """Tags in all the sheets and shared strings of one Excel file, read piece by piece.

    openpyxl keeps every tag it does not know until the part is read, and the shared strings
    for as long as the workbook is open. A real 48 MB sheet has about 5,000,000 tags.
    """
    max_blocks: int = 1_000_000
    """Paragraphs, headings and tables in one file. Each costs memory, however short it is."""
    max_rows: int = 200_000
    """Rows read from one workbook. More are left out, and the result says so in `cut`."""
    max_cells: int = 3_000_000
    min_chars: int = 600
    """A passage of at least this size closes when a new paragraph starts."""
    target_chars: int = 1_200
    """A passage grows up to this size and then closes at a sentence end."""
    cap_chars: int = 1_600
    """No passage is ever longer than this."""
    small_chars: int = 300
    """A last piece shorter than this joins the passage before it, when the cap allows."""


@dataclass(frozen=True, slots=True)
class PageCount:
    """What `count_pages` found: the page count a PDF states, with nothing read."""

    pages_count: int
    """0 when the file is not a PDF the reader can open: it is then read whole, as any file,
    and says why it cannot be read."""
    mime: str
    sha256: str | None
    """None only when the file was refused for its size before it was read."""
    bytes: int


class Skip(Exception):
    """The file cannot or must not be read. The message is the plain-words reason."""


def check_blocks(count: int, limits: Limits) -> None:
    if count > limits.max_blocks:
        raise Skip(f"too large: more than {limits.max_blocks:,} paragraphs")


class Clock:
    """Stops the work when it takes too long. The readers ask it between pages and rows."""

    def __init__(self, seconds: float) -> None:
        self._seconds = seconds
        self._end = time.monotonic() + seconds

    def check(self) -> None:
        if time.monotonic() > self._end:
            raise Skip(f"too slow: reading took longer than {self._seconds:g} seconds")
