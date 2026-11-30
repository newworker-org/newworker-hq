"""One way to clean text from any file: one kind of line break and no control signs.

Every format goes through this, and so do titles and authors. A control sign is not writing:
NUL is refused by the database, ESC can steer a terminal, and BEL rings it. A lone half of a
UTF-16 pair (a surrogate) cannot be stored as UTF-8 at all.

The signs that turn text around on screen go too, everywhere, passages included: the
embeddings and overrides (U+202A to U+202E) and the isolates (U+2066 to U+2069). With one, a
screen shows a person words in another order than the stored text, which is what a model
reads ("fdp.exe" shows as "exe.pdf"). Without them, Hebrew and Arabic still read right to
left: the letters carry their own direction. The marks (U+200E, U+200F, U+061C) turn nothing
around and fix where a number or a stop sits in such text, so they stay.
"""

import re
import unicodedata

_JUNK = re.compile("[\x00-\x08\x0e-\x1f\x7f-\x9f\ufeff\ud800-\udfff\u202a-\u202e\u2066-\u2069]")


# The ligature block of Unicode (U+FB00 to U+FB06): ff, fi, fl, ffi, ffl, long s t and st. A PDF
# writes "fiyat" with the single letter "ﬁ"; a search for "fiyat" then finds nothing. Only these
# seven are mapped, by Unicode's own compatibility mapping. A general NFKC would also change
# superscripts, fractions, full-width letters and more, which are not ours to change.
_LIGATURES = {
    ord(char): unicodedata.normalize("NFKC", char) for char in map(chr, range(0xFB00, 0xFB07))
}


def tidy(text: str) -> str:
    """One kind of line break, no control signs, no ligature letters. Tabs and breaks stay."""
    text = text.replace("\r\n", "\n").replace("\r", "\n").replace("\f", "\n\n").replace("\v", "\n")
    return _JUNK.sub("", text).translate(_LIGATURES)


def one_line(text: str) -> str:
    """Tidy, then all white space folded to single spaces. For titles, names and authors."""
    return " ".join(tidy(text).split())
