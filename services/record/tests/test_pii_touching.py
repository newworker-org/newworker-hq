"""Values written with no space between them. Each finder wants a boundary on each side of a
value, so two that touch used to hide each other: one was cut short, or neither was found, and a
passage that held them stayed below level 3. The access service's copy (finders.ts) has the same
tests; eval/pii/parity.ornek.json holds the two equal."""

import json
import time
from collections.abc import Callable
from pathlib import Path

import pytest

from record_service.reader.personal import MAX_PASSES, find

SAMPLES_PATH = Path(__file__).resolve().parents[3] / "eval" / "pii" / "samples.ornek.json"
SAMPLES = json.loads(SAMPLES_PATH.read_text(encoding="utf-8"))

PHONE = "0528 123 45 67"
IBAN = "TR14 0000 0001 2345 6789 0123 45"
MAIL = "ornek@example.com"


def _found(text: str) -> list[tuple[str, str]]:
    return [(s.kind, text[s.start : s.end]) for s in find(text)]


def _by_kind() -> dict[str, list[str]]:
    out: dict[str, list[str]] = {}
    for sample in SAMPLES:
        if len(sample["spans"]) != 1:
            continue
        span = sample["spans"][0]
        out.setdefault(span["kind"], []).append(sample["text"][span["start"] : span["end"]])
    return out


def _gaps(lead: str, values: list[str], tail: str) -> list[str]:
    """What of `values`, glued after `lead`, no span covers, and what a span covers past them."""
    text = f"{lead}{''.join(values)}{tail}"
    covered = bytearray(len(text))
    out: list[str] = []
    for span in find(text):
        covered[span.start : span.end] = b"\x01" * (span.end - span.start)
        if span.start < len(lead) or span.end > len(text) - len(tail):
            out.append(f"{text!r}: {span.kind} reaches past the values")
    if 0 in covered[len(lead) : len(text) - len(tail)]:
        out.append(f"{text!r}: a part of a value is not found")
    return out


def test_a_phone_and_an_e_mail_an_iban_and_an_e_mail_an_e_mail_and_a_phone() -> None:
    assert _found(f"Örnek Ali {PHONE}{MAIL}") == [("phone", PHONE), ("email", MAIL)]
    assert _found(f"{IBAN}{MAIL}") == [("iban", IBAN), ("email", MAIL)]
    assert _found(f"{MAIL}{PHONE}") == [("email", MAIL), ("phone", PHONE)]


def test_three_in_a_row() -> None:
    assert _found(f"Örnek: 10000000146{PHONE}4111111111111111 son.") == [
        ("tc_kimlik", "10000000146"),
        ("phone", PHONE),
        ("card", "4111111111111111"),
    ]
    assert _found(f"Örnek: {MAIL}{IBAN}{PHONE} son.") == [
        ("email", MAIL),
        ("iban", IBAN),
        ("phone", PHONE),
    ]


def test_every_value_glued_to_every_other_in_both_orders_leaves_nothing() -> None:
    by_kind = _by_kind()
    kinds = sorted(by_kind)
    assert kinds == ["card", "email", "iban", "phone", "plate", "tc_kimlik"]
    misses: list[str] = []
    pairs = 0
    for a in kinds:
        for b in kinds:
            for x in by_kind[a]:
                for y in by_kind[b]:
                    pairs += 1
                    misses.extend(_gaps("Örnek: ", [x, y], " son."))
    assert pairs > 1500
    assert misses == []


def test_every_three_kinds_in_a_row_and_beside_an_emoji_leave_nothing() -> None:
    by_kind = _by_kind()
    kinds = sorted(by_kind)
    misses: list[str] = []
    for a in kinds:
        for b in kinds:
            x, y = by_kind[a][0], by_kind[b][0]
            misses.extend(_gaps("😀", [x, y], "😀 son"))
            for c in kinds:
                misses.extend(_gaps("Örnek: ", [x, y, by_kind[c][0]], "."))
    assert misses == []


def test_finds_a_phone_written_spaced_with_90_and_no_plus() -> None:
    def found(text: str) -> list[tuple[str, str]]:
        return [(s.kind, text[s.start : s.end]) for s in find(text)]

    assert found("Tel 90 528 123 45 67 ara.") == [("phone", "90 528 123 45 67")]
    assert found("Tel 90 (528) 123 45 67 ara.") == [("phone", "90 (528) 123 45 67")]
    assert found("Tel 90-528-123-45-67") == [("phone", "90-528-123-45-67")]
    assert found("Kod 90 628 123 45 67 son.") == []
    assert found("Kod 190 528 123 45 67 son.") == []
    assert found("Kod 90 528 123 45 678 son.") == []


