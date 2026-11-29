"""Writes small PDF files by hand, for tests. Invented content only.

No PDF library is used to write, so the reader is tested against bytes it did not produce.
Text is drawn in Helvetica with the Turkish code page, so ı İ ş Ş ğ Ğ survive.
"""

from collections.abc import Callable, Collection, Sequence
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


# --- A page drawn the way Chrome writes it -------------------------------------------------
#
# Chrome (Skia) draws each font as "Type 3": every letter is a small drawing and the file keeps
# only a table from code to letter. A letter the main font lacks comes from a second font, and
# every run in one font is its own text object: Tf, Tm, then one Td and one Tj for each glyph.
# A glyph the font has a drawing for but no letter (a contextual dash between digits) is
# written in the table as a private-use sign, here U+E089 for a flat bar and U+E081 for a dot.

_MAIN_CHARS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 .,;:'-()\ue089\ue081"
_FALLBACK_CHARS = "çÇğĞıİöÖşŞüÜQ "  # Q and a space too, so a piece can be drawn from it
_FONTS = {"m": _MAIN_CHARS, "t": _FALLBACK_CHARS}
_ADVANCE = {" ": 300, "\ue089": 500, "\ue081": 300}
_JUMPS = {"\t": 6.0, "\x0b": 1.5, "\x0e": 0.3, "\x0c": -0.3}  # in letter heights
_PAGE_FLIP = "1 0 0 -1 0 842 cm"


def _chrome_glyph(char: str, advance: dict[str, int]) -> bytes:
    width = advance.get(char, 600)
    head = f"{width} 0 0 -700 {width} 0 d1\n"
    if char == "\ue089":  # a flat bar, five times wider than high
        path = "500 -400 m\n0 -400 l\n0 -300 l\n500 -300 l\n500 -400 l\nh\nf\n"
    elif char == "\ue081":  # a small square
        path = "100 -100 m\n0 -100 l\n0 0 l\n100 0 l\n100 -100 l\nh\nf\n"
    else:
        path = f"0 -700 {width * 0.8:g} 700 re\nf\n"
    return (head + path).encode("ascii")


def _chrome_font(add: Callable[[bytes], int], chars: str, advance: dict[str, int]) -> int:
    def stream(data: bytes) -> bytes:
        return f"<< /Length {len(data)} >>\nstream\n".encode() + data + b"\nendstream"

    procs = {
        f"g{code}": add(stream(_chrome_glyph(char, advance))) for code, char in enumerate(chars, 1)
    }
    rows = "\n".join(f"<{code:02X}> <{ord(char):04X}>" for code, char in enumerate(chars, 1))
    to_unicode = add(
        stream(
            (
                "/CIDInit /ProcSet findresource begin 12 dict begin begincmap\n"
                "/CMapName /OrnekChrome def /CMapType 2 def\n"
                "1 begincodespacerange <00> <FF> endcodespacerange\n"
                f"{len(chars)} beginbfchar\n{rows}\nendbfchar\n"
                "endcmap CMapName currentdict /CMap defineresource pop end end"
            ).encode("ascii")
        )
    )
    names = " ".join(f"/g{code}" for code in range(1, len(chars) + 1))
    widths = " ".join(str(advance.get(char, 600)) for char in chars)
    refs = " ".join(f"/{name} {number} 0 R" for name, number in procs.items())
    return add(
        (
            "<< /Type /Font /Subtype /Type3 /FontBBox [0 -700 1000 0] "
            "/FontMatrix [0.001 0 0 -0.001 0 0] "
            f"/CharProcs << {refs} >> "
            f"/Encoding << /Type /Encoding /Differences [1 {names}] >> "
            f"/FirstChar 1 /LastChar {len(chars)} /Widths [{widths}] "
            f"/ToUnicode {to_unicode} 0 R /Resources << >> >>"
        ).encode("ascii")
    )


