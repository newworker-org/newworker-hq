"""PDF with a text layer, read page by page with pypdf (BSD-3). Real page numbers.

Headings come from letter size: a short line in letters clearly larger than the body text,
or a short bold line when the body is not bold. A page that has a picture and almost no text
is a scan. It is listed for text recognition (OCR) and the other pages are still read.

A word split by a hyphen at a line end is put back together ("gecik-" + "meler" becomes
"gecikmeler"), so it can be found by searching. This happens before the text is laid down,
so the text and every offset into it stay one thing. The hyphen is kept when the same
compound is written with a hyphen elsewhere in the file ("long-term").

Not here: tables are not found as tables (a row stays on its line), and two columns may
come out mixed. Layout is left to the reader that does text recognition.
"""

import math
import re
from collections import Counter
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path
from typing import Any, BinaryIO

from pypdf import PageObject, PdfReader, apply_configuration
from pypdf.errors import DependencyError, LimitReachedError, PyPdfError
from pypdf.generic import DictionaryObject

from ..notices import left_out_note, split_notices
from ..passages import Block, Draft, PageDraft
from ..result import Clock, Limits, Skip
from ..tidy import tidy
from .pdf_glyphs import FontFacts

_SCAN_MAX_LETTERS = 25
_HEADING_RATIO = 1.12
_HEADING_MAX = 150
_BOLD = re.compile(r"bold|black|heavy|semibold|demi", re.IGNORECASE)
_PDF_DAY = re.compile(r"D:(\d{4})(\d{2})(\d{2})")
_BROKEN_WORD = re.compile(r"([^\W\d_]{2,})[-\u2010\u00ad]$")
_COMPOUND = re.compile(r"[^\W\d_]+-[^\W\d_]+")
_TURKISH = frozenset("çÇğĞıİöÖşŞüÜ")
_PRIVATE_BETWEEN_DIGITS = re.compile(r"(?<=\d)[\ue000-\uf8ff](?=\d)")
# Pieces of one line "touch" when the next starts at the exact end of the one before, to within
# this many letter heights. Letter spacing the piece shows itself is added to the upper bound.
# A word gap with no space glyph is about a third of a letter height: it is kept as a space.
_TOUCH_GAP = 0.1
_TOUCH_OVERLAP = -0.1
_SHOWING = frozenset({b"Tj", b"TJ", b"'", b'"'})
_LEAD_BYTES = 8
# Letter-spaced capitals. The file draws each letter on its own (one string, one move) at an
# even step, and pypdf writes a space for every step that is wider than a space. The step from
# one letter to the next is measured in letter heights. A run of letters is one word's worth of
# letter spacing when at least _RUN_STEPS steps in a row are equal to within _RUN_SAME and each
# is between _RUN_LEAST and _RUN_MOST. Inside a run the made-up spaces go. A step clearly
# larger than its neighbours ends the run, so the gap between two words stays a space.
_RUN_STEPS = 3
_RUN_SAME = 0.03
_RUN_LEAST = 0.3
_RUN_MOST = 1.2
# The gap left after a letter (the step less the letter's own width) must be clearly under the
# font's own space: at most this share of it. In the real labels it is 0.2 to 0.55 of a space.
# A gap of a space or more is a word gap, whatever the step, so one-letter words and one-digit
# cells at a normal word gap stay apart. A font that cannot give widths is never judged.
_RUN_GAP = 0.75
_MAX_SHOWS = 4000
# A show counts only when the text state is plain: no character spacing (Tc), word spacing (Tw)
# and a horizontal scale (Tz) of 100. None of the real files sets one. Where one is set, the
# step between strings no longer says how wide the letters are, so nothing is guessed.
_PLAIN_STATE = {b"Tc": 0.0, b"Tw": 0.0, b"Tz": 100.0}


@dataclass(frozen=True, slots=True)
class _Line:
    text: str
    size: float
    bold: bool


