"""The shared sample file of the personal-data finders: `eval/pii/samples.ornek.json`. The access
service reads the same file, so the two services agree. Offsets are code points."""

import json
from pathlib import Path

import pytest

from record_service.reader.personal import find

SAMPLES_PATH = Path(__file__).resolve().parents[3] / "eval" / "pii" / "samples.ornek.json"
SAMPLES = json.loads(SAMPLES_PATH.read_text(encoding="utf-8"))
KINDS = {"tc_kimlik", "iban", "phone", "email", "plate", "card"}


def test_the_file_has_the_shape_and_enough_samples() -> None:
    assert isinstance(SAMPLES, list)
    assert len(SAMPLES) >= 30
    for sample in SAMPLES:
        assert set(sample) == {"note", "text", "spans"}
        assert isinstance(sample["note"], str)
        assert isinstance(sample["text"], str)
        for span in sample["spans"]:
            assert set(span) == {"kind", "start", "end"}
            assert span["kind"] in KINDS
            assert 0 <= span["start"] < span["end"] <= len(sample["text"])
    seen = {span["kind"] for sample in SAMPLES for span in sample["spans"]}
    assert seen == KINDS
    assert any(any(ord(c) > 0xFFFF for c in sample["text"]) for sample in SAMPLES)


@pytest.mark.parametrize("sample", SAMPLES, ids=[s["note"] for s in SAMPLES])
def test_find_gives_exactly_the_spans_of_the_sample(sample: dict[str, object]) -> None:
    text = str(sample["text"])
    got = [{"kind": s.kind, "start": s.start, "end": s.end} for s in find(text)]
    assert got == sample["spans"]
