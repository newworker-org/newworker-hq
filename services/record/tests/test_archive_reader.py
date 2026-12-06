"""The key of the CI archive against the real reader: states, reasons, facts and personal data."""

import re
from collections.abc import Callable
from pathlib import Path
from typing import Any

from archive_helpers import member_bytes
from ornek_archive import pii
from ornek_archive.manifest import Manifest

from record_service.reader.core import read_file
from record_service.reader.result import ReadResult

# Reader gaps found while building the key: none so far. List one here with its reason.
KNOWN_GAPS: dict[str, str] = {}


def _even(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def _reads(out: Path, manifest: Manifest, tmp: Path) -> dict[str, ReadResult]:
    """Every file, and every ZIP member as "zip path::member"."""
    results: dict[str, ReadResult] = {}
    for entry in manifest.files:
        results[entry.path] = read_file(out / entry.path, name=Path(entry.path).name)
        for member in entry.members:
            if member.kind == "zip":
                continue
            target = tmp / f"member-{len(results)}" / Path(member.path).name
            target.parent.mkdir(parents=True)
            target.write_bytes(member_bytes(out / entry.path, member.path))
            results[f"{entry.path}::{member.path}"] = read_file(target, name=target.name)
    return results


def _reason_ok(wanted: str | None, got: str | None) -> bool:
    return got is None if wanted is None else bool(got and got.startswith(wanted))


def test_every_file_ends_as_the_key_says(ornek_ci_archive: Any, tmp_path: Path) -> None:
    out, manifest = ornek_ci_archive
    results = _reads(out, manifest, tmp_path)
    wrong: list[str] = []
    for entry in manifest.files:
        wanted = entry.expect.now
        got = results[entry.path]
        if entry.path in KNOWN_GAPS:
            continue
        if got.state != wanted.state or not _reason_ok(wanted.reason, got.reason):
            wrong.append(
                f"{entry.path}: wanted {wanted.state}/{wanted.reason}, got {got.state}/{got.reason}"
            )
        for member in entry.members:
            if member.kind == "zip":
                continue
            got = results[f"{entry.path}::{member.path}"]
            wanted = member.expect.now
            if got.state != wanted.state or not _reason_ok(wanted.reason, got.reason):
                wrong.append(f"{entry.path}::{member.path}: wanted {wanted.state}, got {got.state}")
    assert wrong == []


def test_duplicates_share_bytes_and_the_later_path_is_seen(ornek_ci_archive: Any) -> None:
    out, manifest = ornek_ci_archive
    by_path = {e.path: e for e in manifest.files}
    assert manifest.duplicates
    for dup in manifest.duplicates:
        assert by_path[dup.file].sha256 == by_path[dup.same_as].sha256
        assert dup.file > dup.same_as  # sorted order: the later path is the one that is seen
        assert by_path[dup.file].expect.now.intake == "seen"
        assert by_path[dup.same_as].expect.now.intake == "kept"


def test_facts_are_where_the_key_says(ornek_ci_archive: Any, tmp_path: Path) -> None:
    out, manifest = ornek_ci_archive
    results = _reads(out, manifest, tmp_path)
    kinds = {e.path: e.kind for e in manifest.files}
    missing: list[str] = []
    checked = 0
    for fact in manifest.facts:
        assert fact.sources, fact.id
        for source in fact.sources:
            key = source.file if source.in_zip is None else f"{source.file}::{source.in_zip}"
            if key in KNOWN_GAPS:
                continue
            result = results[key]
            assert result.state == "parsed", key
            checked += 1
            if _even(source.text) not in _even(result.text) or source.written not in source.text:
                missing.append(f"{key}: {source.text[:80]}")
            page = source.where.get("page")
            if page is not None and kinds[source.file] == "pdf_text":
                on_page = next(p for p in result.pages if p.number == page)
                if _even(source.text) not in _even(on_page.text):
                    missing.append(f"{key}: not on page {page}: {source.text[:60]}")
    assert checked > 90
    assert missing == []


def _in_pool(value: str) -> bool:
    return value in pii.TCKN_POOL


_CHECKS: dict[str, tuple[Callable[[str], bool], Callable[[str], bool]]] = {
    "tckn": (pii.tckn_ok, _in_pool),
    "iban": (pii.iban_ok, pii.iban_reserved),
    "phone": (pii.phone_valid, pii.phone_reserved),
    "email": (pii.email_ok, pii.email_reserved),
    "plate": (pii.plate_ok, pii.plate_reserved),
}


def test_personal_data_passes_its_check_and_sits_in_reserved_space(ornek_ci_archive: Any) -> None:
    _, manifest = ornek_ci_archive
    seen = {p.type for p in manifest.pii if not p.decoy}
    assert seen == set(_CHECKS)
    assert any(p.decoy for p in manifest.pii)
    for p in manifest.pii:
        check, reserved = _CHECKS[p.type]
        probe = p.written if p.type == "phone" else p.value
        if p.decoy:
            assert not check(probe), p
            assert p.why
        else:
            assert check(probe), p
            assert reserved(probe), p
    assert len(pii.TCKN_POOL) == 30 and pii.TCKN_POOL[0] == "10000000146"


def test_personal_values_are_found_in_their_own_files_and_nowhere_else(
    ornek_ci_archive: Any, tmp_path: Path
) -> None:
    out, manifest = ornek_ci_archive
    results = _reads(out, manifest, tmp_path)
    listed: dict[str, set[str]] = {}
    forms: dict[str, set[str]] = {}
    for p in manifest.pii:
        key = p.file if p.in_zip is None else f"{p.file}::{p.in_zip}"
        listed.setdefault(p.value, set()).add(key)
        forms.setdefault(p.value, set()).update({p.written, p.value} - {""})
        if key in results and results[key].state == "parsed":
            assert _even(p.written) in _even(results[key].text), (key, p.id)
    stray: list[str] = []
    for key, result in results.items():
        if result.state != "parsed":
            continue
        text = _even(result.text)
        for value, shapes in forms.items():
            if key not in listed[value] and any(s in text for s in shapes if len(s) >= 9):
                stray.append(f"{value} in {key}")
    assert stray == []
