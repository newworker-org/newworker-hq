"""The shapes shared by the plan, the writers and the manifest. Plain data, no behaviour."""

from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Literal

RefKind = Literal["fact", "pii"]


@dataclass(frozen=True)
class Ref:
    """A planted value inside a block. `written` is the value as typed in a sentence."""

    kind: RefKind
    id: str
    written: str = ""
    col: int = -1  # the column of a row the value sits in; -1 for a sentence


@dataclass(frozen=True)
class Cell:
    """One cell of a row. `text` is the Turkish form; `num` and `day` are what Excel stores."""

    text: str
    num: str | None = None
    day: date | None = None

    def shown(self, excel: bool) -> str:
        """What the reader shows for this cell."""
        if excel:
            if self.day is not None:
                return self.day.isoformat()
            if self.num is not None:
                return self.num
        return self.text


@dataclass(frozen=True)
class Block:
    """One heading, sentence, bullet or table row. `refs` are the values planted in it."""

    kind: Literal["h1", "h2", "p", "li", "row"]
    text: str = ""
    cells: tuple[Cell, ...] = ()
    refs: tuple[Ref, ...] = ()


@dataclass(frozen=True)
class Sheet:
    name: str
    header: tuple[str, ...]
    rows: tuple[Block, ...]


@dataclass(frozen=True)
class Doc:
    title: str
    author: str
    blocks: tuple[Block, ...] = ()
    sheets: tuple[Sheet, ...] = ()  # xlsx only


@dataclass(frozen=True)
class ScanSpec:
    pages: int
    dpi: int
    text_pages: tuple[int, ...] = ()  # mixed PDFs: the pages (from 1) that carry text


@dataclass(frozen=True)
class FileSpec:
    path: str  # relative to the output folder: files/<slug>/...
    kind: str
    company: str
    file_date: datetime
    file_id: str
    doc: Doc | None = None
    name_form: str = "NFC"
    hint: str = "other"
    scan: ScanSpec | None = None
    password: str | None = None
    members: tuple["FileSpec", ...] = ()
    encoding: str = "utf-8"  # text kinds: utf-8, utf-8-sig, utf-16, cp1254
    delimiter: str = ","
    pages_hint: int = 0  # text PDFs: pages wanted at least (the rest is filler)
    duplicate_of: str | None = None
    near_duplicate_of: str | None = None
    never_load: str | None = None
    hostile: tuple[str, ...] = ()
    wide: bool = False  # a PDF whose pages are filled with words after the facts
    est_bytes: int = 0
    est_pages: int = 1
    filler: int = 0  # lines of filler words after the blocks


@dataclass(frozen=True)
class Placement:
    kind: RefKind
    id: str
    where: dict[str, int | str]
    written: str
    text: str
    member: str | None = None


@dataclass
class FileResult:
    path: str
    bytes: int
    sha256: str
    pages: int
    deterministic: bool
    placements: list[Placement] = field(default_factory=list)
    members: list["FileResult"] = field(default_factory=list)
