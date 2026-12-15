"""The view of a file: what the Dosyalar screen shows beside the text (contract D-F3).

A Word file gives cleaned HTML, an Excel or CSV file gives each sheet's shown values, a
PowerPoint file gives the text of each slide. The reader makes it from the same file it reads,
in the same closed-off child, and sends it back with the text. The runner keeps it in R2 and
writes its key to `record.meta.view_key`. The shapes are `fileViewReply` in packages/contracts.

A view is a bonus. Whatever goes wrong while it is made, the reading goes on without it.

HTML is made safe here, not on the screen: only the tags of ALLOWED_TAGS stay, with no
attribute but `colspan` and `rowspan` (and `src` of a small picture, written inline). Anything
else is dropped. A script, a style, a frame and their content go whole.
"""

import json
import re
from dataclasses import dataclass
from html import escape
from html.parser import HTMLParser
from typing import Literal

VIEW_ROWS_MAX = 2000
"""Rows a sheet's view keeps (`VIEW_ROWS_MAX` in packages/contracts)."""
VIEW_COLS_MAX = 100
VIEW_CELL_CHARS = 1000
"""A cell's text is cut here: a view is for looking, the text is in the passages."""
VIEW_MAX_CHARS = 8_000_000
"""A view larger than this is not kept (no view_key)."""
IMAGE_MAX_CHARS = 100_000
"""A picture stays only as a data URL of at most this many characters (about 75 KB)."""
SHEETS_MAX = 100

ALLOWED_TAGS = frozenset(
    ("p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li")
    + ("table", "tr", "td", "th", "strong", "em", "br")
)
_VOID = frozenset(("br", "img"))
_DROP_WITH_CONTENT = frozenset(
    ("script", "style", "iframe", "object", "embed", "head", "title", "template", "noscript")
    + ("svg", "math", "frameset", "applet", "textarea", "select", "button")
)
_SPAN = re.compile(r"[1-9][0-9]{0,3}")
_DATA_IMAGE = re.compile(r"data:image/(?:png|jpeg|gif);base64,[A-Za-z0-9+/]+={0,2}")


@dataclass(frozen=True, slots=True)
class View:
    ext: Literal["html", "json"]
    body: str
    """For `html`, the cleaned markup. For `json`, the reply as `fileViewReply` has it."""


class _Cleaner(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.out: list[str] = []
        self._open: list[str] = []
        self._dropping: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if self._dropping:
            if tag == self._dropping[-1]:
                self._dropping.append(tag)
            return
        if tag in _DROP_WITH_CONTENT:
            if tag not in _VOID:
                self._dropping.append(tag)
            return
        if tag == "img":
            src = dict(attrs).get("src") or ""
            if len(src) <= IMAGE_MAX_CHARS and _DATA_IMAGE.fullmatch(src):
                self.out.append(f'<img src="{src}">')
            return
        if tag not in ALLOWED_TAGS:
            return  # the tag goes, its text stays
        kept = ""
        if tag in ("td", "th"):
            for name, value in attrs:
                if name in ("colspan", "rowspan") and value and _SPAN.fullmatch(value.strip()):
                    kept += f' {name}="{value.strip()}"'
        self.out.append(f"<{tag}{kept}>")
        if tag not in _VOID:
            self._open.append(tag)

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if self._dropping:
            return
        self.handle_starttag(tag, attrs)
        if tag in _DROP_WITH_CONTENT and self._dropping and self._dropping[-1] == tag:
            self._dropping.pop()

    def handle_endtag(self, tag: str) -> None:
        if self._dropping:
            if tag == self._dropping[-1]:
                self._dropping.pop()
            return
        if tag in _VOID or tag not in ALLOWED_TAGS or tag not in self._open:
            return
        while self._open:
            closing = self._open.pop()
            self.out.append(f"</{closing}>")
            if closing == tag:
                break

    def handle_data(self, data: str) -> None:
        if not self._dropping:
            self.out.append(escape(data.replace("\x00", ""), quote=False))

    def finish(self) -> str:
        self.close()
        while self._open:
            self.out.append(f"</{self._open.pop()}>")
        return "".join(self.out)


def clean_html(markup: str) -> str:
    """The markup with only the allowed tags and attributes. Text is escaped; a comment, a
    declaration and a processing instruction are dropped (the parser calls no handler for them)."""
    cleaner = _Cleaner()
    cleaner.feed(markup)
    return cleaner.finish()


def html_view(markup: str) -> View | None:
    clean = clean_html(markup)
    return _kept(View("html", clean)) if clean.strip() else None


def cell_text(value: str) -> str:
    """One cell as the view shows it: no zero sign, cut at VIEW_CELL_CHARS."""
    return value.replace("\x00", "")[:VIEW_CELL_CHARS]


def grid_view(sheets: list[dict[str, object]]) -> View | None:
    """`sheets` are {"name", "rows", "cut"}; rows are already within the limits."""
    if not sheets:
        return None
    body = json.dumps({"kind": "grid", "sheets": sheets}, ensure_ascii=False)
    return _kept(View("json", body))


def slides_view(slides: list[tuple[int, str]]) -> View | None:
    if not any(text.strip() for _, text in slides):
        return None
    shown = [{"n": n, "text": text.replace("\x00", "")} for n, text in slides]
    body = json.dumps({"kind": "slides", "slides": shown}, ensure_ascii=False)
    return _kept(View("json", body))


def _kept(view: View) -> View | None:
    if len(view.body) > VIEW_MAX_CHARS:
        raise ValueError("the view is too large to keep")
    return view
