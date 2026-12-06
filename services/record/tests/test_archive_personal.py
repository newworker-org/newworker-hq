"""The finders against the CI archive's ground truth: every planted value is found, no decoy is,
and nothing else is. Scored only on files the key says are kept and the reader parsed."""

import re
from pathlib import Path
from typing import Any

from archive_helpers import read_all

from record_service.reader import personal

KIND = {"tckn": "tc_kimlik", "iban": "iban", "phone": "phone", "email": "email", "plate": "plate"}


def _even(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def _scored(out: Path, manifest: Any, tmp: Path) -> dict[str, list[tuple[str, str]]]:
    """For each scored file or member, its found (kind, text) pairs, over its passages."""
    results = read_all(out, manifest, tmp)
    keep = {e.path: e.expect.now.intake == "kept" for e in manifest.files}
    found: dict[str, list[tuple[str, str]]] = {}
    for key, result in results.items():
        if result.state != "parsed" or not keep[key.split("::")[0]]:
            continue
        spans: list[tuple[str, str]] = []
        for passage in result.passages:
            body = passage.body
            spans += [(s.kind, _even(body[s.start : s.end])) for s in personal.find(body)]
        found[key] = spans
    return found


def _key(row: Any) -> str:
    return row.file if row.in_zip is None else f"{row.file}::{row.in_zip}"


def test_the_finders_find_every_planted_value_no_decoy_and_no_stray(
    ornek_ci_archive: Any, tmp_path: Path
) -> None:
    out, manifest = ornek_ci_archive
    found = _scored(out, manifest, tmp_path)
    missed: list[str] = []
    wrongly: list[str] = []
    planted: dict[str, int] = {}
    hit: dict[str, int] = {}
    for row in manifest.pii:
        key = _key(row)
        if key not in found:
            continue
        kind, text = KIND[row.type], _even(row.written)
        if row.decoy:
            if any(text == t for _, t in found[key]):
                wrongly.append(f"{key}: {row.written}")
            continue
        planted[kind] = planted.get(kind, 0) + 1
        if (kind, text) in found[key]:
            hit[kind] = hit.get(kind, 0) + 1
        else:
            missed.append(f"{key}: {kind} {row.written}")
    for kind in KIND.values():
        print(f"recall {kind}: found {hit.get(kind, 0)} / planted {planted.get(kind, 0)}")
    assert set(planted) == set(KIND.values())
    assert missed == []
    assert wrongly == []

    expected: dict[str, set[tuple[str, str]]] = {}
    for row in manifest.pii:
        if not row.decoy:
            expected.setdefault(_key(row), set()).add((KIND[row.type], _even(row.written)))
    strays = [
        f"{key}: {kind} {text}"
        for key, spans in found.items()
        for kind, text in spans
        if (kind, text) not in expected.get(key, set())
    ]
    assert strays == []