@dataclass(slots=True)
class _Show:
    """One string the file draws: where it starts and, for a plain Tj, the string itself."""

    x: float
    y: float
    operand: Any
    """None when the string was drawn some other way (TJ, quote) or with Tc, Tw or Tz set."""


@dataclass(slots=True)
class _Begin:
    """What the operators showed for one piece: its text object, its first bytes, its shows."""

    object: int
    lead: bytes
    shows: list[tuple[float, bytes]]
    """The last two shows, for the end of the piece."""
    drawn: list[_Show] = field(default_factory=list)
    """Every show of the piece, in order (empty when there are too many to follow)."""


@dataclass(slots=True)
class _Chunk:
    """The text of one show inside a piece, and whether pypdf made up a space before it."""

    text: str
    x: float
    y: float
    height: float
    space: bool
    advance: float | None = None
    """The width of the text in letter heights, from its font. None when the font cannot say."""
    blank: float | None = None
    """The width of a space in the same font, in letter heights."""


@dataclass(slots=True)
class _Part:
    """A piece of the line. `chunks` is None when it could not be matched to its shows."""

    text: str
    chunks: list[_Chunk] | None = None
    end_space: bool = False
    """A made-up space ends the piece (pypdf adds it at the move, before the next show)."""

    def written(self) -> str:
        if self.chunks is None:
            return self.text
        body = "".join((" " if c.space else "") + c.text for c in self.chunks)
        return body + (" " if self.end_space else "")


@dataclass(slots=True)
class _Piece:
    """The piece of text before this one on the same line."""

    text: str
    facts: FontFacts | None
    end: float
    spacing: float
    """Letter spacing the piece shows itself, in letter heights. Zero when it shows none."""
    object: int


def _raw(operator: Any, operands: Any) -> bytes | None:
    """The bytes a showing operator draws (the first string of a TJ array)."""
    try:
        item = operands[-1] if operator in (b"'", b'"') else operands[0]
        if operator == b"TJ":
            item = next((part for part in item if isinstance(part, (str, bytes))), None)
        if isinstance(item, str):
            # pypdf keeps the bytes a text string came from. Turning the text back into bytes
            # gives "?" for some of them, so the kept bytes are used when there are any.
            try:
                kept = item.original_bytes  # type: ignore[attr-defined]
            except (AttributeError, ValueError, TypeError):
                kept = None
            if isinstance(kept, (bytes, bytearray)) and kept:
                return bytes(kept)
            return item.encode("latin-1", "replace")
        return bytes(item) if isinstance(item, bytes) else None
    except (TypeError, IndexError, ValueError):
        return None


def _text_of(raw: bytes, facts: FontFacts) -> str | None:
    chars = [facts.char_of(code) for code in raw]
    return None if None in chars else "".join(c for c in chars if c is not None)


def _is_turkish_piece(text: str) -> bool:
    letters = text.strip()
    return 0 < len(letters) <= 3 and all(char in _TURKISH for char in letters)


