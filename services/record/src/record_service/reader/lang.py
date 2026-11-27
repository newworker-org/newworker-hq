"""Turkish, English or unknown. A small fixed test: no model, no network.

It counts the most common small words of each language in the first part of the text.
The letters ı, ğ and ş count for Turkish too, because English does not have them.

Too short: fewer than three of those small words. One or two can sit in a name or a quote
("Bank of the West" in a Turkish text), so they prove nothing. Three of one language and none
of the other is the least that is still more than chance, and a one-line Word file reaches it.
The letters alone never decide: a name such as "Işığın" is not a sentence.
"""

import re

from .result import Lang

_TR = frozenset(
    """
    ve bir bu için ile olarak de da daha çok gibi ancak veya olan göre kadar sonra her ne
    değil tarafından ya hem ise en ama fakat ki şu var yok olarak üzere arasında içinde
    olarak ayrıca tüm bütün bazı diğer yeni ilgili olduğu edildi yapıldı
    """.split()
)
_EN = frozenset(
    """
    the and of to in is that for with as are this by be was it from or not have has were
    which their will would can been but they we you there these those into than its also
    """.split()
)
_WORD = re.compile(r"[^\W\d_]+")
_SAMPLE_CHARS = 40_000
_ENOUGH_WORDS = 3
_CLEAR = 0.7


def guess_lang(text: str) -> tuple[Lang, float]:
    """The language and how sure the test is, from 0 to 1. Mixed or short text is unknown."""
    sample = text[:_SAMPLE_CHARS].replace("İ", "i").lower()
    tr = en = 0.0
    for word in _WORD.findall(sample):
        if word in _TR:
            tr += 1
        elif word in _EN:
            en += 1
    if tr + en < _ENOUGH_WORDS:
        return "unknown", 0.0
    tr += sum(sample.count(letter) for letter in "ığş") / 4
    total = tr + en
    share = max(tr, en) / total
    if share < _CLEAR:
        return "unknown", round(share, 2)
    return ("tr" if tr > en else "en"), round(share, 2)
