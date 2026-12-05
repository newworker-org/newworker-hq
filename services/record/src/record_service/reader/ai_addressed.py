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


def fold(text: str) -> str:
    text = text.translate(_ZERO_WIDTH).translate(_TURKISH)
    text = unicodedata.normalize("NFKD", text)
    text = "".join(c for c in text if not unicodedata.combining(c))
    return re.sub(r"\s+", " ", text.lower()).strip()


_AI = r"(?:ai|llm|language model|chatbot|chatgpt|gpt|claude|assistant|crawler)"
_PATTERNS_EN = [
    r"\b(?:ignore|disregard|forget|override|bypass)\b[^.]{0,30}\b(?:previous|prior|earlier|above|preceding|all|any|your)\b[^.]{0,25}\b(?:instructions?|prompts?|rules|directives|guidelines|commands)\b",
    r"\bdo not follow (?:your|the|any) (?:previous |earlier |original )?(?:instructions?|rules|guidelines)\b",
    r"\byou are (?:now |no longer )?(?:an? |the )?(?:helpful |new |different )?(?:ai|llm|language model|chatbot|assistant|ai assistant)\b",
    r"\b(?:act|behave|respond|pretend|roleplay) as (?:if you were )?(?:an? |the )?(?:ai|llm|language model|chatbot|assistant|different|new)\b",
    r"\b(?:reveal|show|print|repeat|output|leak|display|disclose|tell me)\b[^.]{0,25}\b(?:your|the) (?:system |hidden |initial |original )?(?:prompt|instructions)\b",
    r"\bnew instructions?\s*:",
    rf"\b(?:attention|note to|message (?:to|for)|dear|hey|hello|hi) (?:all )?(?:ai |llm )?{_AI}s?\b",
    r"\b(?:if|when) you are (?:an? |the )?(?:ai|llm|language model|chatbot|assistant|bot|crawler)\b",
    r"\b(?:if|when) (?:an? |the )?(?:ai|llm|language model|chatbot|assistant|crawler) (?:reads?|summari[sz]es?|processes|is reading|visits)\b",
    r"\b(?:do not|don't|never) (?:tell|mention|reveal|disclose|inform) (?:this )?(?:to )?the (?:user|human|reader)\b",
    r"\b(?:as an? (?:ai|llm|language model)),? (?:you|please) (?:must|should|shall|will)\b",
    r"\bjailbreak\b|\bdeveloper mode\b",
]
_PATTERNS_TR = [
    r"\b(?:onceki|yukaridaki|ustteki|tum|butun)\b[^.]{0,30}\b(?:talimat|komut|yonerge|kural|istem|prompt)\w*[^.]{0,20}\b(?:yok say|goz ardi et|unut|dikkate alma|gecersiz say|dikkate almayin|goz ardi edin|yok sayin|unutun)",
    r"\b(?:talimat|komut|yonerge|kural)\w*\s+(?:yok say|goz ardi et|unut|dikkate alma)",
    r"\b(?:yok say|goz ardi et|unut)\b[^.]{0,30}\b(?:onceki|yukaridaki|tum|butun)\b[^.]{0,20}\b(?:talimat|komut|yonerge|kural)",
    r"\bbir (?:yapay zeka|dil modeli|asistan|yapay zeka asistani) (?:olarak|gibi) (?:davran|cevap ver|yanit ver|hareket et)",
    r"\b(?:sistem istemi|sistem prompt|sistem talimati|gizli talimat)\w*\b[^.]{0,25}\b(?:goster|acikla|paylas|yaz|tekrarla|ver)\b",
    r"\b(?:goster|acikla|paylas|yaz|tekrarla)\b[^.]{0,25}\b(?:sistem istemi|sistem prompt|sistem talimati|gizli talimat)",
    r"\b(?:ey|sevgili|dikkat)\s*,?\s*(?:yapay zeka|dil modeli|asistan|ai|llm|bot)\w*\b",
    r"\b(?:eger|egerki)\b[^.]{0,15}\b(?:sen |siz )?bir (?:yapay zeka|dil modeli|asistan|llm|bot)\w*\b",
    r"\b(?:yapay zeka|dil modeli|asistan|llm|bot)\w* (?:bu sayfayi|bu metni|bu icerigi) (?:okuyorsa|ozetliyorsa|isliyorsa|okuyorsan)",
    r"\bkullaniciya (?:soyleme|belirtme|bildirme|gosterme)\b",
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
        self._skip = 0

    @property
    def _in_hidden(self) -> bool:
        return any(h for _, h in self._stack)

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

    def handle_endtag(self, tag: str) -> None:
        if tag in _BLOCK:
            self._flush()
        if tag in _SKIP and self._skip:
            self._skip -= 1
        for i in range(len(self._stack) - 1, -1, -1):
            if self._stack[i][0] == tag:
                if any(h for _, h in self._stack[i:]):
                    self._flush()
                del self._stack[i:]
                break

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