def _lines(page: PageObject) -> list[_Line]:
    """The lines of one page, each with the letter size and weight most of it is set in.

    Two things in the text pypdf hands over are put right here, both for Chrome's PDFs, where
    the text of a line comes in pieces (one per font):
    - pypdf puts a space before a piece that starts a new text object, and a Turkish letter
      from a second font always does. The space goes when the piece began a new text object
      (a space inside one object is a glyph of the file and stays), both pieces are drawn from
      Type 3 fonts, one of them is only Turkish letters, and the positions say they touch.
    - a dash between two digits can be a glyph the font has no letter for (a private-use sign
      in the table). If it is drawn as a flat bar it is written as a dash, else as a space,
      so the two numbers are never glued into one.
    """
    lines: list[_Line] = []
    facts_of: dict[int, FontFacts | None] = {}
    last: _Piece | None = None
    # pypdf makes up a space only where a new text object (BT) began. A space inside one text
    # object is a glyph of the file. So each piece remembers which text object it began in.
    objects = 0
    opened: list[_Begin] = []  # each piece that has begun and not yet ended
    began = False

    parts: list[_Part] = []
    sizes: Counter[float] = Counter()
    state = dict(_PLAIN_STATE)
    bold = 0

    def facts(font: Any) -> FontFacts | None:
        if font is None:
            return None
        if id(font) not in facts_of:
            facts_of[id(font)] = FontFacts(font)
        return facts_of[id(font)]

    def end_line() -> None:
        nonlocal bold, last
        last = None
        # A font can map a letter to a control sign, NUL included. They go, as in every format.
        _close_runs(parts)
        text = tidy("".join(part.written() for part in parts)).replace("\n", " ").strip()
        if text:
            size = sizes.most_common(1)[0][0] if sizes else 0.0
            lines.append(_Line(text, size, bold * 2 > sum(sizes.values())))
        parts.clear()
        sizes.clear()
        bold = 0

    def before(operator: Any, operands: Any, cm: Any, tm: Any) -> None:
        nonlocal objects, began
        if operator == b"BT":
            objects += 1
        elif operator in state:
            try:
                state[operator] = float(operands[0])
            except (TypeError, ValueError, IndexError):
                state[operator] = math.nan  # not understood: nothing is plain until it is set again
        elif operator in _SHOWING:
            raw = _raw(operator, operands)
            if raw is None:
                return
            if not began:
                began = True
                opened.append(_Begin(objects, raw[:_LEAD_BYTES], []))
            try:
                x = float(tm[4]) * float(cm[0]) + float(tm[5]) * float(cm[2]) + float(cm[4])
                y = float(tm[4]) * float(cm[1]) + float(tm[5]) * float(cm[3]) + float(cm[5])
            except (TypeError, ValueError, IndexError):
                return
            current = opened[-1]
            current.shows = [*current.shows[-1:], (x, raw)]
            plain = operator == b"Tj" and state == _PLAIN_STATE
            if len(current.drawn) < _MAX_SHOWS:
                current.drawn.append(_Show(x, y, operands[0] if plain else None))

    def visit(text: Any, cm: Any, tm: Any, font: Any, size: Any) -> None:
        nonlocal bold, last, began
        if not isinstance(text, str) or not text:
            return
        began = False
        begin = opened.pop(0) if opened else None
        place: tuple[float, float, float] | None = None
        try:
            scale = math.hypot(float(tm[0]), float(tm[1])) * math.hypot(float(cm[0]), float(cm[1]))
            height = round(float(size) * scale * 2) / 2
            name = str(font.get("/BaseFont", "")) if font is not None else ""
            if abs(float(tm[1])) < 1e-6 and abs(float(cm[1])) < 1e-6 and scale > 0:
                x = float(tm[4]) * float(cm[0]) + float(tm[5]) * float(cm[2]) + float(cm[4])
                y = float(tm[4]) * float(cm[1]) + float(tm[5]) * float(cm[3]) + float(cm[5])
                place = (x, y, float(size) * scale)
        except (TypeError, ValueError, IndexError, AttributeError):
            height, name = 0.0, ""
        is_bold = bool(_BOLD.search(name))
        for index, piece in enumerate(text.split("\n")):
            if index:
                end_line()
            part = None
            if index == 0:
                piece, last = _mend(piece, place, font, facts(font), last, begin)
                if text.count("\n") == (1 if text.endswith("\n") else 0):
                    part = _match(piece, begin, facts(font), place)
            else:
                last = None
            parts.append(part or _Part(piece))
            letters = len(piece) - piece.count(" ")
            sizes[height] += letters
            bold += letters if is_bold else 0

    page.extract_text(visitor_text=visit, visitor_operand_before=before)
    end_line()
    return lines


