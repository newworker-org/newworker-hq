"""The Brain and the role are named for one transaction only, and SQL is fixed text in one module.

See docs/contracts/data.md, "For the developer". A form that lasts for the whole connection
would carry one request's Brain into the next request on a reused connection. This test reads
every source file of the service and fails when such a form appears.
"""

import ast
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
    # Any other setting (hnsw.*, enable_*, timeouts): a statement that starts with "set" and is not
    # "set local" lasts for the whole connection. Only a statement's start counts (after a quote or
    # a ";"), so "update … set x = …" passes.
    (
        re.compile(
            r"""(?:^|[;"'])\s*set\s+(?!local\b)(?!transaction\b)[a-z_][\w.]*\s*(?:=|\bto\b)""", re.I
        ),
        '"set …" of a setting without "local"',
    ),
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
        "set hnsw.iterative_scan = 'strict_order'",
        "SET enable_seqscan TO off",
        "begin; set statement_timeout = '5s'",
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
        "set local statement_timeout = '5s'",
        "update record\n   set state = 'parsed' where id = %s",
        "insert into passage (id) values (%s) on conflict (id) do update set body = excluded.body",
        "set transaction isolation level read committed",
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


# ---------- the one data module ----------
# CLAUDE.md, rules 3 and 5: SQL lives in src/record_service/db.py only, and every statement
# there is a fixed text. A value goes in as a parameter, never into the text.

DATA_MODULE = SRC / "record_service" / "db.py"
_SQL_CALLS = {"execute", "executemany", "fetch", "fetchrow", "fetchval", "copy_records_to_table"}
_SQL_WORDS = re.compile(
    r"\b(select\s.+\sfrom|insert\s+into|update\s+\w+(\.\w+)?\s+set|delete\s+from"
    r"|set\s+local|set_config)\b",
    re.I | re.S,
)


def fixed_text_problems(source: str) -> list[str]:
    """Every call that sends SQL must give a plain string as its statement."""
    found = []
    for node in ast.walk(ast.parse(source)):
        if (
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Attribute)
            and node.func.attr in _SQL_CALLS
        ):
            first = node.args[0] if node.args else None
            if not (isinstance(first, ast.Constant) and isinstance(first.value, str)):
                found.append(f"line {node.lineno}: {node.func.attr}() without a fixed text")
    return found


def _strings_of(source: str) -> list[str]:
    """The string constants of a file: where SQL would be."""
    return [
        node.value
        for node in ast.walk(ast.parse(source))
        if isinstance(node, ast.Constant) and isinstance(node.value, str)
    ]


def test_the_check_sees_sql_built_from_values() -> None:
    bad = [
        'conn.execute(f"select * from record where id = {x}")',
        'conn.fetch("select * from record where id = " + x)',
        'conn.fetchrow("select %s" % x)',
        'conn.execute("select {}".format(x))',
        "conn.fetchval(statement)",
    ]
    assert all(fixed_text_problems(line) for line in bad)
    assert fixed_text_problems('conn.execute("select 1 where $1", x)') == []


def test_every_statement_in_the_data_module_is_a_fixed_text() -> None:
    assert fixed_text_problems(DATA_MODULE.read_text(encoding="utf-8")) == []


def test_sql_lives_in_the_data_module_only() -> None:
    others = [
        str(path.relative_to(SRC))
        for path in sorted(SRC.rglob("*.py"))
        if path != DATA_MODULE
        and any(_SQL_WORDS.search(text) for text in _strings_of(path.read_text(encoding="utf-8")))
    ]
    assert others == []


def test_the_data_module_steps_into_hq_ingest_and_no_other_role() -> None:
    text = DATA_MODULE.read_text(encoding="utf-8")
    assert set(re.findall(r"set\s+local\s+role\s+(\w+)", text, re.I)) == {"hq_ingest"}
    # It names the Brain in one place, for one transaction, and asks for read committed.
    assert text.count("set_config('hq.brain', $1, true)") == 1
    assert 'isolation="read_committed"' in text
