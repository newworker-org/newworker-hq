"""eval/pii/parity.ornek.json is the answer of these finders (personal.py) on the texts the access
service's TypeScript copy must agree on. This test fails when the file is stale: then run
`uv run --project services/record python eval/pii/parity.py` from the repository root."""

import importlib.util
import json
from pathlib import Path
from types import ModuleType

PARITY_SCRIPT = Path(__file__).resolve().parents[3] / "eval" / "pii" / "parity.py"


def _parity_module() -> ModuleType:
    spec = importlib.util.spec_from_file_location("pii_parity", PARITY_SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_the_parity_file_is_what_personal_py_finds_today() -> None:
    parity = _parity_module()
    # Compared as data: the repository's formatter (biome) may lay the file out its own way.
    want = parity.build()
    have = json.loads(parity.PARITY_PATH.read_text(encoding="utf-8"))
    assert have == want, "eval/pii/parity.ornek.json is stale: run eval/pii/parity.py"


def test_the_parity_file_covers_every_separator_and_the_wrapped_values() -> None:
    parity = _parity_module()
    notes = [note for note, _ in parity.texts()]
    for sep in ("\u0085", "\x1c", "\x1d", "\x1e", "\x1f", "﻿", " ", "　"):
        assert any(f"[U+{ord(sep):04X}]" in note for note in notes)
    assert any(note.startswith("IBAN wrapped") for note in notes)


def test_the_parity_file_covers_values_that_touch() -> None:
    parity = _parity_module()
    notes = [note for note, _ in parity.texts()]
    kinds = ["card", "email", "iban", "phone", "plate", "tc_kimlik"]
    for a in kinds:
        for b in kinds:
            assert any(note.startswith(f"touching pair: {a} 1 then {b} 1") for note in notes)
            assert f"touching pair beside an emoji: {a} then {b}" in notes
    assert sum(1 for note in notes if note.startswith("touching three: ")) == 216
    assert "touching: e-mail then phone" in notes
