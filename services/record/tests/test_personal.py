"""The finders for personal data: each kind in each written form, what they refuse, and that
they agree with the checks of the P0 archive. Every value is made here from reserved space (bank
code 00000, area codes 528 and 299, .example domains, Q/W/X plates, T.C. bases from 100000001)."""

import json
import random
import time
from collections.abc import Callable

import pytest
from ornek_archive import pii as p0

from record_service.reader import personal
from record_service.reader.personal import Span, as_json, find, mask

KINDS = {"tc_kimlik", "iban", "phone", "email", "plate", "card"}


def tc(base: int = 100000001) -> str:
    d = [int(c) for c in str(base)]
    d10 = (7 * (d[0] + d[2] + d[4] + d[6] + d[8]) - (d[1] + d[3] + d[5] + d[7])) % 10
    return f"{base}{d10}{(sum(d) + d10) % 10}"


def iban(country: str, bban: str) -> str:
    moved = bban + "".join(str(int(c, 36)) for c in country) + "00"
    return f"{country}{98 - int(moved) % 97:02d}{bban}"


TR_IBAN = iban("TR", "00000" + "0" + "0123456789012345")  # 26 characters
DE_IBAN = iban("DE", "0" * 18)  # 22 characters


def grouped(value: str) -> str:
    return " ".join(value[i : i + 4] for i in range(0, len(value), 4))


def texts(body: str) -> list[tuple[str, str]]:
    return [(s.kind, body[s.start : s.end]) for s in find(body)]


def only(value: str, kind: str, before: str = "Örnek Ali: ", after: str = " tamam.") -> None:
    body = before + value + after
    assert texts(body) == [(kind, value)]
    (span,) = find(body)
    assert (span.start, span.end) == (len(before), len(before) + len(value))


@pytest.mark.parametrize("value", [TR_IBAN, grouped(TR_IBAN), DE_IBAN, grouped(DE_IBAN)])
def test_an_iban_is_found_compact_or_in_groups_in_any_country(value: str) -> None:
    only(value, "iban")


def test_a_following_capital_word_does_not_join_an_iban() -> None:
    value = grouped(TR_IBAN)
    only(value, "iban", after=" ÖRNEK")
    assert texts(f"{value} ABCD EFGH") == [("iban", value)]


def test_an_iban_with_wrong_check_digits_or_a_wrong_turkish_length_is_refused() -> None:
    broken = p0.break_iban(TR_IBAN)
    assert texts(f"Örnek {broken} {grouped(broken)}") == []
    assert len(TR_IBAN) == 26
    # 25 and 27 characters, each with right check digits for its own length: a TR IBAN is 26,
    # and the first 26 of the 27 fail the check.
    assert texts(iban("TR", "0" * 21)) == []
    long = iban("TR", "1" * 23)
    assert texts(long) == []
    assert texts(iban("TR", "0" * 22)) == [("iban", iban("TR", "0" * 22))]
    # An order number of 26 digits, glued to nothing or to letters, is not an IBAN.
    assert texts("Sipariş 12345678901234567890123456 son.") == []
    assert texts("SiparişNo12345678901234567890123456x") == []


def test_an_iban_glued_to_a_word_or_a_number_is_found_by_its_length() -> None:
    assert texts(f"x{TR_IBAN}") == [("iban", TR_IBAN)]
    assert texts(f"IBAN{TR_IBAN}") == [("iban", TR_IBAN)]
    assert texts(f"{TR_IBAN}7") == [("iban", TR_IBAN)]
    assert texts(f"{TR_IBAN}1250") == [("iban", TR_IBAN)]
    assert texts(f"{grouped(TR_IBAN)} 12.500,00 TL") == [("iban", grouped(TR_IBAN))]
    assert texts(f"{grouped(TR_IBAN)}TL") == [("iban", grouped(TR_IBAN))]


