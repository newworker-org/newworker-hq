"""The gate every Word, PowerPoint and Excel file passes before any library sees it.

These files are zip archives full of XML. Both are classic ways to attack a reader, so the
gate looks first and reads second:

- the zip's own list: how many members, how large they say they are, how hard they are packed.
  A zip bomb is refused here, before anything is unpacked. So is any one member that says it
  unpacks to more than the part limit, whatever its name, unless it is a picture, a sound or a
  video that no reader opens (see below). Those still count towards the total size limit.
- every member is then unpacked once, in small pieces, up to the size its listing states. The
  file's own lists come first, so the gate knows what each member is before it unpacks it.
- a member is taken as XML unless the XML parser (expat) would refuse it at its first sign.
  Expat's own rule decides how it reads the bytes: a byte order mark, or a zero in either of
  the first two bytes, means UTF-16. So a part cannot slip past the gate by its encoding.
- an XML member may not hold a document type definition (DTD). Office files never have one,
  and without one there are no entities: nothing outside the file can be pulled in, and
  nothing can blow up when expanded. The gate also refuses the encodings that could hide one.
- the gate counts the XML tags of every member. A part held in memory whole costs memory by
  its tags, not by its bytes: 48 KB on disk can be a million tiny paragraphs.

The libraries do not find parts by fixed names alone. They follow the file's own lists:
`[Content_Types].xml` and the `_rels` files. So the gate reads those lists too, and works out
for every member what a library may do with it. It errs on the side of "parsed":

- parsed whole: the DTD check and the tag limit apply. This is every member that a fixed name,
  a content type or a link may lead a library to, and every member it cannot rule out.
- parsed in pieces: the DTD check applies, and a tag limit of its own on all of them together.
  Only Excel's sheets and its shared strings, which openpyxl reads row by row and string by
  string. openpyxl clears only the elements it knows (rows, cells, strings) as it goes, so
  every other tag stays in memory until the part is done, and the shared strings stay for as
  long as the workbook is open.
- never parsed: a picture, a sound or a video in Word or PowerPoint, reached only through
  links of those kinds. Our readers never open one, and mammoth opens a picture only through
  the function we give it, which does not. Such a member may hold a DTD (a drawing often does).
  It is only ever unpacked in pieces, by the gate, so it may be larger than the part limit. In
  Excel no member is let off the part limit: openpyxl reads the pictures of a chart sheet whole.

After the gate the libraries read the same file, and they cannot unpack more than was listed.
"""

import posixpath
import re
import zipfile
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Literal
from urllib.parse import unquote
from xml.etree import ElementTree

from ..result import Clock, Limits, Skip
from ..tidy import one_line

Kind = Literal["docx", "pptx", "xlsx"]

_CHUNK = 64 * 1024
_DECLARED = re.compile(rb"^(?:\xef\xbb\xbf)?\s*<\?xml[^>]*?encoding\s*=\s*[\"']([A-Za-z0-9._-]+)")
# In these a DTD shows up as the bytes the check looks for. Others (UTF-7, EBCDIC) could hide it.
_KNOWN_ENCODINGS = re.compile(
    r"^(utf-?8|utf-?16(le|be)?|us-ascii|ascii|iso-8859-\d+|windows-125\d|cp125\d)$", re.I
)
_HIDING = (
    b"\x00\x00\xfe\xff",
    b"\xff\xfe\x00\x00",
    b"\x00\x00\x00<",
    b"<\x00\x00\x00",
    b"Lo\xa7\x94",
)
_DTD = tuple(
    word.encode(encoding)
    for word in ("<!DOCTYPE", "<!ENTITY")
    for encoding in ("ascii", "utf-16-le", "utf-16-be")
)
_KEEP = max(len(mark) for mark in _DTD)
# Signs that may stand before the first "<" without expat refusing the bytes at once, and a
# few more (form feed, vertical tab, a second byte order mark), to err on the side of "XML".
_LEAD = frozenset(b" \t\r\n\f\v")
_LEAD_WIDE = frozenset((0x20, 0x09, 0x0D, 0x0A, 0x0C, 0x0B, 0xFEFF, 0xFFFE))

