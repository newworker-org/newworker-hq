"""Finds personal data in a passage's text: T.C. kimlik numbers, IBANs, phone numbers, e-mail
addresses, car plates and payment card numbers.

Each finder is a pattern for the shape, then a check in code (check digits, lengths, the
structure of the numbering plan). No finder holds a list of real banks, operators, area codes,
provinces or domains. Pure code: no database, no network. Offsets are character offsets into
the text given (start included, end not), which is how `passage.pii` stores them.

Separators: a line break may sit inside an IBAN's groups or between a phone number's digit
groups (a wrapped line in a PDF), never inside a T.C. number or a plate, never after a phone's
trunk 0 and never between a number and the letters after it.

Glued values: a value is found when a letter, a digit or a sign touches it, by its own grammar and
check, never by a word boundary alone. An IBAN ends where its country's length ends, so letters
or digits may touch it on either side. A T.C. number, a phone and a card are digits, so only
another digit (or a "+") touching them hides them: letters and signs do not. An e-mail address
takes at most 64 characters before its @, and anything may follow its last letter. A plate keeps
its boundaries: a province and a few letters inside a word are too common.

Every pattern runs in linear time: only bounded repeats, no nested quantifiers.
"""

import json
import re
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Literal

Kind = Literal["tc_kimlik", "iban", "phone", "email", "plate", "card"]

MAX_SPANS = 500
"""The most spans one passage keeps (the contract's `piiSpans` limit)."""


@dataclass(frozen=True, slots=True)
class Span:
    kind: Kind
    start: int
    end: int


# --- IBAN: two letters, two digits, then as many more as its country's IBAN holds, compact or
# in groups of 4 ---------------------------------------------------------------------------------

# Upper, lower or mixed case: the case is folded before the length lookup and the mod 97 check,
# and the span keeps the characters as written.
_IBAN_START = re.compile(r"[A-Za-z]{2}[0-9]{2}")

# IBAN length by country code, as the SWIFT IBAN Registry publishes them (a public standard of
# formats: no banks, no bank codes). Written from the registry's known values on 6 Dec 2026, not
# copied from a fetched release: check it against the current registry PDF when it is next touched.
_IBAN_LENGTH = dict(
    (code, int(n))
    for code, n in (
        item.split(":")
        for item in (
            "AD:24 AE:23 AL:28 AT:20 AZ:28 BA:20 BE:16 BG:22 BH:22 BI:27 BR:29 BY:28 CH:21 CR:22 "
            "CY:28 CZ:24 DE:22 DJ:27 DK:18 DO:28 EE:20 EG:29 ES:24 FI:18 FK:18 FO:18 FR:27 GB:22 "
            "GE:22 GI:23 GL:18 GR:27 GT:28 HR:21 HU:28 IE:22 IL:23 IQ:23 IS:26 IT:27 JO:30 KW:30 "
            "KZ:20 LB:28 LC:32 LI:21 LT:20 LU:20 LV:21 LY:25 MC:27 MD:24 ME:22 MK:19 MN:20 MR:27 "
            "MT:31 MU:30 NI:28 NL:18 NO:15 OM:23 PK:24 PL:28 PS:29 PT:25 QA:29 RO:24 RS:22 RU:33 "
            "SA:24 SC:31 SD:18 SE:24 SI:19 SK:24 SM:27 SO:23 ST:25 SV:28 TL:23 TN:24 TR:26 UA:29 "
            "VA:22 VG:24 XK:20 YE:30"
        ).split()
    )
)


_LETTER_RUN = re.compile(r"[A-Za-z]+")


def _cases_ok(body: str) -> bool:
    """The letters after the check digits are written in one style, every run of letters alike:
    all capitals ("NWBK"), all small ("nwbk"), each run a capitalised word ("Nwbk", as autocorrect
    writes it) or each run the other way round ("nWBK", caps lock on). Letters of random case
    glued to digits are a run of words and numbers, not an IBAN."""
    up = low = title = inverted = True
    for m in _LETTER_RUN.finditer(body):
        run = m.group()
        first, rest = run[0], run[1:]
        up = up and run == run.upper()
        low = low and run == run.lower()
        title = title and first == first.upper() and rest == rest.lower()
        inverted = inverted and first == first.lower() and rest == rest.upper()
    return up or low or title or inverted


def _iban_ok(written: str, glued: bool) -> bool:
    # The exact length for the country and mod 97 decide, in any case. A candidate written glued
    # together (`glued`) must also keep one style of letters (_cases_ok): random case glued to
    # digits is a run of words and numbers. One written in groups of four is found in any case.
    if glued and not _cases_ok(written[4:]):
        return False
    compact = written.upper()
    if _IBAN_LENGTH.get(compact[:2]) != len(compact):
        return False
    moved = compact[4:] + compact[:4]
    return int(moved.translate(_IBAN_DIGITS)) % 97 == 1