@pytest.mark.parametrize("form", [lambda v: v, p0.tckn_spaced])
def test_a_tc_kimlik_is_found_compact_or_spaced(form: Callable[[str], str]) -> None:
    only(form(tc()), "tc_kimlik")


def test_a_tc_kimlik_with_a_wrong_check_digit_is_refused() -> None:
    good = tc()
    wrong = good[:10] + str((int(good[10]) + 1) % 10)
    assert texts(f"Örnek {wrong} {p0.tckn_spaced(wrong)}") == []


def test_a_tc_kimlik_in_a_run_of_12_or_13_digits_is_found_by_its_check() -> None:
    good = tc()
    assert texts(f"1{good}") == [("tc_kimlik", good)]
    assert texts(f"{good}5") == [("tc_kimlik", good)]
    assert texts(f"12{good}") == [("tc_kimlik", good)]


def test_a_tc_kimlik_in_a_longer_run_or_inside_an_iban_is_not_its_own_span() -> None:
    good = tc()
    # A run of 12 to 14 digits is read window by window (test_pii_touching.py); a longer run stays
    # alone.
    assert texts(f"123{good}") == [("tc_kimlik", good)]
    assert texts(f"1234{good}") == []
    assert texts(f"{good}5678") == []
    assert texts(f"+{good}") == []
    # An IBAN whose digits hold a valid T.C. shape gives the iban span only.
    inside = iban("TR", "00000" + "0" + good + "00000")
    assert len(inside) == 26
    assert good in inside
    assert texts(grouped(inside)) == [("iban", grouped(inside))]
    assert texts(inside) == [("iban", inside)]


@pytest.mark.parametrize(
    "value",
    [
        "0528 123 45 67",
        "+90 528 123 45 67",
        "(0528) 123 45 67",
        "0 (299) 123 45 67",
        "05281234567",
        "0090 528 123 45 67",
        "0528-123-45-67",
        "0528.123.45.67",
        "+90 (528) 123 45 67",
        "0299 1234567",
    ],
)
def test_a_phone_number_is_found_in_each_written_form(value: str) -> None:
    only(value, "phone")


def test_phone_lookalikes_are_refused() -> None:
    assert texts("Örnek 0111 234 56 78") == []  # an area code starting with 1
    assert texts("Örnek sipariş 528 123 45 67") == []  # no trunk
    assert texts("Örnek 5281234567") == []
    assert texts("Örnek 052812345678") == []  # a digit after
    assert texts("Örnek 10528 123 45 67") == []  # a digit before
    assert texts("Örnek 10 TL 500") == []


def test_an_email_is_found_with_unicode_domains_and_loses_a_trailing_dot_or_comma() -> None:
    only("ali.veli@örnek.example", "email")
    only("ali+iş@örnek-gıda.example", "email")
    only("a_b%c@mail.örnek.example", "email")
    assert texts("Yaz: ali.veli@ornek.example.") == [("email", "ali.veli@ornek.example")]
    assert texts("ali@ornek.example, veli@ornek.example;") == [
        ("email", "ali@ornek.example"),
        ("email", "veli@ornek.example"),
    ]


def test_a_badly_dotted_email_is_refused() -> None:
    assert texts("a..b@ornek.example") == []
    # A dot before the first part is not part of the address.
    assert texts(".ab@ornek.example") == [("email", "ab@ornek.example")]
    assert texts("ab.@ornek.example") == []
    assert texts("ab@ornek..example") == []
    assert texts("ab@ornek") == []
    assert texts("ab@ornek.e") == []


@pytest.mark.parametrize(
    "value",
    ["34 QX1234", "34 QX 1234", "06 W 1234", "06 W12345", "81 AQX 99", "01 XAB 999", "45 AB 123"],
)
def test_a_plate_is_found_with_or_without_a_space_before_the_digits(value: str) -> None:
    only(value, "plate")


