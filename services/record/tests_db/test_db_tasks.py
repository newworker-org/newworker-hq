"""Taking tasks: the login, the lease, two runners, a lease that runs out,
the limit on takes, a person who stops a task, an error of our own, and a runner that stops.
Signed in as hq_record."""

import asyncio
from pathlib import Path

import asyncpg
import pytest
from db_support import (
    ACCESS_URL,
    OWNER_URL,
    Harness,
    beat_of,
    fake,
    in_db,
    owner,
    record_row,
    steps_of,
    task_row,
)

from record_service.db import Data, LoginError, connect

NOTE = "Örnek Rapor\n\nÖrnek A.Ş. yeni bir depo açtı.\n".encode()


@in_db
async def test_the_record_login_passes_its_own_check(h: Harness) -> None:
    assert await h.data.check_login() == "hq_record"


@pytest.mark.parametrize("url", [OWNER_URL, ACCESS_URL], ids=["owner", "hq_access"])
def test_another_login_is_refused(url: str) -> None:
    async def go() -> None:
        pool = await connect(url)
        try:
            with pytest.raises(LoginError, match="Use the hq_record login"):
                await Data(pool).check_login()
        finally:
            await pool.close()

    asyncio.run(go())


@in_db
async def test_a_due_task_is_taken_with_a_lease_and_only_once(h: Harness) -> None:
    brain = await h.brain()
    record = await h.drop(brain, "örnek.txt", NOTE)
    task_id = await h.task(brain, record)
    taken = await h.data.take_task(30)
    assert taken is not None
    assert (taken.id, taken.brain_id, taken.worker, taken.attempts) == (task_id, brain, "parser", 1)
    assert taken.input == {"record_id": record}
    row = await task_row(task_id)
    assert (row["state"], row["attempts"], row["leased"]) == ("running", 1, True)
    assert await h.data.take_task(30) is None


@in_db
async def test_a_task_another_runner_is_taking_is_passed_over_not_waited_for(h: Harness) -> None:
    brain = await h.brain()
    first = await h.task(brain, await h.drop(brain, "bir.txt", NOTE))
    second = await h.task(brain, await h.drop(brain, "iki.txt", NOTE + b"2"))
    holder = await asyncpg.connect(OWNER_URL)
    try:
        async with holder.transaction():
            await holder.execute("select 1 from task where id = $1 for update", first)
            taken = await asyncio.wait_for(h.data.take_task(30), 5)
            assert taken is not None and taken.id == second
            assert await asyncio.wait_for(h.data.take_task(30), 5) is None
    finally:
        await holder.close()
    taken = await h.data.take_task(30)
    assert taken is not None and taken.id == first


@in_db
async def test_runners_at_the_same_moment_never_take_one_task_twice(h: Harness) -> None:
    brain = await h.brain()
    ids = {
        await h.task(brain, await h.drop(brain, f"{n}.txt", NOTE + bytes([n]))) for n in range(6)
    }
    others = [Data(await connect(h.settings.database_url)) for _ in range(3)]
    try:
        taken = await asyncio.gather(
            *(d.take_task(30) for d in [h.data, *others] for _ in range(3))
        )
    finally:
        for d in others:
            await d.pool.close()
    got = [t.id for t in taken if t is not None]
    assert sorted(got) == sorted(ids)  # six tasks, twelve tries: each task once


@in_db
async def test_a_lease_that_ran_out_is_taken_again_and_a_live_one_is_not(h: Harness) -> None:
    brain = await h.brain()
    task_id = await h.task(brain, await h.drop(brain, "örnek.txt", NOTE))
    first = await h.data.take_task(30)
    assert first is not None
    assert await h.data.take_task(30) is None  # the lease holds
    await owner("update task set lease_until = now() - interval '1 second' where id = $1", task_id)
    again = await h.data.take_task(30)
    assert again is not None and again.id == task_id and again.attempts == 2
    # The first runner's lease is gone: it can renew nothing and end nothing.
    assert await h.data.beat(first, "örnek.txt", 30) == (
        "the lease ran out and another runner took the task"
    )
    assert not await h.data.end_task(first, "done", "Örnek")
    assert await h.data.beat(again, "örnek.txt", 30) is None


@in_db
async def test_a_task_that_wakes_later_and_other_workers_tasks_are_left(h: Harness) -> None:
    brain = await h.brain()
    later = await h.task(brain, await h.drop(brain, "örnek.txt", NOTE))
    await owner("update task set wake_at = now() + interval '1 hour' where id = $1", later)
    reader = await h.task(brain, None, worker="reader", input={})
    assert await h.data.take_task(30) is None
    assert (await task_row(reader))["state"] == "queued"


