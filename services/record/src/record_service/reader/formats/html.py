"""HTML into blocks, with the standard library's parser. No tree is built.

The parser hands over tags and text one after the other, so a page nested a hundred thousand
levels deep costs the same as a flat one. Nothing is fetched and nothing is run: a script, a
style sheet, a picture or a frame is only a tag here, and its address is never opened.

Kept: headings, paragraphs, lists, tables, the title and the author and date a page states.
Dropped: scripts, styles, navigation, footers, side notes, forms, and anything marked hidden,
because hidden text is a way to slip words past the person who looks at the page.

An HTML page has no pages, so the whole document is page 1.
"""

import re
from datetime import date
from html.parser import HTMLParser

from ..notices import left_out_note, split_notices
from ..passages import Block, Draft, PageDraft
from ..result import Clock, Limits, check_blocks
from ..tidy import one_line, tidy
from .text import decode, parse_day

_NEVER = frozenset({"script", "style", "template", "noscript", "svg", "math", "iframe", "object"})
_CLUTTER = frozenset({"nav", "footer", "aside", "form", "button", "select", "dialog", "menu"})
_CLUTTER_ROLES = frozenset({"navigation", "contentinfo", "complementary", "search", "banner"})
_HIDDEN_STYLE = re.compile(r"display\s*:\s*none|visibility\s*:\s*hidden", re.IGNORECASE)
_VOID = frozenset(
    {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "wbr"}
)
_HEADINGS = {"h1": 1, "h2": 2, "h3": 3, "h4": 4, "h5": 5, "h6": 6}
_BREAKS = frozenset(
    """address article blockquote body caption dd details div dl dt fieldset figcaption figure
    header hgroup html main ol p pre section summary table tbody td tfoot th thead tr ul""".split()
)
_CHARSET = re.compile(rb"<meta[^>]+charset\s*=\s*[\"']?\s*([A-Za-z0-9_-]+)", re.IGNORECASE)
# Never UTF-16 or UTF-32 from a charset line, as in browsers: a page that says so in plain
# bytes is not written in it. Only a byte order mark makes a page UTF-16.
_CHARSETS = re.compile(r"^(windows-125\d|cp125\d|iso-8859-\d+|latin-?[1-9]|us-ascii|ascii)$")
_FEED = 4 * 1024 * 1024
_NUMBER_LIKE = re.compile(r"^[\d\s.,%+\-/:₺$€]+$")
_NOTE = re.compile(r"^(foot|end)note-")
_MAIN = frozenset({"main", "article"})
_MAIN_MIN_CHARS = 200
"""A page's <main> or <article> is taken as its main text when it holds at least this much."""