def test_plate_lookalikes_are_refused() -> None:
    for text in ["10 TL 500", "10 TL500", "34 KG 100", "34 KM 120", "12 EUR 50", "5 AB 123"]:
        assert texts(text) == [], text
    assert texts("00 AB 123") == []
    assert texts("82 AB 123") == []
    assert texts("34 AB 12345") == []  # five digits do not fit two letters
    assert texts("134 AB 123") == []
    assert texts("34 AB 1234x") == []
    assert texts("34 ab 123") == []


def test_overlapping_finds_are_dropped_and_the_result_is_sorted() -> None:
    body = f"{p0.tckn_spaced(tc())} Örnek 34 QX1234 ali@ornek.example {TR_IBAN} 0528 123 45 67"
    spans = find(body)
    assert [s.kind for s in spans] == ["tc_kimlik", "plate", "email", "iban", "phone"]
    assert all(a.end <= b.start for a, b in zip(spans, spans[1:], strict=False))


def test_as_json_has_the_pii_span_shape_and_none_for_no_span() -> None:
    body = f"Örnek {tc()} ve ali@ornek.example"
    spans = find(body)
    assert as_json([]) is None
    raw = as_json(spans)
    assert raw is not None
    got = json.loads(raw)
    assert [g["kind"] for g in got] == ["tc_kimlik", "email"]
    for g in got:
        assert set(g) == {"kind", "start", "end"}
        assert g["kind"] in KINDS
        assert 0 <= g["start"] < g["end"] <= len(body)


def test_at_most_500_spans_are_kept() -> None:
    body = " ".join(f"ali{n}@ornek.example" for n in range(700))
    spans = find(body)
    assert len(spans) == 500
    assert spans == sorted(spans, key=lambda s: s.start)


def test_mask_keeps_the_length_and_everything_outside_the_spans() -> None:
    body = f"Örnek {tc()} ve ali@ornek.example sonu"
    spans = find(body)
    masked = mask(body, spans)
    assert len(masked) == len(body)
    inside = {i for s in spans for i in range(s.start, s.end)}
    for i, (a, b) in enumerate(zip(body, masked, strict=True)):
        assert b == "•" if i in inside else a == b
    assert mask("abc", []) == "abc"
    assert mask("abc", [Span("email", 1, 2)]) == "a•c"


def test_find_is_fast_on_two_megabytes_of_digits_spaces_and_words() -> None:
    rng = random.Random(7)
    pieces = ["Örnek", "rapor", "2025", "10", "34", "0", "528", "123", "TR", "AB", "@", "."]
    out: list[str] = []
    size = 0
    while size < 2_000_000:
        piece = rng.choice(pieces) if rng.random() < 0.8 else str(rng.randrange(10**11))
        out.append(piece)
        size += len(piece) + 1
    body = " ".join(out)
    started = time.perf_counter()
    find(body)
    took = time.perf_counter() - started
    print(f"find on {len(body)} characters took {took:.2f} s")
    assert took < 2


def test_find_is_fast_on_hostile_runs() -> None:
    hostile = (
        "a" * 1_000_000,
        "1" * 1_000_000,
        "TR33" + "A1" * 500_000,
        "a." * 500_000,
        "1 " * 500_000,
        "1-" * 500_000,
        "123456 " * 150_000,
        "1234-" * 200_000,
    )
    for body in hostile:
        started = time.perf_counter()
        find(body)
        assert time.perf_counter() - started < 2


