"""A Brain that is not active has its files left alone (page 3, build plan part 1 item 9).

The two services never call each other. The access service moves a Brain's life (`brain.life`,
migration 0037) as hq_app; the record service reads it as hq_ingest when it takes a task. These
tests move the life through the real hq_access login as hq_app (the move alone: archive.ts also
stops the queued work at that moment, which these tests leave out on purpose, to show the record
service does not depend on it), and take through the real hq_record login.
"""

import asyncpg
import pytest
from db_support import ACCESS_URL, Harness, in_db, owner, task_row

NOTE = "Örnek Rapor\n\nÖrnek A.Ş. yeni bir depo açtı.\n".encode()


async def move_as_access(brain: str, to: str) -> None:
    """What the access service does on Duraklat, Sürdür, Arşivle and the rest: nothing else."""
    if not ACCESS_URL:
        pytest.skip("needs ACCESS_DATABASE_URL (pnpm with-db sets it)")
    conn = await asyncpg.connect(ACCESS_URL)
    try:
        async with conn.transaction():
            await conn.execute("set local role hq_app")
            await conn.execute("select set_config('hq.brain', $1, true)", brain)
            await conn.execute("update brain set life = $2 where id = $1", brain, to)
    finally:
        await conn.close()


@in_db
async def test_a_paused_brains_task_waits_and_runs_once_it_is_active_again(h: Harness) -> None:
    brain = await h.brain()
    task_id = await h.task(brain, await h.drop(brain, "örnek.txt", NOTE))
    await move_as_access(brain, "paused")
    assert await h.data.take_task(30) is None
    row = await task_row(task_id)
    assert (row["state"], row["attempts"]) == ("queued", 0)
    await move_as_access(brain, "active")
    taken = await h.data.take_task(30)
    assert taken is not None and taken.id == task_id


@in_db
async def test_an_archived_brains_queued_task_is_stopped_not_taken(h: Harness) -> None:
    brain = await h.brain()
    await move_as_access(brain, "archived")
    # A follow-up queued after the archive (a running parser split its file, say).
    task_id = await h.task(brain, await h.drop(brain, "örnek.txt", NOTE))
    assert await h.data.take_task(30) is None
    row = await task_row(task_id)
    assert (row["state"], row["attempts"]) == ("stopped", 0)


@in_db
async def test_a_to_be_deleted_brains_task_is_not_taken(h: Harness) -> None:
    brain = await h.brain()
    task_id = await h.task(brain, await h.drop(brain, "örnek.txt", NOTE))
    await move_as_access(brain, "archived")
    # to_be_deleted needs its erase day; the owner sets both, as the access call will.
    await owner("update task set state = 'queued' where id = $1", task_id)
    await owner(
        "update brain set life = 'to_be_deleted', delete_after = current_date + 14 where id = $1",
        brain,
    )
    assert await h.data.take_task(30) is None
    assert (await task_row(task_id))["state"] == "stopped"


@in_db
async def test_a_dead_runners_task_in_an_archived_brain_is_stopped_not_left_stuck(
    h: Harness,
) -> None:
    brain = await h.brain()
    task_id = await h.task(brain, await h.drop(brain, "örnek.txt", NOTE))
    taken = await h.data.take_task(30)
    assert taken is not None and taken.id == task_id
    await move_as_access(brain, "archived")
    # Still within its lease: the runner may be alive, so the task is left to end as it ends.
    assert await h.data.take_task(30) is None
    assert (await task_row(task_id))["state"] == "running"
    await owner("update task set lease_until = now() - interval '1 second' where id = $1", task_id)
    assert await h.data.take_task(30) is None
    row = await task_row(task_id)
    assert (row["state"], row["lease_until"], row["handover"]) == (
        "stopped",
        None,
        "brain archived",
    )


@in_db
async def test_another_active_brain_is_not_held_up(h: Harness) -> None:
    paused = await h.brain()
    active = await h.brain()
    await h.task(paused, await h.drop(paused, "bir.txt", NOTE))
    other = await h.task(active, await h.drop(active, "iki.txt", NOTE + b"2"))
    await move_as_access(paused, "paused")
    taken = await h.data.take_task(30)
    assert taken is not None and taken.id == other
    assert await h.data.take_task(30) is None


@in_db
async def test_a_lease_that_ran_out_is_not_taken_back_while_the_brain_is_paused(h: Harness) -> None:
    brain = await h.brain()
    task_id = await h.task(brain, await h.drop(brain, "örnek.txt", NOTE))
    taken = await h.data.take_task(30)
    assert taken is not None and taken.id == task_id
    await owner("update task set lease_until = now() - interval '1 second' where id = $1", task_id)
    await move_as_access(brain, "paused")
    assert await h.data.take_task(30) is None
    await move_as_access(brain, "active")
    again = await h.data.take_task(30)
    assert again is not None and again.id == task_id and again.attempts == 2
