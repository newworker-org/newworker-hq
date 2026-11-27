"""The seal from the record service's side: a task for Brain A never reads or writes Brain B,
the Brain is named for one transaction only, and hq_ingest reaches no claim. As hq_record."""

import asyncio

import asyncpg
import pytest
from db_support import RECORD_URL, Harness, in_db, one, passages_of, record_row, steps_of, task_row

from record_service.db import Data, Task, connect

NOTE = "Örnek Rapor\n\nÖrnek A.Ş. yeni bir depo açtı. Depo kırk kişiye iş verdi.\n".encode()


@in_db
async def test_a_task_for_brain_a_that_names_a_record_of_brain_b_writes_nothing_there(
    h: Harness,
) -> None:
    a, b = await h.brain(), await h.brain()
    theirs = await h.drop(b, "onların.txt", NOTE)
    task_id = await h.task(a, theirs)
    assert await h.runner().run_once()
    task = await task_row(task_id)
    assert (task["state"], task["handover"]) == (
        "failed",
        "Could not read the file: the record is not in this task's Brain.",
    )
    row = await record_row(theirs)
    assert (row["state"], row["brain_id"], row["text_key"]) == ("received", b, None)
    assert await passages_of(theirs) == []
    assert [(s["brain_id"], s["state"]) for s in await steps_of(task_id)] == [(a, "failed")]


@in_db
async def test_with_brain_a_named_the_data_module_cannot_see_or_change_brain_b(
    h: Harness,
) -> None:
    a, b = await h.brain(), await h.brain()
    theirs = await h.drop(b, "onların.txt", NOTE)
    await h.task(a, theirs)
    task = await h.data.take_task(30)
    assert task is not None and task.brain_id == a
    assert await h.data.record_to_read(task, theirs) is None
    await h.data.write_failure(task, theirs, "Örnek", "Örnek")  # ends our task, touches no B row
    assert (await record_row(theirs))["state"] == "received"


@in_db
async def test_hq_ingest_with_brain_a_named_is_refused_every_write_into_brain_b(
    h: Harness,
) -> None:
    a, b = await h.brain(), await h.brain()
    theirs = await h.drop(b, "onların.txt", NOTE)
    async with h.data._work(a) as conn:
        assert await conn.fetchval("select count(*) from record where id = $1", theirs) == 0
        done = await conn.execute("update record set state = 'failed' where id = $1", theirs)
        assert done == "UPDATE 0"
    with pytest.raises(asyncpg.PostgresError):
        async with h.data._work(a) as conn:
            await conn.execute(
                "insert into passage (record_id, page, start_char, end_char, body)"
                " values ($1, 1, 0, 5, 'Örnek')",
                theirs,
            )
    with pytest.raises(asyncpg.InsufficientPrivilegeError):  # the row rule says no
        async with h.data._work(a) as conn:
            await conn.execute(
                "insert into record (brain_id, kind, origin, title, sensitivity)"
                " values ($1, 'file', 'upload', 'Örnek', 3)",
                b,
            )
    assert await passages_of(theirs) == []
    assert (await record_row(theirs))["state"] == "received"


def test_the_brain_is_named_for_one_transaction_only() -> None:
    """One connection, used twice: the second piece of work starts with no Brain named."""

    async def go() -> None:
        pool = await connect(RECORD_URL, max_size=1)
        try:
            data = Data(pool)
            h_brain = await one(
                "insert into brain (kind, slug, name) values ('company', $1, 'Örnek')"
                " returning id::text",
                f"ornek-{id(pool):x}",
            )
            brain = h_brain["id"]
            await one(
                "insert into record (brain_id, kind, origin, title, sensitivity)"
                " values ($1, 'file', 'upload', 'Örnek', 3) returning id",
                brain,
            )
            async with data._work(brain) as conn:
                assert await conn.fetchval("select count(*) from record") == 1
            async with data._work() as conn:
                assert await conn.fetchval("select current_setting('hq.brain', true)") in ("", None)
                assert await conn.fetchval("select count(*) from record") == 0
            # Outside any piece of work the login holds no rights at all.
            async with pool.acquire() as conn:
                with pytest.raises(asyncpg.InsufficientPrivilegeError):
                    await conn.fetchval("select count(*) from record")
        finally:
            await pool.close()

    asyncio.run(go())


@in_db
async def test_hq_ingest_reaches_no_claim_thing_or_summary(h: Harness) -> None:
    brain = await h.brain()
    for statement in (
        "select count(*) from claim",
        "select count(*) from thing",
        "select count(*) from section_summary",
    ):
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            async with h.data._work(brain) as conn:
                await conn.fetchval(statement)


@in_db
async def test_hq_ingest_cannot_make_a_task_or_take_another_worker_s(h: Harness) -> None:
    brain = await h.brain()
    reader_task = await h.task(brain, None, worker="reader", input={})
    stranger = Task(id=reader_task, brain_id=brain, worker="reader", input={}, attempts=0)
    assert not await h.data.end_task(stranger, "done", "Örnek")
    assert (await task_row(reader_task))["state"] == "queued"
    with pytest.raises(asyncpg.InsufficientPrivilegeError):
        async with h.data._work() as conn:
            await conn.execute(
                "insert into task (brain_id, worker, trigger) values ($1, 'parser', 'event')",
                brain,
            )
