"""Finds personal data in a passage's text: T.C. kimlik numbers, IBANs, phone numbers, e-mail
addresses, car plates and payment card numbers.

Each finder is a pattern for the shape, then a check in code (check digits, lengths, the
structure of the numbering plan). No finder holds a list of real banks, operators, area codes,
provinces or domains. Pure code: no database, no network. Offsets are character offsets into
the text given (start included, end not), which is how `passage.pii` stores them.

Separators: a line break may sit inside an IBAN's groups or between a phone number's digit
groups (a wrapped line in a PDF), never inside a T.C. number or a plate, never after a phone's
trunk 0 and never between a number and the letters after it.

Every pattern runs in linear time: only bounded repeats, no nested quantifiers.
"""

import heapq
import json
import re
from collections.abc import Sequence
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


# --- IBAN: two letters, two digits, 11 to 30 more, compact or in groups of 4 ----------------

_IBAN = re.compile(r"(?<![^\W_])[A-Z]{2}[0-9]{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,3})?")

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


def _iban_ok(compact: str) -> bool:
    if _IBAN_LENGTH.get(compact[:2]) != len(compact):
        return False
    moved = compact[4:] + compact[:4]
    return int("".join(str(int(c, 36)) for c in moved)) % 97 == 1


def _iban_spans(body: str) -> list[Span]:
    found: list[Span] = []
    pos = 0
    while m := _IBAN.search(body, pos):
        text = m.group()
        # A following capital word can join the match: try it shorter, by whole trailing
        # groups, down to 15 characters.
        ends = [i for i in range(len(text) - 1, 0, -1) if text[i].isspace()]
        pos = m.start() + 1  # on failure, every later start is tried too
        for cut in [len(text), *ends]:
            compact = "".join(text[:cut].split())
            if len(compact) < 15:
                break
            after = body[m.start() + cut : m.start() + cut + 1]
            if (after == "" or not after.isalnum()) and _iban_ok(compact):
                found.append(Span("iban", m.start(), m.start() + cut))
                pos = m.start() + cut
                break
    return found


# --- T.C. kimlik no: 11 digits, two check digits ---------------------------------------------

_TC = re.compile(
    r"(?<![^\W_]|\+)(?:[1-9][0-9]{10}|[1-9][0-9]{2}[^\S\r\n][0-9]{3}[^\S\r\n][0-9]{3}[^\S\r\n][0-9]{2})(?![0-9])"
)


def _tc_ok(digits: str) -> bool:
    d = [int(c) for c in digits]
    d10 = (7 * (d[0] + d[2] + d[4] + d[6] + d[8]) - (d[1] + d[3] + d[5] + d[7])) % 10
    return d[9] == d10 and d[10] == sum(d[:10]) % 10


def _tc_spans(body: str) -> list[Span]:
    return [
        Span("tc_kimlik", m.start(), m.end())
        for m in _TC.finditer(body)
        if _tc_ok("".join(m.group().split()))
    ]


# --- Phone: trunk 0, +90 or 0090, then 10 national digits starting 2 to 5 --------------------

_PHONE = re.compile(
    r"(?<![^\W_]|\+)"
    r"(?:\(0(?P<a1>[2-5][0-9]{2})\)"
    r"|(?:\+90|0090|0)(?:[^\S\r\n]|[.-])?(?:\((?P<a2>[2-5][0-9]{2})\)|(?P<a3>[2-5][0-9]{2})))"
    r"[\s.-]?[0-9]{3}[\s.-]?[0-9]{2}[\s.-]?[0-9]{2}(?![0-9])"
)


def _phone_spans(body: str) -> list[Span]:
    found: list[Span] = []
    for m in _PHONE.finditer(body):
        national = re.sub(r"[^0-9]", "", m.group())
        if national.startswith("0090"):
            national = national[4:]
        elif national.startswith("90") and m.group().lstrip().startswith("+"):
            national = national[2:]
        elif national.startswith("0"):
            national = national[1:]
        if len(national) == 10 and "2" <= national[0] <= "5":
            found.append(Span("phone", m.start(), m.end()))
    return found


# --- E-mail ------------------------------------------------------------------------------------

_EMAIL = re.compile(
    r"(?<![\w.%+-])[\w.%+-]{1,64}@"
    r"(?:[^\W_](?:[^\W_]|-){0,62}\.){1,8}[^\W\d_]{2,24}(?![\w-])"
)


def _dots_ok(part: str) -> bool:
    return bool(part) and not part.startswith(".") and not part.endswith(".") and ".." not in part


