"""Fake personal data that cannot belong to a real person, and the decoys that must not be found.

Where each choice comes from is in the brief of job P0 (sources opened on 5 Dec 2026). Every
check function here is the one the tests use.
"""

import random
import re

TCKN_BASES = tuple(range(100000001, 100000031))  # the whole pool, in one place
BANK_CODE = "00000"
RESERVED_MOBILE = "528"
RESERVED_LANDLINE = "299"
FIRST_PLATE_LETTERS = "ABCDEFGHJKLMNPRSTUVYZ"
RARE_LETTERS = "QWX"


def _tckn_digits(base: int) -> str:
    d = [int(c) for c in str(base)]
    d10 = (7 * (d[0] + d[2] + d[4] + d[6] + d[8]) - (d[1] + d[3] + d[5] + d[7])) % 10
    d11 = (sum(d) + d10) % 10
    return f"{base}{d10}{d11}"


TCKN_POOL = tuple(_tckn_digits(b) for b in TCKN_BASES)


def tckn_ok(value: str) -> bool:
    if not re.fullmatch(r"[1-9]\d{10}", value):
        return False
    d = [int(c) for c in value]
    d10 = (7 * (d[0] + d[2] + d[4] + d[6] + d[8]) - (d[1] + d[3] + d[5] + d[7])) % 10
    return d[9] == d10 and d[10] == sum(d[:10]) % 10


def tckn_spaced(value: str) -> str:
    return f"{value[:3]} {value[3:6]} {value[6:9]} {value[9:]}"


def _iban_check(country_bban: str) -> int:
    moved = country_bban + "2927" + "00"  # T=29, R=27, check digits as 00
    return 98 - int(moved) % 97


def make_iban(rng: random.Random) -> str:
    account = "".join(rng.choice("0123456789") for _ in range(16))
    bban = BANK_CODE + "0" + account
    return f"TR{_iban_check(bban):02d}{bban}"


def iban_ok(value: str) -> bool:
    compact = value.replace(" ", "")
    if not re.fullmatch(r"TR\d{24}", compact):
        return False
    digits = "".join(str(int(c, 36)) for c in compact[4:] + compact[:4])
    return int(digits) % 97 == 1


def iban_spaced(value: str) -> str:
    return " ".join(value[i : i + 4] for i in range(0, 26, 4)).strip()


def iban_reserved(value: str) -> bool:
    return value.replace(" ", "")[4:9] == BANK_CODE and value.replace(" ", "")[9] == "0"


def break_iban(value: str) -> str:
    """The same shape with wrong check digits."""
    check = (int(value[2:4]) % 90) + 5
    broken = f"TR{check:02d}{value[4:]}"
    return broken if not iban_ok(broken) else f"TR{(check % 90) + 5:02d}{value[4:]}"


def make_mobile(rng: random.Random) -> str:
    return "0" + RESERVED_MOBILE + "".join(rng.choice("0123456789") for _ in range(7))


def make_landline(rng: random.Random) -> str:
    return "0" + RESERVED_LANDLINE + "".join(rng.choice("0123456789") for _ in range(7))


def phone_forms(canonical: str, variant: int) -> str:
    """0528 123 45 67 / +90 528 123 45 67 / (0528) 123 45 67, and for a landline 0 (299) ..."""
    ndc, rest = canonical[1:4], canonical[4:]
    tail = f"{rest[:3]} {rest[3:5]} {rest[5:]}"
    if ndc == RESERVED_LANDLINE:
        return f"0 ({ndc}) {tail}"
    return (f"0{ndc} {tail}", f"+90 {ndc} {tail}", f"(0{ndc}) {tail}")[variant % 3]


def phone_digits(written: str) -> str:
    digits = re.sub(r"\D", "", written)
    if digits.startswith("90") and len(digits) == 12:
        digits = "0" + digits[2:]
    return digits


def phone_valid(written: str) -> bool:
    digits = phone_digits(written)
    return bool(re.fullmatch(r"0([2-4]\d{2}|5\d{2})\d{7}", digits))


def phone_reserved(written: str) -> bool:
    return phone_digits(written)[1:4] in (RESERVED_MOBILE, RESERVED_LANDLINE)


def ascii_name(text: str) -> str:
    table = str.maketrans("çğıöşüÇĞİÖŞÜ", "cgiosuCGIOSU")
    return text.translate(table).lower()


def make_email(first: str, last: str, domain: str) -> str:
    return f"{ascii_name(first)}.{ascii_name(last)}@{domain}"


def email_ok(value: str) -> bool:
    return bool(re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", value))


def email_reserved(value: str) -> bool:
    domain = value.rsplit("@", 1)[1].lower()
    return domain.endswith(".example") or domain in ("example.com", "example.net", "example.org")


_PLATE = re.compile(r"(0[1-9]|[1-7]\d|8[01]) ([A-Z]\d{4,5}|[A-Z]{2}\d{3,4}|[A-Z]{3}\d{2,3})")


def make_plate(rng: random.Random) -> str:
    province = rng.randint(1, 81)
    shape = rng.choice([(1, 4), (1, 5), (2, 3), (2, 4), (3, 2), (3, 3)])
    letters = [rng.choice(FIRST_PLATE_LETTERS) for _ in range(shape[0])]
    letters[rng.randrange(len(letters))] = rng.choice(RARE_LETTERS)
    digits = "".join(rng.choice("0123456789") for _ in range(shape[1]))
    return f"{province:02d} {''.join(letters)}{digits}"


def plate_ok(value: str) -> bool:
    return bool(_PLATE.fullmatch(value))


def plate_reserved(value: str) -> bool:
    return plate_ok(value) and any(c in RARE_LETTERS for c in value.split(" ")[1] if c.isalpha())


def decoy_order_number(rng: random.Random) -> str:
    while True:
        value = "2025" + "".join(rng.choice("0123456789") for _ in range(7))
        if not tckn_ok(value):
            return value


def decoy_phone(rng: random.Random) -> str:
    """A phone-shaped invoice number: area code 111 does not exist."""
    return "0111 " + f"{rng.randint(100, 999)} {rng.randint(10, 99)} {rng.randint(10, 99)}"
