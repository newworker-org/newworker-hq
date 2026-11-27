"""Word (.docx) through mammoth (BSD-2), after the gate in ooxml.py.

mammoth turns the document into simple HTML: headings by their Word style, lists, tables,
footnotes and endnotes, text in tracked insertions and in content controls. Our own HTML
reader makes blocks from that. Page headers, page footers and comments are left out.
Hidden text (w:vanish, set on the text itself or through its style) is left out too, as in
the HTML reader: hidden text is a way to slip words past the person who reads the file.
So is the text of a simple field (w:fldSimple, for example a date Word fills in): mammoth
skips that element. Fields written the long way, as Word mostly does, are read.

A Word file has no fixed pages (they depend on the printer and the fonts), so the whole
document is page 1. A person finds a passage by its headings and by searching.

What mammoth is not allowed to do here:
- open pictures: no picture is read, embedded or linked, so no linked address is opened
- follow a style map hidden inside the file: the file does not steer the reader
"""

import re
from contextvars import ContextVar
from pathlib import Path
from typing import Any

import mammoth
from mammoth.docx import office_xml

from ..passages import Draft, PageDraft
from ..result import Clock, Limits, Skip
from .html import html_blocks
from .ooxml import Package

# mammoth ends every note with a small arrow that links back up. It is not in the document.
_BACK_LINK = re.compile(r'<a href="#(?:foot|end)note-ref-[^"]*">↑</a>')


def _no_picture(image: Any) -> dict[str, str]:
    return {}


# --- hidden text --------------------------------------------------------------------------
# mammoth reads every part through office_xml.read and does not know w:vanish. We wrap that
# one function: each part comes back without its hidden runs. The style part comes first
# (mammoth reads it before any text), so the styles that hide text are known in time.
_STYLE_CHAIN = 50
_hidden_styles: ContextVar[set[str] | None] = ContextVar("hidden_word_styles", default=None)
_read_part = office_xml.read


def _child(element: Any, name: str) -> Any:
    return element.find_child(name) if element is not None else None


def _value(element: Any, name: str) -> str | None:
    found = _child(element, name)
    return None if found is None else found.attributes.get("w:val")


def _vanishes(properties: Any) -> bool | None:
    """True when the properties hide the text, False when they show it, None when silent."""
    mark = _child(properties, "w:vanish")
    if mark is None:
        return None
    return mark.attributes.get("w:val", "true") not in ("0", "false", "off")


def _styles_that_hide(styles: Any) -> set[str]:
    own: dict[str, bool | None] = {}
    based: dict[str, str] = {}
    for style in styles.find_children("w:style"):
        name = style.attributes.get("w:styleId", "")
        own[name] = _vanishes(_child(style, "w:rPr"))
        based[name] = _value(style, "w:basedOn") or ""
    hiding: set[str] = set()
    for name in own:
        at: str | None = name
        for _ in range(_STYLE_CHAIN):  # a style is like the one it is based on, unless it says
            if at is None or at not in own:
                break
            if own[at] is not None:
                if own[at]:
                    hiding.add(name)
                break
            at = based.get(at) or None
    return hiding


def _without_hidden_runs(root: Any, hiding: set[str]) -> None:
    todo: list[tuple[Any, bool]] = [(root, False)]
    while todo:
        node, in_hidden_paragraph = todo.pop()
        if node.name == "w:p":
            in_hidden_paragraph = _value(_child(node, "w:pPr"), "w:pStyle") in hiding
        kept = []
        for child in node.children:
            if getattr(child, "name", None) is None:
                kept.append(child)  # text
                continue
            if child.name == "w:r":
                properties = _child(child, "w:rPr")
                # The run's own setting first, then its character style, then its paragraph's.
                hidden = _vanishes(properties)
                if hidden is None:
                    hidden = _value(properties, "w:rStyle") in hiding or in_hidden_paragraph
                if hidden:
                    continue
            kept.append(child)
            todo.append((child, in_hidden_paragraph))
        node.children = kept


def _read_part_without_hidden_text(fileobj: Any) -> Any:
    root = _read_part(fileobj)
    hiding = _hidden_styles.get()
    if hiding is None or getattr(root, "name", None) is None:
        return root  # mammoth used outside this reader, or a part with no element
    if root.name == "w:styles":
        hiding.update(_styles_that_hide(root))
    else:
        _without_hidden_runs(root, hiding)
    return root


office_xml.read = _read_part_without_hidden_text


def _to_html(path: Path) -> str:
    token = _hidden_styles.set(set())
    try:
        with path.open("rb") as file:
            result = mammoth.convert_to_html(
                file,
                convert_image=mammoth.images.img_element(_no_picture),
                include_embedded_style_map=False,
                external_file_access=False,
            )
    finally:
        _hidden_styles.reset(token)
    return str(result.value)


def read_word(path: Path, package: Package, limits: Limits, clock: Clock) -> Draft:
    # The gate has already held every part to the part limit, and all of mammoth's parts
    # together to the tag limit, whatever they are called.
    clock.check()
    try:
        markup = _to_html(path)
    except Skip:
        raise
    except RecursionError as error:
        raise Skip("too large: this Word file is nested too deep") from error
    except Exception as error:
        raise Skip(f"damaged: this Word file cannot be read ({type(error).__name__})") from error
    found = html_blocks(_BACK_LINK.sub("", markup), limits, clock, drop_clutter=False)
    title, author, day = package.facts()
    return Draft(
        pages=(PageDraft(1, tuple(found.blocks)),), title=title, author=author, doc_date=day
    )