def _match(
    piece: str,
    begin: _Begin | None,
    facts: FontFacts | None,
    place: tuple[float, float, float] | None,
) -> _Part | None:
    """Tie the text of a piece back to the strings the file drew, with each one's position.

    pypdf's text for a piece is the strings one after the other, plus one made-up space
    where the pen moved by more than a space (never straight after a space, so a made-up
    space is always the first of a run of spaces). The strings are read the way pypdf reads
    them and laid against the text. Any difference and the piece is left alone.
    """
    if begin is None or facts is None or place is None or not begin.drawn:
        return None
    height = place[2]
    if height <= 0:
        return None
    decoded: list[str] = []
    shows: list[_Show] = []
    for show in begin.drawn:
        text = facts.decode(show.operand) if show.operand is not None else None
        if text is None:
            return None
        if text:
            decoded.append(text)
            shows.append(show)
    joined = "".join(decoded)
    chunks: list[_Chunk] = []
    at = 0  # in the piece
    came = 0  # in the strings joined
    for text, show in zip(decoded, shows, strict=True):
        space = False
        if at == 0 or piece[at - 1] != " ":
            ours = len(piece[at:]) - len(piece[at:].lstrip(" "))
            theirs = len(joined[came:]) - len(joined[came:].lstrip(" "))
            if ours == theirs + 1:
                space = True
                at += 1
            elif ours != theirs:
                return None
        if piece[at : at + len(text)] != text:
            return None
        at += len(text)
        came += len(text)
        chunks.append(
            _Chunk(text, show.x, show.y, height, space, facts.advance(text), facts.blank())
        )
    rest = piece[at:]
    if rest not in ("", " "):
        return None
    return _Part(piece, chunks, rest == " ")


def _close_runs(parts: list[_Part]) -> None:
    """Take out the made-up spaces inside a run of letters drawn at an even step.

    A step is the distance from the start of one string to the start of the next, in letter
    heights. The gap after the letter (the step less its width) must be under the font's space.
    Only strings of one size on one baseline are compared. A piece that could not be matched,
    or a string drawn with Tc, Tw or TJ, ends a run, so nothing is guessed there.
    """
    line: list[tuple[_Part, int] | None] = []
    for part in parts:
        if part.chunks is None:
            line.append(None)
        else:
            line.extend((part, number) for number in range(len(part.chunks)))
    steps: list[float | None] = []
    for before, after in zip(line, line[1:], strict=False):
        step = None
        if before is not None and after is not None:
            first = before[0].chunks[before[1]]  # type: ignore[index]
            second = after[0].chunks[after[1]]  # type: ignore[index]
            height = first.height
            if (
                abs(second.height - height) <= 0.02 * height
                and abs(second.y - first.y) <= 0.1 * height
                and _RUN_LEAST <= (second.x - first.x) / height <= _RUN_MOST
                and first.advance is not None
                and first.blank
                and ((second.x - first.x) / height - first.advance) < _RUN_GAP * first.blank
            ):
                step = (second.x - first.x) / height
        steps.append(step)
    runs: list[tuple[int, int, float]] = []  # first step, one past the last, the step
    start = 0
    while start < len(steps):
        first_step = steps[start]
        if first_step is None:
            start += 1
            continue
        stop = start + 1
        while stop < len(steps):
            following = steps[stop]
            if following is None or abs(following - first_step) > _RUN_SAME:
                break
            stop += 1
        runs.append((start, stop, first_step))
        start = stop

    # A short word set with the spacing of a long run on the same line is spaced the same way.
    # It only lends its step when it really had made-up spaces: letters that touch (digits in a
    # row, say) say nothing about how a label is spaced.
    def made_up(first: int, stop: int) -> bool:
        for index in range(first, stop):
            left, right = line[index], line[index + 1]
            assert left is not None and right is not None
            if right[0].chunks[right[1]].space:  # type: ignore[index]
                return True
            if left[0] is not right[0] and left[0].end_space:
                return True
        return False

    long_steps = [
        step for first, stop, step in runs if stop - first >= _RUN_STEPS and made_up(first, stop)
    ]
    for first, stop, step in runs:
        if not any(abs(step - other) <= _RUN_SAME for other in long_steps):
            continue
        for index in range(first, stop):
            left, right = line[index], line[index + 1]
            assert left is not None and right is not None
            right[0].chunks[right[1]].space = False  # type: ignore[index]
            if left[0] is not right[0] and left[1] == len(left[0].chunks or []) - 1:
                left[0].end_space = False


