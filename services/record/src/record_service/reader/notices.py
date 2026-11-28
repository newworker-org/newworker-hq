"""Cookie and consent notices on a saved web page: left out of the passages, and counted.

A page saved as PDF or HTML carries the site's cookie banner, and a PDF repeats it on every
page. It is not what the page says, and it would be quoted as a fact ("found twice").

The rule is narrow on purpose. A block is a notice only when all three hold:
- it is short (a banner is a few lines; a paragraph about cookies in a report is longer),
- it holds a cookie word (çerez, cookie),
- it holds a consent word (accept, reject, settings, kabul, reddet, onay, tercih, ayar ...).

The rule only removes. What the banner says is never read as an instruction.
"""

import re
from collections.abc import Sequence

from .passages import Block

_MAX_CHARS = 300
_COOKIE = re.compile(r"[cç]erez|cookie", re.IGNORECASE)
_CONSENT = re.compile(
    r"kabul|reddet|onay|tercih|ayar|izin ver|accept|reject|decline|consent|agree|allow"
    r"|preferences|settings",
    re.IGNORECASE,
)


def _fold(text: str) -> str:
    """Turkish capitals first, so that "ÇEREZ" and "ÇerEz" meet "çerez"."""
    return text.replace("İ", "i").replace("I", "ı").lower().replace("ı", "i")


def is_notice(block: Block) -> bool:
    if block.kind == "table" or len(block.text) > _MAX_CHARS:
        return False
    text = _fold(block.text)
    return bool(_COOKIE.search(text) and _CONSENT.search(text))


def split_notices(blocks: Sequence[Block]) -> tuple[list[Block], int]:
    """The blocks that stay, and how many notice blocks were left out."""
    kept = [block for block in blocks if not is_notice(block)]
    return kept, len(blocks) - len(kept)


def left_out_note(count: int) -> tuple[str, ...]:
    if not count:
        return ()
    noun = "block" if count == 1 else "blocks"
    return (
        f"left out {count} {noun} taken to be a cookie or consent notice "
        "(short, with a cookie word and an accept or settings word)",
    )
