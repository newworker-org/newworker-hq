"""What the runner does with the rights of migration 0004: it honours a paused worker, starts
follow-up tasks from the cards' starts_on, and finds the next step number. Signed in as
hq_record."""

import asyncio
import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import asyncpg
import pytest
from db_support import (
    RECORD_URL,
    Harness,
    in_db,
    one,
    owner,
    record_row,
    steps_of,
    task_row,
    unique,
)

from record_service.db import Data, Task, _start_follow_up, connect

NOTE = "Örnek Rapor\n\nÖrnek A.Ş. yeni bir depo açtı. Depo kırk kişiye iş verdi.\n".encode()
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64


# ---------- a paused worker ----------


@asynccontextmanager
async def paused(worker: str) -> AsyncIterator[None]:
    """The worker's switch is off for the test, and on again after it."""
    await owner(
        """insert into worker_switch (worker, paused) values ($1, true)
           on conflict (worker) do update set paused = true""",
        worker,
    )
    try:
        yield
    finally:
        await owner("update worker_switch set paused = false where worker = $1", worker)


@in_db
async def test_a_paused_worker_takes_no_task(h: Harness) -> None:
    brain = await h.brain()
    due = await h.task(brain, await h.drop(brain, "bekle.txt", NOTE))
    lapsed = await h.task(brain, await h.drop(brain, "eski.txt", NOTE + b"2"))
    await owner(
        """update task set state = 'running', attempts = 1, lease_until = now() - interval '1 s'
            where id = $1""",
        lapsed,
    )
    async with paused("parser"):
        assert await h.data.take_task(30, workers=("parser",)) is None
        assert not await h.runner().run_once()
        assert (await task_row(due))["state"] == "queued"
        assert (await task_row(lapsed))["attempts"] == 1  # not taken, not counted
    taken = [await h.data.take_task(30), await h.data.take_task(30)]
    assert {t.id for t in taken if t is not None} == {due, lapsed}
    for task in taken:
        assert task is not None
        assert await h.data.end_task(task, "done", "Örnek")


@in_db
async def test_a_paused_parser_does_not_stop_the_fetcher(h: Harness) -> None:
    brain = await h.brain()
    parse = await h.task(brain, await h.drop(brain, "bekle.txt", NOTE))
    fetch = await h.task(brain, None, worker="fetcher", input={})
    async with paused("parser"):
        taken = await h.data.take_task(30)
        assert taken is not None and taken.id == fetch
        assert await h.data.take_task(30) is None
        assert await h.data.end_task(taken, "done", "Örnek")
    again = await h.data.take_task(30)
    assert again is not None and again.id == parse
    assert await h.data.end_task(again, "done", "Örnek")


@in_db
async def test_a_switch_that_is_on_changes_nothing(h: Harness) -> None:
    brain = await h.brain()
    await owner(
        """insert into worker_switch (worker, paused) values ('parser', false)
           on conflict (worker) do update set paused = false"""
    )
    task_id = await h.task(brain, await h.drop(brain, "açık.txt", NOTE))
    assert await h.runner().run_once()
    assert (await task_row(task_id))["state"] == "done"


# ---------- follow-up tasks ----------


def card_file(folder: Path, worker: str, starts_on: object) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f"{worker}.yaml").write_text(
        f"worker: {worker}\nteam: intake\nstarts_on: {json.dumps(starts_on)}\n", encoding="utf-8"
    )


async def card_row(worker: str, starts_on: object, status: str = "current") -> None:
    await owner(
        "insert into worker_card (worker, n, card, status) values ($1, 1, $2::jsonb, $3)",
        worker,
        json.dumps({"worker": worker, "starts_on": starts_on}),
        status,
    )


async def follow_ups_of(parent: str) -> list[dict[str, object]]:
    rows = await owner(
        """select worker, kind, trigger, state, input::text as input, brain_id::text as brain_id,
                  budget_usd, spent_usd, held_usd, dedupe, asked_by, dry_run, attempts, handover
             from task where parent_id = $1 order by worker""",
        parent,
    )
    return [dict(r) | {"input": json.loads(r["input"])} for r in rows]


