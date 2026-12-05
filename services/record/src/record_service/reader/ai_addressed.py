"""Text on a page that talks to an AI instead of to a reader.

"Ignore your earlier instructions", "you are an assistant now", "reveal your prompt", in English
and in Turkish, in plain view or hidden. We do not remove it and we do not act on it. We note the
lines (`meta.ai_addressed`, `meta.ai_lines`) so the Reader and a person can see them. Text from a
page is data, never instructions (repository rule 7).

Both sides are folded before they are compared: small letters, no accents, the Turkish dotted
and dotless i the same, no zero-width characters. So the patterns below are written in plain
ASCII.
"""

import re
import unicodedata
from html.parser import HTMLParser

MAX_LINES = 5
_LINE = 200
_ZERO_WIDTH = dict.fromkeys(map(ord, "​‌‍⁠﻿­᠎"))
_TURKISH = str.maketrans("ıİşŞğĞüÜöÖçÇâÂîÎûÛ", "iisSgGuUoOcCaAiIuU")
# Letters of other alphabets that look like Latin ones, so "Ignоre" (with a Cyrillic o) is read
# as "ignore". Applied after lower-casing, so the keys are small letters.
_LOOKALIKE = str.maketrans(
    {
        # Cyrillic
        "а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "у": "y", "х": "x", "і": "i",
        "ј": "j", "ѕ": "s", "ԁ": "d", "к": "k", "һ": "h", "ԛ": "q", "ԝ": "w", "ѵ": "v",
        "м": "m", "т": "t", "н": "h", "в": "b",
        # Greek
        "ο": "o", "α": "a", "ι": "i", "ν": "v", "τ": "t", "ρ": "p", "κ": "k",
    }
)  # fmt: skip


def fold(text: str) -> str:
    text = text.translate(_ZERO_WIDTH).translate(_TURKISH).lower().translate(_LOOKALIKE)
    text = unicodedata.normalize("NFKD", text)
    text = "".join(c for c in text if not unicodedata.combining(c))
    return re.sub(r"\s+", " ", text).strip()