def test_the_finders_agree_with_the_checks_of_the_archive() -> None:
    rng = random.Random(1)
    assert personal  # the module under test, never the archive, holds the finders
    for value in p0.TCKN_POOL:
        assert p0.tckn_ok(value)
        only(value, "tc_kimlik")
        only(p0.tckn_spaced(value), "tc_kimlik")
    for _ in range(200):
        value = p0.make_iban(rng)
        assert p0.iban_ok(value)
        only(value, "iban")
        only(p0.iban_spaced(value), "iban")
        only(p0.make_plate(rng), "plate")
    for n in range(200):
        for made in (p0.make_mobile(rng), p0.make_landline(rng)):
            written = p0.phone_forms(made, n)
            assert p0.phone_valid(written)
            only(written, "phone")
    for _ in range(200):
        for decoy in (p0.decoy_order_number(rng), p0.break_iban(p0.make_iban(rng))):
            assert texts(f"Örnek {decoy} bitti") == [], decoy
        decoy_phone = p0.decoy_phone(rng)
        assert not p0.phone_valid(decoy_phone)
        assert texts(f"Örnek {decoy_phone} bitti") == [], decoy_phone


def test_an_iban_after_a_shape_like_token_or_after_another_iban_is_found() -> None:
    value = grouped(TR_IBAN)
    assert texts("Ref AB12 " + value) == [("iban", value)]
    assert texts("Ref KT01 " + TR_IBAN) == [("iban", TR_IBAN)]
    es, pl = grouped(iban("ES", "0" * 20)), grouped(iban("PL", "0" * 24))
    assert texts(f"{es} {pl}") == [("iban", es), ("iban", pl)]


def test_an_iban_needs_a_real_country_code_and_its_length() -> None:
    assert texts(iban("AB", "0" * 20)) == []  # not a country
    assert texts(iban("DE", "1" * 19)) == []  # wrong length for DE
    assert texts(iban("GB", "0" * 18)) == [("iban", iban("GB", "0" * 18))]
    rng = random.Random(7)
    codes = [f"AB{rng.randrange(10)}2026{rng.randrange(10**9):09d}" for _ in range(5000)]
    # Their 14 digits may hold a T.C. number (a window of 11 that passes its check): only the IBAN
    # finder is asked here.
    assert sum(1 for c in codes for s in find(c) if s.kind == "iban") == 0


@pytest.mark.parametrize(
    "text",
    ["20 KDV 200", "12 AY 1200", "16 GB 512", "50 TRY 500", "40 FT 2023", "%20 KDV 200,00 TL"],
)
def test_invoice_and_unit_words_are_not_plates(text: str) -> None:
    assert [k for k, _ in texts(text) if k == "plate"] == []


def test_a_line_break_does_not_join_a_number_to_a_plate_or_a_phone_trunk() -> None:
    assert texts("Sayfa 12\nAB 123") == []
    assert texts("Adet: 0\n528 123 45 67") == []
    assert texts("100\n000\n001\n46") == []


def test_a_phone_or_an_iban_wrapped_between_its_groups_is_found() -> None:
    assert texts("Tel 0528 123\n45 67 tamam") == [("phone", "0528 123\n45 67")]
    wrapped = grouped(TR_IBAN).replace(" ", "\n", 2)
    assert texts(wrapped) == [("iban", wrapped)]


def luhn_complete(prefix: str) -> str:
    for check in "0123456789":
        total = 0
        for i, c in enumerate(reversed(prefix + check)):
            n = int(c)
            if i % 2 == 1:
                n = n * 2 - 9 if n > 4 else n * 2
            total += n
        if total % 10 == 0:
            return prefix + check
    raise AssertionError


CARD16 = "4111111111111111"
CARD15 = "378282246310005"
CARD13 = luhn_complete("422222222222")
CARD19 = luhn_complete("411111111111111111")


@pytest.mark.parametrize(
    "value",
    [
        CARD16,
        grouped(CARD16),
        "-".join(grouped(CARD16).split()),
        f"{CARD15[:4]} {CARD15[4:10]} {CARD15[10:]}",
        CARD13,
        CARD19,
        grouped(CARD19),
    ],
)
def test_a_card_is_found_compact_or_in_groups_with_one_separator(value: str) -> None:
    only(value, "card")


