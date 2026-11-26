"""The gate every Word, PowerPoint and Excel file passes before any library sees it.

These files are zip archives full of XML. Both are classic ways to attack a reader, so the
gate looks first and reads second:

- the zip's own list: how many members, how large they say they are, how hard they are packed.
  A zip bomb is refused here, before anything is unpacked.
- every member is then unpacked once, in small pieces, up to the size its listing states.
- an XML member may not hold a document type definition (DTD). Office files never have one,
  and without one there are no entities: nothing outside the file can be pulled in, and
  nothing can blow up when expanded. The check does not depend on which XML parser a library
  uses, and it refuses the encodings that could hide a DTD from it.

- while it unpacks, the gate counts the XML tags of every part. A part that a library holds
  in memory whole costs memory by its tags, not by its bytes: 48 KB on disk can be a million
  tiny paragraphs. The readers ask for the count and refuse before a library starts.

After the gate the libraries read the same file, and they cannot unpack more than was listed.
"""

import re
import zipfile
from datetime import date
from pathlib import Path
from xml.etree import ElementTree

from ..result import Clock, Limits, Skip

_CHUNK = 64 * 1024
_SEEN_AS_XML = re.compile(rb"^(\xef\xbb\xbf)?\s*<")
_DECLARED = re.compile(rb"^(?:\xef\xbb\xbf)?\s*<\?xml[^>]*?encoding\s*=\s*[\"']([A-Za-z0-9._-]+)")
# In these a DTD shows up as the bytes the check looks for. Others (UTF-7, EBCDIC) could hide it.
_KNOWN_ENCODINGS = re.compile(
    r"^(utf-?8|utf-?16(le|be)?|us-ascii|ascii|iso-8859-\d+|windows-125\d|cp125\d)$", re.I
)
_UTF16 = (b"\xff\xfe", b"\xfe\xff")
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

_CORE = "docProps/core.xml"
_DC = "{http://purl.org/dc/elements/1.1/}"
_TERMS = "{http://purl.org/dc/terms/}"
_DAY = re.compile(r"(\d{4})-(\d{2})-(\d{2})")


def _listed_members(path: Path) -> int:
    """How many members the zip lists, counted from its bytes before the list is loaded."""
    count = 0
    kept = b""
    with path.open("rb") as file:
        while piece := file.read(1024 * 1024):
            count += (kept + piece).count(b"PK\x01\x02")
            kept = piece[-3:]
    return count


def _check_member(archive: zipfile.ZipFile, info: zipfile.ZipInfo, clock: Clock) -> int:
    """Unpack one member in pieces and refuse a DTD, or an encoding that could hide one.

    Gives the count of XML tags in the member, 0 for a member that is not XML.
    """
    tags = 0
    with archive.open(info) as member:
        head = member.read(_CHUNK)
        if head.startswith(_HIDING):
            raise Skip("damaged: a part of this file uses a text encoding Office never writes")
        wide = head.startswith(_UTF16) or head[:2] in (b"<\x00", b"\x00<")
        if not wide and head.strip() and not _SEEN_AS_XML.match(head):
            return 0  # a picture or other data: no XML parser would take it
        declared = _DECLARED.match(head)
        if declared and not _KNOWN_ENCODINGS.match(declared[1].decode("ascii")):
            raise Skip("damaged: a part of this file uses a text encoding Office never writes")
        kept = b""
        piece = head
        while piece:
            clock.check()
            window = kept + piece
            if any(mark in window for mark in _DTD):
                raise Skip(
                    "refused: a part of this file holds a document type definition (DTD). "
                    "Office files never have one, and it is a known way to attack a reader"
                )
            tags += piece.count(b"<")
            kept = window[-_KEEP:]
            piece = member.read(_CHUNK)
    return tags


class Package:
    """An Office file that passed the gate. Small parts can be read from it as XML."""

    def __init__(self, path: Path, limits: Limits, clock: Clock) -> None:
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
        self._limits = limits
        self._tags: dict[str, int] = {}
        try:
            for info in members:
                self._tags[info.filename] = _check_member(self._zip, info, clock)
        except (zipfile.BadZipFile, OSError, EOFError, ValueError, NotImplementedError) as error:
            raise Skip("damaged: a part of this Office file cannot be unpacked") from error

    def close(self) -> None:
        self._zip.close()

    def check_size(self, name: str, most: int) -> None:
        """Refuse a part that is held in memory whole and unpacks to more than `most` bytes."""
        size = self._zip.getinfo(name).file_size
        if size > most:
            raise Skip(
                f"too large: one part of this file is {size / 1_048_576:,.0f} MB when unpacked, "
                f"the limit is {most / 1_048_576:,.0f} MB"
            )

    def tags(self, name: str | None = None) -> int:
        """XML tags counted by the gate: in one part, or in the whole file."""
        return sum(self._tags.values()) if name is None else self._tags.get(name, 0)

    def check_tags(self, count: int, what: str) -> None:
        """Refuse XML that is held in memory whole and is made of too many small pieces."""
        if count > self._limits.max_xml_tags:
            raise Skip(
                f"too large: {what} is built from {count:,} pieces of markup, "
                f"the limit is {self._limits.max_xml_tags:,}"
            )

    def read(self, name: str, most: int) -> bytes:
        """One part, whole."""
        self.check_size(name, most)
        return self._zip.read(name)

    def xml(self, name: str, most: int = 64 * 1024 * 1024) -> ElementTree.Element:
        """One part as XML. Safe because the gate found no DTD in any part."""
        self.check_tags(self.tags(name), "one part of this file")
        try:
            return ElementTree.fromstring(self.read(name, most))
        except ElementTree.ParseError as error:
            raise Skip(f"damaged: the part {name} is not valid XML") from error

    def facts(self) -> tuple[str | None, str | None, date | None]:
        """Title, author and the day it was made, from the file's own properties part."""
        if _CORE not in self.names:
            return None, None, None
        try:
            core = self.xml(_CORE, 1024 * 1024)
        except Skip:
            return None, None, None
        title = " ".join((core.findtext(f"{_DC}title") or "").split()) or None
        author = " ".join((core.findtext(f"{_DC}creator") or "").split()) or None
        written = core.findtext(f"{_TERMS}created") or core.findtext(f"{_TERMS}modified") or ""
        day = None
        if found := _DAY.search(written):
            try:
                day = date(int(found[1]), int(found[2]), int(found[3]))
            except ValueError:
                day = None
        return title, author, day