# Each capital as the number mod 97 reads it: A is 10, Z is 35.
_IBAN_DIGITS = str.maketrans({chr(c): str(c - 55) for c in range(ord("A"), ord("Z") + 1)})
_IBAN_COMPACT = re.compile(r"[A-Za-z0-9]+")


def _iban_end(body: str, at: int, length: int) -> int:
    """Where the IBAN whose country code is at `at` ends: after `length` capitals and digits, one
    white space allowed before each group of 4. -1 when it is not one (shape or check)."""
    n = len(body)
    if _IBAN_COMPACT.fullmatch(body, at + 4, at + length):  # written compact: no walk needed
        return at + length if _iban_ok(body[at : at + length], True) else -1
    q, count = at + 4, 4
    while count < length:
        if count % 4 == 0 and q + 1 < n and body[q].isspace() and _IBAN_CHAR[body[q + 1]]:
            q += 1
        if q >= n or not _IBAN_CHAR[body[q]]:
            return -1
        q, count = q + 1, count + 1
    # Written in groups (a space was taken, or the walk would have ended): any case.
    return q if _iban_ok("".join(body[at:q].split()), False) else -1


def _iban_spans(body: str) -> list[Span]:
    """Each place with two capitals and two digits is read on for its country's length, whatever
    touches it on either side: the length and the mod 97 check decide. At most 34 characters
    and 8 spaces are read from each place, so the time grows with the length of the text."""
    found: list[Span] = []
    pos = 0
    while m := _IBAN_START.search(body, pos):
        at = m.start()
        length = _IBAN_LENGTH.get(body[at : at + 2].upper())
        end = -1 if length is None else _iban_end(body, at, length)
        if end < 0:
            pos = at + 1
        else:
            found.append(Span("iban", at, end))
            pos = end
    return found


# --- T.C. kimlik no: 11 digits, two check digits ---------------------------------------------

_TC = re.compile(
    r"(?<![0-9+])(?:[1-9][0-9]{10}|[1-9][0-9]{2}[^\S\r\n][0-9]{3}[^\S\r\n][0-9]{3}[^\S\r\n][0-9]{2})(?![0-9])"
)


def _tc_ok(digits: str) -> bool:
    d = [int(c) for c in digits]
    d10 = (7 * (d[0] + d[2] + d[4] + d[6] + d[8]) - (d[1] + d[3] + d[5] + d[7])) % 10
    return d[9] == d10 and d[10] == sum(d[:10]) % 10


_TC_GLUED = re.compile(r"(?<![0-9+])[0-9]{12,14}(?![0-9])")
"""A run of 12 to 14 digits: a T.C. number glued to a digit on one side or on both ("Sıra 1" read
against the T.C. column of a table). Every window of 11 digits in the run is checked; from the
first window that passes to the end of the last one is marked. Longer runs stay alone."""


def _tc_at(run: str, start: int) -> bool:
    return run[start] != "0" and _tc_ok(run[start : start + 11])


def _tc_spans(body: str) -> list[Span]:
    found = [
        Span("tc_kimlik", m.start(), m.end())
        for m in _TC.finditer(body)
        if _tc_ok("".join(m.group().split()))
    ]
    for m in _TC_GLUED.finditer(body):
        run = m.group()
        passing = [i for i in range(len(run) - 10) if _tc_at(run, i)]
        if passing:
            found.append(Span("tc_kimlik", m.start() + passing[0], m.start() + passing[-1] + 11))
    return sorted(found, key=lambda s: s.start)


# --- Phone: trunk 0, +90 or 0090 (either may stand in brackets), then 10 national digits ---

_PHONE = re.compile(
    r"(?<![0-9+])"
    r"(?:\(0(?P<a1>[2-5][0-9]{2})\)"
    r"|(?:\+90|0090|\(\+90\)|\(0090\)|0)(?:[^\S\r\n]|[.-])?(?:\((?P<a2>[2-5][0-9]{2})\)|(?P<a3>[2-5][0-9]{2})))"
    r"[\s.-]?[0-9]{3}[\s.-]?[0-9]{2}[\s.-]?[0-9]{2}(?![0-9])"
)


_PHONE_90 = re.compile(r"(?<![0-9+])90[2-5][0-9]{9}(?![0-9])")
"""The +90 form written without its plus, as WhatsApp exports and CRM fields hold it: 90, then
exactly 10 national digits starting 2 to 5, compact, with no digit or plus before and no digit
after."""


_PHONE_90_SPACED = re.compile(
    r"(?<![0-9+])(?:90(?:[^\S\r\n]{1,3}|[^\S\r\n]?[.-][^\S\r\n]?)|\(90\)(?:[^\S\r\n]{1,3}|[.-])?)"
    r"(?:\([2-5][0-9]{2}\)|[2-5][0-9]{2})"
    r"[\s.-]?[0-9]{3}[\s.-]?[0-9]{2}[\s.-]?[0-9]{2}(?![0-9])"
)
"""The same written spaced: 90, a space, dot or dash, then the 10 national digits starting 2 to 5,
grouped as a phone is ("90 528 123 45 67", "90 (528) 123 45 67"); also "(90) 528 ...", up to 3
spaces after the 90, and a dot or dash with a space on each side ("90 - 528 ..."). A line break
after the 90 stays out on purpose: a 90 ending one line and a number starting the next are too
often two things."""