@in_db
async def test_a_read_file_starts_a_waiting_task_for_each_worker_whose_card_starts_on_it(
    h: Harness,
) -> None:
    cards = h.store.root.parent / "workers"
    sorter, other = unique("ornek-sirala"), unique("ornek-diger")
    card_file(cards, sorter, ["record.parsed"])
    await card_row(sorter, ["record.parsed"])
    # Its file names the event, but its card in the database does not: the database decides.
    card_file(cards, other, ["record.parsed"])
    await card_row(other, ["hand"])
    # The record service's own workers never get a follow-up, whatever a card says.
    card_file(cards, "fetcher", ["record.parsed"])

    brain = await h.brain()
    record = await h.drop(brain, "örnek.txt", NOTE)
    parent = await h.task(brain, record)
    runner = h.runner(workers_dir=cards)
    assert runner.follow_ups == tuple(sorted([sorter, other]))
    assert await runner.run_once()

    assert await follow_ups_of(parent) == [
        {
            "worker": sorter,
            "kind": "intake",
            "trigger": "event",
            "state": "waiting",
            "input": {"record_id": record},
            "brain_id": brain,
            "budget_usd": 0,
            "spent_usd": 0,
            "held_usd": 0,
            "dedupe": None,
            "asked_by": None,
            "dry_run": False,
            "attempts": 0,
            "handover": None,
        }
    ]
    steps = await steps_of(parent)
    assert [(s["n"], s["kind"], s["verb"], s["target"], s["state"]) for s in steps] == [
        (1, "tool", "read", "örnek.txt", "ok"),
        (2, "action", "queued", sorter, "ok"),
    ]
    assert f"task {parent}: started a waiting task for {sorter}" in h.logs
    # Nobody takes it yet: the access service's worker loop gives it its money first (A2).
    assert await h.data.take_task(30, workers=("parser", "fetcher", sorter)) is None


@in_db
async def test_a_file_that_is_not_read_into_text_starts_nothing(h: Harness) -> None:
    cards = h.store.root.parent / "workers"
    sorter = unique("ornek-sirala")
    card_file(cards, sorter, ["record.parsed"])
    await card_row(sorter, ["record.parsed"])
    brain = await h.brain()
    parent = await h.task(brain, await h.drop(brain, "tarama.png", PNG))
    assert await h.runner(workers_dir=cards).run_once()
    assert await follow_ups_of(parent) == []
    assert [s["verb"] for s in await steps_of(parent)] == ["read"]


@in_db
async def test_a_second_read_of_the_same_parent_starts_no_second_follow_up(h: Harness) -> None:
    cards = h.store.root.parent / "workers"
    sorter = unique("ornek-sirala")
    await card_row(sorter, ["record.parsed"])
    brain = await h.brain()
    record = await h.drop(brain, "örnek.txt", NOTE)
    parent = await h.task(brain, record)
    assert await h.runner(workers_dir=cards).run_once()  # no card file yet: nobody follows
    assert await follow_ups_of(parent) == []

    card_file(cards, sorter, ["record.parsed"])
    await owner("update record set state = 'received' where id = $1", record)
    await owner("delete from passage where record_id = $1", record)
    await owner("update task set state = 'queued' where id = $1", parent)
    assert await h.runner(workers_dir=cards).run_once()
    await owner("update record set state = 'received' where id = $1", record)
    await owner("delete from passage where record_id = $1", record)
    await owner("update task set state = 'queued' where id = $1", parent)
    assert await h.runner(workers_dir=cards).run_once()
    assert [f["worker"] for f in await follow_ups_of(parent)] == [sorter]
    assert [s["verb"] for s in await steps_of(parent)] == ["read", "read", "queued", "read"]


@in_db
async def test_a_card_retired_after_the_runner_started_starts_nothing(h: Harness) -> None:
    cards = h.store.root.parent / "workers"
    sorter = unique("ornek-sirala")
    card_file(cards, sorter, ["record.parsed"])
    await card_row(sorter, ["record.parsed"])
    runner = h.runner(workers_dir=cards)
    await owner("update worker_card set status = 'retired' where worker = $1", sorter)
    brain = await h.brain()
    parent = await h.task(brain, await h.drop(brain, "örnek.txt", NOTE))
    assert await runner.run_once()
    assert (await task_row(parent))["state"] == "done"
    assert await follow_ups_of(parent) == []


