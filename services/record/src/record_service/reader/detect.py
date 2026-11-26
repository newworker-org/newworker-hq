"""What kind of file is this? The content decides. The name only breaks ties between text kinds.

A file named report.pdf that holds plain text is text. A file named notes.txt that starts
with %PDF is a PDF. Only among text files (plain, Markdown, CSV) the name or the stated
type is believed, because their bytes look the same.
"""

import re

PDF = "application/pdf"
DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
PPTX = "application/vnd.openxmlformats-officedocument.presentationml.presentation"
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
ZIP = "application/zip"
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
_BY_NAME = {".md": MARKDOWN, ".markdown": MARKDOWN, ".csv": CSV, ".tsv": CSV}
_TEXT_HINTS = {
    MARKDOWN: MARKDOWN,
    "text/x-markdown": MARKDOWN,
    CSV: CSV,
    "text/tab-separated-values": CSV,
}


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
        for part, kind in _OFFICE_PARTS:
            if part in head or part in tail:
                return kind
        return ZIP
    wide = head.startswith((b"\xff\xfe", b"\xfe\xff"))  # UTF-16 text is full of zero bytes
    if not wide and (b"\x00" in head or len(_CONTROL.findall(head)) > max(4, len(head) // 50)):
        return UNKNOWN
    if _HTML.search(head[:2048]):
        return HTML
    suffix = name[name.rfind(".") :].lower() if "." in name else ""
    return _BY_NAME.get(suffix) or _TEXT_HINTS.get(
        (stated or "").split(";")[0].strip().lower(), PLAIN
    )