def chrome_runs(text: str) -> list[tuple[str, str]]:
    """Cuts a line into runs the way Chrome does: Turkish letters from the second font."""
    runs: list[tuple[str, str]] = []
    for char in text:
        if char == "\x10":  # a space that is a text object of its own
            runs += [("m", " "), ("b", "")]
            continue
        if char in _JUMPS:  # a jump to the right with nothing drawn, like the start of a column
            runs.append(("j", char))
            continue
        if char == "\x0f":  # a space drawn from the second font
            char = " "
            key = "t"
        else:
            key = "t" if char in _FALLBACK_CHARS and char != " " else "m"
        if runs and runs[-1][0] == key:
            runs[-1] = (key, runs[-1][1] + char)
        else:
            runs.append((key, char))
    return runs


def build_chrome_pdf(
    lines: Sequence[str],
    *,
    size: float = 22,
    one_object: bool = False,
    letter_spacing: float = 0.0,
    spaced_lines: Collection[int] | None = None,
    mono: bool = False,
    tc: float = 0.0,
) -> bytes:
    """One page, one line of text for each string, drawn the way Chrome writes it.

    By default every run in one font is its own text object (BT ... ET). With `one_object`
    the whole line is one text object and the font is switched inside it (Tf), which is how
    Chrome writes other files: there the spaces between words are glyphs of the file.
    `letter_spacing` is added after every glyph, in letter heights, on every line or only on
    the lines whose numbers (from 0) are in `spaced_lines`. With `mono` every glyph,
    the space too, is 0.6 letter heights wide, like the label font of the real files.
    `tc` sets the PDF's own character spacing (Tc) for the whole page.
    """
    advance = {"\ue089": 500, "\ue081": 300} if mono else _ADVANCE
    objects: list[bytes] = []

    def add(body: bytes) -> int:
        objects.append(body)
        return len(objects)

    catalog = add(b"")
    tree = add(b"")
    fonts = {key: _chrome_font(add, chars, advance) for key, chars in _FONTS.items()}
    out: list[str] = [_PAGE_FLIP] + ([f"{tc:g} Tc"] if tc else [])
    for number, line in enumerate(lines):
        spacing = letter_spacing if spaced_lines is None or number in spaced_lines else 0.0
        y = 60 + number * size * 1.6
        x = 64.0
        at = 64.0
        if one_object:
            out.append(f"BT 1 0 0 -1 64 {y:g} Tm")
        for key, run in chrome_runs(line):
            if key == "b":
                continue
            if key == "j":
                x += _JUMPS[run] * size
                continue
            if one_object:
                out.append(f"/F{key} {size:g} Tf")
            else:
                out.append(f"BT /F{key} {size:g} Tf 1 0 0 -1 64 {y:g} Tm")
                at = 64.0
            for char in run:
                out.append(f"{x - at:.6f} 0 Td <{_FONTS[key].index(char) + 1:02X}> Tj")
                at = x
                x += (advance.get(char, 600) / 1000 + spacing) * size
            if not one_object:
                out.append("ET")
        if one_object:
            out.append("ET")
    data = "\n".join(out).encode("ascii")
    content = add(f"<< /Length {len(data)} >>\nstream\n".encode() + data + b"\nendstream")
    page = add(
        (
            f"<< /Type /Page /Parent {tree} 0 R /MediaBox [0 0 595 842] /Contents {content} 0 R "
            f"/Resources << /Font << /Fm {fonts['m']} 0 R /Ft {fonts['t']} 0 R >> >> >>"
        ).encode()
    )
    objects[tree - 1] = f"<< /Type /Pages /Count 1 /Kids [{page} 0 R] >>".encode()
    objects[catalog - 1] = f"<< /Type /Catalog /Pages {tree} 0 R >>".encode()
    file = bytearray(b"%PDF-1.4\n")
    offsets: list[int] = []
    for number, body in enumerate(objects, start=1):
        offsets.append(len(file))
        file += f"{number} 0 obj\n".encode() + body + b"\nendobj\n"
    xref = len(file)
    file += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
    file += b"".join(f"{offset:010d} 00000 n \n".encode() for offset in offsets)
    file += (
        f"trailer\n<< /Size {len(objects) + 1} /Root {catalog} 0 R >>\nstartxref\n{xref}\n%%EOF\n"
    ).encode()
    return bytes(file)
