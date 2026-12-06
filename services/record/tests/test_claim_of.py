"""Where the runner takes the browser's hash claim from."""

from pathlib import Path
from typing import Any

import pytest

from record_service.db import RecordToRead
from record_service.r2 import Copy
from record_service.runner import _claim_of

KEY = "a" * 64
HEADER = "b" * 64


def _record(meta: dict[str, Any]) -> RecordToRead:
    return RecordToRead(
        id="r", brain_id="b", title="Örnek", state="received", storage_key="k",
        mime=None, sha256=None, meta=meta,
    )  # fmt: skip


def test_the_meta_key_wins_over_the_header() -> None:
    assert _claim_of(_record({"sha256_claim": KEY}), Copy(Path("x"), HEADER)) == KEY


@pytest.mark.parametrize("bad", ["g" * 64, "a" * 63, "A" * 64, "a" * 65, 12, None, ["a" * 64]])
def test_a_bad_key_falls_back_to_the_header(bad: object) -> None:
    assert _claim_of(_record({"sha256_claim": bad}), Copy(Path("x"), HEADER)) == HEADER


def test_neither_gives_none() -> None:
    assert _claim_of(_record({}), Copy(Path("x"), None)) is None
