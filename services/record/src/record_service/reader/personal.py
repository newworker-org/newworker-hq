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


def find(body: str) -> list[Span]:
    """Every personal value in `body`, sorted by start, never overlapping, at most 500.

    When two finders mark the same place, the earlier kind wins (iban, tc_kimlik, phone, email,
    plate, card).
    """
    taken = bytearray(len(body))
    kept: list[Span] = []
    for finder in _FINDERS:
        for span in finder(body):
            if taken.find(1, span.start, span.end) == -1:
                taken[span.start : span.end] = b"\x01" * (span.end - span.start)
                kept.append(span)
    kept.sort(key=lambda s: s.start)
    return kept[:MAX_SPANS]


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
