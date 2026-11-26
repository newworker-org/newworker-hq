"""What the reader gives back, and the limits it works inside. No database, no network."""

import time
from dataclasses import dataclass
from datetime import date
from typing import Literal

State = Literal["parsed", "needs_slow_reader", "skipped"]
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

    page: int
    start_char: int
    end_char: int
    body: str
    context: str


@dataclass(frozen=True, slots=True)
class ReadResult:
    state: State
    reason: str | None
    """Why the file was skipped or needs the slow reader, in plain words. None when parsed."""
    pages: tuple[Page, ...]
    text: str
    """The pages joined by a blank line. All offsets point into this."""
    passages: tuple[Passage, ...]
    slow_pages: tuple[int, ...]
    """Page numbers that have a picture but no text. The slow reader takes them later.
    The state stays `parsed` when other pages were read. It is `needs_slow_reader` when none was."""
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


@dataclass(frozen=True, slots=True)
class Limits:
    max_bytes: int = 50 * 1024 * 1024
    """From the file drop contract: 50 MB per file."""
    max_pages: int = 5_000
    max_line_chars: int = 1_000_000
    """A longer line in a text file is not something a person wrote."""
    max_chars: int = 60_000_000
    """The most text one file may turn into."""
    max_seconds: float = 120.0
    min_chars: int = 600
    """A passage of at least this size closes when a new paragraph starts."""
    target_chars: int = 1_200
    """A passage grows up to this size and then closes at a sentence end."""
    cap_chars: int = 1_600
    """No passage is ever longer than this."""
    small_chars: int = 300
    """A last piece shorter than this joins the passage before it, when the cap allows."""


class Skip(Exception):
    """The file cannot or must not be read. The message is the plain-words reason."""


class Clock:
    """Stops the work when it takes too long. The readers ask it between pages and rows."""

    def __init__(self, seconds: float) -> None:
        self._seconds = seconds
        self._end = time.monotonic() + seconds

    def check(self) -> None:
        if time.monotonic() > self._end:
            raise Skip(f"too slow: reading took longer than {self._seconds:g} seconds")