def _phone_spans(body: str) -> list[Span]:
    found = [Span("phone", m.start(), m.end()) for m in _PHONE_90.finditer(body)]
    found += [Span("phone", m.start(), m.end()) for m in _PHONE_90_SPACED.finditer(body)]
    for m in _PHONE.finditer(body):
        national = re.sub(r"[^0-9]", "", m.group())
        if national.startswith("0090"):
            national = national[4:]
        elif national.startswith("90") and m.group().lstrip().startswith(("+", "(+")):
            national = national[2:]
        elif national.startswith("0"):
            national = national[1:]
        if len(national) == 10 and "2" <= national[0] <= "5":
            found.append(Span("phone", m.start(), m.end()))
    return sorted(found, key=lambda s: s.start)


# --- E-mail ------------------------------------------------------------------------------------

# The part after the @: up to 8 labels, each followed by a dot, then 2 to 24 letters.
_DOMAIN = re.compile(r"(?:[^\W_](?:[^\W_]|-){0,62}\.){1,8}[^\W\d_]{2,24}")


def _dots_ok(part: str) -> bool:
    return bool(part) and not part.startswith(".") and not part.endswith(".") and ".." not in part


def _email_spans(body: str) -> list[Span]:
    if "@" not in body:
        return []
    # From each @: back over at most 64 characters an address's first part is written in (never
    # into the address before), forward over its domain. Anything may touch either end.
    found: list[Span] = []
    done = 0
    a = body.find("@")
    while a >= 0:
        first = a
        while first > max(done, a - 64) and _LOCAL_CHAR[body[first - 1]]:
            first -= 1
        while first < a and body[first] == ".":
            first += 1
        m = _DOMAIN.match(body, a + 1) if first < a else None
        if m is not None:
            end = len(m.group().rstrip(".,")) + a + 1
            if _dots_ok(body[first:a]) and _dots_ok(body[a + 1 : end]):
                found.append(Span("email", first, end))
                done = end
        a = body.find("@", max(a + 1, done))
    return found


# --- Plate: province 01 to 81, then one of the six legal letter-and-digit shapes ---------------

_PLATE = re.compile(
    r"(?<!\w)(?:0[1-9]|[1-7][0-9]|8[01])[^\S\r\n]"
    r"(?:(?P<l1>[A-Z])[^\S\r\n]?[0-9]{4,5}|(?P<l2>[A-Z]{2})[^\S\r\n]?[0-9]{3,4}|(?P<l3>[A-Z]{3})[^\S\r\n]?[0-9]{2,3})"
    r"(?!\w)"
)
# Words that are never on a plate: units and currencies. Not a list of plates or provinces.
_NOT_A_PLATE = frozenset(
    "TL TRY YTL USD EUR GBP KDV ADT AY GB MB TB KB KG KM CM MM LT GR KW KWH HP FT ML MT TON PCS "
    "SET ADET".split()
)


def _plate_spans(body: str) -> list[Span]:
    found: list[Span] = []
    for m in _PLATE.finditer(body):
        letters = m.group("l1") or m.group("l2") or m.group("l3")
        if letters not in _NOT_A_PLATE:
            found.append(Span("plate", m.start(), m.end()))
    return found


# --- Card: 13 to 19 digits, whole or in groups split by one space or dash, Luhn check ----------

_CARD = re.compile(r"(?<![0-9+])[0-9]{13,19}(?![0-9])")
# A whole run of groups of 1 to 6 digits split by one kind of separator. A card is searched for
# inside the run, a window of at most 7 groups at a time.
_RUN = re.compile(
    r"(?<![0-9+])[0-9]{1,6}(?P<sep>-|[^\S\r\n])[0-9]{1,6}(?:(?P=sep)[0-9]{1,6})*(?![0-9])"
)
_MAX_GROUPS = 7


_DIGITS = re.compile(r"[0-9]+")
_DIGITS_ONLY = re.compile(r"[^0-9]")


def _issuer_ok(digits: str) -> bool:
    """A known issuer range with a length that issuer uses."""
    n = len(digits)
    if digits[0] == "4":  # Visa
        return n in (13, 16, 19)
    if n == 16 and (51 <= int(digits[:2]) <= 55 or 2221 <= int(digits[:4]) <= 2720):
        return True  # Mastercard
    if n == 15 and digits[:2] in ("34", "37"):
        return True  # American Express
    if n == 16 and digits[:4] == "9792":
        return True  # Troy
    if 16 <= n <= 19 and (digits[:4] == "6011" or digits[:2] in ("65", "62")):
        return True  # Discover, UnionPay
    return False


