"""PowerPoint (.pptx), read by us from its XML after the gate in ooxml.py. Standard library only.

Why not python-pptx: it cannot be installed without Pillow (an image library under the
MIT-CMU licence, which the dependency rule does not list) and XlsxWriter, and all we need is
the text. The format is frozen and the part we read is small: slide order, the text of each
shape, tables, and the speaker notes.

One slide is one page, so `page` is the slide number a person sees. The slide title opens
the context line. Speaker notes follow the slide under a line that says "Notes", so a
passage from the notes is marked as such in its text and in its context.

Left out: the date, footer and slide-number boxes, text inside charts and SmartArt. Of a
shape written twice (mc:AlternateContent), only the plain version is read, so text is not
read twice.
"""

import posixpath
from collections.abc import Iterator
from xml.etree.ElementTree import Element

from ..passages import Block, Draft, PageDraft
from ..result import Clock, Limits, Skip
from .ooxml import Package

_A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
_P = "{http://schemas.openxmlformats.org/presentationml/2006/main}"
_R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
_RELS = "{http://schemas.openxmlformats.org/package/2006/relationships}Relationship"
_DECK = "ppt/presentation.xml"
_TITLES = ("title", "ctrTitle")
_FURNITURE = ("dt", "ftr", "sldNum", "hdr", "sldImg")
_MC = "{http://schemas.openxmlformats.org/markup-compatibility/2006}"
NOTES_MARK = "Notes"


def _walk(root: Element, tag: str | None = None) -> Iterator[Element]:
    """Like `root.iter(tag)`, but only one branch of each mc:AlternateContent.

    PowerPoint writes newer things twice: as an mc:Choice for programs that know them, and as
    an mc:Fallback in plain terms. Both often hold the same text. This reader knows none of
    the newer things, so it reads the Fallback, and a Choice only when there is no Fallback.
    The walk keeps its own list instead of calling itself, so deep nesting costs no stack.
    """
    todo = [root]
    while todo:
        node = todo.pop()
        if node.tag == f"{_MC}AlternateContent":
            branch = node.find(f"{_MC}Fallback")
            if branch is None:
                branch = node.find(f"{_MC}Choice")
            todo.extend(reversed(list(branch)) if branch is not None else ())
            continue
        if tag is None or node.tag == tag:
            yield node
        todo.extend(reversed(list(node)))


def _targets(package: Package, part: str, limits: Limits) -> dict[str, tuple[str, str]]:
    """The parts one part points at: id to (kind, name inside the file). Outside links are left."""
    folder, name = posixpath.split(part)
    rels = f"{folder}/_rels/{name}.rels"
    found: dict[str, tuple[str, str]] = {}
    if rels not in package.names:
        return found
    for link in package.xml(rels, limits.max_part_bytes).iter(_RELS):
        if link.get("TargetMode") == "External":
            continue  # an address outside the file: never opened
        target = link.get("Target", "")
        inside = target.lstrip("/") if target.startswith("/") else posixpath.join(folder, target)
        found[link.get("Id", "")] = (
            link.get("Type", "").rsplit("/", 1)[-1],
            posixpath.normpath(inside),
        )
    return found


def _paragraphs(body: Element) -> list[str]:
    lines: list[str] = []
    for paragraph in _walk(body, f"{_A}p"):
        parts: list[str] = []
        for piece in _walk(paragraph):
            if piece.tag == f"{_A}t":
                parts.append(piece.text or "")
            elif piece.tag == f"{_A}br":
                parts.append("\n")
        line = "\n".join(" ".join(row.split()) for row in "".join(parts).split("\n")).strip()
        if line:
            lines.append(line)
    return lines


def _kind(shape: Element) -> str:
    holder = shape.find(f"{_P}nvSpPr/{_P}nvPr/{_P}ph")
    return "" if holder is None else holder.get("type", "body")