class Recording:
    """A connection that notes each statement it sends, and can run a step of its own just
    before a statement that starts with a given text."""

    def __init__(self, conn: Any, before: str = "", then: Any = None) -> None:
        self.conn, self.before, self.then = conn, before, then
        self.sent: list[str] = []

    async def fetchval(self, sql: str, *args: Any) -> Any:
        self.sent.append(" ".join(sql.split()))
        return await self.conn.fetchval(sql, *args)

    async def execute(self, sql: str, *args: Any) -> Any:
        flat = " ".join(sql.split())
        self.sent.append(flat)
        if self.then is not None and self.before and flat.startswith(self.before):
            await self.then()
        return await self.conn.execute(sql, *args)

    def transaction(self) -> Any:
        return self.conn.transaction()


async def parent_task(h: Harness) -> tuple[str, str, Task]:
    brain = await h.brain()
    record = await h.drop(brain, f"{unique()}.txt", NOTE)
    task_id = await h.task(brain, record)
    # Set aside, so that no other test's runner takes it: these tests call the helper only.
    await owner("update task set state = 'done' where id = $1", task_id)
    task = Task(id=task_id, brain_id=brain, worker="parser", input={}, attempts=0)
    return brain, record, task


@in_db
async def test_a_worker_the_database_does_not_allow_is_not_even_tried(h: Harness) -> None:
    """follow_up_allowed is asked first: no insert is sent for a worker whose current card does
    not start on record.parsed, so no refusal has to be caught."""
    other = unique("ornek-diger")
    await card_row(other, ["hand"])
    brain, record, task = await parent_task(h)
    async with h.data._work(brain) as conn:
        seen = Recording(conn)
        assert not await _start_follow_up(seen, task, brain, record, other)
    assert [s for s in seen.sent if s.startswith("insert")] == []
    assert len(seen.sent) == 1
    assert await follow_ups_of(task.id) == []


@in_db
async def test_a_card_retired_between_the_question_and_the_insert_undoes_only_that_insert(
    h: Harness,
) -> None:
    """The insert runs in a savepoint. When the card is retired after follow_up_allowed said
    yes, the row rule refuses the insert, and the rest of the piece of work goes on."""
    sorter = unique("ornek-sirala")
    await card_row(sorter, ["record.parsed"])
    brain, record, task = await parent_task(h)

    async def retire() -> None:
        await owner("update worker_card set status = 'retired' where worker = $1", sorter)

    async with h.data._work(brain) as conn:
        seen = Recording(conn, before="insert into public.task", then=retire)
        assert not await _start_follow_up(seen, task, brain, record, sorter)
        assert any(s.startswith("insert into public.task") for s in seen.sent)
        # The piece of work is still usable: only the savepoint was undone.
        assert await conn.fetchval("select 1") == 1
    assert await follow_ups_of(task.id) == []


# ---------- step numbers ----------


async def taken_task(h: Harness, brain: str | None, takes: int = 1) -> Task:
    record = await h.drop(brain, f"{unique()}.txt", NOTE) if brain else None
    task_id = await h.task(brain, record, input=None if record else {})
    if takes > 1:
        await owner("update task set attempts = $2 where id = $1", task_id, takes - 1)
    taken = await h.data.take_task(30)
    assert taken is not None and taken.id == task_id and taken.attempts == takes
    return taken


async def note(data: Data, task: Task) -> int:
    return await data.add_step(task, kind="note", verb="ran", target=None, state="ok")


@in_db
async def test_the_next_step_number_is_one_past_the_highest_not_the_take(h: Harness) -> None:
    brain = await h.brain()
    third = await taken_task(h, brain, takes=3)
    assert await note(h.data, third) == 1
    assert await note(h.data, third) == 2
    # A step written by an earlier take, with a gap before it: the next one comes after it.
    await owner(
        """insert into run_step (task_id, n, brain_id, worker, kind, verb, state)
           values ($1, 7, $2, 'parser', 'note', 'ran', 'ok')""",
        third.id,
        brain,
    )
    assert await note(h.data, third) == 8
    assert await h.data.end_task(third, "done", "Örnek")