def _card_ok(digits: str) -> bool:
    """13 to 19 digits, a known issuer range and length, and the Luhn check."""
    if not 13 <= len(digits) <= 19 or not _issuer_ok(digits):
        return False
    total = 0
    for i, c in enumerate(reversed(digits)):
        n = int(c)
        if i % 2 == 1:
            n = n * 2 - 9 if n > 4 else n * 2
        total += n
    return total % 10 == 0


def _card_spans(body: str) -> list[Span]:
    found = [Span("card", m.start(), m.end()) for m in _CARD.finditer(body) if _card_ok(m.group())]
    for m in _RUN.finditer(body):
        if m.end() - m.start() >= 13:  # fewer characters cannot hold 13 digits
            found.extend(_card_in_run(body, m.start(), m.group()))
    return found


def _card_in_run(body: str, base: int, run: str) -> list[Span]:
    """Cards in a run of digit groups: from each group, the longest window that passes.

    A window has at most 7 groups and 13 to 19 digits, so each group costs at most 7 tries and
    the whole run stays linear. After a card the search goes on past its last group.
    """
    groups = [(g.start(), g.end()) for g in _DIGITS.finditer(run)]
    sizes = [e - s for s, e in groups]
    found: list[Span] = []
    i = 0
    while i < len(groups):
        hit = None
        if run[groups[i][0]] in "234569":  # the first digit of every issuer range
            total = 0
            for j in range(i, min(i + _MAX_GROUPS, len(groups))):
                total += sizes[j]
                if total > 19:
                    break
                if total >= 13:
                    digits = _DIGITS_ONLY.sub("", run[groups[i][0] : groups[j][1]])
                    if _card_ok(digits):
                        hit = j  # keep going: a longer window that passes wins
        if hit is None:
            i += 1
        else:
            found.append(Span("card", base + groups[i][0], base + groups[hit][1]))
            i = hit + 1
    return found


_FINDERS = (_iban_spans, _tc_spans, _phone_spans, _email_spans, _plate_spans, _card_spans)


_LETTER = re.compile(r"[A-Za-z]")


def _all_spans(body: str) -> list[Span]:
    """Every span any finder marks, as each finder gives it, in the finders' order: spans of two
    finders may overlap. (An IBAN and a plate hold a Latin letter: without one, they are not
    looked for. That changes nothing found, only the time the touching search takes.)"""
    if _LETTER.search(body):
        return [span for finder in _FINDERS for span in finder(body)]
    return [*_tc_spans(body), *_phone_spans(body), *_email_spans(body), *_card_spans(body)]


# --- Values that touch ------------------------------------------------------------------------
#
# Each finder wants a boundary on each side of a value: no letter or digit may touch it. So two
# values written with no space between them ("0528 123 45 67ornek@example.com") hide each other:
# one is cut short, or neither is found. `find` does not lean on those boundaries alone:
#   1. A chain is two values or more, each whole when read alone, written one after the other
#      with nothing between them, where the first starts where its finder lets a value start and
#      the last ends where its finder lets a value end. A value any finder found counts as such a
#      start and end too. Every chain is found, in one walk along the text: forward, the places a
#      chain can reach; back, the places from which a chain can reach its end. Only the few places
#      where a value can start are looked at, and each only once, so the time grows with the
#      length of the text, whatever the text holds. Both ends must be values, so a long number is
#      not cut into a card and a leftover.
#   2. Where two values overlap, the earlier kind wins; a loser that reaches past every winner
#      joins the winner it overlaps, so no character any finder marked is left out. A joined span
#      takes the kind of its longest part (the earlier kind, then the earlier start, on a tie).
#   3. Where a value it found touches a character that is not white space and not inside
#      another value of the pass, blanking the value
#      gives that character a boundary it did not have. So it runs again, with every value found
#      blanked, over the text around those values, until a pass finds none that touches. If
#      MAX_PASSES passes still find one, the whole text is one value.
# The same steps, in the same order, are in the access service's copy (finders.ts), which counts
# in code points as this file does; eval/pii/parity.ornek.json holds the two equal.

MAX_PASSES = 8
"""Passes over one text before the whole text is marked."""
_AROUND = 600
"""A later pass looks again only this far around each value of the pass before that touched a
character that is not white space: only there did blanking give a value a new boundary."""
_BLANK = "•"
"""What stands in a value's place for the next pass: not a letter, a digit or white space."""
_KIND_ORDER: dict[str, int] = {
    "iban": 0,
    "tc_kimlik": 1,
    "phone": 2,
    "email": 3,
    "plate": 4,
    "card": 5,
}


class _Chars(dict[str, bool]):
    """A class of characters, as one pattern takes them: `chars[c]` is True when `c` is in it.
    ASCII is read from a table; any other character is matched, and not kept."""

    def __init__(self, pattern: str) -> None:
        self.pattern = re.compile(pattern)
        super().__init__((chr(i), self.pattern.match(chr(i)) is not None) for i in range(128))

    def __missing__(self, c: str) -> bool:
        return self.pattern.match(c) is not None


