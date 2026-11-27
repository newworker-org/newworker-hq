"""Plain text and Markdown. Standard library only.

Neither has pages, so the whole file is page 1. A person finds a passage again by searching
for its words, and the context line names the headings above it.
"""

import codecs
import re
from datetime import date

from ..passages import Block, Draft, PageDraft
from ..result import Limits, Skip, check_blocks
from ..tidy import tidy

_C1 = re.compile(rb"[\x80-\x9f]")
_GOOD_PER_BAD = 10


def decode(data: bytes) -> tuple[str, str]:
    """Bytes into letters, and the name of the encoding that was used.

    Order: a byte order mark decides. Then UTF-8, which rarely fits by accident. What is left
    is read as Turkish: Windows-1254 when the file uses its extra signs (quotes, dashes, the
    euro), else ISO-8859-9. The two agree on every Turkish letter.
    """
    if data.startswith(codecs.BOM_UTF8):
        return data[3:].decode("utf-8", errors="replace"), "utf-8-sig"
    if data.startswith((codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)):
        try:
            return data.decode("utf-16"), "utf-16"
        except UnicodeDecodeError as error:
            raise Skip("damaged: the text cannot be decoded") from error
    try:
        return data.decode("utf-8"), "utf-8"
    except UnicodeDecodeError:
        pass
    # One stray byte in a UTF-8 file must not turn all of its letters into nonsense. When the
    # letters beyond plain ASCII are nearly all good UTF-8, the few bad bytes become "�".
    # A Turkish file in an old code page has almost no good UTF-8 among them, so it is not
    # taken for UTF-8 here.
    mended = data.decode("utf-8", errors="replace")
    bad = mended.count("�") - data.count("�".encode())
    good = len(mended) - len(mended.encode("ascii", errors="ignore")) - bad
    if good >= _GOOD_PER_BAD * bad:
        return mended, "utf-8"
    if _C1.search(data):
        try:
            return data.decode("cp1254"), "windows-1254"
        except UnicodeDecodeError:
            pass
    return data.decode("iso-8859-9"), "iso-8859-9"


def clean(text: str, limits: Limits) -> str:
    """Tidy, and no line too long to be writing."""
    text = tidy(text)
    start = 0
    while True:
        end = text.find("\n", start)
        if (len(text) if end < 0 else end) - start > limits.max_line_chars:
            raise Skip(f"too large: one line is longer than {limits.max_line_chars:,} characters")
        if end < 0:
            return text
        start = end + 1


_PARAGRAPH_GAP = re.compile(r"\n\s*\n")


def read_text(data: bytes, limits: Limits) -> Draft:
    raw, encoding = decode(data)
    text = clean(raw, limits)
    # Counted before the paragraphs are made: a file of a million one-letter paragraphs is small.
    check_blocks(sum(1 for _ in _PARAGRAPH_GAP.finditer(text)), limits)
    blocks = [Block("text", part) for part in _PARAGRAPH_GAP.split(text)]
    return Draft(pages=(PageDraft(1, tuple(blocks)),), encoding=encoding)


_ATX = re.compile(r"^ {0,3}(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$")
_SETEXT = re.compile(r"^ {0,3}(={3,}|-{3,})[ \t]*$")
_FENCE = re.compile(r"^ {0,3}(`{3,}|~{3,})")
_TABLE_RULE = re.compile(r"^[ \t]*\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$")
_FRONT = re.compile(r"^(title|author|date)[ \t]*:[ \t]*(.+?)[ \t]*$", re.IGNORECASE)
_LINK = re.compile(r"!?\[([^\]]*)\]\([^)]*\)")
_DAY = re.compile(r"\b(\d{4})-(\d{2})-(\d{2})\b|\b(\d{2})\.(\d{2})\.(\d{4})\b")


def plain_title(marked: str) -> str:
    """A heading without its Markdown marks. A link keeps its words and loses its address."""
    return re.sub(r"[*_`]+", "", _LINK.sub(r"\1", marked)).strip()


def parse_day(written: str) -> date | None:
    """2025-03-12 or 12.03.2025. Anything else is not a date we trust."""
    found = _DAY.search(written)
    if not found:
        return None
    year, month, day = (
        (found[1], found[2], found[3]) if found[1] else (found[6], found[5], found[4])
    )
    try:
        return date(int(year), int(month), int(day))
    except ValueError:
        return None


def row_cells(line: str) -> str:
    return " | ".join(cell.strip() for cell in line.strip().strip("|").split("|"))


def read_markdown(data: bytes, limits: Limits) -> Draft:
    """Markdown is kept as written. Headings and tables are found, nothing is rendered."""
    raw, encoding = decode(data)
    lines = clean(raw, limits).split("\n")
    blocks: list[Block] = []
    paragraph: list[str] = []
    facts: dict[str, str] = {}

    def flush() -> None:
        if paragraph:
            blocks.append(Block("text", "\n".join(paragraph)))
            paragraph.clear()

    at = 0
    if lines[0].strip() == "---":  # a block of facts at the very top
        for end in range(1, min(len(lines), 100)):
            if lines[end].strip() in ("---", "..."):
                for line in lines[1:end]:
                    if fact := _FRONT.match(line):
                        facts[fact[1].lower()] = fact[2].strip("\"'")
                blocks.append(Block("text", "\n".join(lines[: end + 1])))
                at = end + 1
                break

    while at < len(lines):
        check_blocks(len(blocks), limits)
        line = lines[at].rstrip()
        if fence := _FENCE.match(line):
            flush()
            end = at + 1
            while end < len(lines) and not lines[end].lstrip().startswith(fence[1]):
                end += 1
            blocks.append(Block("text", "\n".join(lines[at : end + 1])))
            at = end + 1
            continue
        if not line.strip():
            flush()
        elif heading := _ATX.match(line):
            flush()
            title = plain_title(heading[2])
            blocks.append(Block("heading", line.strip(), level=len(heading[1]), title=title))
        elif len(paragraph) == 1 and (rule := _SETEXT.match(line)):
            level = 1 if rule[1].startswith("=") else 2
            title = plain_title(paragraph[0])
            blocks.append(Block("heading", paragraph[0] + "\n" + line, level=level, title=title))
            paragraph.clear()
        elif "|" in line and at + 1 < len(lines) and _TABLE_RULE.match(lines[at + 1]):
            flush()
            end = at + 2
            while end < len(lines) and "|" in lines[end]:
                end += 1
            rows = [row.strip() for row in lines[at:end]]
            blocks.append(Block("table", "\n".join(rows), header=row_cells(rows[0])))
            at = end
            continue
        else:
            paragraph.append(line)
        at += 1
    flush()

    first = next((b.title for b in blocks if b.kind == "heading" and b.level == 1), None)
    stated = parse_day(facts["date"]) if "date" in facts else None
    return Draft(
        pages=(PageDraft(1, tuple(blocks)),),
        title=facts.get("title") or first,
        author=facts.get("author"),
        doc_date=stated,
        encoding=encoding,
    )
