"""Reason codes: the reader's words map to a code of REASON_CODES, and the list we use is the
contract's own."""

import re
from pathlib import Path
from typing import Any

import pytest
from archive_helpers import member_bytes

from record_service.reader.core import read_file
from record_service.reasons import CODES_USED, PASS_THROUGH, code_of

VALUES = Path(__file__).resolve().parents[3] / "packages" / "contracts" / "src" / "values.ts"


def _codes_in_values() -> list[str]:
    text = VALUES.read_text(encoding="utf-8")
    block = re.search(r"export const REASON_CODES = \[(.*?)\] as const;", text, re.DOTALL)
    assert block, "REASON_CODES is not in values.ts"
    return re.findall(r'"([a-z_]+)"', block.group(1))


def test_every_code_we_write_is_in_the_contracts_list() -> None:
    contract = _codes_in_values()
    assert len(contract) > 20
    assert set(CODES_USED) <= set(contract)
    assert PASS_THROUGH <= set(contract)


def test_the_page_range_size_is_the_contracts() -> None:
    from record_service.ranges import PAGE_RANGE_PAGES

    text = VALUES.read_text(encoding="utf-8")
    found = re.search(r"export const PAGE_RANGE_PAGES = (\d+);", text)
    assert found and int(found.group(1)) == 50 == PAGE_RANGE_PAGES
    found = re.search(r"export const PAGE_RANGE_READERS = (\d+);", text)
    assert found and int(found.group(1)) == 3


@pytest.mark.parametrize(
    ("words", "state", "code"),
    [
        ("too large: 61.0 MB, the limit is 50 MB", "skipped", "too_large"),
        ("too large: nested too deep, or it needs too much memory", "skipped", "too_large"),
        ("too slow: reading took longer than 120 seconds", "skipped", "timeout"),
        ("empty: the file has no content", "skipped", "no_text"),
        ("empty: the file has no text", "skipped", "no_text"),
        ("password-protected: this PDF does not open without a password", "skipped", "password"),
        ("damaged: this PDF cannot be opened (PdfReadError)", "skipped", "damaged"),
        (
            "refused: a part of this file holds a document type definition (DTD).",
            "skipped",
            "damaged",
        ),
        ("a kind we do not read: a zip file", "skipped", "unsupported"),
        ("a kind we do not read: an RTF file", "skipped", "unsupported"),
        ("a picture: its text needs text recognition (OCR)", "needs_ocr", "needs_ocr"),
        (
            "a scan: no page has text of its own, all need text recognition",
            "needs_ocr",
            "needs_ocr",
        ),
        ("reading took longer than 150 seconds, so it was stopped", "failed", "timeout"),
        ("reading needed more memory than the cap of 1.5 GB", "failed", "too_large"),
        ("the reader crashed (SIGSEGV)", "failed", "damaged"),
        (
            "the stored copy is not the file that was kept (its SHA-256 differs)",
            "failed",
            "hash_mismatch",
        ),
        ("tried 3 times, and each time the runner stopped before it finished", "failed", "timeout"),
        ("the runner ran into an error", "failed", "other"),
        ("the stored copy is missing", "failed", "other"),
        ("duplicate", "skipped", "duplicate"),
        ("robots", "skipped", "robots"),
        ("hash_mismatch", "failed", "hash_mismatch"),
        (None, "parsed", None),
        (None, None, None),
        (None, "needs_ocr", "needs_ocr"),
        (None, "failed", "other"),
        ("something new", "failed", "other"),
    ],
)
def test_words_become_a_code(words: str | None, state: str | None, code: str | None) -> None:
    assert code_of(words, state) == code
    if code is not None:
        assert code in _codes_in_values()


def test_every_reason_the_archive_expects_is_a_code_that_is_not_other(
    ornek_ci_archive: Any, tmp_path: Path
) -> None:
    """Each file of the `ci` archive the reader does not read ends with a code, and the code is
    never `other`: no file of the key falls through the list."""
    out, manifest = ornek_ci_archive
    seen: dict[str, str] = {}
    gaps: list[str] = []
    for entry in manifest.files:
        found = read_file(out / entry.path, name=Path(entry.path).name)
        if found.state != "parsed":
            code = code_of(found.reason, found.state)
            seen[entry.path] = str(code)
            if code is None or code == "other":
                gaps.append(f"{entry.path}: {found.reason!r} -> {code}")
        for member in entry.members:
            if member.kind == "zip":
                continue
            target = tmp_path / f"m{len(seen)}" / Path(member.path).name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(member_bytes(out / entry.path, member.path))
            inner = read_file(target, name=target.name)
            if inner.state != "parsed":
                code = code_of(inner.reason, inner.state)
                if code is None or code == "other":
                    gaps.append(f"{entry.path}::{member.path}: {inner.reason!r} -> {code}")
    assert gaps == []
    assert set(seen.values()) >= {"needs_ocr", "unsupported"}