# The character before a value that hides its start from its finder (the finder's lookbehind),
# and the character after it that hides its end (the finder's lookahead).
# (Nothing hides an IBAN, and nothing after an e-mail address hides its end.)
_NOTHING = r"(?!)"
_BEFORE: dict[str, _Chars] = {
    "iban": _Chars(_NOTHING),
    "tc_kimlik": _Chars(r"[0-9+]"),
    "phone": _Chars(r"[0-9+]"),
    "email": _Chars(r"[\w.%+-]"),
    "plate": _Chars(r"\w"),
    "card": _Chars(r"[0-9+]"),
}
_AFTER: dict[str, _Chars] = {
    "iban": _Chars(_NOTHING),
    "tc_kimlik": _Chars(r"[0-9]"),
    "phone": _Chars(r"[0-9]"),
    "email": _Chars(_NOTHING),
    "plate": _Chars(r"\w"),
    "card": _Chars(r"[0-9]"),
}
_IBAN_CHAR = _Chars(r"[A-Za-z0-9]")
# A place where a value other than an e-mail may start with its own boundary before it: the head
# of a T.C. number, a phone, a plate, an IBAN or a card (whole, or its first group).
# (A head after a letter is a place too: _BEFORE then says which kinds may start there.)
_HEAD = re.compile(
    r"(?<![0-9])(?="
    r"[1-9][0-9]{10}|[1-9][0-9]{2}[^\S\r\n][0-9]{3}[^\S\r\n][0-9]{3}[^\S\r\n][0-9]{2}"
    r"|\(0[2-5]|(?:\+90|0090|\(\+90\)|\(0090\)|0)(?:[^\S\r\n]|[.-])?\(?[2-5]|90[2-5]|90(?:[^\S\r\n]{1,3}|[^\S\r\n]?[.-][^\S\r\n]?)\(?[2-5]"
    r"|\(90\)(?:[^\S\r\n]{1,3}|[.-])?\(?[2-5]"
    r"|(?:0[1-9]|[1-7][0-9]|8[01])[^\S\r\n][A-Z]"
    r"|[234569][0-9]{12}|[234569][0-9]{0,5}(?:-|[^\S\r\n])[0-9])"
    r"|(?=[A-Za-z]{2}[0-9]{2})"
)
_STARTS = frozenset("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ+(")
# A small letter starts a value only as an IBAN's head (two letters, two digits): only there is it
# a place to look, so prose in small letters adds none (_iban_at in _touching; finders.ts, ibanAt).
_SMALL = frozenset("abcdefghijklmnopqrstuvwxyz")
_AT = re.compile(r"@")
_LOCAL_CHAR = _Chars(r"[\w.%+-]")
_LOCAL_RUN = re.compile(r"[\w.%+-]{0,64}")
_LABEL_CHAR = _Chars(r"[^\W_]")
_TLD_CHAR = _Chars(r"[^\W\d_]")
_TC_WHOLE = re.compile(r"[1-9][0-9]{10}")
_TC_GROUPED = re.compile(r"[1-9][0-9]{2}[^\S\r\n][0-9]{3}[^\S\r\n][0-9]{3}[^\S\r\n][0-9]{2}")
_PHONE_HEAD = re.compile(
    r"\(0[2-5]|(?:\+90|0090|\(\+90\)|\(0090\)|0)(?:[^\S\r\n]|[.-])?\(?[2-5]|90[2-5]|90(?:[^\S\r\n]{1,3}|[^\S\r\n]?[.-][^\S\r\n]?)\(?[2-5]"
    r"|\(90\)(?:[^\S\r\n]{1,3}|[.-])?\(?[2-5]"
)
_PHONE_CHARS = re.compile(r"[0-9.()+\s-]*")
_PLATE_HEAD = re.compile(r"(?:0[1-9]|[1-7][0-9]|8[01])[^\S\r\n][A-Z]")
_IBAN_HEAD = re.compile(r"[A-Za-z]{2}[0-9]{2}")


def _is_card_sep(c: str) -> bool:
    return c == "-" or (c.isspace() and c not in "\r\n")


def _anywhere(q: int) -> bool:
    return True


def _whole(finder: Callable[[str], list[Span]], piece: str) -> bool:
    """`piece`, read alone, is one value of the finder's kind, from its first character to its
    last."""
    return any(s.start == 0 and s.end == len(piece) for s in finder(piece))


def _tc_ends(body: str, p: int, keep: Callable[[int], bool]) -> list[int]:
    """Where a T.C. number that starts at p ends, read alone."""
    for pattern in (_TC_WHOLE, _TC_GROUPED):
        m = pattern.match(body, p)
        if m and keep(m.end()) and _tc_ok("".join(m.group().split())):
            return [m.end()]
    return []


