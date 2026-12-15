"""Word (.docx) through mammoth (BSD-2), after the gate in ooxml.py.

mammoth turns the document into simple HTML: headings by their Word style, lists, tables,
footnotes and endnotes, text in tracked insertions and in content controls. Our own HTML
reader makes blocks from that. Page headers, page footers and comments are left out.
Hidden text (w:vanish, set on the text itself, through its style or through the document's
defaults) is left out too, as in the HTML reader: hidden text is a way to slip words past
the person who reads the file. So is the text of a simple field (w:fldSimple, for example a
date Word fills in): mammoth skips that element. Fields written the long way, as Word mostly
does, are read.

A Word file has no fixed pages (they depend on the printer and the fonts), so the whole
document is page 1. A person finds a passage by its headings and by searching.

What mammoth is not allowed to do here:
- open pictures: no picture is read, embedded or linked, so no linked address is opened
- follow a style map hidden inside the file: the file does not steer the reader
"""

import base64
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


_PICTURE_BYTES = 60_000


def _no_picture(image: Any) -> dict[str, str]:
    return {}


# --- hidden text --------------------------------------------------------------------------
# mammoth reads every part through office_xml.read and does not know w:vanish. We wrap that
# one function: each part comes back without its hidden runs. The style part comes first
# (mammoth reads it before any text), so the styles that hide text are known in time.
#
# Whether a run is hidden is the first of these that says so, nearest first:
# the run's own properties, its character style, its paragraph's style (or the default
# paragraph style when the paragraph names none), the style of the table around it (w:tblStyle,
# the nearest table when tables are nested), and the document's defaults
# (w:docDefaults/w:rPrDefault). A style that says nothing is like the one it is based on.
_STYLE_CHAIN = 50


class _Styles:
    """What the style part says about hidden text."""

    def __init__(self) -> None:
        self.hides: dict[str, bool | None] = {}
        """By style id: True hides, False shows, None says nothing, through its whole chain."""
        self.default_paragraph: str | None = None
        self.document: bool = False
        """What the document's defaults say: hidden or not."""

    def says(self, style: str | None) -> bool | None:
        return None if style is None else self.hides.get(style)

    def paragraph(self, style: str | None, table: str | None = None) -> bool:
        """Is text in a paragraph of this style hidden, when its run and its character style
        say nothing? A style id that is not there is the default paragraph style, as in Word.
        When the paragraph style says nothing, the style of the table around it is next."""
        if style not in self.hides:
            style = self.default_paragraph
        found = self.says(style)
        if found is None:
            found = self.says(table)
        return self.document if found is None else found


_styles: ContextVar[_Styles | None] = ContextVar("hidden_word_styles", default=None)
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


def _learn_styles(root: Any, styles: _Styles) -> None:
    defaults = _child(_child(root, "w:docDefaults"), "w:rPrDefault")
    styles.document = bool(_vanishes(_child(defaults, "w:rPr")))
    own: dict[str, bool | None] = {}
    based: dict[str, str] = {}
    for style in root.find_children("w:style"):
        name = style.attributes.get("w:styleId", "")
        own[name] = _vanishes(_child(style, "w:rPr"))
        if own[name] is None:
            # Conditional looks of a table style (first row and so on): Word hides the text
            # where they apply. We do not know where, so one that hides counts for all.
            for part in style.find_children("w:tblStylePr"):
                if _vanishes(_child(part, "w:rPr")):
                    own[name] = True
        based[name] = _value(style, "w:basedOn") or ""
        is_default = style.attributes.get("w:default") in ("1", "true", "on")
        if is_default and style.attributes.get("w:type") == "paragraph":
            styles.default_paragraph = name
    for name in own:
        found: bool | None = None
        at: str | None = name
        for _ in range(_STYLE_CHAIN):  # a style is like the one it is based on, unless it says
            if at is None or at not in own:
                break
            if own[at] is not None:
                found = own[at]
                break
            at = based.get(at) or None
        styles.hides[name] = found


def _without_hidden_runs(root: Any, styles: _Styles) -> None:
    todo: list[tuple[Any, bool, str | None]] = [(root, styles.paragraph(None), None)]
    while todo:
        node, paragraph_hides, table = todo.pop()
        if node.name == "w:tbl":
            table = _value(_child(node, "w:tblPr"), "w:tblStyle") or table
        if node.name == "w:tr":  # a row may name its own table style
            table = _value(_child(node, "w:tblPrEx"), "w:tblStyle") or table
        if node.name == "w:p":
            paragraph_hides = styles.paragraph(_value(_child(node, "w:pPr"), "w:pStyle"), table)
        kept = []
        for child in node.children:
            if getattr(child, "name", None) is None:
                kept.append(child)  # text
                continue
            if child.name == "w:r":
                properties = _child(child, "w:rPr")
                hidden = _vanishes(properties)
                if hidden is None:
                    hidden = styles.says(_value(properties, "w:rStyle"))
                if hidden is None:
                    hidden = paragraph_hides
                if hidden:
                    continue
            kept.append(child)
            todo.append((child, paragraph_hides, table))
        node.children = kept


def _read_part_without_hidden_text(fileobj: Any) -> Any:
    root = _read_part(fileobj)
    styles = _styles.get()
    if styles is None or getattr(root, "name", None) is None:
        return root  # mammoth used outside this reader, or a part with no element
    if root.name == "w:styles":
        _learn_styles(root, styles)
    else:
        _without_hidden_runs(root, styles)
    return root


office_xml.read = _read_part_without_hidden_text


def _small_picture(image: Any) -> dict[str, str]:
    """For the view only: a picture of a PNG, JPEG or GIF kept as a data URL when it is small.
    Anything else gives no source, and the cleaner drops the element."""
    kind = str(getattr(image, "content_type", ""))
    if kind not in ("image/png", "image/jpeg", "image/gif"):
        return {}
    with image.open() as stream:
        data = stream.read(_PICTURE_BYTES + 1)
    if len(data) > _PICTURE_BYTES:
        return {}
    return {"src": f"data:{kind};base64,{base64.b64encode(data).decode('ascii')}"}


def _to_html(path: Path, pictures: bool = False) -> str:
    token = _styles.set(_Styles())
    try:
        with path.open("rb") as file:
            result = mammoth.convert_to_html(
                file,
                convert_image=mammoth.images.img_element(
                    _small_picture if pictures else _no_picture
                ),
                include_embedded_style_map=False,
                external_file_access=False,
            )
    finally:
        _styles.reset(token)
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


def view_markup(path: Path) -> str:
    """The Word file as mammoth's HTML, small pictures kept as data URLs. The caller cleans it
    (view.clean_html). Raises when the file cannot be turned into HTML."""
    return _BACK_LINK.sub("", _to_html(path, pictures=True))