def _extent(begin: _Begin | None, facts: FontFacts, height: float) -> tuple[float, float] | None:
    """Where the piece really ended (from where its last glyph was drawn) and its letter spacing."""
    if begin is None or not begin.shows:
        return None
    x, raw = begin.shows[-1]
    text = _text_of(raw, facts)
    width = facts.width(text) if text is not None else None
    if width is None:
        return None
    spacing = 0.0
    if len(begin.shows) == 2:
        before_x, before_raw = begin.shows[0]
        before_text = _text_of(before_raw, facts)
        before_width = facts.width(before_text) if before_text is not None else None
        if before_width is not None and height > 0:
            spacing = max(0.0, (x - before_x) / height - before_width)
    return x + width * height, spacing


def _lead_spaces(begin: _Begin, facts: FontFacts) -> int:
    count = 0
    for code in begin.lead:
        if facts.char_of(code) != " ":
            break
        count += 1
    return count


def _mend(
    piece: str,
    place: tuple[float, float, float] | None,
    font: Any,
    facts: FontFacts | None,
    last: _Piece | None,
    begin: _Begin | None,
) -> tuple[str, _Piece | None]:
    """Put right the space pypdf made up before a touching piece, and the dash lost between digits.

    When in doubt the space stays: a space that is a glyph of the file is never taken out.
    """
    if _PRIVATE_BETWEEN_DIGITS.search(piece):
        bar = facts.is_bar if facts is not None else (lambda _: False)
        piece = _PRIVATE_BETWEEN_DIGITS.sub(lambda m: "–" if bar(m[0]) else " ", piece)
    if place is None or facts is None or begin is None:
        return piece, None
    x, _, height = place
    leading = len(piece) - len(piece.lstrip(" "))
    if (
        last is not None
        and begin.object != last.object
        and leading > _lead_spaces(begin, facts)  # a space no glyph of the piece draws
        and not last.text.endswith(" ")
        and last.facts is not None
        and facts.type3
        and last.facts.type3
        and (_is_turkish_piece(piece) or _is_turkish_piece(last.text))
        and _TOUCH_OVERLAP * height < x - last.end < (_TOUCH_GAP + last.spacing) * height
    ):
        piece = piece[1:]
    found = _extent(begin, facts, height)
    if found is None:
        return piece, None
    return piece, _Piece(piece, facts, found[0], found[1], begin.object)


def _has_picture(page: PageObject) -> bool:
    """Does the page draw a picture? Looks at the page's own list, one level into forms."""
    try:
        resources = page.get("/Resources")
        todo = [resources.get_object()] if resources is not None else []
        for _ in range(2):
            forms = []
            for holder in todo:
                objects = holder.get("/XObject")
                for reference in list((objects.get_object() if objects else {}).values())[:200]:
                    thing = reference.get_object()
                    if thing.get("/Subtype") == "/Image":
                        return True
                    if thing.get("/Resources") is not None:
                        forms.append(thing["/Resources"].get_object())
            todo = forms
    except Exception:  # a broken list of pictures is not worth losing the page for
        return False
    return False


