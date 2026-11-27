"""One way to clean text from any file: one kind of line break and no control signs.

Every format goes through this, and so do titles and authors. A control sign is not writing:
NUL is refused by the database, ESC can steer a terminal, and BEL rings it. A lone half of a
UTF-16 pair (a surrogate) cannot be stored as UTF-8 at all.
"""

import re

_JUNK = re.compile("[\x00-\x08\x0e-\x1f\x7f-\x9f\ufeff\ud800-\udfff]")


def tidy(text: str) -> str:
    """One kind of line break and no control signs. Tabs and line breaks stay."""
    text = text.replace("\r\n", "\n").replace("\r", "\n").replace("\f", "\n\n").replace("\v", "\n")
    return _JUNK.sub("", text)


def one_line(text: str) -> str:
    """Tidy, then all white space folded to single spaces. For titles, names and authors."""
    return " ".join(tidy(text).split())