DTD_REASON = (
    "refused: a part of this file holds a document type definition (DTD). "
    "Office files never have one, and it is a known way to attack a reader"
)
SHARED_SHEET_REASON = (
    "refused: this Excel file lists one sheet part under more than one tab. "
    "Excel never writes that, and each tab would be read again"
)
_REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
ODD_REASON = "damaged: a part of this file uses a text encoding Office never writes"

_CORE = "docProps/core.xml"
_DC = "{http://purl.org/dc/elements/1.1/}"
_TERMS = "{http://purl.org/dc/terms/}"
_DAY = re.compile(r"(\d{4})-(\d{2})-(\d{2})")

_TYPES = "[Content_Types].xml"
# Names the libraries open without being led there by a list.
_FIXED = frozenset(
    name.casefold()
    for name in (
        _TYPES,
        "_rels/.rels",
        _CORE,
        "docProps/app.xml",
        "docProps/custom.xml",
        "word/document.xml",
        "word/styles.xml",
        "word/numbering.xml",
        "word/footnotes.xml",
        "word/endnotes.xml",
        "word/comments.xml",
        "ppt/presentation.xml",
        "xl/workbook.xml",
        "xl/styles.xml",
        "xl/theme/theme1.xml",
        "customUI/customUI.xml",
    )
)
_LINK_TYPES = (
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships/",
    "http://purl.oclc.org/ooxml/officeDocument/relationships/",
)
# Links to a picture, a sound or a video. Only these, exactly as written, count as such.
_MEDIA_LINKS = frozenset(
    {f"{base}{kind}" for base in _LINK_TYPES for kind in ("image", "audio", "video")}
    | {
        "http://schemas.microsoft.com/office/2007/relationships/media",
        "http://schemas.microsoft.com/office/2007/relationships/hdphoto",
    }
)
_SHEET_LINKS = frozenset(f"{base}worksheet" for base in _LINK_TYPES)
_SHEET_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"
_STRINGS_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"
_BOOK_TYPES = frozenset(
    {
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.template.main+xml",
        "application/vnd.ms-excel.sheet.macroEnabled.main+xml",
        "application/vnd.ms-excel.template.macroEnabled.main+xml",
    }
)
_MEDIA_TYPES = ("image/", "audio/", "video/")


def _listed_members(path: Path) -> int:
    """How many members the zip lists, counted from its bytes before the list is loaded."""
    count = 0
    kept = b""
    with path.open("rb") as file:
        while piece := file.read(1024 * 1024):
            count += (kept + piece).count(b"PK\x01\x02")
            kept = piece[-3:]
    return count


def _expat_takes(head: bytes) -> bool:
    """Would expat read these bytes as XML, at least at first? Errs on the side of yes.

    Expat reads UTF-16 when the bytes start with its byte order mark, or when either of the
    first two bytes is zero. Otherwise one byte is one sign. Either way, the first sign after
    white space must be "<", or expat refuses the bytes at once.
    """
    order: Literal["big", "little"] | None = None
    if head.startswith(b"\xef\xbb\xbf"):
        head = head[3:]
    elif head.startswith(b"\xfe\xff") or head[:1] == b"\x00":
        order = "big"
    elif head.startswith(b"\xff\xfe") or head[1:2] == b"\x00":
        order = "little"
    if order is None:
        for byte in head:
            if byte not in _LEAD:
                return byte == 0x3C
        return True
    for at in range(0, len(head) - 1, 2):
        sign = int.from_bytes(head[at : at + 2], order)
        if sign not in _LEAD_WIDE:
            return sign == 0x3C
    return True


@dataclass(slots=True)
class _Seen:
    """What the gate found in one member."""

    xml: bool = False
    tags: int = 0
    dtd: bool = False
    odd: bool = False
    """An encoding that could hide a DTD from the check."""