def test_a_card_that_fails_luhn_or_has_the_wrong_length_is_refused() -> None:
    wrong = CARD16[:-1] + "2"
    assert texts(f"Örnek {wrong} {grouped(wrong)}") == []
    short = luhn_complete("41111111111")
    long = luhn_complete("9111111111111111111")
    assert (len(short), len(long)) == (12, 20)
    assert texts(f"Örnek {short} {grouped(short)} {long} {grouped(long)}") == []


def test_a_card_with_mixed_separators_a_line_break_or_a_digit_touching_is_refused() -> None:
    assert texts("Örnek 4111 1111-1111 1111") == []
    assert texts("Örnek 4111 1111\n1111 1111") == []
    assert texts("Örnek 4111-1111\n1111-1111") == []
    assert texts(f"Örnek +{CARD16}") == []
    assert texts(f"Örnek 7{CARD16}") == []
    assert texts(f"Örnek {CARD16}7") == []


def test_a_lower_or_mixed_case_iban_is_found_by_its_length_and_check() -> None:
    lower = "tr140000000123456789012345"
    assert texts(f"iban{lower}tl") == [("iban", lower)]
    assert texts("Tr14 0000 0001 2345 6789 0123 45 ara") == [
        ("iban", "Tr14 0000 0001 2345 6789 0123 45")
    ]
    assert texts("iban tr150000000123456789012345 son") == []
    # Bank letters in mixed case, as autocorrect writes them: length and mod 97 decide.
    assert texts("Hesap Gb80 Ornk 0000 0012 3456 78 son") == [
        ("iban", "Gb80 Ornk 0000 0012 3456 78")
    ]
    assert texts("Hesap gB80oRNK00000012345678son") == [("iban", "gB80oRNK00000012345678")]
    assert texts("Hesap Gb81 Ornk 0000 0012 3456 78 son") == []
    assert texts("Hesap Gb80 oRNK 0000 0012 3456 78 son") == [
        ("iban", "Gb80 oRNK 0000 0012 3456 78")
    ]
    # In groups of four, any case: length and mod 97 decide. Glued, the letters keep one style.
    assert texts("Hesap GB80 OrNk 0000 0012 3456 78 son") == [
        ("iban", "GB80 OrNk 0000 0012 3456 78")
    ]
    assert texts("Hesap GB80 ORnk 0000 0012 3456 78 son") == [
        ("iban", "GB80 ORnk 0000 0012 3456 78")
    ]
    assert texts("Hesap GB80OrNk00000012345678son") == []
    assert texts("Hesap GB80ORnk00000012345678son") == []


def test_a_phone_written_90_with_no_plus_is_found_compact() -> None:
    assert texts("WhatsApp 905281234567 yazdı") == [("phone", "905281234567")]
    assert texts("Tel905281234567ara") == [("phone", "905281234567")]
    assert texts("Kod 9052812345678 son") == []
    assert texts("Kod 906281234567 son") == []


def test_a_phone_written_spaced_with_90_or_90_in_brackets_is_found() -> None:
    assert texts("Tel 90 528 123 45 67 ara.") == [("phone", "90 528 123 45 67")]
    assert texts("Tel (90) 528 123 45 67 ara.") == [("phone", "(90) 528 123 45 67")]
    assert texts("Tel (90)528 123 45 67 ara.") == [("phone", "(90)528 123 45 67")]
    assert texts("Tel 90  528 123 45 67 ara.") == [("phone", "90  528 123 45 67")]
    assert texts("Tel (90)   (528) 123 45 67") == [("phone", "(90)   (528) 123 45 67")]
    # Twins: a wrong area digit, a digit before, four spaces, and a line break after the 90.
    assert texts("Kod (90) 628 123 45 67 son.") == []
    assert texts("Kod 1(90) 528 123 45 67 son.") == []
    assert texts("Kod 90    528 123 45 67 son.") == []
    assert texts("Kod 90\n528 123 45 67 son.") == []
    # The plus or the 00 in brackets, and a dash with spaces round it after the 90.
    assert texts("Tel (+90) 528 123 45 67 ara") == [("phone", "(+90) 528 123 45 67")]
    assert texts("Tel (0090) 528 123 45 67 ara") == [("phone", "(0090) 528 123 45 67")]
    assert texts("Tel 90 - 528 123 45 67 ara") == [("phone", "90 - 528 123 45 67")]
    assert texts("Tel (+90)(528) 123 45 67") == [("phone", "(+90)(528) 123 45 67")]
    # Twins: a wrong area digit, a digit before, one digit too many.
    assert texts("Kod (+90) 628 123 45 67 son.") == []
    assert texts("Kod (0090) 628 123 45 67 son.") == []
    assert texts("Kod 90 - 628 123 45 67 son.") == []
    assert texts("Kod 1(+90) 528 123 45 67 son.") == []
    assert texts("Kod (+90) 528 123 45 678 son.") == []


