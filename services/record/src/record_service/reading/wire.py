"""What the child sends back, and how the runner checks it.

The answer is plain JSON, never pickle: a child that a hostile file took over could make a
pickle run code in the runner. The runner believes nothing in it until `from_wire` has checked
every field. A passage travels as its offsets only, and its body is cut from the text here, so
a body can never differ from the text it points into.
"""

from dataclasses import dataclass
from datetime import date
from typing import Any, Literal, cast

from ..reader.view import VIEW_MAX_CHARS

State = Literal["parsed", "needs_ocr", "skipped"]
Lang = Literal["tr", "en", "unknown"]
DateBasis = Literal["stated", "file", "none"]

_STATES = ("parsed", "needs_ocr", "skipped")
_LANGS = ("tr", "en", "unknown")
_BASES = ("stated", "file", "none")
_MAX_LINE = 2000
"""A title, an author, a reason, a kind or a context line longer than this is not one."""


class BadAnswer(Exception):
    """The child's answer does not check out. The message says what, without its content."""


@dataclass(frozen=True, slots=True)
class WirePassage:
    page: int | None
    start_char: int
    end_char: int
    context: str
    page_last: int | None = None
    page_char: int | None = None


@dataclass(frozen=True, slots=True)
class Reading:
    """The reader's result, checked. `text[p.start_char:p.end_char]` is each passage's body."""

    state: State
    reason: str | None
    text: str
    passages: tuple[WirePassage, ...]
    slow_pages: tuple[int, ...]
    title: str | None
    author: str | None
    lang: Lang
    doc_date: date | None
    doc_date_basis: DateBasis
    pages_count: int
    bytes: int
    sha256: str | None
    mime: str
    cut: tuple[str, ...]
    ai_lines: tuple[str, ...] = ()
    ai_hidden: bool = False
    view: tuple[str, str] | None = None
    """The view of a Word, Excel, CSV or PowerPoint file: (`html` or `json`, body). The runner
    keeps it in R2 and writes its key to `record.meta.view_key`."""
    view_why: str | None = None

    def body(self, passage: WirePassage) -> str:
        return self.text[passage.start_char : passage.end_char]


@dataclass(frozen=True, slots=True)
class Counted:
    """The child's answer to a count: the pages a PDF states, and the hash and kind of the file."""

    pages_count: int
    mime: str
    sha256: str | None
    bytes: int


def to_count_wire(found: Any) -> dict[str, Any]:
    """In the child: the reader's PageCount as plain JSON values."""
    return {
        "pages_count": found.pages_count,
        "mime": found.mime,
        "sha256": found.sha256,
        "bytes": found.bytes,
    }


def from_count_wire(raw: object) -> Counted:
    """In the runner: checks the child's count."""
    if not isinstance(raw, dict):
        raise BadAnswer("the count is not an object")
    data = cast(dict[str, object], raw)
    sha = data.get("sha256")
    if sha is not None and (
        not isinstance(sha, str) or len(sha) != 64 or set(sha) - set("0123456789abcdef")
    ):
        raise BadAnswer("the SHA-256 is not 64 small hex letters")
    return Counted(
        pages_count=_int(data.get("pages_count"), "the page count"),
        mime=_text(data.get("mime"), "the kind"),
        sha256=sha,
        bytes=_int(data.get("bytes"), "the size"),
    )


def to_wire(result: Any) -> dict[str, Any]:
    """In the child: the reader's ReadResult as plain JSON values."""
    return {
        "state": result.state,
        "reason": result.reason,
        "text": result.text,
        "passages": [
            [p.page, p.start_char, p.end_char, p.context, p.page_last, p.page_char]
            for p in result.passages
        ],
        "slow_pages": list(result.slow_pages),
        "title": result.title,
        "author": result.author,
        "lang": result.lang,
        "doc_date": result.doc_date.isoformat() if result.doc_date else None,
        "doc_date_basis": result.doc_date_basis,
        "pages_count": result.pages_count,
        "bytes": result.bytes,
        "sha256": result.sha256,
        "mime": result.mime,
        "cut": list(result.cut),
        "ai_lines": list(result.ai_lines),
        "ai_hidden": result.ai_hidden,
        "view": list(result.view) if result.view else None,
        "view_why": result.view_why,
    }


def _int(value: object, what: str, low: int = 0) -> int:
    if type(value) is not int or value < low:
        raise BadAnswer(f"{what} is not a whole number of at least {low}")
    return value


def _text(value: object, what: str, *, line: bool = True, empty_ok: bool = False) -> str:
    if not isinstance(value, str):
        raise BadAnswer(f"{what} is not text")
    if "\x00" in value:
        raise BadAnswer(f"{what} holds a zero sign, which the database cannot keep")
    if line and len(value) > _MAX_LINE:
        raise BadAnswer(f"{what} is longer than {_MAX_LINE} characters")
    if not empty_ok and not value.strip():
        raise BadAnswer(f"{what} is empty")
    return value


def _maybe(value: object, what: str) -> str | None:
    return None if value is None else _text(value, what)