def _scan(archive: zipfile.ZipFile, info: zipfile.ZipInfo, clock: Clock) -> _Seen:
    """Unpack one member in pieces: is it XML, does it hold a DTD, how many tags."""
    seen = _Seen()
    with archive.open(info) as member:
        head = member.read(_CHUNK)
        seen.odd = head.startswith(_HIDING)
        if not seen.odd and not _expat_takes(head):
            return seen  # a picture or other data: no XML parser would take it
        seen.xml = True
        declared = _DECLARED.match(head)
        if declared and not _KNOWN_ENCODINGS.match(declared[1].decode("ascii")):
            seen.odd = True
        kept = b""
        piece = head
        while piece:
            clock.check()
            window = kept + piece
            seen.dtd = seen.dtd or any(mark in window for mark in _DTD)
            seen.tags += piece.count(b"<")
            kept = window[-_KEEP:]
            piece = member.read(_CHUNK)
    return seen


def _candidates(base: str, target: str) -> set[str]:
    """Every name a library may make of one link. Each library joins paths its own way."""
    names: set[str] = set()
    for written in {target, unquote(target)}:
        bare = written.lstrip("/")
        names |= {written, bare, written[1:], posixpath.normpath(bare)}
        joined = f"{base}/{written}" if base else written
        names |= {joined, joined.lstrip("/")}
        names.add(posixpath.normpath(posixpath.join(base, written)).lstrip("/"))
    return {name.casefold() for name in names}


def _source_folder(rels: str) -> str:
    """The folder of the part a list of links is for: "word/_rels/document.xml.rels" → "word"."""
    folder = posixpath.dirname(rels)
    return posixpath.dirname(folder) if posixpath.basename(folder) == "_rels" else folder


def _all(root: ElementTree.Element, name: str) -> list[ElementTree.Element]:
    """Every element of this name, in any namespace or none: a library may be less strict."""
    return [item for item in root.iter() if str(item.tag).rpartition("}")[2] == name]


def _is_list(name: str) -> bool:
    return name == _TYPES or name.casefold().endswith(".rels")


def _rels_of(part: str) -> str:
    folder, name = posixpath.split(part)
    return posixpath.join(folder, "_rels", f"{name}.rels").casefold()


class _Routes:
    """Which members a library may parse, and how, from the file's own lists.

    Names are compared without regard to case, which can only add to what counts as parsed.
    When a list cannot be read, nothing is ruled out.
    """

    def __init__(self, archive: zipfile.ZipFile, names: list[str], kind: Kind) -> None:
        self.whole: set[str] = set(_FIXED)
        self.pieces: set[str] = set()
        self.media: set[str] = set()
        """Names reached as a picture, a sound or a video, in Word and PowerPoint only."""
        self.known = True
        try:
            self._read(archive, names, kind)
        except (ElementTree.ParseError, KeyError, UnicodeError, ValueError):
            self.known = False

    def _read(self, archive: zipfile.ZipFile, names: list[str], kind: Kind) -> None:
        books = {"xl/workbook.xml"}
        if _TYPES in names:
            for override in _all(ElementTree.fromstring(archive.read(_TYPES)), "Override"):
                part, content = override.get("PartName", ""), override.get("ContentType", "")
                found = _candidates("", part)
                if content.startswith(_MEDIA_TYPES):
                    if kind != "xlsx":
                        self.media |= found
                    continue  # a picture by its content type: no library parses one
                if kind == "xlsx" and content in (_SHEET_TYPE, _STRINGS_TYPE):
                    self.pieces |= found
                else:
                    self.whole |= found
                if content in _BOOK_TYPES:
                    books |= {part[1:], part.lstrip("/")}
        book_rels = {_rels_of(book) for book in books}
        linked: set[str] = set()  # sheet parts the workbook links, by joined name
        for name in names:
            if not name.casefold().endswith(".rels"):
                continue
            self.whole.add(name.casefold())
            base = _source_folder(name)
            in_book = name.casefold() in book_rels
            for link in _all(ElementTree.fromstring(archive.read(name)), "Relationship"):
                kind_of_link, target = link.get("Type", ""), link.get("Target", "")
                found = _candidates(base, target)
                if kind != "xlsx" and kind_of_link in _MEDIA_LINKS:
                    self.media |= found
                    continue
                if kind == "xlsx" and in_book and kind_of_link in _SHEET_LINKS:
                    self.pieces |= found
                    once = posixpath.normpath(posixpath.join(base, unquote(target))).casefold()
                    if once.lstrip("/") in linked:
                        raise Skip(SHARED_SHEET_REASON)
                    linked.add(once.lstrip("/"))
                else:
                    self.whole |= found
        if kind == "xlsx":
            for book in books:
                if book in names:
                    ids = [
                        value  # the link id, under the transitional or the strict namespace
                        for tab in _all(ElementTree.fromstring(archive.read(book)), "sheet")
                        for key, value in tab.attrib.items()
                        if key.rpartition("}")[2] == "id" and key.startswith("{")
                    ]
                    if len(ids) != len(set(ids)):
                        raise Skip(SHARED_SHEET_REASON)

    def how(self, name: str) -> Literal["whole", "pieces", "never"]:
        key = name.casefold()
        if not self.known or key in self.whole or key.endswith(".rels"):
            return "whole"
        return "pieces" if key in self.pieces else "never"

    def only_streamed(self, name: str) -> bool:
        """A picture, a sound or a video that no library holds whole: only the gate unpacks it."""
        return self.how(name) == "never" and name.casefold() in self.media


