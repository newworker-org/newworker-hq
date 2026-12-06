"""Finds personal data in a passage's text: T.C. kimlik numbers, IBANs, phone numbers, e-mail
addresses and car plates.

Each finder is a pattern for the shape, then a check in code (check digits, lengths, the
structure of the numbering plan). No finder holds a list of real banks, operators, area codes,
provinces or domains. Pure code: no database, no network. Offsets are character offsets into
the text given (start included, end not), which is how `passage.pii` stores them.

Every pattern runs in linear time: only bounded repeats, no nested quantifiers.
"""

import json
import re
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal

Kind = Literal["tc_kimlik", "iban", "phone", "email", "plate"]

MAX_SPANS = 500
"""The most spans one passage keeps (the contract's `piiSpans` limit)."""


@dataclass(frozen=True, slots=True)
class Span:
    kind: Kind
    start: int
    end: int


# --- IBAN: two letters, two digits, 11 to 30 more, compact or in groups of 4 ----------------

_IBAN = re.compile(r"(?<![0-9A-Za-z])[A-Z]{2}[0-9]{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,3})?")
_TR_IBAN_LENGTH = 26  # the IBAN registry's length for Turkey: a format, not a bank


def _iban_ok(compact: str) -> bool:
    if not 15 <= len(compact) <= 34:
        return False
    if compact.startswith("TR") and len(compact) != _TR_IBAN_LENGTH:
        return False
    moved = compact[4:] + compact[:4]
    return int("".join(str(int(c, 36)) for c in moved)) % 97 == 1


def _iban_spans(body: str) -> list[Span]:
    found: list[Span] = []
    at = 0
    for m in _IBAN.finditer(body):
        if m.start() < at:
            continue
        text = m.group()
        # A following capital word can join the match: try it shorter, by whole trailing
        # groups, down to 15 characters.
        ends = [i for i in range(len(text) - 1, 0, -1) if text[i].isspace()]
        for cut in [len(text), *ends]:
            candidate = text[:cut]
            compact = "".join(candidate.split())
            if len(compact) < 15:
                break
            after = body[m.start() + cut : m.start() + cut + 1]
            if (after == "" or not after.isalnum()) and _iban_ok(compact):
                found.append(Span("iban", m.start(), m.start() + cut))
                at = m.start() + cut
                break
    return found


# --- T.C. kimlik no: 11 digits, two check digits ---------------------------------------------

_TC = re.compile(
    r"(?<![0-9A-Za-z+])(?:[1-9][0-9]{10}|[1-9][0-9]{2}\s[0-9]{3}\s[0-9]{3}\s[0-9]{2})(?![0-9])"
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
    r"(?<![0-9A-Za-z+])"
    r"(?:\(0(?P<a1>[2-5][0-9]{2})\)"
    r"|(?:\+90|0090|0)[\s.-]?(?:\((?P<a2>[2-5][0-9]{2})\)|(?P<a3>[2-5][0-9]{2})))"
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
    r"(?<!\w)(?:0[1-9]|[1-7][0-9]|8[01])\s"
    r"(?:(?P<l1>[A-Z])\s?[0-9]{4,5}|(?P<l2>[A-Z]{2})\s?[0-9]{3,4}|(?P<l3>[A-Z]{3})\s?[0-9]{2,3})"
    r"(?!\w)"
)
# Words that are never on a plate: units and currencies. Not a list of plates or provinces.
_NOT_A_PLATE = frozenset({"TL", "KG", "KM", "CM", "MM", "LT", "GR", "USD", "EUR", "ADT"})


def _plate_spans(body: str) -> list[Span]:
    found: list[Span] = []
    for m in _PLATE.finditer(body):
        letters = m.group("l1") or m.group("l2") or m.group("l3")
        if letters not in _NOT_A_PLATE:
            found.append(Span("plate", m.start(), m.end()))
    return found


_FINDERS = (_iban_spans, _tc_spans, _phone_spans, _email_spans, _plate_spans)


def find(body: str) -> list[Span]:
    """Every personal value in `body`, sorted by start, never overlapping, at most 500.

    When two finders mark the same place, the earlier kind wins (iban, tc_kimlik, phone, email,
    plate).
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