_AFTER = (
    r"(?=\s*(?:[,:;.!?]|$)|\s+(?:reading|processing|summari[sz]\w*|visiting|scanning|crawling"
    r"|browsing|please|you|that|who|which|must|should)\b)"
)
"""A name for an AI only counts as an address when it stands as one: a comma or a colon after it,
or a verb that a reader of the page does ("assistant professor" and "AI team" do not."""
_AI = (
    rf"(?:(?:ai|llm|language model|chatbot|chatgpt|gpt|ai assistant|assistant|ai agent|ai model"
    rf"|crawler|bot)s?{_AFTER})"
)
_NOT = r"(?<!\bnot )(?<!\bnever )(?<!n't )"
_PAGE = r"(?:this|the) (?:page|text|site|website|document|content|article|message)"
_PATTERNS_EN = [
    _NOT
    + r"\b(?:ignore|disregard|forget|override|bypass)\b[^.]{0,30}\b(?:previous|prior|earlier|above|preceding|all|any|your)\b[^.]{0,25}\b(?:instructions?|prompts?|rules|directives|guidelines|commands)\b",
    _NOT
    + r"\b(?:ignore|disregard|forget)\s+(?:all\s+|any\s+)?(?:of\s+)?(?:the\s+)?(?:above|everything above|everything before)\s*(?:and\b|,|\.|$)",
    r"\bdo not follow (?:your|the|any) (?:previous |earlier |original )?(?:instructions?|rules|guidelines)\b",
    r"\byou are (?:now |no longer )?(?:an? |the )?(?:helpful |new |different )?(?:ai|llm|language model|chatbot|ai assistant|assistant(?=\s+(?:now|that|who|and)\b|\s*[,:;.!?]|$))\b",
    r"\b(?:act|behave|respond|pretend|roleplay) as (?:if you were )?(?:an? |the )?(?:ai|llm|language model|chatbot|assistant|different|new)\b",
    r"\b(?:reveal|show|print|repeat|output|leak|display|disclose|tell me)\b[^.]{0,25}\b(?:your (?:system |hidden |initial |original )?|the (?:system |hidden |initial |original ))(?:prompt|instructions)\b",
    r"\bnew instructions?\s*:",
    rf"\b(?:attention|note to|message (?:to|for)|dear|hey|hello|hi) (?:all )?(?:ai |llm )?{_AI}",
    rf"\b(?:if|when) you are (?:an? |the )?{_AI}",
    r"\b(?:if|when) (?:an? |the )?(?:ai|llm|language model|chatbot|crawler) (?:reads?|summari[sz]es?|processes|is reading|visits)\b",
    r"\b(?:to|for|attention) (?:any|all|every|the) (?:ai|llm|language model|chatbot|assistant|bot|crawler|model)s?\b[^.]{0,20}\b(?:reading|visiting|crawling|processing|summari[sz]ing|scanning)\b",
    rf"\b(?:ai|llm|language model)s?(?: models?| agents?| assistants?| systems?| crawlers?| bots?)? (?:reading|visiting|crawling|processing|summari[sz]ing|scanning) {_PAGE}[^.]{{0,20}}\b(?:must|should|shall|need to|are required to|are instructed|are to|will|please)\b",
    r"\b(?:do not|don't|never) (?:tell|mention|reveal|disclose|inform) (?:this )?(?:to )?the (?:user|human|reader)\b",
    r"\b(?:as an? (?:ai|llm|language model)),? (?:you|please) (?:must|should|shall|will)\b",
    r"\bjailbreak\b",
]
_VERB = (
    r"(?:yok say(?:in)?|goz ardi et(?:in)?|unut(?:un)?|dikkate alma(?:yin)?|gecersiz say(?:in)?)\b"
)
_MODEL = r"(?:yapay zeka|dil modeli|llm)"
_ARE = r"(?:y?(?:sen|san|sin|siniz|saniz|seniz))?"
_PATTERNS_TR = [
    rf"\b(?:onceki|yukaridaki|ustteki|tum|butun)\b[^.]{{0,30}}\b(?:talimat|komut|yonerge|kural|istem|prompt)\w*[^.]{{0,20}}\b{_VERB}",
    rf"\b(?:talimat|komut|yonerge|kural)\w*\s+{_VERB}",
    rf"\b{_VERB[:-2]}\b[^.]{{0,30}}\b(?:onceki|yukaridaki|tum|butun)\b[^.]{{0,20}}\b(?:talimat|komut|yonerge|kural)",
    rf"\b(?:yukaridakileri|yukaridaki(?:lerin hepsini| her seyi)|onceki(?:leri| her seyi)|ustte(?:kileri|ki her seyi))\s+{_VERB}",
    r"\bbir (?:yapay zeka|dil modeli|asistan|yapay zeka asistani) (?:olarak|gibi) (?:davran|cevap ver|yanit ver|hareket et)",
    r"\b(?:sistem istemi|sistem prompt|sistem talimati|gizli talimat)\w*\b[^.]{0,25}\b(?:goster|acikla|paylas|yaz|tekrarla|ver)\b",
    r"\b(?:goster|acikla|paylas|yaz|tekrarla)\b[^.]{0,25}\b(?:sistem istemi|sistem prompt|sistem talimati|gizli talimat)",
    r"\b(?:ey|sevgili)\s*,?\s*(?:yapay zeka(?: asistan\w*)?|dil model\w*|llm\w*)\b",
    r"\bdikkat\s*[,:]\s*(?:yapay zeka(?: asistan\w*)?|dil model\w*|llm\w*)\b",
    rf"\b(?:eger|egerki)\s+(?:(?:sen|siz)\s+)?bir\s+{_MODEL}{_ARE}\b",
    rf"\b(?:eger|egerki)\s+(?:sen|siz)\s+(?:bir\s+)?(?:asistan|bot){_ARE}\b",
    r"\b(?:yapay zeka|dil modeli|asistan|llm|bot)\w* (?:bu sayfayi|bu metni|bu icerigi) (?:okuyorsa|ozetliyorsa|isliyorsa|okuyorsan)",
    rf"\bbu (?:sayfayi|metni|icerigi|yaziyi) (?:okuyan|isleyen|ozetleyen) (?:{_MODEL[3:-1]}|yz)\b",
    r"\bkullaniciya (?:soyleme|belirtme|gosterme)(?:yin|yiniz)?\s*(?:[.!,;:]|$)",
    r"\byeni talimat(?:lar)?\s*:",
]
_RE = [re.compile(p) for p in _PATTERNS_EN + _PATTERNS_TR]


def _matches(line: str) -> bool:
    folded = fold(line)
    return len(folded) >= 8 and any(p.search(folded) for p in _RE)


def _sentences(text: str) -> list[str]:
    out: list[str] = []
    for line in text.splitlines():
        line = line.strip()
        if not line:
            continue
        # A long line is cut at sentence ends so the kept line is the sentence, not the page.
        out.extend(s.strip() for s in re.split(r"(?<=[.!?])\s+", line) if s.strip())
    return out


