"""What kind of file is this? The content decides. The name only breaks ties between text kinds.

A file named report.pdf that holds plain text is text. A file named notes.txt that starts
with %PDF is a PDF. Only among text files (plain, Markdown, CSV, a piece of an HTML page)
the name or the stated type is believed, because their bytes look the same.
"""

import re
from pathlib import Path

PDF = "application/pdf"
DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
PPTX = "application/vnd.openxmlformats-officedocument.presentationml.presentation"
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
ZIP = "application/zip"
ODS = "application/vnd.oasis.opendocument.spreadsheet"
OLD_OFFICE = "application/x-ole-storage"
HTML = "text/html"
MARKDOWN = "text/markdown"
CSV = "text/csv"
PLAIN = "text/plain"
UNKNOWN = "application/octet-stream"

_SIGNATURES: tuple[tuple[bytes, str], ...] = (
    (b"\x89PNG\r\n\x1a\n", "image/png"),
    (b"\xff\xd8\xff", "image/jpeg"),
    (b"GIF87a", "image/gif"),
    (b"GIF89a", "image/gif"),
    (b"II*\x00", "image/tiff"),
    (b"MM\x00*", "image/tiff"),
    (b"BM", "image/bmp"),
    (b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1", OLD_OFFICE),
    (b"{\\rtf", "application/rtf"),
)
_OFFICE_PARTS = (
    (b"word/document.xml", DOCX),
    (b"ppt/presentation.xml", PPTX),
    (b"xl/workbook.xml", XLSX),
)
_HTML = re.compile(rb"<!doctype\s+html|<html[\s>]|<head[\s>]|<body[\s>]", re.IGNORECASE)
_CONTROL = re.compile(rb"[\x00-\x08\x0e-\x1f]")
_BY_NAME = {
    ".md": MARKDOWN,
    ".markdown": MARKDOWN,
    ".csv": CSV,
    ".tsv": CSV,
    ".html": HTML,  # a piece of a page, saved without its <html> line
    ".htm": HTML,
    ".xhtml": HTML,
}
_TEXT_HINTS = {
    MARKDOWN: MARKDOWN,
    "text/x-markdown": MARKDOWN,
    CSV: CSV,
    "text/tab-separated-values": CSV,
    HTML: HTML,
    "application/xhtml+xml": HTML,
}


_PART_NAMES = rb"(word/document\.xml|ppt/presentation\.xml|xl/workbook\.xml)"
# A zip names each member twice: in front of its data, and in its list at the end. Both times
# the name follows a fixed mark and its own length. A name that only sits in some data is not it.
_FRONT = re.compile(rb"PK\x03\x04[\x00-\xff]{22}([\x00-\xff]{2})[\x00-\xff]{2}" + _PART_NAMES)
_LISTED = re.compile(rb"PK\x01\x02[\x00-\xff]{24}([\x00-\xff]{2})[\x00-\xff]{16}" + _PART_NAMES)
_LISTED_KEEP = 46 + 32


def _office_part(
    data: bytes, marks: tuple[re.Pattern[bytes], ...] = (_FRONT, _LISTED)
) -> str | None:
    for mark in marks:
        for found in mark.finditer(data):
            if int.from_bytes(found[1], "little") == len(found[2]):
                return dict(_OFFICE_PARTS)[found[2]]
    return None


def _open_document(head: bytes) -> str | None:
    """An OpenDocument spreadsheet (.ods): a zip whose first member, `mimetype`, holds its type."""
    if head[30:38] == b"mimetype" and head[38:].startswith(ODS.encode()):
        return ODS
    return None


def detect(head: bytes, tail: bytes, name: str, stated: str | None) -> str:
    """`head` and `tail` are the first and last few thousand bytes of the file."""
    if b"%PDF-" in head[:1024]:
        return PDF
    if head.startswith(b"RIFF") and head[8:12] == b"WEBP":
        return "image/webp"
    for signature, kind in _SIGNATURES:
        if head.startswith(signature):
            return kind
    if head.startswith(b"PK\x03\x04"):
        # Office files are zip files. The names of their parts sit unpacked in the zip's list.
        return _office_part(head) or _office_part(tail) or _open_document(head) or ZIP
    wide = head.startswith((b"\xff\xfe", b"\xfe\xff"))  # UTF-16 text is full of zero bytes
    if not wide and (b"\x00" in head or len(_CONTROL.findall(head)) > max(4, len(head) // 50)):
        return UNKNOWN
    if _HTML.search(head[:2048]):
        return HTML
    suffix = name[name.rfind(".") :].lower() if "." in name else ""
    return _BY_NAME.get(suffix) or _TEXT_HINTS.get(
        (stated or "").split(";")[0].strip().lower(), PLAIN
    )


def office_kind_listed(path: Path) -> str | None:
    """For a zip that did not show its kind at its start or end: look through its own list.

    A file with hundreds of parts has a list longer than the few thousand bytes `detect` sees.
    Every listed name sits unpacked in the file, 46 bytes after a fixed mark, so the bytes can
    be searched without unpacking anything.
    """
    kept = b""
    with path.open("rb") as file:
        while piece := file.read(1024 * 1024):
            window = kept + piece
            if kind := _office_part(window, (_LISTED,)):
                return kind
            kept = window[-_LISTED_KEEP:]
    return None
