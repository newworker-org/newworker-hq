"""Word (.docx) through mammoth (BSD-2), after the gate in ooxml.py.

mammoth turns the document into simple HTML: headings by their Word style, lists, tables,
footnotes and endnotes, text in tracked insertions and in content controls. Our own HTML
reader makes blocks from that. Page headers, page footers and comments are left out.
So is the text of a simple field (w:fldSimple, for example a date Word fills in): mammoth
skips that element. Fields written the long way, as Word mostly does, are read.

A Word file has no fixed pages (they depend on the printer and the fonts), so the whole
document is page 1. A person finds a passage by its headings and by searching.

What mammoth is not allowed to do here:
- open pictures: no picture is read, embedded or linked, so no linked address is opened
- follow a style map hidden inside the file: the file does not steer the reader
"""

import re
from pathlib import Path
from typing import Any

import mammoth

from ..passages import Draft, PageDraft
from ..result import Clock, Limits, Skip
from .html import html_blocks
from .ooxml import Package

# mammoth ends every note with a small arrow that links back up. It is not in the document.
_BACK_LINK = re.compile(r'<a href="#(?:foot|end)note-ref-[^"]*">↑</a>')


def _no_picture(image: Any) -> dict[str, str]:
    return {}


def _to_html(path: Path) -> str:
    with path.open("rb") as file:
        result = mammoth.convert_to_html(
            file,
            convert_image=mammoth.images.img_element(_no_picture),
            include_embedded_style_map=False,
            external_file_access=False,
        )
    return str(result.value)


def read_word(path: Path, package: Package, limits: Limits, clock: Clock) -> Draft:
    for name in package.names:
        if name.startswith("word/") and name.endswith(".xml"):
            package.check_size(name, limits.max_part_bytes)
    # mammoth holds the whole file as a tree. What that costs follows the count of tags.
    package.check_tags(package.tags(), "this Word file")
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