def test_a_card_glued_to_letters_or_a_sign_is_found() -> None:
    for body in (f"A{CARD16}", f"{CARD16}B", f"_{CARD16}", f"-{CARD16}", f"Kart{CARD16}son"):
        assert texts(body) == [("card", CARD16)]
    assert texts(f"Kart{grouped(CARD16)}son") == [("card", grouped(CARD16))]


def test_a_card_does_not_change_what_the_other_finders_mark() -> None:
    spaced = f"{CARD16[:4]} {CARD16[4:8]} {CARD16[8:12]} {CARD16[12:]}"
    body = f"{TR_IBAN} {p0.tckn_spaced(tc())} 0528 123 45 67 ali@ornek.example 34 QX1234 {spaced}"
    assert [s.kind for s in find(body)] == [
        "iban",
        "tc_kimlik",
        "phone",
        "email",
        "plate",
        "card",
    ]


@pytest.mark.parametrize(
    "text, card",
    [
        ("Kart 4111 1111 1111 1111 12/28", "4111 1111 1111 1111"),
        ("Kart 4111 1111 1111 1111 123", "4111 1111 1111 1111"),
        ("Adet 3 4111 1111 1111 1111", "4111 1111 1111 1111"),
        ("Tel 0528 123 45 67 4111 1111 1111 1111", "4111 1111 1111 1111"),
        ("Kart 4111-1111-1111-1111 12/28", "4111-1111-1111-1111"),
        ("Kart 5500 0055 5555 5559 CVV 123", "5500 0055 5555 5559"),
        ("Kart 3782 822463 10005 12 28", "3782 822463 10005"),
    ],
)
def test_a_spaced_card_beside_other_numbers_is_found(text: str, card: str) -> None:
    assert [t for k, t in texts(text) if k == "card"] == [card]


@pytest.mark.parametrize(
    "text",
    [
        "Satış 412 873 190 655 301 TL",
        "Satış 123456 789012 345674",
        "Sipariş 1000 2000 3000 4000 5000",
        "T.C. 10000000146",
        "T.C. 100 000 001 46",
        "IBAN TR33 0006 1005 1978 6457 8413 26",
        "Tel +90 528 123 45 67",
        "Tel 0528 123 45 67 89 01",
        "Barkod 8690 1234 5678 9",
    ],
)
def test_a_row_of_plain_numbers_an_identity_number_an_iban_or_a_phone_is_not_a_card(
    text: str,
) -> None:
    assert [k for k, _ in texts(text) if k == "card"] == []


def test_a_number_that_passes_luhn_without_an_issuer_range_or_length_is_refused() -> None:
    assert texts(luhn_complete("100000000000000")) == []  # 16 digits, no issuer
    assert texts(luhn_complete("41111111111111")) == []  # Visa prefix, 15 digits
    assert texts(luhn_complete("37828224631000")) == [("card", luhn_complete("37828224631000"))]
    assert texts(luhn_complete("550000555555555")) == [("card", luhn_complete("550000555555555"))]
