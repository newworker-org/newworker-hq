"""Writes small PDF files by hand, for tests. Invented content only.

No PDF library is used to write, so the reader is tested against bytes it did not produce.
Text is drawn in Helvetica with the Turkish code page, so ı İ ş Ş ğ Ğ survive.
"""

from collections.abc import Sequence
from dataclasses import dataclass


@dataclass(frozen=True)
class Line:
    """One line of text. `cells` puts several pieces on the same line, like a table row."""

    text: str = ""
    size: float = 11
    cells: tuple[tuple[float, str], ...] = ()
    bold: bool = False


@dataclass(frozen=True)
class Picture:
    """A picture that fills the page, like a scanned sheet of paper."""


Item = Line | Picture

_ENCODING = (
    b"<< /Type /Encoding /BaseEncoding /WinAnsiEncoding "
    b"/Differences [208 /Gbreve 221 /Idotaccent /Scedilla 240 /gbreve 253 /dotlessi /scedilla] >>"
)
_TURKISH = {0xD0: "Ğ", 0xDD: "İ", 0xDE: "Ş", 0xF0: "ğ", 0xFD: "ı", 0xFE: "ş"}


def _to_unicode() -> bytes:
    rows = "\n".join(f"<{code:02X}> <{ord(char):04X}>" for code, char in _TURKISH.items())
    return (
        "/CIDInit /ProcSet findresource begin 12 dict begin begincmap\n"
        "/CMapName /OrnekTr def /CMapType 2 def\n"
        "1 begincodespacerange <00> <FF> endcodespacerange\n"
        f"{len(_TURKISH)} beginbfchar\n{rows}\nendbfchar\n"
        "endcmap CMapName currentdict /CMap defineresource pop end end"
    ).encode("ascii")


def _show(text: str) -> str:
    return f"<{text.encode('cp1254').hex()}> Tj"


def _hex_text(text: str) -> str:
    return "<" + ("﻿" + text).encode("utf-16-be").hex() + ">"


def _page_stream(items: Sequence[Item]) -> bytes:
    out: list[str] = []
    y = 780.0
    for item in items:
        if isinstance(item, Picture):
            out.append("q 451 0 0 698 72 72 cm /Im1 Do Q")
            continue
        y -= item.size * 1.6
        cells = item.cells or ((72.0, item.text),)
        font = "/F2" if item.bold else "/F1"
        for x, text in cells:
            out.append(f"BT {font} {item.size:g} Tf 1 0 0 1 {x:g} {y:g} Tm {_show(text)} ET")
    return "\n".join(out).encode("ascii")


def build_pdf(
    pages: Sequence[Sequence[Item]],
    *,
    title: str | None = None,
    author: str | None = None,
    created: str | None = None,
    extra_catalog: str = "",
) -> bytes:
    """A whole PDF file. `created` is a PDF date such as D:20250312101500+03'00'."""
    objects: list[bytes] = []

    def add(body: bytes) -> int:
        objects.append(body)
        return len(objects)

    def stream(data: bytes, head: str = "") -> bytes:
        return f"<< {head} /Length {len(data)} >>\nstream\n".encode() + data + b"\nendstream"

    catalog = add(b"")  # filled in below, once the page tree has a number
    tree = add(b"")
    encoding = add(_ENCODING)
    to_unicode = add(stream(_to_unicode()))
    font, bold_font = (
        add(
            f"<< /Type /Font /Subtype /Type1 /BaseFont /{name} /Encoding {encoding} 0 R "
            f"/ToUnicode {to_unicode} 0 R >>".encode()
        )
        for name in ("Helvetica", "Helvetica-Bold")
    )
    picture = add(
        stream(
            b"\x00\xff\xff\x00",
            "/Type /XObject /Subtype /Image /Width 2 /Height 2 "
            "/ColorSpace /DeviceGray /BitsPerComponent 8",
        )
    )
    kids: list[int] = []
    for items in pages:
        content = add(stream(_page_stream(items)))
        resources = f"/Font << /F1 {font} 0 R /F2 {bold_font} 0 R >>"
        if any(isinstance(item, Picture) for item in items):
            resources += f" /XObject << /Im1 {picture} 0 R >>"
        kids.append(
            add(
                f"<< /Type /Page /Parent {tree} 0 R /MediaBox [0 0 595 842] "
                f"/Resources << {resources} >> /Contents {content} 0 R >>".encode()
            )
        )
    kid_refs = " ".join(f"{kid} 0 R" for kid in kids)
    objects[tree - 1] = f"<< /Type /Pages /Count {len(kids)} /Kids [{kid_refs}] >>".encode()
    objects[catalog - 1] = f"<< /Type /Catalog /Pages {tree} 0 R {extra_catalog} >>".encode()

    facts = ""
    if title is not None:
        facts += f" /Title {_hex_text(title)}"
    if author is not None:
        facts += f" /Author {_hex_text(author)}"
    if created is not None:
        facts += f" /CreationDate ({created})"
    info = add(f"<<{facts} >>".encode())

    out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets: list[int] = []
    for number, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{number} 0 obj\n".encode() + body + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
    for offset in offsets:
        out += f"{offset:010d} 00000 n \n".encode()
    out += (
        f"trailer\n<< /Size {len(objects) + 1} /Root {catalog} 0 R /Info {info} 0 R >>\n"
        f"startxref\n{xref}\n%%EOF\n"
    ).encode()
    return bytes(out)


def build_many_pages_pdf(count: int, stated: int | None = None) -> bytes:
    """A PDF with `count` pages that all show the same line. `stated` lets it lie about it."""
    content = b"BT /F1 11 Tf 72 700 Td (Ornek) Tj ET"
    head = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        f"<< /Length {len(content)} >>\nstream\n".encode() + content + b"\nendstream",
    ]
    first_page = len(head) + 1
    kid_refs = " ".join(f"{first_page + i} 0 R" for i in range(count))
    says = count if stated is None else stated
    head[1] = f"<< /Type /Pages /Count {says} /Kids [{kid_refs}] >>".encode()
    page = (
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] "
        b"/Resources << /Font << /F1 3 0 R >> >> /Contents 4 0 R >>"
    )
    out = bytearray(b"%PDF-1.4\n")
    offsets: list[int] = []
    for number, body in enumerate(head, start=1):
        offsets.append(len(out))
        out += f"{number} 0 obj\n".encode() + body + b"\nendobj\n"
    for i in range(count):
        offsets.append(len(out))
        out += f"{first_page + i} 0 obj\n".encode() + page + b"\nendobj\n"
    xref = len(out)
    total = len(offsets) + 1
    out += f"xref\n0 {total}\n0000000000 65535 f \n".encode()
    out += b"".join(f"{offset:010d} 00000 n \n".encode() for offset in offsets)
    out += f"trailer\n<< /Size {total} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    return bytes(out)