def _phone_ends(body: str, p: int, keep: Callable[[int], bool]) -> list[int]:
    """Where a phone number that starts at p ends, read alone: after its 11th, 12th or 14th digit
    (0, +90, 90 or 0090 and ten more), within the 24 characters a phone is written in ("(90)   (528)
    123 45 67" is 22)."""
    if not _PHONE_HEAD.match(body, p):
        return []
    stretch = _PHONE_CHARS.match(body, p, min(len(body), p + 24))
    last = p if stretch is None else stretch.end()
    out: list[int] = []
    digits = 0
    for q in range(p, last):
        if "0" <= body[q] <= "9":
            digits += 1
            if digits in (11, 12, 14) and keep(q + 1) and _whole(_phone_spans, body[p : q + 1]):
                out.append(q + 1)
    return out


def _plate_ends(body: str, p: int, keep: Callable[[int], bool]) -> list[int]:
    """Where a plate that starts at p ends, read alone: 8 to 10 characters on."""
    if not _PLATE_HEAD.match(body, p):
        return []
    return [
        q
        for q in range(p + 8, min(len(body), p + 10) + 1)
        if keep(q) and _whole(_plate_spans, body[p:q])
    ]


def _iban_ends(body: str, p: int, keep: Callable[[int], bool]) -> list[int]:
    """Where an IBAN that starts at p ends, read alone: after as many letters and digits as its
    country's IBAN holds, one white space allowed before each group of 4."""
    if not _IBAN_HEAD.match(body, p):
        return []
    length = _IBAN_LENGTH.get(body[p : p + 2].upper())
    if length is None:
        return []
    # The same reading as _iban_spans: read alone, the piece from p to q is one IBAN.
    q = _iban_end(body, p, length)
    return [q] if q >= 0 and keep(q) else []


def _card_ends(body: str, p: int, keep: Callable[[int], bool]) -> list[int]:
    """Where a card that starts at p ends, read alone: 13 to 19 digits written whole, or groups
    of 1 to 6 digits split by one separator, at most 7 groups, holding 13 to 19 digits (the last
    group may be the first digits of a longer run, which the next value goes on from)."""
    if body[p] not in "234569":
        return []
    n = len(body)
    # A run is read at most 20 digits on, and a group 7: no card needs more to be told apart.
    run = _DIGITS.match(body, p, p + 20)
    end = p if run is None else run.end()
    out: list[int] = []
    if end - p >= 13:
        for q in range(p + 13, min(p + 19, end) + 1):
            if keep(q) and _card_ok(body[p:q]):
                out.append(q)
        return out
    if end - p > 6 or end + 1 >= n or not _is_card_sep(body[end]):
        return out
    sep, digits, at = body[end], body[p:end], end
    for _ in range(_MAX_GROUPS - 1):
        if at >= n or body[at] != sep:
            break
        group = _DIGITS.match(body, at + 1, at + 8)
        if group is None:
            break
        a, b = group.start(), group.end()
        for k in range(1, min(6, b - a) + 1):
            if 13 <= len(digits) + k <= 19 and keep(a + k) and _card_ok(digits + body[a : a + k]):
                out.append(a + k)
        if b - a > 6:
            break
        digits += body[a:b]
        if len(digits) >= 19:
            break
        at = b
    return out


_ENDS: tuple[tuple[Kind, str, Callable[[str, int, Callable[[int], bool]], list[int]]], ...] = (
    # (kind, the characters a value of that kind may start with, where it ends; only the ends
    # that `keep` takes are checked)
    ("iban", "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz", _iban_ends),
    ("tc_kimlik", "123456789", _tc_ends),
    ("phone", "(+09", _phone_ends),
    ("plate", "012345678", _plate_ends),
    ("card", "234569", _card_ends),
)


