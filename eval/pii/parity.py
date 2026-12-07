"""Makes eval/pii/parity.ornek.json: the texts on which the two copies of the personal-data
finders must agree, with the spans the record service's finders (personal.py) give them.

The access service keeps a TypeScript copy of the finders (services/access/src/model/finders.ts),
which masks values before a request leaves. Its test reads parity.ornek.json and fails on any
difference. services/record/tests/test_pii_parity.py makes the texts again, runs personal.py over
them and fails when the file is stale, so the file is always Python's answer.

The texts: every sample of samples.ornek.json, then the same sample with each space replaced by
each separator below (every character Python counts as white space, every Unicode space and line
separator, and the format characters that look like one), then values wrapped across a line,
then values that touch with no space between them: every value of a sample that holds one value
glued to every other in both orders, three in a row, longer runs, and the same beside a character
outside the BMP (offsets are code points there and UTF-16 units in TypeScript).

Run it from the repository root after a change to the samples or to personal.py:

    uv run --project services/record python eval/pii/parity.py
    pnpm exec biome format --write eval/pii/parity.ornek.json
"""

import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
SAMPLES_PATH = HERE / "samples.ornek.json"
PARITY_PATH = HERE / "parity.ornek.json"

# Every character Python counts as white space (str.isspace, and `\s` in a str pattern), which
# holds every Unicode space separator (Zs), U+2028 and U+2029; then characters that look like
# one and are not white space in Python (JavaScript's `\s` takes U+FEFF).
SEPARATORS = [chr(c) for c in range(0x3001) if chr(c).isspace()] + [
    "᠎",  # Mongolian vowel separator
    "​",  # zero width space
    "‌",
    "‍",
    "⁠",  # word joiner
    "﻿",  # zero width no-break space
    "­",  # soft hyphen
]

# Values that a line break splits, as a PDF or a mail wraps them.
WRAPPED = [
    ("IBAN wrapped", "Hesap TR14 0000 0001 2345{br}6789 0123 45 Örnek Ali."),
    ("IBAN wrapped, compact", "Hesap TR140000000123{br}456789012345 Örnek Ali."),
    ("phone wrapped", "Tel 0528 123{br}45 67 tamam"),
    ("phone wrapped after its trunk", "Tel 0528{br}123 45 67 tamam"),
    ("T.C. number wrapped", "T.C. 100 000{br}002 14 Örnek Ayşe"),
    ("card wrapped", "Kart 4111 1111{br}1111 1111 son."),
    ("plate wrapped", "Araç 34{br}QX 1234 park etti"),
]
BREAKS = ["\n", "\r\n", "\r", "\u0085", " ", " ", "\x1c", "\x1d", "\x1e", "\x1f"]


# Values that touch, as the mask and passage.pii once missed them.
TOUCHING = [
    ("touching: phone then e-mail", "Örnek Ali 0528 123 45 67ornek@example.com"),
    ("touching: IBAN then e-mail", "TR14 0000 0001 2345 6789 0123 45ornek@example.com"),
    ("touching: e-mail then phone", "ornek@example.com0528 123 45 67"),
    ("touching: compact IBAN then e-mail", "TR140000000123456789012345ornek@example.com"),
    ("touching: e-mail, IBAN, phone", "Örnek: ornek@example.comTR14 0000 0001 2345 6789 0123 450528 123 45 67 son."),
    ("touching: T.C. number, phone, card", "Örnek: 100000001460528 123 45 674111111111111111 son."),
    ("touching: 30 phones in a row", "Örnek " + "05281234567" * 30),
    ("touching: 120 phones in a row, more than the passes finish", "Örnek " + "05281234567" * 120),
    ("touching: 4 kinds, twice", "Örnek " + ("0528 123 45 67" + "10000000146" + "4111111111111111" + "TR140000000123456789012345") * 2),
]


def single_values(samples: list[dict[str, object]]) -> dict[str, list[str]]:
    """The value of each sample that holds exactly one, by kind, in the samples' order."""
    out: dict[str, list[str]] = {}
    for sample in samples:
        spans = sample["spans"]
        assert isinstance(spans, list)
        if len(spans) != 1:
            continue
        text = str(sample["text"])
        out.setdefault(spans[0]["kind"], []).append(text[spans[0]["start"] : spans[0]["end"]])
    return out


def texts() -> list[tuple[str, str]]:
    """(note, text) for every text both copies must agree on, in a fixed order."""
    samples = json.loads(SAMPLES_PATH.read_text(encoding="utf-8"))
    out: list[tuple[str, str]] = []
    for sample in samples:
        out.append((sample["note"], sample["text"]))
        for sep in SEPARATORS:
            if sep == " " or " " not in sample["text"]:
                continue
            out.append((f"{sample['note']} [U+{ord(sep):04X}]", sample["text"].replace(" ", sep)))
    for note, text in WRAPPED:
        for br in BREAKS:
            name = " ".join(f"U+{ord(c):04X}" for c in br)
            out.append((f"{note} [{name}]", text.replace("{br}", br)))
    out.extend(TOUCHING)
    values = single_values(samples)
    kinds = sorted(values)
    # Every pair of kinds in both orders: every value of the first beside the first value of the
    # second, and the first value of the first beside every value of the second. (The tests of
    # each service glue every value to every other: test_pii_touching.py, finders.test.ts.)
    for a in kinds:
        for b in kinds:
            pairs = [(i, 0) for i in range(len(values[a]))]
            pairs += [(0, j) for j in range(1, len(values[b]))]
            for i, j in pairs:
                x, y = values[a][i], values[b][j]
                out.append((f"touching pair: {a} {i + 1} then {b} {j + 1}", f"Örnek: {x}{y} son."))
    firsts = {kind: values[kind][0] for kind in kinds}
    for a in kinds:
        for b in kinds:
            out.append((f"touching pair beside an emoji: {a} then {b}", f"😀{firsts[a]}{firsts[b]}😀 son"))
            for c in kinds:
                out.append(
                    (f"touching three: {a}, {b}, {c}", f"Örnek: {firsts[a]}{firsts[b]}{firsts[c]} son.")
                )
    return out


def build() -> list[dict[str, object]]:
    sys.path.insert(0, str(HERE.parents[1] / "services" / "record" / "src"))
    from record_service.reader.personal import find

    return [
        {
            "note": note,
            "text": text,
            "spans": [{"kind": s.kind, "start": s.start, "end": s.end} for s in find(text)],
        }
        for note, text in texts()
    ]


def render(rows: list[dict[str, object]]) -> str:
    """One row a line. `pnpm format` (biome) lays it out its own way; the test compares data."""
    lines = [json.dumps(row, ensure_ascii=True) for row in rows]
    return "[\n" + ",\n".join(lines) + "\n]\n"


if __name__ == "__main__":
    PARITY_PATH.write_text(render(build()), encoding="utf-8")
    print(f"wrote {PARITY_PATH.name}")