@in_db
async def test_a_task_taken_too_often_fails_with_its_record_and_leaves_no_beat(
    h: Harness,
) -> None:
    brain = await h.brain()
    record = await h.drop(brain, "örnek.txt", NOTE)
    task_id = await h.task(brain, record)
    await owner("update task set attempts = 3 where id = $1", task_id)
    # The beat the last runner left when it was killed mid-read.
    await owner(
        """insert into worker_beat (worker, task_id, state, target, at)
           values ('parser', $1, 'working', 'örnek.txt', now() - interval '5 minutes')""",
        task_id,
    )
    assert await h.runner().run_once()
    row = await task_row(task_id)
    assert row["state"] == "failed" and row["attempts"] == 4
    assert "tried 3 times" in row["handover"]
    assert (await record_row(record))["state"] == "failed"
    assert await beat_of(task_id) is None


@in_db
async def test_a_task_a_person_stops_mid_read_says_so_and_leaves_no_beat(h: Harness) -> None:
    brain = await h.brain()
    record = await h.drop(brain, "örnek.txt", NOTE)
    task_id = await h.task(brain, record)
    work = asyncio.create_task(h.runner(child=fake("sleeps"), beat_seconds=0.2).run_once())
    for _ in range(100):
        if await beat_of(task_id):
            break
        await asyncio.sleep(0.05)
    assert await beat_of(task_id) is not None
    await owner("update task set state = 'stopped' where id = $1", task_id)
    assert await asyncio.wait_for(work, 10)
    words = "the task was set to stopped while it was being read"
    steps = await steps_of(task_id)
    assert [(s["verb"], s["state"], s["error"]) for s in steps] == [("stopped", "skipped", words)]
    assert (await task_row(task_id))["state"] == "stopped"
    assert (await record_row(record))["state"] == "received"
    assert await beat_of(task_id) is None
    assert any(words in line for line in h.logs)
    assert not any("another runner" in line for line in h.logs)


class BrokenStore:
    """A store whose disk is full: our own error, not the file's."""

    def __init__(self, inner: object) -> None:
        self.inner = inner

    def local_copy(self, key: str) -> object:
        return self.inner.local_copy(key)  # type: ignore[attr-defined]

    def put_text(self, key: str, text: str) -> None:
        raise OSError(28, "No space left on device")

    def put_file(self, key: str, source: Path) -> None:
        raise OSError(28, "No space left on device")


@in_db
async def test_an_error_of_our_own_gives_the_task_back_then_gives_up(h: Harness) -> None:
    brain = await h.brain()
    record = await h.drop(brain, "örnek.txt", NOTE)
    task_id = await h.task(brain, record)
    runner = h.runner(max_attempts=2)
    runner.storage = BrokenStore(h.store)  # type: ignore[assignment]
    assert await runner.run_once()
    row = await task_row(task_id)
    assert (row["state"], row["attempts"], row["later"]) == ("queued", 1, True)
    assert (await record_row(record))["state"] == "received"
    assert await beat_of(task_id) is None
    await owner("update task set wake_at = now() where id = $1", task_id)
    assert await runner.run_once()
    row = await task_row(task_id)
    assert (row["state"], row["attempts"]) == ("failed", 2)
    assert (await record_row(record))["state"] == "failed"
    assert [s["state"] for s in await steps_of(task_id)] == ["failed", "failed"]
    assert any("No space left on device" in line for line in h.logs)


@in_db
async def test_a_runner_that_stops_gives_its_task_back_and_the_take_counts(h: Harness) -> None:
    brain = await h.brain()
    record = await h.drop(brain, "örnek.txt", NOTE)
    task_id = await h.task(brain, record)
    runner = h.runner(child=fake("sleeps"))
    stop = asyncio.Event()
    loop = asyncio.create_task(runner.run_forever(stop))
    for _ in range(100):
        if await beat_of(task_id):
            break
        await asyncio.sleep(0.05)
    assert await beat_of(task_id) is not None
    stop.set()
    await asyncio.wait_for(loop, 10)
    row = await task_row(task_id)
    assert (row["state"], row["attempts"], row["lease_until"]) == ("queued", 1, None)
    assert (await record_row(record))["state"] == "received"
    assert await beat_of(task_id) is None


@in_db
async def test_the_reader_writes_its_house_beat_and_when_it_took_a_task(h: Harness) -> None:
    await h.data.house_beat(took=True)
    took = (await owner("select took_at from house_beat where part = 'reader'"))[0]["took_at"]
    assert took is not None
    await h.data.house_beat(took=False)
    rows = await owner(
        "select took_at, at > now() - interval '5 seconds' as fresh"
        " from house_beat where part = 'reader'"
    )
    assert rows[0]["fresh"] is True
    assert rows[0]["took_at"] >= took


@in_db
async def test_a_running_reader_beats_also_while_idle(h: Harness) -> None:
    await owner("update house_beat set at = now() - interval '1 hour' where part = 'reader'")
    runner = h.runner(child=fake("sleeps"))
    stop = asyncio.Event()
    loop = asyncio.create_task(runner.run_forever(stop))
    fresh = False
    for _ in range(100):
        rows = await owner(
            "select at > now() - interval '5 seconds' as fresh"
            " from house_beat where part = 'reader'"
        )
        if rows and rows[0]["fresh"]:
            fresh = True
            break
        await asyncio.sleep(0.05)
    stop.set()
    await asyncio.wait_for(loop, 10)
    assert fresh