def _touching(body: str, found: Sequence[Span]) -> list[Span]:
    """The values of every chain (see 1. above). `found` is what the finders found in `body`."""
    n = len(body)
    has_at = "@" in body
    if not has_at and sum(map(body.count, "0123456789")) < 4:
        return []

    domains: dict[int, list[int]] = {}

    def domain_ends(a: int) -> list[int]:
        """Where an e-mail whose @ is at a may end, read alone: up to 8 labels of letters, digits
        and dashes, each followed by a dot, then 2 to 24 letters."""
        if a in domains:
            return domains[a]
        out: list[int] = []
        labels, length, letters = 0, 0, True
        for i in range(a + 1, n):
            c = body[i]
            if c == ".":
                if length == 0 or labels == 8:
                    break
                labels, length, letters = labels + 1, 0, True
            elif _LABEL_CHAR[c] or (c == "-" and length > 0):
                length += 1
                if length > 63:
                    break
                letters = letters and _TLD_CHAR[c]
                if labels and letters and 2 <= length <= 24:
                    out.append(i + 1)
            else:
                break
        domains[a] = out
        return out

    # Where an e-mail may start: each place of the run of characters an address's first part is
    # written in, at most 64 before its @. The run's first place is a start with its own boundary.
    mail_from = [-1] * (n + 1) if has_at else []
    todo = bytearray(n + 1)
    if has_at:
        backwards = body[::-1]
        for m in _AT.finditer(body):
            a = m.start()
            local = _LOCAL_RUN.match(backwards, n - a)
            first = a - (0 if local is None else local.end() - local.start())
            mail_from[first:a] = [a] * (a - first)
            if first < a and (first == 0 or not _LOCAL_CHAR[body[first - 1]]) and domain_ends(a):
                todo[first] = 1
    for m in _HEAD.finditer(body):
        todo[m.start()] = 1

    def iban_at(q: int) -> bool:
        """A small letter at q is the head of an IBAN (two letters, two digits)."""
        return body[q] in _SMALL and _IBAN_HEAD.match(body, q) is not None

    def can_start(q: int) -> bool:
        """A value may start at q (with no boundary before it)."""
        return q < n and (body[q] in _STARTS or iban_at(q) or (has_at and mail_from[q] >= 0))

    def ends_free(q: int, kind: str) -> bool:
        """A value of this kind may end at q with its own boundary after it."""
        return q >= n or not _AFTER[kind][body[q]]

    # A place that a chain reaches (a value ends there that starts where a chain may start), and
    # a place from which a chain reaches its end. A value a finder found is both.
    reach = bytearray(n + 1)
    goes = bytearray(n + 1)
    for s in found:
        reach[s.end] = 1
        todo[s.end] = 1
        goes[s.start] = 1

    # Forward: every place where a value may start, in order, with the values that start there.
    # A place no chain reaches keeps only the values that start with their own boundary and are
    # followed by a place where another may start: no other could be part of a chain.
    nodes: list[tuple[int, list[tuple[int, Kind]], list[int]]] = []
    p = todo.find(1)
    while 0 <= p < n:
        reached = reach[p]
        before = body[p - 1] if p else ""
        values: list[tuple[int, Kind]] = []
        c = body[p]
        if c in _STARTS or iban_at(p):
            keep = _anywhere if reached else can_start
            # A card in groups may start at any group of a run (_card_in_run).
            in_run = p > 1 and _is_card_sep(before) and "0" <= body[p - 2] <= "9"
            for kind, firsts, ends in _ENDS:
                if c not in firsts:
                    continue
                if not reached and before and _BEFORE[kind][before]:
                    if not (kind == "card" and in_run):
                        continue
                for q in ends(body, p, keep):
                    values.append((q, kind))
                    reach[q] = 1
                    todo[q] = 1
        mails: list[int] = []
        a = mail_from[p] if has_at else -1
        if (
            a >= 0
            and (reached or not before or not _BEFORE["email"][before])
            and domain_ends(a)
            and _dots_ok(body[p:a])
        ):
            mails = [q for q in domain_ends(a) if reached or can_start(q)]
            for q in mails:
                reach[q] = 1
                todo[q] = 1
        if values or mails:
            nodes.append((p, values, mails))
        p = todo.find(1, p + 1)

    # Back: from each place, does a chain reach its end?
    for p, values, mails in reversed(nodes):
        if goes[p]:
            continue
        if any(goes[q] or ends_free(q, kind) for q, kind in values) or any(
            goes[q] or ends_free(q, "email") for q in mails
        ):
            goes[p] = 1

    # The values on a chain: those that a chain reaches, or that start one, and from whose end a
    # chain goes on; and those that a chain reaches and that end with their own boundary.
    out: list[Span] = []
    for p, values, mails in nodes:
        reached = reach[p]
        for q, kind in values:
            if goes[q] or (reached and ends_free(q, kind)):
                out.append(Span(kind, p, q))
        taken = [q for q in mails if goes[q] or (reached and ends_free(q, "email"))]
        if taken:
            out.append(Span("email", p, max(taken)))
    return out


def _one_pass(body: str) -> list[Span]:
    """The values of one pass, sorted by start, never overlapping (see 2. above)."""
    found = _all_spans(body)
    touching = sorted(_touching(body, found), key=lambda s: (_KIND_ORDER[s.kind], s.start, s.end))
    taken = bytearray(len(body))
    kept: list[Span] = []
    lost: list[Span] = []
    for span in [*touching, *found]:
        if taken.find(1, span.start, span.end) == -1:
            taken[span.start : span.end] = b"\x01" * (span.end - span.start)
            kept.append(span)
        else:
            lost.append(span)
    # A loser that reaches past the winners joins the winner it overlaps.
    wider = [s for s in lost if taken.find(0, s.start, s.end) != -1]
    if not wider:
        return sorted(kept, key=lambda s: s.start)
    out: list[Span] = []
    group: list[Span] = []
    reach = -1
    for s in sorted([*kept, *wider], key=lambda s: (s.start, s.end)):
        if group and s.start >= reach:
            out.append(_joined(group))
            group = []
        group.append(s)
        reach = max(reach, s.end) if len(group) > 1 else s.end
    out.append(_joined(group))
    return out