def test_a_long_number_is_not_cut_into_a_value_and_a_leftover() -> None:
    for text in (
        "Kod 41111111111111111115 son.",
        "Kod 411111111111111111 son.",
        "Kod 710000000146033 son.",
        f"Kod {'7' * 40} son.",
    ):
        assert find(text) == []


def test_finds_a_tc_number_in_a_run_of_12_to_14_digits_at_any_window_of_11() -> None:
    for text in (
        "Sıra 110000000146 tamam.",
        "Kod 1000000014600 son.",
        "Sıra 1210000000146 tamam.",
        "Kod 10000000146000 son.",
        "Sıra 7100000001460 tamam.",
        "Sıra 71000000014603 tamam.",
    ):
        assert [(s.kind, text[s.start : s.end]) for s in find(text)] == [
            ("tc_kimlik", "10000000146")
        ]
    assert find("Sipariş 123456789012 tamam.") == []
    assert find("Sipariş 1234567890123 tamam.") == []
    assert find("Sipariş 12345678901234 tamam.") == []
    assert find("Kod 710000000146033 son.") == []


def test_runs_again_while_a_pass_finds_more_and_marks_the_whole_text_past_the_last() -> None:
    assert MAX_PASSES == 8
    phone = PHONE.replace(" ", "")
    spans = find(f"Örnek {phone * 30}")
    assert len(spans) == 30
    assert all(s.kind == "phone" and s.start == 6 + 11 * i for i, s in enumerate(spans))
    many = find(f"Örnek {phone * 120}")
    assert len(many) == 120
    assert all(s.kind == "phone" and s.start == 6 + 11 * i for i, s in enumerate(many))
    # Two values that touch only each other free nothing when both are blanked: one pass does.
    pair = f"Örnek {PHONE}{MAIL} son."
    assert [s.kind for s in find(pair, passes=1)] == ["phone", "email"]
    # The first pass finds a value that touches a sign, so a second pass looks again around it.
    # With one pass allowed, the whole text is one value.
    glued = f"Örnek {PHONE}{MAIL}, son."
    assert [s.kind for s in find(glued, passes=2)] == ["phone", "email"]
    assert find(glued, passes=2) == find(glued)
    assert [(s.kind, s.start, s.end) for s in find(glued, passes=1)] == [("phone", 0, len(glued))]


def test_a_2000_character_line_dense_with_numbers_takes_tens_of_milliseconds() -> None:
    # The same line as finders.test.ts: digits, spaces, dashes and dots, with three values glued
    # here and there.
    seed = 7

    def following() -> float:
        nonlocal seed
        seed = (seed * 48271) % 2147483647
        return seed / 2147483647

    chars = "0123456789 0123456789-."
    line = ""
    while len(line) < 2000:
        if following() < 0.05:
            line += f" {PHONE}{MAIL}10000000146 "
        else:
            line += "".join(chars[int(following() * len(chars))] for _ in range(12))
    line = line[:2000]
    assert sum(1 for s in find(line) if s.kind == "email") > 2
    best = min(_timed(line) for _ in range(3))
    assert best < 0.1


def _timed(text: str) -> float:
    start = time.perf_counter()
    find(text)
    return time.perf_counter() - start


def test_a_joined_span_takes_the_kind_of_its_longest_part() -> None:
    # The e-mail finder reads "ornek.example10000000146ali.veli" as labels of one address, which
    # overlaps the T.C. number: the two are joined, and the address is the longer part.
    glued = "ali.veli@ornek.example10000000146ali.veli@ornek.example"
    assert _found(f"Örnek: {glued} son.") == [("email", glued)]
    glued = "34 QX1234TR140000000123456789012345ali.veli@ornek.example"
    assert _found(f"Örnek: {glued} son.") == [("email", glued)]
    # Two addresses with a phone between them come out as three values, each of its own kind.
    assert _found("efe@ornek.example05281234567fatma@ornek.example") == [
        ("email", "efe@ornek.example"),
        ("phone", "05281234567"),
        ("email", "fatma@ornek.example"),
    ]


