"""The Brain and the role are named for one transaction only.

See docs/contracts/data.md, "For the developer". A form that lasts for the whole connection
would carry one request's Brain into the next request on a reused connection. This test reads
every source file of the service and fails when such a form appears.
"""

import re
from pathlib import Path

import pytest

SRC = Path(__file__).resolve().parent.parent / "src"

FORBIDDEN: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"(?<!\blocal\s)\bset\s+(session\s+)?role\b", re.I), '"set role" without "local"'),
    (re.compile(r"\breset\s+role\b", re.I), '"reset role"'),
    (re.compile(r"\bset\s+session\b", re.I), '"set session"'),
    (re.compile(r"(?<!\blocal\s)\bset\s+hq\.", re.I), '"set hq.…" without "local"'),
    (re.compile(r"set_config\s*\([^;]*,\s*false\s*\)", re.I), "set_config(…, false)"),
    # At these levels a revoked share link keeps reading, and a writer can keep an old, lower level.
    (re.compile(r"\brepeatable\s+read\b", re.I), '"repeatable read"'),
    (re.compile(r"\bserializable\b", re.I), '"serializable"'),
]


def problems(text: str) -> list[str]:
    one_space = re.sub(r"\s+", " ", text)
    return [words for pattern, words in FORBIDDEN if pattern.search(one_space)]


@pytest.mark.parametrize(
    "sql",
    [
        "set role hq_ingest",
        "SET ROLE hq_ingest",
        "set session role hq_ingest",
        "reset role",
        "set session authorization hq_record",
        "set hq.brain = '00000000-0000-0000-0000-00000000000a'",
        "select set_config('hq.brain', %s, false)",
        "select set_config('hq.brain', %s,\n  false)",
        "begin isolation level repeatable read",
        "set transaction isolation level serializable",
    ],
)
def test_the_test_sees(sql: str) -> None:
    assert problems(sql) != []


@pytest.mark.parametrize(
    "sql",
    [
        "set local role hq_ingest",
        "SET LOCAL  ROLE hq_ingest",
        "select set_config('hq.brain', %s, true)",
        "set local hq.all_brains = 'on'",
    ],
)
def test_the_test_lets_through(sql: str) -> None:
    assert problems(sql) == []


def test_no_source_file_uses_another_form() -> None:
    found = [
        f"{path}: {words}"
        for path in sorted(SRC.rglob("*"))
        if path.suffix in {".py", ".sql"}
        for words in problems(path.read_text(encoding="utf-8"))
    ]
    assert found == []
