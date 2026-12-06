"""A streaming PDF writer. Objects go out in order; only their offsets are kept."""

import random
import textwrap
from collections.abc import Iterable, Iterator
from datetime import datetime

from ..model import Block, FileSpec, Placement, ScanSpec
from ..text_tr import filler
from .common import Out, block_text, place

_ENCODING = (
    b"<< /Type /Encoding /BaseEncoding /WinAnsiEncoding "
    b"/Differences [208 /Gbreve 221 /Idotaccent /Scedilla 240 /gbreve 253 /dotlessi /scedilla] >>"
)
_TURKISH = {0xD0: "Ğ", 0xDD: "İ", 0xDE: "Ş", 0xF0: "ğ", 0xFD: "ı", 0xFE: "ş"}
LINES_PER_PAGE = 44
WRAP = 88
A4_W, A4_H = 8.27, 11.69


def _to_unicode() -> bytes:
    rows = "\n".join(f"<{code:02X}> <{ord(char):04X}>" for code, char in _TURKISH.items())
    return (
        "/CIDInit /ProcSet findresource begin 12 dict begin begincmap\n"
        "/CMapName /OrnekTr def /CMapType 2 def\n"
        "1 begincodespacerange <00> <FF> endcodespacerange\n"
        f"{len(_TURKISH)} beginbfchar\n{rows}\nendbfchar\n"
        "endcmap CMapName currentdict /CMap defineresource pop end end"
    ).encode("ascii")


def _hex_text(text: str) -> str:
    return "<" + ("﻿" + text).encode("utf-16-be").hex() + ">"


def pdf_date(when: datetime) -> str:
    return when.strftime("D:%Y%m%d%H%M%S") + "+03'00'"


def scan_size(dpi: int) -> tuple[int, int]:
    return int(A4_W * dpi), int(A4_H * dpi)


def scan_bytes(dpi: int, pages: int) -> int:
    width, height = scan_size(dpi)
    return width * height * pages


