"""For the tests that need a database. They run through "pnpm with-db", which gives a fresh,
migrated and seeded database with the three logins:

    pnpm with-db bash -c "cd services/record && uv run pytest tests_db"

DATABASE_URL is the owner: it only sets rows up and looks at what the runner wrote, past the
seal. The runner under test signs in as the real hq_record login (RECORD_DATABASE_URL).
"""

import asyncio
import hashlib
import json
import os
import secrets
import sys
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Any

import asyncpg

from record_service.db import Data, connect
from record_service.fetching.client import Fetcher
from record_service.runner import Runner
from record_service.settings import ReadLimits, RunnerSettings
from record_service.storage import LocalStorage, raw_key

OWNER_URL = os.environ.get("DATABASE_URL", "")
RECORD_URL = os.environ.get("RECORD_DATABASE_URL", "")
ACCESS_URL = os.environ.get("ACCESS_DATABASE_URL", "")
if not OWNER_URL or not RECORD_URL:
    raise RuntimeError(
        "These tests need a database. Run them through: "
        'pnpm with-db bash -c "cd services/record && uv run pytest tests_db"'
    )

REPO = Path(__file__).resolve().parents[3]
FAKE = Path(__file__).resolve().parents[1] / "tests" / "fake_child.py"


def fake(which: str) -> tuple[str, ...]:
    return (sys.executable, "-I", "-X", "utf8", str(FAKE), which)


def unique(prefix: str = "ornek") -> str:
    return f"{prefix}-{secrets.token_hex(4)}"


async def owner(sql: str, *args: Any) -> list[Any]:
    """One statement as the owner, past the seal: set-up and looking, never the code under test."""
    conn = await asyncpg.connect(OWNER_URL)
    try:
        async with conn.transaction():
            await conn.execute("set local hq.all_brains = 'on'")
            return list(await conn.fetch(sql, *args))
    finally:
        await conn.close()


async def one(sql: str, *args: Any) -> Any:
    rows = await owner(sql, *args)
    assert len(rows) == 1, f"expected one row, got {len(rows)}"
    return rows[0]


@dataclass
class Harness:
    store: LocalStorage
    data: Data
    settings: RunnerSettings
    logs: list[str] = field(default_factory=list)

    def runner(
        self,
        child: tuple[str, ...] | None = None,
        *,
        fetcher: Fetcher | None = None,
        **settings: Any,
    ) -> Runner:
        changed = replace(self.settings, **settings)
        if child is None:
            return Runner(self.data, self.store, changed, log=self.logs.append, fetcher=fetcher)
        return Runner(
            self.data,
            self.store,
            changed,
            child_command=child,
            log=self.logs.append,
            fetcher=fetcher,
        )

    async def brain(self) -> str:
        slug = unique()
        row = await one(
            "insert into brain (kind, slug, name) values ('company', $1, $2) returning id::text",
            slug,
            f"Örnek {slug}",
        )
        return str(row["id"])

    async def drop(
        self,
        brain_id: str,
        name: str,
        content: bytes,
        *,
        file_date: str | None = None,
        meta: dict[str, str] | None = None,
        path: str | None = None,
        state: str = "received",
        keep_copy: bool = True,
    ) -> str:
        """What the Keep step does: the raw copy in the store, and the record at level 3.
        `file_date` is the file's own modification time (record.file_date), as a timestamp."""
        sha = hashlib.sha256(content).hexdigest()
        key = raw_key(brain_id, sha)
        if keep_copy:
            source = self.store.root.parent / f"in-{secrets.token_hex(4)}"
            source.write_bytes(content)
            self.store.put_file(key, source)
        given = {"file_name": name, **(meta or {})}
        row = await one(
            """insert into record (brain_id, kind, origin, title, path, bytes, sha256, storage_key,
                                   sensitivity, state, meta, file_date)
               values ($1, 'file', 'upload', $2, $3, $4, $5, $6, 3, $7, $8::jsonb,
                       $9::text::timestamptz)
               returning id::text""",
            brain_id,
            name,
            path,
            len(content),
            sha,
            key,
            state,
            json.dumps(given),
            file_date,
        )
        return str(row["id"])

    async def drop_in_parts(
        self,
        brain_id: str,
        name: str,
        content: bytes,
        *,
        store: Any = None,
        meta: dict[str, str] | None = None,
    ) -> tuple[str, str]:
        """What the end of a parts upload leaves (F1's finish): the file under
        brains/<brain id>/up/<upload id>, and a record with its SHA-256 empty. Returns the
        record's id and the stored key."""
        key = f"brains/{brain_id}/up/{uuid.uuid4()}"
        source = self.store.root.parent / f"in-{secrets.token_hex(4)}"
        source.write_bytes(content)
        (store or self.store).put_file(key, source)
        row = await one(
            """insert into record (brain_id, kind, origin, title, bytes, sha256, storage_key,
                                   sensitivity, state, meta)
               values ($1, 'file', 'upload', $2, $3, null, $4, 3, 'received', $5::jsonb)
               returning id::text""",
            brain_id,
            name,
            len(content),
            key,
            json.dumps({"file_name": name, **(meta or {})}),
        )
        return str(row["id"]), key

    async def placeholder(self, brain_id: str, url: str) -> str:
        """What the access service writes for an address a worker wants read: a record of kind
        web, origin crawl, with its url, waiting (contract worker.md)."""
        row = await one(
            """insert into record (brain_id, kind, origin, title, url, sensitivity, state)
               values ($1, 'web', 'crawl', $2, $3, 1, 'received') returning id::text""",
            brain_id,
            url,
            url,
        )
        return str(row["id"])

    async def task(
        self,
        brain_id: str | None,
        record_id: str | None,
        *,
        worker: str = "parser",
        input: dict[str, Any] | None = None,
    ) -> str:
        given = input if input is not None else {"record_id": record_id}
        row = await one(
            """insert into task (brain_id, worker, kind, trigger, input)
               values ($1, $2, 'intake', 'event', $3::jsonb) returning id::text""",
            brain_id,
            worker,
            json.dumps(given),
        )
        return str(row["id"])