def _facts(reader: PdfReader) -> tuple[str | None, str | None, date | None]:
    try:
        info = reader.metadata
        if info is None:
            return None, None, None
        title = str(info.get("/Title") or "").strip() or None
        author = str(info.get("/Author") or "").strip() or None
        written = str(info.get("/CreationDate") or info.get("/ModDate") or "")
    except Exception:  # the facts sheet is optional and often broken
        return None, None, None
    day = None
    if found := _PDF_DAY.search(written):
        try:
            day = date(int(found[1]), int(found[2]), int(found[3]))
        except ValueError:
            day = None
    return title, author, day


def _join_broken_words(lines: list[str], compounds: frozenset[str]) -> list[str]:
    """Undo hyphenation at line ends. The rest of the word moves up to the line it began on."""
    out = list(lines)
    for index in range(len(out) - 1):
        broken = _BROKEN_WORD.search(out[index])
        following = out[index + 1]
        if not broken or not broken[1][-1].islower() or not following[:1].islower():
            continue
        rest_of_word, _, rest_of_line = following.partition(" ")
        letters = _COMPOUND.match(f"{broken[1]}-{rest_of_word}".lower())
        keep = not out[index].endswith("\u00ad") and letters and letters[0] in compounds
        out[index] = out[index][:-1] + ("-" if keep else "") + rest_of_word
        out[index + 1] = rest_of_line
    return [line for line in out if line]


def _blocks(
    lines: list[_Line],
    body: float,
    levels: dict[float, int],
    bold_level: int,
    compounds: frozenset[str],
) -> list[Block]:
    blocks: list[Block] = []
    text: list[str] = []
    heading: list[_Line] = []

    def flush() -> None:
        if text:
            blocks.append(Block("text", "\n".join(_join_broken_words(text, compounds))))
            text.clear()
        if heading:
            level = levels.get(heading[0].size, bold_level)
            blocks.append(Block("heading", " ".join(line.text for line in heading), level=level))
            heading.clear()

    for line in lines:
        short = len(line.text) <= _HEADING_MAX and any(char.isalpha() for char in line.text)
        larger = short and line.size >= body * _HEADING_RATIO and line.size in levels
        bold = short and bold_level > 0 and line.bold and not line.text.endswith((".", ",", ";"))
        if larger or bold:
            if text or (heading and heading[0].size != line.size):
                flush()
            heading.append(line)
        else:
            if heading:
                flush()
            text.append(line.text)
    flush()
    return blocks


def read_pdf(
    path: Path, limits: Limits, clock: Clock, pages: tuple[int, int] | None = None
) -> Draft:
    """The pages of a PDF. `pages` is a range, (first, last), 1-based and inclusive: only
    those pages are read, and they keep their place in the whole file (page 51 is page 51).
    The file is read from disk as the pages are asked for; it is never held whole."""
    # pypdf's own limits stay on. One thing is switched off: it may hand picture data
    # to a "jbig2dec" program when the machine has one. A file must not start a program.
    # The walk through the list of pages stops soon after the page limit, so a file that
    # lies about its page count cannot keep the reader busy.
    with apply_configuration(
        jbig2dec_binary=None,
        disable_legacy_handling=True,
        page_tree_maximum_entries=limits.max_pages * 2 + 100,
    ):
        return _read(path, limits, clock, pages)


def pdf_page_count(path: Path, limits: Limits) -> int:
    """The pages a PDF has, without reading any text. 0 when it cannot be opened (a password,
    damage) or is too long: it is then read whole, which says why."""
    with (
        apply_configuration(
            jbig2dec_binary=None,
            disable_legacy_handling=True,
            page_tree_maximum_entries=limits.max_pages * 2 + 100,
        ),
        path.open("rb") as stream,
    ):
        try:
            reader = PdfReader(stream, strict=False)
            if reader.is_encrypted and not reader.decrypt(""):
                return 0
            if _stated_pages(reader) > limits.max_pages:
                return 0
            count = len(reader.pages)
        except Exception:
            return 0
    return count if 0 < count <= limits.max_pages else 0