class _Blocks(HTMLParser):
    def __init__(self, drop_clutter: bool, only_main: bool = False) -> None:
        super().__init__(convert_charrefs=True)
        self._only_main = only_main
        self._main = 0  # how many <main> or <article> are open
        self._dropped = _NEVER | _CLUTTER if drop_clutter else _NEVER
        self._drop_clutter = drop_clutter
        self.blocks: list[Block] = []
        self.title = ""
        self.author = ""
        self.day: date | None = None
        self.dropped_any = False
        self._skip_tag = ""
        self._skip_depth = 0
        self._text: list[str] = []
        self._heading = 0
        self._in_title = False
        self._pre = 0
        self._lists: list[int] = []  # for each open list: -1 for bullets, else the next number
        self._tables = 0
        self._rows: list[list[str]] = []
        self._cell: list[str] | None = None
        self._has_header = False

    # --- text ---------------------------------------------------------------------------
    def _flush(self) -> None:
        raw = "".join(self._text)
        self._text.clear()
        if self._pre:
            body = raw.strip("\n")
        else:
            lines = (" ".join(line.split()) for line in raw.split("\n"))
            body = "\n".join(line for line in lines if line)
        if not body.strip():
            return
        if self._cell is not None:
            self._cell.append(" ".join(body.split()))
        elif self._heading:
            self.blocks.append(Block("heading", " ".join(body.split()), level=self._heading))
        else:
            self.blocks.append(Block("text", body))

    def handle_data(self, data: str) -> None:
        if self._skip_tag:
            return
        if self._in_title:
            self.title += data
        elif self._only_main and not self._main:
            return
        else:
            self._text.append(data if self._pre else data.replace("\n", " "))

    # --- tags ---------------------------------------------------------------------------
    def _is_dropped(self, tag: str, attrs: dict[str, str]) -> bool:
        if tag in self._dropped:
            return True
        if "hidden" in attrs or attrs.get("aria-hidden", "").lower() == "true":
            return True
        if _HIDDEN_STYLE.search(attrs.get("style", "")):
            return True
        return self._drop_clutter and attrs.get("role", "").lower() in _CLUTTER_ROLES

    def handle_starttag(self, tag: str, attrs_list: list[tuple[str, str | None]]) -> None:
        if self._skip_tag:
            self._skip_depth += tag == self._skip_tag
            return
        attrs = {name: value or "" for name, value in attrs_list}
        if tag == "meta":
            self._meta(attrs)
            return
        if tag not in _VOID and self._is_dropped(tag, attrs):
            self._flush()
            self._skip_tag, self._skip_depth = tag, 1
            self.dropped_any = self.dropped_any or tag not in _NEVER
            return
        if tag in _MAIN:
            self._flush()
            self._main += 1
        if tag == "title" and not self._tables:
            self._in_title = True
        elif tag == "br":
            self._text.append("\n")
        elif tag in _HEADINGS and self._cell is None:
            self._flush()
            self._heading = _HEADINGS[tag]
        elif tag == "li":
            if self._cell is None:
                self._text.append("\n" + self._bullet(attrs))
        elif tag in ("ul", "ol"):
            if not self._lists:
                self._flush()
            self._lists.append(1 if tag == "ol" else -1)
        elif tag == "table":
            self._flush()
            self._tables += 1
            if self._tables == 1:
                self._rows, self._has_header = [], False
        elif tag == "tr" and self._tables == 1:
            self._close_cell()
            self._rows.append([])
        elif tag in ("td", "th") and self._tables == 1:
            self._close_cell()
            self._cell = []
            self._has_header = self._has_header or (tag == "th" and len(self._rows) <= 1)
        elif tag in _BREAKS:
            self._break()
            self._pre += tag == "pre"

    def _break(self) -> None:
        """A new paragraph. Inside a list item it is only a space, so the item stays whole."""
        if self._lists and self._cell is None:
            self._text.append(" ")
        else:
            self._flush()

    def handle_endtag(self, tag: str) -> None:
        if self._skip_tag:
            if tag == self._skip_tag:
                self._skip_depth -= 1
                if self._skip_depth == 0:
                    self._skip_tag = ""
            return
        if tag in _MAIN:
            self._flush()
            self._main = max(self._main - 1, 0)
        if tag == "title":
            self._in_title = False
        elif tag in _HEADINGS and self._cell is None:
            self._flush()
            self._heading = 0
        elif tag in ("ul", "ol"):
            if self._lists:
                self._lists.pop()
            if not self._lists:
                self._flush()
        elif tag == "table" and self._tables:
            self._tables -= 1
            if self._tables == 0:
                self._close_cell()
                self._table()
        elif tag in ("td", "th") and self._tables == 1:
            self._close_cell()
        elif tag in _BREAKS:
            self._break()
            self._pre = max(self._pre - (tag == "pre"), 0)

    def _bullet(self, attrs: dict[str, str]) -> str:
        if not self._lists or self._lists[-1] < 0:
            return "- "
        number = self._lists[-1]
        self._lists[-1] += 1
        # A numbered list of notes at the end of a Word file: [1] matches the mark in the text.
        return f"[{number}] " if _NOTE.match(attrs.get("id", "")) else f"{number}. "

    def _close_cell(self) -> None:
        if self._cell is None:
            return
        self._flush()
        if not self._rows:
            self._rows.append([])
        self._rows[-1].append(" ".join(self._cell))
        self._cell = None

    def _table(self) -> None:
        rows = [row for row in self._rows if any(row)]
        self._rows = []
        if not rows:
            return
        if max(len(row) for row in rows) < 2:  # one column: a layout trick, not a table
            self.blocks.extend(Block("text", row[0]) for row in rows)
            return
        lines = [" | ".join(row).strip() for row in rows]
        first = rows[0]
        worded = len(rows) > 1 and all(cell and not _NUMBER_LIKE.match(cell) for cell in first)
        header = lines[0] if self._has_header or worded else ""
        self.blocks.append(Block("table", "\n".join(lines), header=header))

    def _meta(self, attrs: dict[str, str]) -> None:
        name = (attrs.get("name") or attrs.get("property") or "").lower()
        content = " ".join(attrs.get("content", "").split())
        if name == "author" and not self.author:
            self.author = content
        elif name in ("date", "dc.date", "article:published_time") and self.day is None:
            self.day = parse_day(content)

    def size(self) -> int:
        """Blocks so far, and the rows of a table that is still open."""
        return len(self.blocks) + len(self._rows)

    def finish(self) -> None:
        self.close()
        self._close_cell()
        if self._tables:
            self._table()
        self._flush()


def html_blocks(
    markup: str, limits: Limits, clock: Clock, drop_clutter: bool = True, only_main: bool = False
) -> _Blocks:
    """Read markup into blocks. With nothing left after dropping clutter, read it again whole."""
    reader = _Blocks(drop_clutter, only_main)
    for start in range(0, len(markup), _FEED):
        clock.check()
        reader.feed(markup[start : start + _FEED])
        check_blocks(reader.size(), limits)
    reader.finish()
    if drop_clutter and reader.dropped_any and not reader.blocks:
        # An unclosed <nav> ate the page.
        return html_blocks(markup, limits, clock, drop_clutter=False, only_main=only_main)
    return reader


def decode_html(data: bytes) -> tuple[str, str]:
    """A byte order mark decides, then the page's own charset line, then the text rules."""
    stated = _CHARSET.search(data[:4096])
    if stated and not data.startswith((b"\xef\xbb\xbf", b"\xff\xfe", b"\xfe\xff")):
        name = stated[1].decode("ascii").lower()
        if _CHARSETS.match(name):
            try:
                return data.decode(name), name
            except (LookupError, UnicodeDecodeError):
                pass
    return decode(data)


def _chars(blocks: list[Block]) -> int:
    return sum(len(b.text) for b in blocks)


def read_html(data: bytes, limits: Limits, clock: Clock, web: bool = False) -> Draft:
    """`web`: a fetched web page. When the page marks its main part (<main> or <article>) and
    that part holds real text, only it is read: menus, banners, sidebars and footers around it
    go, whatever they are called. A page that marks nothing is read as any HTML is, with its
    navigation, footers, forms and hidden parts dropped."""
    raw, encoding = decode_html(data)
    markup = tidy(raw)
    found = html_blocks(markup, limits, clock)
    if web:
        main = html_blocks(markup, limits, clock, only_main=True)
        if _chars(main.blocks) >= _MAIN_MIN_CHARS:
            main.title, main.author, main.day = found.title, found.author, found.day
            found = main
    kept, notices = split_notices(found.blocks)
    return Draft(
        pages=(PageDraft(1, tuple(kept)),),
        title=one_line(found.title) or None,
        author=one_line(found.author) or None,
        doc_date=found.day,
        encoding=encoding,
        cut=left_out_note(notices),
    )