def _email_spans(body: str) -> list[Span]:
    if "@" not in body:
        return []
    found: list[Span] = []
    for m in _EMAIL.finditer(body):
        text = m.group().rstrip(".,")
        local, _, domain = text.partition("@")
        if _dots_ok(local) and _dots_ok(domain):
            found.append(Span("email", m.start(), m.start() + len(text)))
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

_CARD = re.compile(r"(?<![\w+-])[0-9]{13,19}(?!\w)")
# A whole run of groups of 1 to 6 digits split by one kind of separator. A card is searched for
# inside the run, a window of at most 7 groups at a time.
_RUN = re.compile(
    r"(?<![\w+-])[0-9]{1,6}(?P<sep>-|[^\S\r\n])[0-9]{1,6}(?:(?P=sep)[0-9]{1,6})*(?!\w)"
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


_CAPITAL = re.compile(r"[A-Z]")


def _all_spans(body: str) -> list[Span]:
    """Every span any finder marks, as each finder gives it, in the finders' order: spans of two
    finders may overlap. (An IBAN and a plate hold a capital: without one, they are not looked
    for. That changes nothing found, only the time the touching search takes.)"""
    if _CAPITAL.search(body):
        return [span for finder in _FINDERS for span in finder(body)]
    return [*_tc_spans(body), *_phone_spans(body), *_email_spans(body), *_card_spans(body)]


# --- Values that touch ------------------------------------------------------------------------
#
# Each finder wants a boundary on each side of a value: no letter or digit may touch it. So two
# values written with no space between them ("0528 123 45 67ornek@example.com") hide each other:
# one is cut short, or neither is found. `find` does not lean on those boundaries alone:
#   1. At each place p where two characters touch and a value may end on the left and begin on
#      the right, it cuts the text at p. A value that ends at p, followed by a value that starts
#      at p (or a run of values, each whole on its own, ending in one that starts where the text
#      lets it), are values that touch. Both sides must be values, so a long number is not cut
#      into a card and a leftover.
#   2. Where two values overlap, the earlier kind wins; a loser that reaches past every winner
#      joins the winner it overlaps, so no character any finder marked is left out.
#   3. Where a value it found touches a character that is not white space, blanking the value
#      gives that character a boundary it did not have. So it runs again, with every value found
#      blanked, over the text around those values, until a pass finds none that touches. If
#      MAX_PASSES passes still find one, the whole text is one value.
# The places it cuts at are only those where a value of some kind may end and another start:
# each kind has its head (where it may begin) and its length, so a page of plain numbers stays
# quick. The same steps, in the same order and with the same windows (counted in characters),
# are in the access service's copy (finders.ts); eval/pii/parity.ornek.json holds the two equal.

MAX_PASSES = 8
"""Passes over one text before the whole text is marked."""
_LONGEST = 254
"""The longest e-mail address the touching search looks for (the longest a mail system takes)."""
_NEAR = 48
"""A window for the values other than an e-mail: the longest, an IBAN in groups, is 43."""
_FAR = _LONGEST + 2
_LOCAL = 65
"""An e-mail starts at most 64 characters before its @."""
_AROUND = 600
"""A later pass looks again only this far around each value of the pass before that touched a
character that is not white space: only there did blanking give a value a new boundary."""
_LONGEST_RUN = 8
"""Values in a run of touching values, each whole on its own, taken in one pass."""
_BLANK = "\u2022"
"""What stands in a value's place for the next pass: not a letter, a digit or white space."""
_KIND_ORDER: dict[str, int] = {
    "iban": 0,
    "tc_kimlik": 1,
    "phone": 2,
    "email": 3,
    "plate": 4,
    "card": 5,
}
_DIGIT = re.compile(r"[0-9]")
_SPACE = re.compile(r"\s")
_AT = re.compile(r"@")
_IBAN_HEAD = re.compile(r"[A-Z]{2}[0-9]{2}")
_PLATE_HEAD = re.compile(r"(?:0[1-9]|[1-7][0-9]|8[01])[^\S\r\n][A-Z]")
# A card written whole, and the first group of a card in groups (1 to 6 digits, then a separator
# and a digit), each starting with a digit that starts a card number.
_CARD_WHOLE = re.compile(r"(?<![0-9])[234569][0-9]{12}")
_CARD_GROUP = re.compile(r"(?<![0-9])[234569][0-9]{0,5}(?=(?:-|[^\S\r\n])[0-9])")
# The characters a phone and an IBAN are written in.
_PHONE_CHARS = re.compile(r"[0-9.()+\s-]*")
_IBAN_CHARS = re.compile(r"[A-Z0-9\s]*")
_TC_AT = re.compile(
    r"[1-9][0-9]{10}|[1-9][0-9]{2}[^\S\r\n][0-9]{3}[^\S\r\n][0-9]{3}[^\S\r\n][0-9]{2}"
)


def _is_card_sep(c: str) -> bool:
    return c == "-" or (c.isspace() and c not in "\r\n")


def _card_after(body: str, p: int) -> bool:
    """A card may start at p: 13 digits or more whole, or groups of 1 to 6 digits split by one
    separator holding 13 digits or more (the last group may run on into the next value)."""
    if body[p] not in "234569":
        return False
    n = len(body)
    end = p
    while end < n and _is_digit(body[end]):
        end += 1
    if end - p >= 13:
        return True
    if end - p > 6 or end >= n or not _is_card_sep(body[end]):
        return False
    sep = body[end]
    total, groups = end - p, 1
    while groups < _MAX_GROUPS and end < n and body[end] == sep:
        start = end + 1
        end = start
        while end < n and _is_digit(body[end]):
            end += 1
        if end == start:
            return False
        total += min(end - start, 6)
        groups += 1
        if total >= 13:
            return True
        if end - start > 6:
            return False
    return False


def _digits_in_stretch(body: str, at: int, chars: re.Pattern[str], longest: int) -> int:
    """The digits in the stretch of `chars` that starts at `at`, at most `longest` long."""
    stretch = chars.match(body, at, min(len(body), at + longest))
    return 0 if stretch is None else len(_DIGIT.findall(stretch.group()))


# Where a value with its own start may end: as far from its head as a value of its kind is long.
# A head is the start of its finder's pattern, with the same boundary before it. A T.C. number
# ends 11 or 14 on (only one that touches what follows is looked at), a plate 8 to 10. A phone
# and an IBAN end 11 to 20 and 15 to 43 on, never past the stretch of the characters they are
# written in that starts at the head, and a phone needs 10 digits in it. A card: _card_ends.
_HEADS: tuple[tuple[re.Pattern[str], re.Pattern[str] | None, int, int, int], ...] = (
    # (head, the characters of the stretch, shortest, longest, digits it needs)
    (re.compile(r"(?<![^\W_]|\+)(?=[1-9][0-9]{10}\S)"), None, 11, 11, 0),
    (
        re.compile(
            r"(?<![^\W_]|\+)(?=[1-9][0-9]{2}[^\S\r\n][0-9]{3}[^\S\r\n][0-9]{3}[^\S\r\n][0-9]{2}\S)"
        ),
        None,
        14,
        14,
        0,
    ),
    (
        re.compile(r"(?<![^\W_]|\+)(?=\(0[2-5]|(?:\+90|0090|0)(?:[^\S\r\n]|[.-])?\(?[2-5])"),
        _PHONE_CHARS,
        11,
        20,
        10,
    ),
    (re.compile(r"(?<!\w)(?=(?:0[1-9]|[1-7][0-9]|8[01])[^\S\r\n][A-Z])"), None, 8, 10, 0),
    (re.compile(r"(?<![^\W_])(?=[A-Z]{2}[0-9]{2})"), _IBAN_CHARS, 15, 43, 0),
)


def _ends(body: str) -> set[int]:
    """Every place where a value with its own start may end (see _HEADS and _card_ends)."""
    out = _card_ends(body)
    for head, stretch, shortest, longest, digits in _HEADS:
        for m in head.finditer(body):
            at = m.start()
            last = at + longest
            if stretch is not None:
                found = stretch.match(body, at, last)
                last = at if found is None else found.end()
                if digits and len(_DIGIT.findall(body, at, last)) < digits:
                    continue
            out.update(range(at + shortest, last + 1))
    return out


def _card_ends(body: str) -> set[int]:
    """Where a card with its own start may end. Either 13 to 19 digits from the start of a run of
    digits that starts with 2, 3, 4, 5, 6 or 9 (a card written whole). Or 1 to 6 digits into a
    run that follows a separator (a dash, or white space within a line) after a chain of groups
    of 1 to 6 digits split by that same separator, at most 7 groups in all, where one group of the
    chain starts with 2, 3, 4, 5, 6 or 9 and holds, with the groups after it, 13 to 19 digits."""
    out: set[int] = set()
    for m in _CARD_WHOLE.finditer(body):
        run = _DIGITS.match(body, m.start())
        end = m.start() if run is None else run.end()
        out.update(range(m.start() + 13, min(m.start() + 19, end) + 1))
    n = len(body)
    for m in _CARD_GROUP.finditer(body):
        total, at = m.end() - m.start(), m.end()
        sep = body[at]
        for _ in range(_MAX_GROUPS - 1):
            if at >= n or body[at] != sep:
                break
            run = _DIGITS.match(body, at + 1)
            if run is None:
                break
            a, b = run.start(), run.end()
            out.update(range(a + max(1, 13 - total), a + min(6, b - a, 19 - total) + 1))
            total += b - a
            if b - a > 6 or total >= 19:
                break
            at = b
    return out


def _is_digit(c: str) -> bool:
    return "0" <= c <= "9"


def _is_cap(c: str) -> bool:
    return "A" <= c <= "Z"


def _touching(body: str) -> list[Span]:
    """Values that touch another value (see 1. above), in the order they were found."""
    n = len(body)
    has_at = "@" in body
    if not has_at and sum(map(body.count, "0123456789")) < 4:
        return []

    def mail_end(p: int) -> bool:
        """An e-mail may end at p: a letter before p, an @ at most 254 before it with no white
        space between, and a dot between the two."""
        left = body[p - 1]
        if not has_at or (left.isascii() and not left.isalpha()):
            return False
        at = body.rfind("@", max(0, p - _LONGEST), p)
        return at >= 0 and not _SPACE.search(body, at, p) and body.find(".", at + 1, p - 1) >= 0

    def mail_start(p: int) -> bool:
        """An e-mail may start at p: an @ after p, at most 64 on, with no white space between."""
        if not has_at or body[p] == "@":
            return False
        at = body.find("@", p, p + _LOCAL)
        return at > p and not _SPACE.search(body, p, at)

    def right_ok(p: int) -> bool:
        """A value may start at p: the head of a value of some kind stands there (without the
        boundary before it, which the cut gives), or an e-mail may start there."""
        right = body[p]
        if _card_after(body, p):
            return True
        if right in "0+(" and _digits_in_stretch(body, p, _PHONE_CHARS, 20) >= 10:
            return True
        if _TC_AT.match(body, p) or _PLATE_HEAD.match(body, p) or _IBAN_HEAD.match(body, p):
            return True
        return mail_start(p)

    # Where a value with its own start may end (see _HEADS).
    ends = _ends(body)

    def cut_ok(p: int) -> bool:
        """The next value of a run may start at p, after one that ends there."""
        left = body[p - 1]
        return (
            not left.isspace()
            and not body[p].isspace()
            and (_is_digit(left) or _is_cap(left) or mail_end(p))
            and right_ok(p)
        )

    # The places to look at, between two characters that are not white space, where a value with
    # its own start may end and another may start: where a head reaches, or an e-mail may end.
    candidates = set(ends)
    if has_at:
        for m in _AT.finditer(body):
            last = min(n, m.start() + _LONGEST)
            space = _SPACE.search(body, m.start(), last)
            candidates.update(range(m.start() + 2, (space.start() if space else last) + 1))
    points = [
        p
        for p in sorted(candidates)
        if 0 < p < n
        and not body[p - 1].isspace()
        and not body[p].isspace()
        and right_ok(p)
        and (p in ends or mail_end(p))
    ]
    if not points:
        return []

    # The finders over a window of the text around p, never the whole text. A span that touches
    # a cut edge of a window is not taken: it is longer than any value, and the cut gave it a
    # boundary the text does not have.
    def ends_at(p: int) -> list[Span]:
        start = max(0, p - (_FAR if mail_end(p) else _NEAR))
        return [
            Span(s.kind, start + s.start, p)
            for s in _all_spans(body[start:p])
            if s.end == p - start and (start == 0 or s.start > 0)
        ]

    def starts_at(p: int) -> list[Span]:
        end = min(n, p + (_FAR if mail_start(p) else _NEAR))
        return [
            Span(s.kind, p, p + s.end)
            for s in _all_spans(body[p:end])
            if s.start == 0 and (end == n or s.end < end - p)
        ]

    def whole(p: int, q: int) -> Span | None:
        for s in _all_spans(body[p:q]):
            if s.start == 0 and s.end == q - p:
                return Span(s.kind, p, q)
        return None

    # The values that start at p and run on, touching, to one that ends where the text lets it.
    runs: dict[int, list[Span] | None] = {}

    def run_from(p: int, depth: int) -> list[Span] | None:
        if p in runs:
            return runs[p]
        # So many whole values in a row: take the run so far; the next pass goes on from its end.
        if depth >= _LONGEST_RUN:
            return []
        found: list[Span] | None = starts_at(p)
        if not found:
            found = None
            reach = _LONGEST if mail_start(p) else _NEAR
            for q in range(p + 1, min(n - 1, p + reach) + 1):
                if not cut_ok(q):
                    continue
                first = whole(p, q)
                if first is None:
                    continue
                rest = run_from(q, depth + 1)
                if rest is not None:
                    found = [first, *rest]
                    break
        runs[p] = found
        return found

    # A value of a run that ends where it touches the next character, where a value may start, is
    # a place to look at too: the finders do not see that value end there, as it has no boundary
    # before it, so it is taken as the value on the left.
    # Each place is looked at once, after every place before it: the runs found before it have
    # all named their values that end there.
    given: dict[int, list[Span]] = {}

    def more(spans: list[Span]) -> None:
        for s in spans:
            # The value may also end sooner, where it touches a value that starts there: a value
            # with its own start has those places among the points, this one has none.
            reach = _LONGEST if mail_start(s.start) else _NEAR
            for e in range(s.start + 1, min(n - 1, s.start + reach) + 1):
                if e == s.end:
                    short: Span | None = s
                elif cut_ok(e):
                    short = whole(s.start, e)
                else:
                    continue
                if short is None or body[e].isspace() or not right_ok(e):
                    continue
                given.setdefault(e, []).append(short)
                if e not in seen:
                    seen.add(e)
                    heapq.heappush(todo, e)

    out: list[Span] = []
    todo = list(points)
    seen = set(points)
    while todo:
        p = heapq.heappop(todo)
        left_values = ends_at(p)
        left_values.extend(given.get(p, ()))
        if not left_values:
            continue
        right_values = run_from(p, 0)
        if right_values is not None:
            out.extend(left_values)
            out.extend(right_values)
            more(right_values)
    return out


def _one_pass(body: str) -> list[Span]:
    """The values of one pass, sorted by start, never overlapping (see 2. above)."""
    touching = sorted(_touching(body), key=lambda s: (_KIND_ORDER[s.kind], s.start, s.end))
    taken = bytearray(len(body))
    kept: list[Span] = []
    lost: list[Span] = []
    for span in [*touching, *_all_spans(body)]:
        if taken.find(1, span.start, span.end) == -1:
            taken[span.start : span.end] = b"\x01" * (span.end - span.start)
            kept.append(span)
        else:
            lost.append(span)
    # A loser that reaches past the winners joins the winner it overlaps.
    wider = [s for s in lost if taken.find(0, s.start, s.end) != -1]
    if not wider:
        return sorted(kept, key=lambda s: s.start)
    rank = {id(s): i for i, s in enumerate(kept)}
    out: list[Span] = []
    group: list[Span] = []
    reach = -1
    for s in sorted([*kept, *wider], key=lambda s: (s.start, s.end)):
        if group and s.start >= reach:
            out.append(_joined(group, rank))
            group = []
        group.append(s)
        reach = max(reach, s.end) if len(group) > 1 else s.end
    out.append(_joined(group, rank))
    return out


def _joined(group: list[Span], rank: dict[int, int]) -> Span:
    """One span over a group of overlapping spans, of the kind of the first winner among them."""
    if len(group) == 1:
        return group[0]
    first = min((s for s in group if id(s) in rank), key=lambda s: rank[id(s)])
    return Span(first.kind, min(s.start for s in group), max(s.end for s in group))


def find(body: str, *, passes: int = MAX_PASSES) -> list[Span]:
    """Every personal value in `body`, sorted by start, never overlapping, at most 500.

    When two finders mark the same place, the earlier kind wins (iban, tc_kimlik, phone, email,
    plate, card). Values that touch with no space between them are found too (see "Values that
    touch" above). `passes` is for tests: how many passes before the whole text is marked.
    """
    n = len(body)
    found = _one_pass(body)
    spans = list(found)
    work = body
    touched = [s for s in found if _touches(work, s)]
    for _ in range(passes - 1):
        if not touched:
            break
        work = _blanked(work, found)
        found = []
        for low, high in _around(touched, n):
            for s in _one_pass(work[low:high]):
                if (low > 0 and s.start == 0) or (high < n and s.end == high - low):
                    continue
                found.append(Span(s.kind, low + s.start, low + s.end))
        spans.extend(found)
        touched = [s for s in found if _touches(work, s)]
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


def _touches(body: str, span: Span) -> bool:
    """The span touches a character that is not white space: blanking it gives that character a
    boundary it did not have, so the next pass may find more."""
    before = span.start - 1
    return (before >= 0 and not body[before].isspace()) or (
        span.end < len(body) and not body[span.end].isspace()
    )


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