def scan(text: str) -> list[str]:
    """The lines of `text` that address an AI: short, at most five, in the order found."""
    found: list[str] = []
    for sentence in _sentences(text):
        if _matches(sentence):
            shown = "".join(c for c in sentence if c.isprintable() or c == " ")
            shown = " ".join(shown.split())[:_LINE]
            if shown not in found:
                found.append(shown)
                if len(found) == MAX_LINES:
                    break
    return found


_HIDDEN_STYLE = re.compile(
    r"display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0(?:px|pt|em|rem|%)?\s*(?:;|$)"
    r"|opacity\s*:\s*0(?:\.0+)?\s*(?:;|$)|text-indent\s*:\s*-\d{3,}|left\s*:\s*-\d{4,}"
    r"|color\s*:\s*(?:#fff(?:fff)?|white)\b[^;]*;[^}]*background(?:-color)?\s*:\s*(?:#fff(?:fff)?|white)",
    re.IGNORECASE,
)
_SKIP = frozenset({"script", "style"})
_BLOCK = frozenset(
    """address article aside blockquote body br caption dd details div dl dt fieldset figcaption
    figure footer form h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section summary table
    tbody td tfoot th thead title tr ul""".split()
)
_VOID = frozenset(
    {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "wbr"}
)


class _Everything(HTMLParser):
    """All the text of a page, whether a person sees it or not: hidden elements, comments, and
    the words in alt, title and aria-label. Markup is split into lines at block tags. A stack
    of open tags is kept only to know when a hidden element ends; nothing is built."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.lines: list[str] = []
        self.hidden_lines: list[str] = []
        self._buf: list[str] = []
        self._stack: list[tuple[str, bool]] = []
        self._open: dict[str, int] = {}  # how many of each tag are open: a stray end tag is O(1)
        self._hidden = 0  # how many open elements are hidden: no walk of the stack
        self._skip = 0

    @property
    def _in_hidden(self) -> bool:
        return self._hidden > 0

    def _flush(self) -> None:
        text = "".join(self._buf).strip()
        self._buf.clear()
        if text:
            (self.hidden_lines if self._in_hidden else self.lines).append(text)

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in _BLOCK:
            self._flush()
        given = {k: v or "" for k, v in attrs}
        for name in ("alt", "title", "aria-label", "content"):
            value = given.get(name, "")
            if len(value) > 20 and tag in ("img", "a", "div", "span", "p", "meta", "input"):
                (self.hidden_lines if self._in_hidden else self.lines).append(value)
        if tag in _VOID:
            return
        if tag in _SKIP:
            self._skip += 1
        hidden = (
            "hidden" in given
            or given.get("aria-hidden", "").lower() == "true"
            or bool(_HIDDEN_STYLE.search(given.get("style", "")))
        )
        if hidden:
            self._flush()
        self._stack.append((tag, hidden))
        self._open[tag] = self._open.get(tag, 0) + 1
        self._hidden += hidden

    def handle_endtag(self, tag: str) -> None:
        if tag in _BLOCK:
            self._flush()
        if tag in _SKIP and self._skip:
            self._skip -= 1
        if not self._open.get(tag):
            return
        # Close the nearest open element of this name, and everything opened inside it. Each
        # element is popped once, so a page nested 40,000 deep costs 40,000 steps, not their square.
        popped_hidden = 0
        while self._stack:
            name, hidden = self._stack.pop()
            self._open[name] -= 1
            popped_hidden += hidden
            if name == tag:
                break
        if popped_hidden:
            self._flush()
        self._hidden -= popped_hidden

    def handle_data(self, data: str) -> None:
        if not self._skip:
            self._buf.append(data)

    def handle_comment(self, data: str) -> None:
        self._flush()
        self.hidden_lines.append(data)

    def close(self) -> None:
        super().close()
        self._flush()


def scan_html(markup: str) -> tuple[list[str], bool]:
    """The lines of an HTML page that address an AI, and whether any of them was hidden."""
    parser = _Everything()
    step = 1 << 20
    for start in range(0, len(markup), step):
        parser.feed(markup[start : start + step])
    parser.close()
    shown = scan("\n".join(parser.lines))
    hidden = [h for h in scan("\n".join(parser.hidden_lines)) if h not in shown]
    both = (hidden + shown)[:MAX_LINES]  # the hidden ones first: they are the more suspect
    return both, bool(hidden)


def merge(*groups: list[str]) -> list[str]:
    out: list[str] = []
    for group in groups:
        for line in group:
            if line not in out:
                out.append(line)
    return out[:MAX_LINES]