@asynccontextmanager
async def harness(tmp_path: Path) -> AsyncIterator[Harness]:
    # The tests share one database: a task an earlier test left waiting would be taken by this one.
    await owner(
        """update task set state = 'done', lease_until = null
            where state in ('queued', 'running') and worker in ('parser', 'fetcher')
                  and brain_id in (select id from brain where name like 'Örnek %')"""
    )
    pool = await connect(RECORD_URL)
    try:
        store = LocalStorage(tmp_path / "store")
        store.root.mkdir(parents=True, exist_ok=True)
        settings = RunnerSettings(
            database_url=RECORD_URL,
            storage_dir=store.root,
            read=ReadLimits(timeout_seconds=30),
            lease_seconds=30,
            poll_seconds=0.1,
        )
        yield Harness(store=store, data=Data(pool), settings=settings)
    finally:
        await pool.close()


def in_db(test: Callable[[Harness], Awaitable[None]]) -> Callable[[Path], None]:
    """Turns `async def test_x(h)` into a test that pytest runs, with a fresh harness."""

    def run(tmp_path: Path) -> None:
        async def go() -> None:
            async with harness(tmp_path) as h:
                await test(h)

        asyncio.run(go())

    run.__name__ = test.__name__
    run.__doc__ = test.__doc__
    return run


async def task_row(task_id: str) -> Any:
    return await one(
        """select state, attempts, handover, lease_until, wake_at, lease_until > now() as leased,
                  wake_at > now() as later
             from task where id = $1""",
        task_id,
    )


async def record_row(record_id: str) -> Any:
    return await one(
        """select state, title, lang, pages, doc_date, doc_date_basis, text_key, mime,
                  sensitivity, meta::text as meta, brain_id::text as brain_id, storage_key, sha256,
                  bytes, url, fetched_at
             from record where id = $1""",
        record_id,
    )


async def passages_of(record_id: str) -> list[Any]:
    return await owner(
        """select page, start_char, end_char, body, context, sensitivity, brain_id::text as brain_id
             from passage where record_id = $1 order by start_char""",
        record_id,
    )


async def steps_of(task_id: str) -> list[Any]:
    return await owner(
        """select n, kind, verb, target, state, cost_usd, ms, claims, error, worker,
                  brain_id::text as brain_id
             from run_step where task_id = $1 order by n""",
        task_id,
    )


async def beat_of(task_id: str) -> Any | None:
    rows = await owner(
        "select worker, state, target, at from worker_beat where task_id = $1", task_id
    )
    return rows[0] if rows else None