def _named(value: object, what: str) -> str | None:
    """A title or an author: kept to its first 500 characters, as the screen shows them."""
    if value is None:
        return None
    if not isinstance(value, str):
        raise BadAnswer(f"{what} is not text")
    return _text(value[:500].rstrip(), what)


def from_wire(raw: object) -> Reading:
    """In the runner: checks every field of the child's answer."""
    if not isinstance(raw, dict):
        raise BadAnswer("the answer is not an object")
    data = cast(dict[str, object], raw)
    state = data.get("state")
    if state not in _STATES:
        raise BadAnswer("the state is not one the reader gives")
    lang = data.get("lang")
    if lang not in _LANGS:
        raise BadAnswer("the language is not one the reader gives")
    basis = data.get("doc_date_basis")
    if basis not in _BASES:
        raise BadAnswer("the date basis is not one the reader gives")
    text = _text(data.get("text"), "the text", line=False, empty_ok=True)

    day: date | None = None
    if data.get("doc_date") is not None:
        try:
            day = date.fromisoformat(_text(data.get("doc_date"), "the date"))
        except ValueError:
            raise BadAnswer("the date is not a date") from None
    if (day is None) != (basis == "none"):
        raise BadAnswer("the date and its basis do not agree")

    raw_passages = data.get("passages")
    if not isinstance(raw_passages, list):
        raise BadAnswer("the passages are not a list")
    passages: list[WirePassage] = []
    for item in raw_passages:
        if not isinstance(item, list) or len(item) != 6:
            raise BadAnswer("a passage is not six values")
        page = None if item[0] is None else _int(item[0], "a passage's page", 1)
        start = _int(item[1], "a passage's start")
        end = _int(item[2], "a passage's end")
        if not start < end <= len(text):
            raise BadAnswer("a passage's offsets fall outside the text")
        context = _text(item[3], "a context line", empty_ok=True)
        page_last = None if item[4] is None else _int(item[4], "a passage's last page", 1)
        page_char = None if item[5] is None else _int(item[5], "a passage's place on its page")
        if page is None and (page_last is not None or page_char is not None):
            raise BadAnswer("a passage with no page has a last page or a place on its page")
        if page_last is not None and page is not None and page_last <= page:
            raise BadAnswer("a passage's last page is not after its first")
        if page is not None and page_char is None:
            raise BadAnswer("a passage on a page has no place on its page")
        passages.append(WirePassage(page, start, end, context, page_last, page_char))

    raw_slow = data.get("slow_pages")
    raw_cut = data.get("cut")
    if not isinstance(raw_slow, list) or not isinstance(raw_cut, list):
        raise BadAnswer("the pages to recognise or the notes on what was left out are not lists")
    sha = data.get("sha256")
    if sha is not None and (
        not isinstance(sha, str) or len(sha) != 64 or set(sha) - set("0123456789abcdef")
    ):
        raise BadAnswer("the SHA-256 is not 64 small hex letters")
    reason = _maybe(data.get("reason"), "the reason")
    if (state == "parsed") != (reason is None):
        raise BadAnswer("a read file has no reason, and every other state has one")
    if state == "parsed" and not passages:
        raise BadAnswer("a read file has no passages")

    raw_ai = data.get("ai_lines", [])
    if not isinstance(raw_ai, list) or len(raw_ai) > 5:
        raise BadAnswer("the lines that address an AI are not a short list")
    if data.get("ai_hidden", False) not in (True, False):
        raise BadAnswer("the note on hidden text is not yes or no")

    view: tuple[str, str] | None = None
    raw_view = data.get("view")
    if raw_view is not None:
        if (
            not isinstance(raw_view, list)
            or len(raw_view) != 2
            or raw_view[0] not in ("html", "json")
            or not isinstance(raw_view[1], str)
            or len(raw_view[1]) > VIEW_MAX_CHARS
        ):
            raise BadAnswer("the view is not a kind and a text of a fair size")
        view = (raw_view[0], raw_view[1])
    why = data.get("view_why")
    if why is not None and not isinstance(why, str):
        raise BadAnswer("the reason a view is missing is not text")

    return Reading(
        state=cast(State, state),
        reason=reason,
        text=text,
        passages=tuple(passages),
        slow_pages=tuple(_int(n, "a page to recognise", 1) for n in raw_slow),
        title=_named(data.get("title"), "the title"),
        author=_named(data.get("author"), "the author"),
        lang=cast(Lang, lang),
        doc_date=day,
        doc_date_basis=cast(DateBasis, basis),
        pages_count=_int(data.get("pages_count"), "the page count"),
        bytes=_int(data.get("bytes"), "the size"),
        sha256=sha,
        mime=_text(data.get("mime"), "the kind"),
        cut=tuple(_text(note, "a note on what was left out") for note in raw_cut),
        ai_lines=tuple(_text(line, "a line that addresses an AI") for line in raw_ai),
        ai_hidden=data.get("ai_hidden", False) is True,
        view=view,
        view_why=None if why is None else why[:100],
    )
