"""Plain files: TXT, e-mail exports, Markdown, HTML, CSV and RTF, in the Turkish encodings."""

import csv
import io
import random
from html import escape

from ..model import Block, FileSpec, Placement
from ..text_tr import filler
from .common import block_text, place

_DAYS = ("Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz")
_ENGLISH_DAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def _encode(text: str, encoding: str) -> bytes:
    if encoding == "utf-16":
        return b"\xff\xfe" + text.replace("\n", "\r\n").encode("utf-16-le")
    if encoding == "utf-8-sig":
        return b"\xef\xbb\xbf" + text.encode("utf-8")
    if encoding == "cp1254":
        return text.replace("\n", "\r\n").encode("cp1254", errors="replace")
    return text.encode("utf-8")


class _Lines:
    """Lines of a file, remembering which block each line began."""

    def __init__(self) -> None:
        self.lines: list[str] = []
        self.placements: list[Placement] = []

    def add(self, text: str, block: Block | None = None) -> None:
        self.lines.append(text)
        if block is not None:
            self.placements += place(block, {"line": len(self.lines)})

    def text(self) -> str:
        return "\n".join(self.lines) + "\n"


def _extra(spec: FileSpec, rng: random.Random) -> list[str]:
    return filler(rng, spec.filler) if spec.filler else []


def write_txt(spec: FileSpec, rng: random.Random) -> tuple[bytes, list[Placement]]:
    assert spec.doc is not None
    out = _Lines()
    out.add(spec.doc.title)
    out.add("")
    for block in spec.doc.blocks:
        out.add(("- " if block.kind == "li" else "") + block_text(block), block)
        out.add("")
    for line in _extra(spec, rng):
        out.add(line)
        out.add("")
    return _encode(out.text(), spec.encoding), out.placements


def write_md(spec: FileSpec, rng: random.Random) -> tuple[bytes, list[Placement]]:
    assert spec.doc is not None
    out = _Lines()
    out.add("# " + spec.doc.title)
    out.add("")
    for block in spec.doc.blocks:
        mark = {"h1": "# ", "h2": "## ", "li": "- "}.get(block.kind, "")
        out.add(mark + block_text(block), block)
        out.add("")
    for line in _extra(spec, rng):
        out.add(line)
        out.add("")
    return _encode(out.text(), "utf-8"), out.placements


def write_eml(spec: FileSpec, rng: random.Random) -> tuple[bytes, list[Placement]]:
    assert spec.doc is not None
    when = spec.file_date
    stamp = (
        f"{_ENGLISH_DAYS[when.weekday()]}, {when.day:02d} {_MONTHS[when.month - 1]} {when.year} "
        f"{when:%H:%M:%S} +0300"
    )
    out = _Lines()
    for header in (
        "From: Örnek Gönderen Birimi",
        "To: Örnek Alıcı Birimi",
        f"Date: {stamp}",
        f"Subject: {spec.doc.title}",
        "Content-Type: text/plain; charset=utf-8",
        "",
    ):
        out.add(header)
    for block in spec.doc.blocks:
        out.add(("- " if block.kind == "li" else "") + block_text(block), block)
        out.add("")
    for line in _extra(spec, rng):
        out.add(line)
        out.add("")
    return _encode(out.text(), "utf-8"), out.placements


def write_html(spec: FileSpec, rng: random.Random, fragment: bool) -> tuple[bytes, list[Placement]]:
    assert spec.doc is not None
    out = _Lines()
    if not fragment:
        out.add("<!doctype html>")
        out.add('<html lang="tr">')
        out.add(f'<head><meta charset="utf-8"><title>{escape(spec.doc.title)}</title></head>')
        out.add("<body>")
    out.add(f"<h1>{escape(spec.doc.title)}</h1>")
    for block in spec.doc.blocks:
        text = escape(block_text(block))
        tag = {"h1": "<h2>{}</h2>", "h2": "<h3>{}</h3>", "li": "<ul><li>{}</li></ul>"}.get(
            block.kind, "<p>{}</p>"
        )
        out.add(tag.format(text), block)
    for line in _extra(spec, rng):
        out.add(f"<p>{escape(line)}</p>")
    if not fragment:
        out.add("</body>")
        out.add("</html>")
    return _encode(out.text(), "utf-8"), out.placements


def write_csv(spec: FileSpec) -> tuple[bytes, list[Placement]]:
    assert spec.doc is not None
    sheet = spec.doc.sheets[0]
    buffer = io.StringIO()
    writer = csv.writer(buffer, delimiter=spec.delimiter, lineterminator="\n")
    writer.writerow(sheet.header)
    placements: list[Placement] = []
    for number, block in enumerate(sheet.rows, start=2):
        writer.writerow([cell.text for cell in block.cells])
        placements += place(block, {"line": number})
    return _encode(buffer.getvalue(), spec.encoding), placements


def write_rtf(spec: FileSpec) -> bytes:
    assert spec.doc is not None

    def rtf(text: str) -> str:
        out: list[str] = []
        for char in text:
            if char in "\\{}":
                out.append("\\" + char)
            elif ord(char) < 128:
                out.append(char)
            else:
                out.append(f"\\'{char.encode('cp1254', errors='replace')[0]:02x}")
        return "".join(out)

    body = "".join(rtf(b.text) + "\\par\n" for b in spec.doc.blocks)
    head = "{\\rtf1\\ansi\\ansicpg1254\\deff0{\\fonttbl{\\f0 Arial;}}\\f0\\fs22 "
    return (head + rtf(spec.doc.title) + "\\par\n" + body + "}").encode("ascii")
