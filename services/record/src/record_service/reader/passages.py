"""From the blocks a format reader found to the text, the pages and the passages.

A format reader gives pages made of blocks: headings, plain text, tables. This module writes
them into one text and cuts passages out of it. The rules:

- a passage never crosses a page, and never crosses a heading
- text is packed sentence by sentence up to the target size, so it closes at a sentence end
- a table that fits is one passage. One that does not is cut between rows, and the header row
  is repeated in the context line of every piece (the body must stay an exact slice of the text)
- every letter of the text belongs to exactly one passage
"""

import dataclasses
import unicodedata
from bisect import bisect_right
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date
from typing import Literal

from .result import Clock, Limits, Page, Passage, Skip, check_blocks
from .sentences import add_span, cut_long, sentence_spans
from .tidy import one_line, tidy

BLOCK_GAP = "\n\n"
PAGE_GAP = "\n\n"
_HEADING_MAX = 200
_PART_MAX = 80
_HEADER_MAX = 160


@dataclass(frozen=True, slots=True)
class Block:
    kind: Literal["heading", "text", "table"]
    text: str
    """As it goes into the text. For a table: one row per line."""
    level: int = 0
    """For a heading: 1 is the highest."""
    title: str = ""
    """For a heading: its words without marks. Empty means the same as `text`."""
    header: str = ""
    """For a table: its header row, or empty when it has none."""


@dataclass(frozen=True, slots=True)
class PageDraft:
    number: int
    blocks: tuple[Block, ...]
    label: str = ""
    """The name of this unit when it has one, such as a sheet name."""
    own_headings: bool = False
    """True for a slide or a sheet: headings from the page before do not reach into it."""


@dataclass(frozen=True, slots=True)
class Draft:
    """What a format reader hands over: the pages, and the facts the file states itself."""

    pages: tuple[PageDraft, ...]
    title: str | None = None
    author: str | None = None
    doc_date: date | None = None
    encoding: str | None = None
    slow_pages: tuple[int, ...] = ()
    cut: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class _Unit:
    """A stretch of the text that is never cut."""

    kind: Literal["heading", "sentence", "solid"]
    start: int
    end: int
    context: str
    opens_block: bool = False


def _short(part: str, limit: int) -> str:
    part = one_line(part)
    return part if len(part) <= limit else part[: limit - 1].rstrip() + "…"


def _context(root: str, label: str, heads: Sequence[tuple[int, str]], header: str = "") -> str:
    """The context line. Every piece of it is tidy: no control signs, no line breaks."""
    parts: list[str] = []
    for part in (root, label, *(title for _, title in heads)):
        part = _short(part, _PART_MAX)
        if part and part not in parts:
            parts.append(part)
    if header:
        parts.append(_short(header, _HEADER_MAX))
    return " > ".join(parts)


def _table_pieces(body: str, limits: Limits) -> list[tuple[int, int]]:
    """A table that fits stays whole. Otherwise rows are packed up to the target size."""
    if len(body) <= limits.cap_chars:
        return [(0, len(body))]
    pieces: list[tuple[int, int]] = []
    start = end = position = 0
    for row in body.split("\n"):
        row_end = position + len(row)
        if row_end - start > limits.target_chars and end > start:
            add_span(pieces, body, start, end)
            start = position
        if row_end - start > limits.target_chars:  # one row alone is too long
            pieces.extend(cut_long(body, start, row_end, limits.target_chars))
            start = row_end + 1
        end = row_end
        position = row_end + 1
    if end > start:
        add_span(pieces, body, start, end)
    return pieces


def _pack(units: Sequence[_Unit], page: int, text: str, limits: Limits) -> list[Passage]:
    spans: list[tuple[int, int, str, bool]] = []  # start, end, context, may join the one before
    head: tuple[int, int, str] | None = None  # headings that wait for the text below them
    open_: tuple[int, int, str] | None = None  # the passage that is still growing
    overflowed = False

    def close() -> None:
        nonlocal open_, overflowed
        if open_ is not None:
            spans.append((*open_, overflowed))
        open_, overflowed = None, False

    def start_at(unit: _Unit) -> int:
        nonlocal head
        start = unit.start
        if head is not None:
            if unit.end - head[0] <= limits.cap_chars:
                start = head[0]
            else:
                spans.append((*head, False))
            head = None
        return start

    for unit in units:
        if unit.kind == "heading":
            close()
            if head is not None and unit.end - head[0] > limits.cap_chars:
                # Headings in a row, like a table of contents, wait as one span. Not past the cap.
                spans.append((*head, False))
                head = None
            head = (head[0] if head else unit.start, unit.end, unit.context)
        elif unit.kind == "solid":
            close()
            spans.append((start_at(unit), unit.end, unit.context, False))
        elif open_ is None:
            open_ = (start_at(unit), unit.end, unit.context)
        elif (
            unit.context == open_[2]
            and unit.end - open_[0] <= limits.target_chars
            and not (unit.opens_block and open_[1] - open_[0] >= limits.min_chars)
        ):
            open_ = (open_[0], unit.end, open_[2])
        else:
            same_section = unit.context == open_[2]
            close()
            open_, overflowed = (unit.start, unit.end, unit.context), same_section
    close()
    if head is not None:
        spans.append((*head, False))

    passages: list[Passage] = []
    for start, end, context, joins in spans:
        last = passages[-1] if passages else None
        if last and joins and end - start < limits.small_chars:
            if end - last.start_char <= limits.cap_chars:
                start = last.start_char
                passages.pop()
        passages.append(Passage(page, start, end, text[start:end], context))
    return passages


