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
#   3. It runs again over the text with every value found blanked, until a pass finds nothing.
#      A pass that still finds something after MAX_PASSES passes marks the whole text.
# The same steps, in the same order and with the same windows (counted in characters), are in
# the access service's copy (finders.ts); eval/pii/parity.ornek.json holds the two equal.

MAX_PASSES = 8
"""Passes over one text before the whole text is marked. Each pass marks at least one value."""
_LONGEST = 254
"""The longest e-mail address the touching search looks for (the longest a mail system takes)."""
_NEAR = 48
"""A window for the values other than an e-mail: the longest, an IBAN in groups, is 43."""
_FAR = _LONGEST + 2
_LOCAL = 65
"""An e-mail starts at most 64 characters before its @."""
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
# A place between a character that is not white space and one a value other than an e-mail may
# start with.
_JOIN = re.compile(r"(?<=\S)(?=[0-9A-Z+(])")


def _is_digit(c: str) -> bool:
    return "0" <= c <= "9"


def _is_cap(c: str) -> bool:
    return "A" <= c <= "Z"


def _touching(body: str) -> list[Span]:
    """Values that touch another value (see 1. above), in the order they were found."""
    n = len(body)
    ats = [i for i, c in enumerate(body) if c == "@"]
    if not ats and sum(1 for c in body if _is_digit(c)) < 4:
        return []
    # Counts before each place (digits, capitals), the last @, white space and dot before each
    # place, the first @ and white space at or after it, and where each run of digits starts.
    digits = [0] * (n + 1)
    caps = [0] * (n + 1)
    last_at = [-1] * (n + 1)
    last_ws = [-1] * (n + 1)
    last_dot = [-1] * (n + 1)
    run_start = [0] * n
    for i, c in enumerate(body):
        digit = _is_digit(c)
        digits[i + 1] = digits[i] + (1 if digit else 0)
        caps[i + 1] = caps[i] + (1 if _is_cap(c) else 0)
        last_at[i + 1] = i if c == "@" else last_at[i]
        last_ws[i + 1] = i if c.isspace() else last_ws[i]
        last_dot[i + 1] = i if c == "." else last_dot[i]
        run_start[i] = run_start[i - 1] if digit and i > 0 and _is_digit(body[i - 1]) else i
    next_at = [n] * (n + 1)
    next_ws = [n] * (n + 1)
    for i in range(n - 1, -1, -1):
        next_at[i] = i if body[i] == "@" else next_at[i + 1]
        next_ws[i] = i if body[i].isspace() else next_ws[i + 1]

    def digit_in(a: int, b: int) -> bool:
        return digits[min(n, b)] > digits[max(0, a)]

    def cap_in(a: int, b: int) -> bool:
        return caps[min(n, b)] > caps[max(0, a)]

    def mail_end(p: int) -> bool:
        """An e-mail may end at p: a letter before p, an @ at most 254 before it with no white
        space between, and a dot between the two."""
        left = body[p - 1]
        at = last_at[p]
        return (
            (not left.isascii() or left.isalpha())
            and at >= 0
            and p - at <= _LONGEST
            and last_ws[p] < at
            and last_dot[p - 1] > at
        )

    def mail_start(p: int) -> bool:
        """An e-mail may start at p: an @ after p, at most 64 on, with no white space between."""
        at = next_at[p]
        return p < at < n and at - p < _LOCAL and next_ws[p] > at

    def left_ok(p: int, cut: bool) -> bool:
        """A value may end at p. A value with its own start (not `cut`) that ends in a digit ends
        in a run of digits as long as the end of a value is: 1 to 7 (its last groups) or 10 to 19
        (a value written whole), unless it may be an IBAN, which starts with two capitals. A value
        after a cut (the next in a run of values that touch) may start inside a run of digits."""
        left = body[p - 1]
        if _is_digit(left):
            length = p - run_start[p - 1]
            return cut or length <= 7 or 10 <= length <= 19 or cap_in(p - _NEAR, p)
        if _is_cap(left) and digit_in(p - _NEAR, p):
            return True
        return mail_end(p)

    def right_ok(p: int) -> bool:
        """A value may start at p."""
        right = body[p]
        return (
            _is_digit(right)
            or ((_is_cap(right) or right in "+(") and digit_in(p, p + _NEAR))
            or mail_start(p)
        )

    # The places to look at, between two characters that are not white space: `points`, where a
    # value with its own start may end and another may start, and `cuts`, where the next value of
    # a run may start. Each is before a digit, a capital, + or (, or at most 64 before an @.
    candidates = {m.start() for m in _JOIN.finditer(body)}
    for a in ats:
        candidates.update(range(max(1, a - _LOCAL + 1, last_ws[a] + 1), a))
    cuts: set[int] = set()
    points: list[int] = []
    for p in sorted(candidates):
        if not 0 < p < n or body[p - 1].isspace() or body[p].isspace() or not right_ok(p):
            continue
        if left_ok(p, True):
            cuts.add(p)
            if left_ok(p, False):
                points.append(p)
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
                if q not in cuts:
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

    out: list[Span] = []
    for p in points:
        left_values = ends_at(p)
        if not left_values:
            continue
        right_values = run_from(p, 0)
        if right_values is not None:
            out.extend(left_values)
            out.extend(right_values)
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


def find(body: str) -> list[Span]:
    """Every personal value in `body`, sorted by start, never overlapping, at most 500.

    When two finders mark the same place, the earlier kind wins (iban, tc_kimlik, phone, email,
    plate, card). Values that touch with no space between them are found too (see "Values that
    touch" above).
    """
    work = body
    spans: list[Span] = []
    for _ in range(MAX_PASSES):
        found = _one_pass(work)
        if not found:
            break
        spans.extend(found)
        work = _blanked(work, found)
    else:
        if _one_pass(work):
            first = min(spans, key=lambda s: s.start)
            return [Span(first.kind, 0, len(body))]
    spans.sort(key=lambda s: s.start)
    return spans[:MAX_SPANS]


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