def _slide_blocks(slide: Element) -> list[Block]:
    blocks: list[Block] = []
    titled = False
    for shape in _walk(slide):
        if shape.tag == f"{_P}sp":
            kind = _kind(shape)
            body = shape.find(f"{_P}txBody")
            if body is None or kind in _FURNITURE:
                continue
            lines = _paragraphs(body)
            if kind in _TITLES and not titled and lines:
                blocks.append(Block("heading", " ".join(" ".join(lines).split()), level=1))
                titled = True
            elif lines:
                blocks.append(Block("text", "\n".join(lines)))
        elif shape.tag == f"{_A}tbl":
            rows = [
                " | ".join(
                    " ".join(" ".join(_paragraphs(cell)).split()) for cell in _walk(row, f"{_A}tc")
                )
                for row in _walk(shape, f"{_A}tr")
            ]
            rows = [row.strip() for row in rows if row.strip("| ")]
            properties = shape.find(f"{_A}tblPr")
            first_row = properties is not None and properties.get("firstRow") in ("1", "true")
            if rows:
                header = rows[0] if first_row and len(rows) > 1 else ""
                blocks.append(Block("table", "\n".join(rows), header=header))
    # A title box placed after other boxes is still the slide's title: it goes first.
    blocks.sort(key=lambda block: block.kind != "heading")
    return blocks


def _notes(notes: Element) -> list[Block]:
    lines: list[str] = []
    for shape in _walk(notes, f"{_P}sp"):
        body = shape.find(f"{_P}txBody")
        if body is not None and _kind(shape) == "body":
            lines.extend(_paragraphs(body))
    if not lines:
        return []
    return [Block("heading", NOTES_MARK, level=2), Block("text", "\n".join(lines))]


def _slide_names(package: Package, limits: Limits) -> list[str]:
    if _DECK not in package.names:
        raise Skip("damaged: this PowerPoint file has no presentation part")
    links = _targets(package, _DECK, limits)
    # Only a link of the kind "slide" leads to a slide. A picture is never opened as one
    # (the gate lets a picture through unchecked, because no reader opens it).
    order = [
        links[slide.get(f"{_R}id", "")][1]
        for slide in package.xml(_DECK, limits.max_part_bytes).iter(f"{_P}sldId")
        if links.get(slide.get(f"{_R}id", ""), ("", ""))[0] == "slide"
    ]
    return [name for name in order if name in package.names]


def view_slides(package: Package, limits: Limits, clock: Clock) -> list[tuple[int, str]]:
    """The text of each slide for the view: its boxes and tables, no notes. A slide's number."""
    out: list[tuple[int, str]] = []
    for number, name in enumerate(_slide_names(package, limits), start=1):
        clock.check()
        blocks = _slide_blocks(package.xml(name, limits.max_part_bytes))
        out.append((number, "\n".join(block.text for block in blocks)))
    return out


def read_slides(package: Package, limits: Limits, clock: Clock) -> Draft:
    order = _slide_names(package, limits)
    if not order:
        raise Skip("empty: this PowerPoint file has no slides")
    if len(order) > limits.max_pages:
        raise Skip(f"too large: {len(order):,} slides, the limit is {limits.max_pages:,}")
    pages: list[PageDraft] = []
    room = limits.max_chars
    for number, name in enumerate(order, start=1):
        clock.check()
        blocks = _slide_blocks(package.xml(name, limits.max_part_bytes))
        for kind, target in _targets(package, name, limits).values():
            if kind == "notesSlide" and target in package.names:
                blocks.extend(_notes(package.xml(target, limits.max_part_bytes)))
                break
        room -= sum(len(block.text) for block in blocks)
        if room < 0:
            raise Skip(f"too large: more than {limits.max_chars:,} characters of text")
        pages.append(PageDraft(number, tuple(blocks), own_headings=True))
    title, author, day = package.facts()
    return Draft(pages=tuple(pages), title=title, author=author, doc_date=day)