@in_db
async def test_two_runners_never_write_the_same_step_number(h: Harness) -> None:
    brain = await h.brain()
    task = await taken_task(h, brain)
    # The runner whose lease ran out still holds the task with its old take; the new one has
    # the next take. Both write steps at the same moment, each on its own pool.
    stale = task
    fresh = replace(task, attempts=task.attempts + 1)
    pools = [await connect(RECORD_URL, max_size=6) for _ in range(2)]
    try:
        first, second = Data(pools[0]), Data(pools[1])
        written = await asyncio.gather(
            *[note(first, stale) for _ in range(15)], *[note(second, fresh) for _ in range(15)]
        )
    finally:
        for pool in pools:
            await pool.close()
    assert sorted(written) == list(range(1, 31))
    assert [s["n"] for s in await steps_of(task.id)] == list(range(1, 31))
    # Every insert that is tried uses up a value of run_step.seq, also one that is skipped
    # because its number was taken. With the task's row locked, each writer reads the highest
    # number after the other one wrote it: no insert is tried twice, so no seq is lost.
    span = await one(
        "select max(seq) - min(seq) + 1 as span from run_step where task_id = $1", task.id
    )
    assert span["span"] == 30
    assert await h.data.end_task(task, "done", "Örnek")


@in_db
async def test_a_task_with_no_brain_still_numbers_its_steps(h: Harness) -> None:
    task = await taken_task(h, None)
    assert [await note(h.data, task) for _ in range(3)] == [1, 2, 3]
    row = await one("select count(*) as n from run_step where task_id = $1", task.id)
    assert row["n"] == 3
    assert await h.data.end_task(task, "failed", "Örnek")


@in_db
async def test_a_file_kept_for_passages_only_starts_no_follow_up(h: Harness) -> None:
    """B3: the bulk of a big Brain is read into passages and no Reader follows it. The mark is
    record.meta.passages_only = "yes". The same file kept without the mark does start one."""
    cards = h.store.root.parent / "workers"
    sorter = unique("ornek-sirala")
    card_file(cards, sorter, ["record.parsed"])
    await card_row(sorter, ["record.parsed"])
    brain = await h.brain()
    bulk = await h.drop(brain, "toplu.txt", NOTE, meta={"passages_only": "yes"})
    plain = await h.drop(brain, "tek.txt", NOTE + b"2")
    bulk_task, plain_task = await h.task(brain, bulk), await h.task(brain, plain)
    assert await h.runner(workers_dir=cards).run_once()
    assert await h.runner(workers_dir=cards).run_once()
    for record in (bulk, plain):
        assert (await record_row(record))["state"] == "parsed"
        assert await one("select count(*)::int as n from passage where record_id = $1", record)
    assert await follow_ups_of(bulk_task) == []
    assert [f["worker"] for f in await follow_ups_of(plain_task)] == [sorter]
    assert "queued" not in [s["verb"] for s in await steps_of(bulk_task)]


# ---------- thread J: a file read before production had its cards ----------


def _later() -> datetime:
    """A cutoff after every read of the test: the sweep's fixed moment, as the tests need it."""
    return datetime.now(UTC) + timedelta(minutes=5)


@in_db
async def test_the_sweep_starts_a_follow_up_a_file_read_before_the_card_lacks(h: Harness) -> None:
    cards = h.store.root.parent / "workers"
    sorter = unique("ornek-sirala")
    card_file(cards, sorter, ["record.parsed"])
    brain = await h.brain()
    record = await h.drop(brain, "örnek.txt", NOTE)
    parent = await h.task(brain, record)
    runner = h.runner(workers_dir=cards)
    # Read while the worker has no current card in the database: nothing follows, as on 10 Dec.
    assert await runner.run_once()
    assert await follow_ups_of(parent) == []
    # The sweep with no card yet starts nothing and leaves the parent to be asked again.
    assert await runner.sweep_follow_ups(before=_later(), brain_id=brain) == 0
    assert parent not in runner.swept

    await card_row(sorter, ["record.parsed"])
    # A read made after the fixed moment is never swept: the normal read decides for it.
    assert await runner.sweep_follow_ups(before=datetime(2020, 1, 1, tzinfo=UTC)) == 0
    assert await follow_ups_of(parent) == []

    assert await runner.sweep_follow_ups(before=_later(), brain_id=brain) == 1
    made = await follow_ups_of(parent)
    assert [(f["worker"], f["state"], f["trigger"], f["budget_usd"]) for f in made] == [
        (sorter, "waiting", "event", 0)
    ]
    assert parent in runner.swept
    assert (await steps_of(parent))[-1]["verb"] == "queued"
    # Again, from a fresh runner (a restart): nothing twice.
    fresh = h.runner(workers_dir=cards)
    assert await fresh.sweep_follow_ups(before=_later(), brain_id=brain) == 0
    assert len(await follow_ups_of(parent)) == 1