# Text with no white space, dense with @ and digits, and minified JSON: the walk along the text
# looks at each place a value may start once, so the time grows with the length. Measured on a
# shared 4-core machine (best of 3): at most 2.1 ms for 2,000 characters and 145 ms for 100 KB.
# The limits allow about 5 times that, inside 50 ms and 1 s. Before, 2,000 such characters took
# up to 3.8 s.
JSON_ROW = f'{{"mail":"{MAIL}","card":"4111111111111111","tel":"05281234567"}},'
DENSE = [
    "a@b.co4111111111111111",  # an e-mail glued to a card
    "@a.bc4",  # an @ before every short address
    "a@b.cd1",  # an address glued to a digit
    "41111111111111110528123456710000000146",  # a card, a phone and a T.C. number glued
    JSON_ROW,  # minified JSON
    "AD12",  # an IBAN's head again and again, compact
    "TR12 ",  # an IBAN's head again and again, in groups
    "x110000000146",  # a T.C. number in a run of 12 digits
    "x7100000001460",  # a T.C. number with a digit glued on each side
    "x12345678901234",  # runs of 14 digits
    "x905281234567",  # a phone written 90 with no plus
    "x90 528 123 45 67",  # a phone written 90 and spaced
    "x90 5",  # 90 and a space at every word
    "x(90)   5",  # (90) and three spaces again and again
    "x90   5",  # 90 and three spaces again and again
    "x(+90) 5",  # (+90) and a space again and again
    "x(0090) 5",  # (0090) and a space again and again
    "x90 - 5",  # 90, a dash and spaces again and again
    "tr12",  # a lower-case IBAN's head again and again
    "iban tr140000000123456789012345tl",  # a lower-case IBAN glued to words
]


def _line_of(unit: str, length: int) -> str:
    return (unit * (length // len(unit) + 1))[:length]


@pytest.mark.parametrize("unit", DENSE)
def test_text_with_no_white_space_takes_time_that_grows_with_its_length(unit: str) -> None:
    assert min(_timed(_line_of(unit, 2_000)) for _ in range(3)) < 0.015
    assert min(_timed(_line_of(unit, 100_000)) for _ in range(3)) < 0.75


def test_minified_json_still_gives_every_value() -> None:
    spans = find(JSON_ROW * 100)
    assert len(spans) == 300
    assert sum(1 for s in spans if s.kind == "email") == 100


# Glued values (SW4): an identifier glued to a word or a number is read by its own grammar, so
# letters and digits around it are walked once, never tried again and again. 100 KB of letters and
# digits glued together, with no identifier and with one every 200 characters: under 400 ms each.
GLUED_VALUES = [
    "05281234567",  # phone
    "10000000146",  # T.C. number
    "4111111111111111",  # card
    "TR140000000123456789012345",  # IBAN
    "efe@ornek.example",  # e-mail
]


def _glued_filler(length: int, seed: int = 11) -> str:
    """Letters and runs of 1 to 10 digits, glued: no T.C. number, card or phone fits in it."""
    following = _lcg(seed)
    letters = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"
    out: list[str] = []
    size = 0
    while size < length:
        size_of_word = 1 + int(following() * 6)
        word = "".join(letters[int(following() * len(letters))] for _ in range(size_of_word))
        digits = "".join(str(int(following() * 10)) for _ in range(1 + int(following() * 10)))
        out.append(word + digits)
        size += len(word) + len(digits)
    return "".join(out)[:length]


def _lcg(seed: int) -> Callable[[], float]:
    state = [seed]

    def following() -> float:
        state[0] = (state[0] * 16807) % 2147483647
        return state[0] / 2147483647

    return following


def _glued_text(length: int) -> tuple[str, list[str]]:
    filler = _glued_filler(length)
    parts: list[str] = []
    values: list[str] = []
    for i in range(0, length, 200):
        value = GLUED_VALUES[(i // 200) % len(GLUED_VALUES)]
        parts.append(filler[i : i + 200 - len(value) - 2] + "x" + value + "y")
        values.append(value)
    return "".join(parts), values


def test_glued_letters_and_digits_with_no_identifier_are_read_in_linear_time() -> None:
    text = _glued_filler(100_000)
    assert find(text) == []
    assert min(_timed(text) for _ in range(3)) < 0.4


def test_an_identifier_glued_every_200_characters_is_found_in_linear_time() -> None:
    text, values = _glued_text(100_000)
    spans = find(text)
    assert len(spans) == len(values)
    for span, value in zip(spans, values, strict=True):
        assert value in text[span.start : span.end]
    assert min(_timed(text) for _ in range(3)) < 0.4