def _joined(group: list[Span]) -> Span:
    """One span over a group of overlapping spans, of the kind of its longest part (on a tie, the
    earlier kind, then the earlier start): parts of one kind keep it."""
    if len(group) == 1:
        return group[0]
    longest = min(group, key=lambda s: (s.start - s.end, _KIND_ORDER[s.kind], s.start))
    return Span(longest.kind, min(s.start for s in group), max(s.end for s in group))


# An id written as a UUID: 8-4-4-4-12 hex digits with a version digit 1 to 8 and a variant
# digit 8, 9, a or b (what gen_random_uuid() makes), no hex digit touching either end. The markers
# matter: a card written 4-4-4-4 fits a plain 8-4-4-4-12 shape, and must stay found. The digit
# groups inside it can pass a card or T.C. check by chance (about 1 in 1,500 random ids), so
# nothing inside one is a personal value.
_UUID = re.compile(
    r"(?<![0-9A-Fa-f])[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[1-8][0-9A-Fa-f]{3}-[89ABab][0-9A-Fa-f]{3}-[0-9A-Fa-f]{12}(?![0-9A-Fa-f])"
)


def find(body: str, *, passes: int = MAX_PASSES) -> list[Span]:
    """Every personal value in `body`, sorted by start, never overlapping, at most 500.

    When two finders mark the same place, the earlier kind wins (iban, tc_kimlik, phone, email,
    plate, card). Values that touch with no space between them are found too (see "Values that
    touch" above). `passes` is for tests: how many passes before the whole text is marked.
    """
    n = len(body)
    ids = [m.span() for m in _UUID.finditer(body)]

    def outside_ids(spans: Sequence[Span]) -> list[Span]:
        # A span that lies wholly inside a UUID is not a value (finders.ts, `outsideIds`).
        return [s for s in spans if not any(lo <= s.start and s.end <= hi for lo, hi in ids)]

    found = outside_ids(_one_pass(body))
    spans = list(found)
    work = body
    touched = _touching_ones(work, found)
    for _ in range(passes - 1):
        if not touched:
            break
        work = _blanked(work, found)
        found = []
        for low, high in _around(touched, n):
            part = [Span(s.kind, low + s.start, low + s.end) for s in _one_pass(work[low:high])]
            for s in outside_ids(part):
                if (low > 0 and s.start == low) or (high < n and s.end == high):
                    continue
                found.append(s)
        spans.extend(found)
        touched = _touching_ones(work, found)
    if touched:
        first = min(spans, key=lambda s: s.start)
        return [Span(first.kind, 0, n)]
    spans.sort(key=lambda s: s.start)
    return spans[:MAX_SPANS]


def _around(spans: Sequence[Span], n: int) -> list[tuple[int, int]]:
    """The stretches of text within _AROUND of the spans, merged where they meet."""
    out: list[tuple[int, int]] = []
    for s in sorted(spans, key=lambda s: s.start):
        low, high = max(0, s.start - _AROUND), min(n, s.end + _AROUND)
        if out and low <= out[-1][1]:
            out[-1] = (out[-1][0], max(out[-1][1], high))
        else:
            out.append((low, high))
    return out


def _touching_ones(body: str, found: Sequence[Span]) -> list[Span]:
    """The spans of `found` that touch a character that is not white space and lies outside every
    span of `found`: blanking the span gives that character a boundary it did not have, so the
    next pass may find more. A neighbour inside another span of the same pass is blanked too,
    which frees nothing between them, so it does not count."""
    n = len(body)
    cover = bytearray(n)
    for s in found:
        cover[s.start : s.end] = b"\x01" * (s.end - s.start)

    def free(i: int) -> bool:
        return 0 <= i < n and not cover[i] and not body[i].isspace()

    return [s for s in found if free(s.start - 1) or free(s.end)]


def _blanked(body: str, spans: Sequence[Span]) -> str:
    out: list[str] = []
    at = 0
    for s in spans:
        out.append(body[at : s.start])
        out.append(_BLANK * (s.end - s.start))
        at = s.end
    out.append(body[at:])
    return "".join(out)


def as_json(spans: Sequence[Span]) -> str | None:
    """The `passage.pii` value: a JSON list of {kind, start, end}, or None for no span."""
    if not spans:
        return None
    return json.dumps(
        [{"kind": s.kind, "start": s.start, "end": s.end} for s in spans],
        separators=(",", ":"),
    )


def mask(body: str, spans: Sequence[Span]) -> str:
    """`body` with each span replaced by a bullet for each character: same length."""
    out: list[str] = []
    at = 0
    for s in sorted(spans, key=lambda s: s.start):
        out.append(body[at : s.start])
        out.append("•" * (s.end - s.start))
        at = s.end
    out.append(body[at:])
    return "".join(out)