def _stated_pages(reader: PdfReader) -> int:
    """The page count the file states. Cheap to read, and not to be trusted when it is small."""
    try:
        tree = reader.root_object["/Pages"].get_object()
        return int(tree.get("/Count", 0)) if isinstance(tree, DictionaryObject) else 0
    except Exception:
        return 0


def _read(path: Path, limits: Limits, clock: Clock, pages: tuple[int, int] | None = None) -> Draft:
    with path.open("rb") as stream:
        return _read_from(stream, limits, clock, pages)


def _read_from(
    stream: BinaryIO, limits: Limits, clock: Clock, wanted: tuple[int, int] | None
) -> Draft:
    try:
        # A stream, not the path: given a path pypdf reads the whole file into memory.
        reader = PdfReader(stream, strict=False)
        if reader.is_encrypted:
            # Many PDFs are locked against editing only and open without a password.
            try:
                opened = bool(reader.decrypt(""))
            except (DependencyError, PyPdfError, NotImplementedError):
                opened = False
            if not opened:
                raise Skip("password-protected: this PDF does not open without a password")
        stated = _stated_pages(reader)
        if stated > limits.max_pages:
            raise Skip(f"too large: {stated:,} pages, the limit is {limits.max_pages:,}")
        count = len(reader.pages)
    except Skip:
        raise
    except LimitReachedError as error:
        raise Skip(
            f"too large: more than {limits.max_pages:,} pages, or pages nested too deep"
        ) from error
    except Exception as error:
        raise Skip(f"damaged: this PDF cannot be opened ({type(error).__name__})") from error
    if count == 0:
        raise Skip("empty: this PDF has no pages")
    if count > limits.max_pages:
        raise Skip(f"too large: {count:,} pages, the limit is {limits.max_pages:,}")

    first, last = (1, count) if wanted is None else (wanted[0], min(wanted[1], count))
    if first > last:
        raise Skip(f"damaged: this PDF has {count:,} pages, fewer than the range asked for")
    pages: list[list[_Line]] = []
    slow: list[int] = []
    failed = 0
    letters = 0
    for number in range(first, last + 1):
        clock.check()
        try:
            page = reader.pages[number - 1]
            lines = _lines(page)
            found = sum(len(line.text) for line in lines)
            if found < _SCAN_MAX_LETTERS and _has_picture(page):
                slow.append(number)
        except Skip:
            raise
        except Exception:
            lines, found = [], 0
            failed += 1
            slow.append(number)
        letters += found
        if letters > limits.max_chars:
            raise Skip(f"too large: more than {limits.max_chars:,} characters of text")
        pages.append(lines)
    if failed == last - first + 1:
        raise Skip("damaged: no page of this PDF can be read")

    sizes: Counter[float] = Counter()
    bold = 0
    for lines in pages:
        for line in lines:
            sizes[line.size] += len(line.text)
            bold += len(line.text) if line.bold else 0
    body = sizes.most_common(1)[0][0] if sizes else 0.0
    larger = sorted(
        (size for size in sizes if body and size >= body * _HEADING_RATIO), reverse=True
    )
    levels = {size: min(rank, 5) for rank, size in enumerate(larger, start=1)}
    # Bold lines count as headings only when bold is the exception, not the rule.
    bold_level = min(len(larger), 5) + 1 if bold * 5 < sum(sizes.values()) else 0

    compounds = frozenset(
        found for lines in pages for line in lines for found in _COMPOUND.findall(line.text.lower())
    )
    title, author, day = _facts(reader)
    drafts: list[PageDraft] = []
    notices = 0
    for number, lines in enumerate(pages, start=first):
        kept, left_out = split_notices(_blocks(lines, body, levels, bold_level, compounds))
        notices += left_out
        drafts.append(PageDraft(number, tuple(kept)))
    return Draft(
        pages=tuple(drafts),
        title=title,
        author=author,
        doc_date=day,
        slow_pages=tuple(slow),
        cut=left_out_note(notices),
    )