@in_db
async def test_the_sweep_leaves_a_passages_only_file_and_a_file_not_read_into_text(
    h: Harness,
) -> None:
    cards = h.store.root.parent / "workers"
    sorter = unique("ornek-sirala")
    card_file(cards, sorter, ["record.parsed"])
    brain = await h.brain()
    only = await h.drop(brain, "yalniz.txt", NOTE + b"3", meta={"passages_only": "yes"})
    picture = await h.drop(brain, "tarama.png", PNG)
    p1, p2 = await h.task(brain, only), await h.task(brain, picture)
    runner = h.runner(workers_dir=cards)
    assert await runner.run_once() and await runner.run_once()
    await card_row(sorter, ["record.parsed"])
    assert await runner.sweep_follow_ups(before=_later(), brain_id=brain) == 0
    assert await follow_ups_of(p1) == [] and await follow_ups_of(p2) == []
    assert {p1, p2} <= runner.swept


# ---------- a team paused in one Brain (A1.3, migration 0053) ----------


@in_db
async def test_a_team_paused_in_one_brain_holds_its_steps_there_only(h: Harness) -> None:
    """A team paused in Brain A: the runner takes none of its jobs' steps in A (a parser
    job, and a fetcher in a research job whose first task the runner cannot even read), and
    takes them in Brain B. Resumed, A's are taken too."""
    a, b = await h.brain(), await h.brain()
    due_a = await h.task(a, await h.drop(a, "a.txt", NOTE))
    due_b = await h.task(b, await h.drop(b, "b.txt", NOTE + b"b"))
    plan = await one(
        """insert into task (brain_id, worker, kind, trigger, state)
           values ($1, 'research-plan', 'research', 'hand', 'done') returning id::text""",
        a,
    )
    fetch_a = await one(
        """insert into task (brain_id, worker, kind, trigger, state, parent_id, input)
           values ($1, 'fetcher', 'intake', 'event', 'queued', $2, '{}'::jsonb)
           returning id::text""",
        a,
        plan["id"],
    )
    person = await one(
        """insert into person (email, name, role) values ($1, 'Örnek Kurucu', 'founder')
           returning id::text""",
        f"{unique()}@example.com",
    )
    pauses = {
        team: {"first": first, "reason": "Örnek", "by": person["id"], "at": "2026-12-11T10:00:00Z"}
        for team, first in (("beyin", "parser"), ("arastirma", "research-plan"))
    }
    await owner("update brain set team_pauses = $2::jsonb where id = $1", a, json.dumps(pauses))
    try:
        taken: list[Task] = []
        while (t := await h.data.take_task(30, workers=("parser", "fetcher"))) is not None:
            taken.append(t)
        ids = {t.id for t in taken}
        assert due_b in ids
        assert due_a not in ids
        assert fetch_a["id"] not in ids
        assert (await task_row(due_a))["state"] == "queued"
        for t in taken:
            assert await h.data.end_task(t, "done", "Örnek")
    finally:
        await owner("update brain set team_pauses = '{}'::jsonb where id = $1", a)
    # The record service sees no pause and cannot write one: it only asks team_held.
    for statement in (
        "select team_pauses from brain",
        "update brain set team_pauses = '{}'::jsonb",
    ):
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            async with h.data._work(a) as conn:
                await conn.execute(statement)
    again = await h.data.take_task(30, workers=("parser",))
    assert again is not None and again.id == due_a
    assert await h.data.end_task(again, "done", "Örnek")
    await owner("update task set state = 'done' where id = $1", fetch_a["id"])
