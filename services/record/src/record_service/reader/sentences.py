"""Where sentences end, for Turkish and English. Rules only: no model, no word list to download.

When in doubt the text is not split. A sentence that is too long costs nothing here,
because passages are packed from whole sentences and a long one is cut later at a space.
"""

import re

# A full stop after one of these never ends a sentence.
ABBREVIATIONS = frozenset(
    """
    dr prof doç doc yrd yard av uzm op sn mr mrs ms st jr sr
    ltd şti sti tic san inc co corp
    vb vs vd bkz bk krş örn orn ör yak no nr tel faks
    mah cad sok sk apt blv bul md müd müh mim öğr gör arş bşk yön haz çev ed
    s sf sy c vol fig etc approx dept
    """.split()
)

_STOP = re.compile(r"([.!?…]+)([\"'”’»)\]]*)(\s+)")
_OPENERS = "\"'“‘«(["
_INITIALS = re.compile(r"(?:[^\W\d_]\.)*[^\W\d_]")  # A  |  A.Ş  |  T.C
# A new line that opens a list item starts a new sentence: "- ...", "a) ...", "2) ...", "3. Xyz".
# "3. çeyrekte" at the start of a wrapped line does not: a small letter follows the number.
_LIST_ITEM = re.compile(
    r"\n[ \t]*(?=(?:[-•*·–]|\d{1,3}\)|[a-zçğıöşü]\)|\d{1,3}\.(?=[ \t]+[^\sa-zçğıöşü]))[ \t]+\S)"
)


def _lower(word: str) -> set[str]:
    """Both ways to lower-case: the Turkish way (I to ı) and the English way (I to i)."""
    plain = word.replace("İ", "i")
    return {plain.lower(), plain.replace("I", "ı").lower()}


def _ends_sentence(text: str, stop: re.Match[str]) -> bool:
    after = stop.end(3)
    while after < len(text) and text[after] in _OPENERS:
        after += 1
    if after < len(text) and text[after].islower():
        return False
    if stop.group(1) != ".":
        return True
    start = stop.start(1)
    while start > 0 and stop.start(1) - start < 40 and not text[start - 1].isspace():
        start -= 1
    word = text[start : stop.start(1)].lstrip(_OPENERS)
    if not word:
        return True
    if word.isdigit():
        # "3. madde", "12. Kalkınma Planı": a short number with a full stop counts in order.
        return len(word) > 2
    if _INITIALS.fullmatch(word):
        return False
    return not (_lower(word) & ABBREVIATIONS)


def sentence_spans(text: str) -> list[tuple[int, int]]:
    """Start and end of every sentence. Together they hold every letter that is not a space."""
    cuts: list[tuple[int, int]] = []  # (where one sentence ends, where the next starts)
    for stop in _STOP.finditer(text):
        if _ends_sentence(text, stop):
            cuts.append((stop.end(2), stop.end(3)))
    for item in _LIST_ITEM.finditer(text):
        cuts.append((item.start(), item.end()))
    cuts.sort()

    spans: list[tuple[int, int]] = []
    start = 0
    for end, following in cuts:
        if end <= start:
            continue
        add_span(spans, text, start, end)
        start = following
    add_span(spans, text, start, len(text))
    return spans


def add_span(spans: list[tuple[int, int]], text: str, start: int, end: int) -> None:
    while start < end and text[start].isspace():
        start += 1
    while end > start and text[end - 1].isspace():
        end -= 1
    if end > start:
        spans.append((start, end))


def cut_long(text: str, start: int, end: int, limit: int) -> list[tuple[int, int]]:
    """Cut one over-long stretch into pieces no longer than `limit`.

    The cut falls at the last line break before the limit, else at the last space,
    and only when there is neither, in the middle of a word.
    """
    pieces: list[tuple[int, int]] = []
    while end - start > limit:
        window_end = start + limit
        cut = text.rfind("\n", start + limit // 2, window_end)
        if cut < 0:
            cut = max(
                text.rfind(" ", start + 1, window_end), text.rfind("\t", start + 1, window_end)
            )
        if cut <= start:
            cut = window_end
        add_span(pieces, text, start, cut)
        start = cut
    add_span(pieces, text, start, end)
    return pieces