class Package:
    """An Office file that passed the gate. Small parts can be read from it as XML."""

    def __init__(self, path: Path, limits: Limits, clock: Clock, kind: Kind) -> None:
        listed = _listed_members(path)
        if listed > limits.max_zip_members:
            raise Skip(
                f"too large: {listed:,} parts inside, the limit is {limits.max_zip_members:,}"
            )
        try:
            self._zip = zipfile.ZipFile(path)
        except (zipfile.BadZipFile, OSError, ValueError, NotImplementedError) as error:
            raise Skip("damaged: this Office file cannot be opened as a zip archive") from error
        members = self._zip.infolist()
        self.names = frozenset(info.filename for info in members)
        self._limits = limits
        packed = sum(info.compress_size for info in members)
        unpacked = sum(info.file_size for info in members)
        megabytes = unpacked / 1_048_576
        if len(members) > limits.max_zip_members:
            raise Skip(
                f"too large: {len(members):,} parts inside, the limit is {limits.max_zip_members:,}"
            )
        if unpacked > limits.max_unpacked_bytes:
            raise Skip(
                f"too large: {megabytes:,.0f} MB when unpacked, the limit is "
                f"{limits.max_unpacked_bytes / 1_048_576:,.0f} MB. This may be a zip bomb"
            )
        if unpacked > limits.zip_ratio_from_bytes and unpacked > packed * limits.max_zip_ratio:
            raise Skip(
                f"refused: {megabytes:,.0f} MB packed more than {limits.max_zip_ratio} times "
                "smaller. This looks like a zip bomb"
            )
        if any(info.flag_bits & 0x1 for info in members):
            raise Skip("password-protected: a part of this Office file is encrypted")

        # The lists are unpacked and judged first: they say what every other member is.
        lists = [info for info in members if _is_list(info.filename)]
        for info in lists:
            self._check_size(info.file_size, limits.max_part_bytes)
        seen = self._scan_all(lists, clock)
        for _, found in seen:
            if found.xml:
                self._refuse(found)
                self.check_tags(found.tags, "one part of this file")
        routes = _Routes(self._zip, [info.filename for info in members], kind)

        rest = [info for info in members if not _is_list(info.filename)]
        for info in rest:  # whatever its name: a library may hold it whole
            if not routes.only_streamed(info.filename):
                self._check_size(info.file_size, limits.max_part_bytes)
        seen += self._scan_all(rest, clock)

        self._tags: dict[str, int] = {}
        self._unchecked: set[str] = set()
        streamed = 0
        for name, found in seen:
            how = routes.how(name)
            if not found.xml:
                continue
            if how == "never":
                if found.dtd or found.odd:
                    self._unchecked.add(name)
                continue
            self._refuse(found)
            if how == "whole" and kind != "docx":
                self.check_tags(found.tags, "one part of this file")
            if how == "pieces":
                streamed += found.tags
            self._tags[name] = self._tags.get(name, 0) + found.tags
        if streamed > limits.max_streamed_tags:
            # The shared strings stay in memory while the sheets are read, so they add up.
            raise Skip(
                f"too large: the sheets of this Excel file are built from {streamed:,} pieces "
                f"of markup, the limit is {limits.max_streamed_tags:,}"
            )
        if kind == "docx":
            # mammoth holds all of the parts it reads as one tree. What that costs follows the
            # count of tags in all of them together.
            self.check_tags(self.tags(), "this Word file")

    def _scan_all(self, infos: list[zipfile.ZipInfo], clock: Clock) -> list[tuple[str, _Seen]]:
        try:
            return [(info.filename, _scan(self._zip, info, clock)) for info in infos]
        except (zipfile.BadZipFile, OSError, EOFError, ValueError, NotImplementedError) as error:
            raise Skip("damaged: a part of this Office file cannot be unpacked") from error

    @staticmethod
    def _refuse(found: _Seen) -> None:
        if found.odd:
            raise Skip(ODD_REASON)
        if found.dtd:
            raise Skip(DTD_REASON)

    def close(self) -> None:
        self._zip.close()

    @staticmethod
    def _check_size(size: int, most: int) -> None:
        if size > most:
            raise Skip(
                f"too large: one part of this file is {size / 1_048_576:,.0f} MB when unpacked, "
                f"the limit is {most / 1_048_576:,.0f} MB"
            )

    def check_size(self, name: str, most: int) -> None:
        """Refuse a part that is held in memory whole and unpacks to more than `most` bytes."""
        self._check_size(self._zip.getinfo(name).file_size, most)

    def tags(self, name: str | None = None) -> int:
        """XML tags counted by the gate: in one part, or in all parts a library may parse."""
        return sum(self._tags.values()) if name is None else self._tags.get(name, 0)

    def check_tags(self, count: int, what: str) -> None:
        """Refuse XML that is held in memory whole and is made of too many small pieces."""
        if count > self._limits.max_xml_tags:
            raise Skip(
                f"too large: {what} is built from {count:,} pieces of markup, "
                f"the limit is {self._limits.max_xml_tags:,}"
            )

    def read(self, name: str, most: int) -> bytes:
        """One part, whole. Never more than the part limit, whatever `most` says."""
        self.check_size(name, min(most, self._limits.max_part_bytes))
        return self._zip.read(name)

    def xml(self, name: str, most: int = 64 * 1024 * 1024) -> ElementTree.Element:
        """One part as XML. Safe because the gate found no DTD in any part a reader parses."""
        if name in self._unchecked:
            # The gate let this one through because no reader opens it. Then none may.
            raise Skip(DTD_REASON)
        self.check_tags(self.tags(name), "one part of this file")
        try:
            return ElementTree.fromstring(self.read(name, most))
        except ElementTree.ParseError as error:
            raise Skip(f"damaged: the part {one_line(name)[:200]} is not valid XML") from error

    def facts(self) -> tuple[str | None, str | None, date | None]:
        """Title, author and the day it was made, from the file's own properties part."""
        if _CORE not in self.names:
            return None, None, None
        try:
            core = self.xml(_CORE, 1024 * 1024)
        except Skip:
            return None, None, None
        title = core.findtext(f"{_DC}title") or None
        author = core.findtext(f"{_DC}creator") or None
        written = core.findtext(f"{_TERMS}created") or core.findtext(f"{_TERMS}modified") or ""
        day = None
        if found := _DAY.search(written):
            try:
                day = date(int(found[1]), int(found[2]), int(found[3]))
            except ValueError:
                day = None
        return title, author, day