def stand(
    passage: Passage,
    pages: Sequence[Page],
    starts: Sequence[int] | None = None,
    by_number: Mapping[int, Page] | None = None,
) -> Passage:
    """Where the passage stands in the pages: the page it starts on (kept as it is), the last
    page when it runs onto a later one (`page_last`), and where it starts in its page's text
    (`page_char`). `pages` are in text order, each `text[start_char:end_char]`. `starts` and
    `by_number` are the page starts and the pages by number, which a caller that stands many
    passages builds once (else they are built here, for each call)."""
    if passage.page is None:
        return passage
    if by_number is None:
        by_number = {}
        for each in pages:
            by_number.setdefault(each.number, each)
    page = by_number.get(passage.page)
    if page is None:
        return passage
    if starts is None:
        starts = [p.start_char for p in pages]
    # The last character's page. Of pages that start at one place (an empty page has no
    # width), the last one holds it.
    at = bisect_right(starts, passage.end_char - 1) - 1
    last = pages[at].number if at >= 0 else passage.page
    return Passage(
        passage.page,
        passage.start_char,
        passage.end_char,
        passage.body,
        passage.context,
        last if last > passage.page else None,
        passage.start_char - page.start_char,
    )


def assemble(
    drafts: Sequence[PageDraft], root: str, limits: Limits, clock: Clock, *, paged: bool = True
) -> tuple[str, tuple[Page, ...], tuple[Passage, ...]]:
    """Write the blocks into one text and cut it into passages. `root` opens every context.

    `paged` is False for a file with no pages (text, a web page, a Word file): its passages
    name no page. Otherwise each names the page it starts on, the last page when it runs
    onto a later one, and its place in its page's text."""
    parts: list[str] = []
    position = 0
    spans: list[tuple[int, int, int]] = []  # page number, start, end
    plan: list[tuple[int, list[_Unit]]] = []
    heads: list[tuple[int, str]] = []
    check_blocks(sum(len(draft.blocks) for draft in drafts), limits)

    for index, draft in enumerate(drafts):
        if index:
            parts.append(PAGE_GAP)
            position += len(PAGE_GAP)
        page_start = position
        if draft.own_headings:
            heads.clear()
        units: list[_Unit] = []
        for block in draft.blocks:
            clock.check()
            body = unicodedata.normalize("NFC", tidy(block.text)).strip()
            if not body:
                continue
            if position > page_start:
                parts.append(BLOCK_GAP)
                position += len(BLOCK_GAP)
            if position + len(body) > limits.max_chars:
                raise Skip(f"too large: more than {limits.max_chars:,} characters of text")
            kind = block.kind
            if kind == "heading" and len(body) > min(_HEADING_MAX, limits.cap_chars):
                # Too long to be a heading, or to fit one passage: it is cut like text.
                kind = "text"
            if kind == "heading":
                level = max(block.level, 1)
                while heads and heads[-1][0] >= level:
                    heads.pop()
                heads.append((level, one_line(block.title) or body))
                units.append(
                    _Unit(
                        "heading",
                        position,
                        position + len(body),
                        _context(root, draft.label, heads),
                    )
                )
            elif kind == "table":
                context = _context(root, draft.label, heads, block.header)
                for start, end in _table_pieces(body, limits):
                    units.append(_Unit("solid", position + start, position + end, context))
            else:
                context = _context(root, draft.label, heads)
                opens = True
                for start, end in sentence_spans(body):
                    for piece in cut_long(body, start, end, limits.target_chars):
                        units.append(
                            _Unit(
                                "sentence", position + piece[0], position + piece[1], context, opens
                            )
                        )
                        opens = False
            parts.append(body)
            position += len(body)
        spans.append((draft.number, page_start, position))
        plan.append((draft.number, units))

    text = "".join(parts)
    # A slice of the whole text is the text itself, so a one-page file is not held twice.
    pages = [Page(number, text[start:end], start, end) for number, start, end in spans]
    passages: list[Passage] = []
    for number, units in plan:
        clock.check()
        passages.extend(_pack(units, number, text, limits))
    if not paged:
        return text, tuple(pages), tuple(dataclasses.replace(p, page=None) for p in passages)
    starts = [p.start_char for p in pages]
    by_number: dict[int, Page] = {}
    for each in pages:
        by_number.setdefault(each.number, each)
    return text, tuple(pages), tuple(stand(p, pages, starts, by_number) for p in passages)
