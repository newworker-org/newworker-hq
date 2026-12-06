"""The three archive sizes as data. The plan reads these and nothing else decides a count."""

from dataclasses import dataclass


@dataclass(frozen=True)
class SizeSpec:
    name: str
    companies: int
    products: int  # rows of the 2025 price list
    updates: int  # lines of the group: 2025 list -> 2026 list
    clash_group: int  # lines of the group: the 2025 list -> its "v2"
    plain_updates: int  # single updates between two ordinary files
    plain_clashes: int  # single clashes between two ordinary files
    corroborations: int
    staff: int  # people with a role and a start date
    pii_staff: int  # rows of the staff sheet that carry personal data (30 at most)
    singles: int  # facts in the ordinary files, one or two lines each
    per_doc: int  # facts in one ordinary file
    filler_docs: int  # ordinary files that carry words and no facts
    filler_lines: int  # lines of words in a filler file
    long_pages: int
    scan_pages: int
    scan_dpi: int
    scans: int  # full scans, each company
    giant_pages: int  # one scan of about a gigabyte, only the first company; 0 for none
    never_load: int
    hostile: int
    duplicates: int
    near_duplicates: int  # near duplicates of the kind "same facts" (a), on top of the group (b)
    unreadable: int  # of each of rtf, png, zip, damaged pdf, mixed pdf, password pdf


CI = SizeSpec(
    name="ci", companies=1, products=12, updates=3, clash_group=5, plain_updates=1,
    plain_clashes=2, corroborations=3, staff=8, pii_staff=8, singles=30, per_doc=6,
    filler_docs=4, filler_lines=8, long_pages=60, scan_pages=2, scan_dpi=40, scans=1,
    giant_pages=0, never_load=2, hostile=2, duplicates=1, near_duplicates=1, unreadable=1,
)  # fmt: skip
SCALE = SizeSpec(
    name="scale", companies=2, products=250, updates=40, clash_group=40, plain_updates=20,
    plain_clashes=20, corroborations=40, staff=120, pii_staff=20, singles=1500, per_doc=12,
    filler_docs=300, filler_lines=25, long_pages=300, scan_pages=11, scan_dpi=150, scans=4,
    giant_pages=0, never_load=4, hostile=6, duplicates=25, near_duplicates=15, unreadable=8,
)  # fmt: skip
LARGE = SizeSpec(
    name="large", companies=3, products=1200, updates=200, clash_group=300, plain_updates=100,
    plain_clashes=40, corroborations=200, staff=350, pii_staff=30, singles=3000, per_doc=12,
    filler_docs=700, filler_lines=40, long_pages=600, scan_pages=23, scan_dpi=300, scans=4,
    giant_pages=112, never_load=7, hostile=7, duplicates=17, near_duplicates=12, unreadable=20,
)  # fmt: skip

SIZES = {"ci": CI, "scale": SCALE, "large": LARGE}