class PdfOut:
    def __init__(self, out: Out) -> None:
        self.out = out
        self.offsets: dict[int, int] = {}
        out.write(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")

    def obj(self, number: int, body: bytes) -> None:
        self.offsets[number] = self.out.tell()
        self.out.write(f"{number} 0 obj\n".encode() + body + b"\nendobj\n")

    def stream(self, number: int, head: str, data: bytes) -> None:
        self.obj(
            number, f"<< {head} /Length {len(data)} >>\nstream\n".encode() + data + b"\nendstream"
        )

    def big_stream(self, number: int, head: str, length: int, parts: Iterable[bytes]) -> None:
        self.offsets[number] = self.out.tell()
        self.out.write(f"{number} 0 obj\n<< {head} /Length {length} >>\nstream\n".encode())
        written = 0
        for part in parts:
            self.out.write(part)
            written += len(part)
        if written != length:
            raise RuntimeError(f"scan stream wrote {written} bytes, said {length}")
        self.out.write(b"\nendstream\nendobj\n")

    def finish(self, root: int, info: int) -> None:
        start = self.out.tell()
        size = max(self.offsets) + 1
        rows = ["0000000000 65535 f \n"]
        for number in range(1, size):
            rows.append(f"{self.offsets[number]:010d} 00000 n \n")
        self.out.write(f"xref\n0 {size}\n{''.join(rows)}".encode())
        self.out.write(
            f"trailer\n<< /Size {size} /Root {root} 0 R /Info {info} 0 R >>\n"
            f"startxref\n{start}\n%%EOF\n".encode()
        )


# --- text pages -----------------------------------------------------------------------------


def _show(text: str) -> str:
    return f"<{text.encode('cp1254', errors='replace').hex()}> Tj"


def _page_stream(lines: list[tuple[str, float, bool]]) -> bytes:
    out: list[str] = []
    y = 790.0
    for text, size, bold in lines:
        y -= size * 1.5
        if text:
            font = "/F2" if bold else "/F1"
            out.append(f"BT {font} {size:g} Tf 1 0 0 1 60 {y:g} Tm {_show(text)} ET")
    return "\n".join(out).encode("ascii")


def layout(
    blocks: tuple[Block, ...], pages_wanted: int, rng: random.Random
) -> tuple[list[list[tuple[str, float, bool]]], list[tuple[int, Block]]]:
    """Lines for each page, and the page each block sits on. A block never splits over pages."""
    prepared: list[list[tuple[str, float, bool]]] = []
    for block in blocks:
        text = block_text(block)
        size, bold = (
            (14.0, True)
            if block.kind == "h1"
            else (12.0, True)
            if block.kind == "h2"
            else (10.0, False)
        )
        prefix = "- " if block.kind == "li" else ""
        width = WRAP if size <= 10 else 70
        wrapped = textwrap.wrap(
            prefix + text, width=width, break_long_words=False, break_on_hyphens=False
        ) or [""]
        prepared.append([(line, size, bold) for line in wrapped] + [("", 10.0, False)])
    pages: list[list[tuple[str, float, bool]]] = [[]]
    placed: list[tuple[int, Block]] = []
    slots: list[int] = []
    if pages_wanted > len(blocks) and blocks:
        slots = [i * pages_wanted // len(blocks) for i in range(len(blocks))]
    for index, lines in enumerate(prepared):
        if slots:
            while len(pages) - 1 < slots[index]:
                pages.append([])
        if pages[-1] and len(pages[-1]) + len(lines) > LINES_PER_PAGE:
            pages.append([])
        pages[-1].extend(lines)
        placed.append((len(pages), blocks[index]))
    while len(pages) < pages_wanted:
        pages.append([])
    for page in pages:
        if pages_wanted:
            gap = LINES_PER_PAGE - len(page)
            for line in filler(rng, max(0, gap // 3)):
                for part in textwrap.wrap(line, WRAP, break_on_hyphens=False)[:2]:
                    page.append((part, 10.0, False))
                page.append(("", 10.0, False))
    return pages, placed


def write_text_pdf(out: Out, spec: FileSpec, rng: random.Random) -> tuple[int, list[Placement]]:
    doc = spec.doc
    assert doc is not None
    blocks = doc.blocks
    pages, placed = layout(blocks, spec.pages_hint, rng)
    if spec.filler:
        for line in filler(rng, spec.filler):
            wrapped = [(w, 10.0, False) for w in textwrap.wrap(line, WRAP, break_on_hyphens=False)]
            if len(pages[-1]) + len(wrapped) + 1 > LINES_PER_PAGE:
                pages.append([])
            pages[-1].extend(wrapped + [("", 10.0, False)])
    pdf = PdfOut(out)
    _fonts(pdf)
    kids = [8 + 2 * i + 1 for i in range(len(pages))]
    _tree(pdf, kids, doc.title, doc.author, spec.file_date)
    for index, lines in enumerate(pages):
        content = 8 + 2 * index
        pdf.stream(content, "", _page_stream(lines))
        pdf.obj(content + 1, _page_obj(content, text=True))
    pdf.finish(1, 7)
    placements: list[Placement] = []
    for page_no, block in placed:
        placements += place(block, {"page": page_no})
    return len(pages), placements


def _fonts(pdf: PdfOut) -> None:
    pdf.obj(3, _ENCODING)
    pdf.stream(4, "", _to_unicode())
    for number, name in ((5, "Helvetica"), (6, "Helvetica-Bold")):
        pdf.obj(
            number,
            f"<< /Type /Font /Subtype /Type1 /BaseFont /{name} /Encoding 3 0 R "
            f"/ToUnicode 4 0 R >>".encode(),
        )


def _tree(pdf: PdfOut, kids: list[int], title: str, author: str, when: datetime) -> None:
    refs = " ".join(f"{kid} 0 R" for kid in kids)
    pdf.obj(1, b"<< /Type /Catalog /Pages 2 0 R >>")
    pdf.obj(2, f"<< /Type /Pages /Count {len(kids)} /Kids [{refs}] >>".encode())
    pdf.obj(
        7,
        f"<< /Title {_hex_text(title)} /Author {_hex_text(author)} "
        f"/CreationDate ({pdf_date(when)}) >>".encode(),
    )


def _page_obj(content: int, text: bool, image: int | None = None) -> bytes:
    resources = "/Font << /F1 5 0 R /F2 6 0 R >>"
    if image is not None:
        resources += f" /XObject << /Im1 {image} 0 R >>"
    return (
        f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << {resources} >> "
        f"/Contents {content} 0 R >>"
    ).encode()


# --- scanned pages --------------------------------------------------------------------------

_PAPER = bytes(236 + (i >> 4) for i in range(256))
_INK = bytes(30 + (i >> 3) for i in range(256))


def scan_chunks(rng: random.Random, width: int, height: int) -> Iterator[bytes]:
    """One page of grey paper with dark bars like lines of text, row by row, 64 rows a piece."""
    noise = rng.randbytes(width * 32)
    pitch = max(8, height // 58)
    bar = max(3, pitch // 2)
    top, left = height // 12, width // 9
    segments: dict[int, list[tuple[int, int]]] = {}
    for start in range(top, height - top, pitch):
        spans: list[tuple[int, int]] = []
        x = left
        while x < width - left:
            run = rng.randint(width // 40, width // 9)
            end = min(x + run, width - left)
            spans.append((x, end))
            x = end + rng.randint(width // 120 + 1, width // 50 + 2)
        for band_row in range(start, start + bar):
            segments[band_row] = spans
    batch: list[bytes] = []
    for y in range(height):
        base = noise[(y % 32) * width : (y % 32 + 1) * width]
        paper_row = base.translate(_PAPER)
        marks = segments.get(y)
        if marks:
            ink = base.translate(_INK)
            mutable = bytearray(paper_row)
            for x0, x1 in marks:
                mutable[x0:x1] = ink[x0:x1]
            paper_row = bytes(mutable)
        batch.append(paper_row)
        if len(batch) == 64:
            yield b"".join(batch)
            batch = []
    if batch:
        yield b"".join(batch)


def write_scan_pdf(out: Out, spec: FileSpec, rng: random.Random) -> int:
    """A scanned PDF: grey 8-bit image pages with no text layer, or a mixed PDF."""
    scan = spec.scan
    assert scan is not None and spec.doc is not None
    width, height = scan_size(scan.dpi)
    pdf = PdfOut(out)
    _fonts(pdf)
    number = 8
    kids: list[int] = []
    layout_of: list[tuple[int, int | None, int]] = []  # content, image, page
    for page_no in range(1, scan.pages + 1):
        if page_no in scan.text_pages:
            layout_of.append((number, None, number + 1))
            kids.append(number + 1)
            number += 2
        else:
            layout_of.append((number + 1, number, number + 2))
            kids.append(number + 2)
            number += 3
    _tree(pdf, kids, spec.doc.title, spec.doc.author, spec.file_date)
    for content, image, page in layout_of:
        if image is None:
            lines = [(spec.doc.title, 14.0, True), ("", 10.0, False)]
            for sentence in filler(rng, 6):
                lines += [(w, 10.0, False) for w in textwrap.wrap(sentence, WRAP)]
            pdf.stream(content, "", _page_stream(lines))
            pdf.obj(page, _page_obj(content, text=True))
        else:
            pdf.big_stream(
                image,
                f"/Type /XObject /Subtype /Image /Width {width} /Height {height} "
                "/ColorSpace /DeviceGray /BitsPerComponent 8",
                width * height,
                scan_chunks(rng, width, height),
            )
            pdf.stream(content, "", b"q 595 0 0 842 0 0 cm /Im1 Do Q")
            pdf.obj(page, _page_obj(content, text=False, image=image))
    pdf.finish(1, 7)
    return scan.pages


def scan_spec(pages: int, dpi: int, text_pages: tuple[int, ...] = ()) -> ScanSpec:
    return ScanSpec(pages=pages, dpi=dpi, text_pages=text_pages)
