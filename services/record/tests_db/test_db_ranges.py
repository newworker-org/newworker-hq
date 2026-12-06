"""A long PDF read in page ranges: the first task writes one part and one task for each 50
pages, the parts are read side by side, and the one that rests last joins their texts into the
record's one text. Signed in as hq_record. PDFs from pdf_builder.py and P0's `ci` set."""

import asyncio
import json
import random
import time
from collections.abc import Iterator
from pathlib import Path
from typing import Any
from unittest.mock import patch

import pytest
from db_support import (
    RECORD_URL,
    Harness,
    in_db,
    one,
    owner,
    passages_of,
    record_row,
    steps_of,
    task_row,
    unique,
)
from ornek_archive import pii
from pdf_builder import Item, Line, Picture, build_pdf

from record_service.db import Data, connect
from record_service.r2 import Copy
from record_service.reader import read_file
from record_service.runner import Runner


@pytest.fixture(autouse=True)
def nothing_left_waiting() -> Iterator[None]:
    """The tests share one database: a task a test leaves waiting would be taken by the next."""
    yield
    asyncio.run(
        owner(
            """update task set state = 'done', lease_until = null
                where state in ('queued', 'running') and worker in ('parser', 'fetcher')
                  and brain_id in (select id from brain where name like 'Örnek %')"""
        )
    )


PAGE_WORDS = "Örnek cümle numara {i}. Bu sayfanın metni İzmir'deki depo hakkındadır. "


def long_pdf(count: int, scans: range = range(0), extra: dict[int, str] | None = None) -> bytes:
    """`count` pages, each with its own heading and text. Pages in `scans` are only a picture;
    `extra` adds one more line to a page."""
    pages: list[list[Item]] = []
    for i in range(1, count + 1):
        if i in scans:
            pages.append([Picture()])
        else:
            pages.append(
                [
                    Line(f"Örnek Bölüm {i}", size=15),
                    Line(f"Sayfa {i} metni. " + PAGE_WORDS.format(i=i) * 4),
                    *([Line(extra[i])] if extra and i in extra else []),
                ]
            )
    return build_pdf(pages, title="Örnek Uzun Rapor")


async def card(h: Harness) -> Path:
    """A worker that starts on record.parsed: the one follow-up of a joined file."""
    cards = h.store.root.parent / "workers"
    cards.mkdir(parents=True, exist_ok=True)
    worker = unique("ornek-okuyucu")
    (cards / f"{worker}.yaml").write_text(
        f'worker: {worker}\nteam: intake\nstarts_on: ["record.parsed"]\n', encoding="utf-8"
    )
    await owner(
        "insert into worker_card (worker, n, card, status) values ($1, 1, $2::jsonb, 'current')",
        worker,
        json.dumps({"worker": worker, "starts_on": ["record.parsed"]}),
    )
    return cards


async def tasks_under(parent: str) -> list[Any]:
    return await owner(
        """select id::text as id, worker, kind, trigger, state, input::text as input, budget_usd,
                  spent_usd, held_usd, asked_by, dry_run, attempts, dedupe,
                  parent_id::text as parent
             from task where parent_id = $1 order by (input ->> 'part')::int nulls last, worker""",
        parent,
    )


async def parts_of(record: str) -> list[Any]:
    return await owner(
        """select n, page_from, page_to, state, text_key, chars, reason, task_id::text as task
             from record_part where record_id = $1 order by n""",
        record,
    )


async def in_order(order: list[int], parent: str) -> None:
    """Makes the part tasks due in this order: the first of `order` is taken first."""
    for place, n in enumerate(order):
        await owner(
            """update task set wake_at = now() - make_interval(mins => $3)
                where parent_id = $1 and (input ->> 'part')::int = $2""",
            parent,
            n,
            len(order) - place,
        )


async def drain(runner: Runner) -> int:
    done = 0
    while await runner.run_once():
        done += 1
    return done


async def joined_text(h: Harness, record: str) -> str:
    row = await record_row(record)
    with h.store.local_copy(row["text_key"]) as path:
        return str(path.read_text(encoding="utf-8"))


async def split(h: Harness, pdf: bytes, **settings: Any) -> tuple[str, str, str, Runner]:
    """Drops the PDF and runs its first task. Returns Brain, record, first task and runner."""
    brain = await h.brain()
    record = await h.drop(brain, "örnek-uzun.pdf", pdf)
    first = await h.task(brain, record)
    runner = h.runner(**settings)
    assert await runner.run_once()
    return brain, record, first, runner


# ---------- the split ----------


@in_db
async def test_the_first_task_of_a_long_pdf_writes_one_part_and_one_task_for_each_50_pages(
    h: Harness,
) -> None:
    brain, record, first, runner = await split(h, long_pdf(120))
    assert [(p["n"], p["page_from"], p["page_to"], p["state"]) for p in await parts_of(record)] == [
        (0, 1, 50, "queued"),
        (1, 51, 100, "queued"),
        (2, 101, 120, "queued"),
    ]
    row = await record_row(record)
    assert (row["state"], row["pages"], row["text_key"]) == ("received", 120, None)
    assert await passages_of(record) == []  # the first task reads none itself
    task = await task_row(first)
    assert (task["state"], task["handover"]) == ("done", "Split into 3 page ranges.")
    made = await tasks_under(first)
    assert [json.loads(t["input"]) for t in made] == [
        {"record_id": record, "part": 0},
        {"record_id": record, "part": 1},
        {"record_id": record, "part": 2},
    ]
    for t in made:  # exactly the shape of policy task_ingest_part
        assert (t["worker"], t["kind"], t["trigger"], t["state"]) == (
            "parser",
            "intake",
            "ask",
            "queued",
        )
        assert (t["budget_usd"], t["spent_usd"], t["held_usd"], t["attempts"]) == (0, 0, 0, 0)
        assert (t["asked_by"], t["dry_run"], t["dedupe"]) == (None, False, None)
        assert t["parent"] == first
    steps = await steps_of(first)
    assert [(s["verb"], s["state"]) for s in steps] == [("split", "ok")]


@in_db
async def test_a_pdf_of_50_pages_is_read_whole(h: Harness) -> None:
    brain, record, first, runner = await split(h, long_pdf(50))
    assert await parts_of(record) == []
    row = await record_row(record)
    assert (row["state"], row["pages"]) == ("parsed", 50)
    assert (await task_row(first))["handover"].startswith("Read 50 pages into")


# ---------- reading the parts and the join ----------


@in_db
async def test_personal_data_on_a_late_page_of_a_split_pdf_ends_in_its_passage_pii(
    h: Harness,
) -> None:
    tc = pii.tckn_spaced(pii.TCKN_POOL[3])
    iban = pii.iban_spaced(pii.make_iban(random.Random(5)))
    line = f"Örnek personel kaydı: T.C. {tc}, IBAN {iban}."
    brain, record, first, runner = await split(h, long_pdf(120, extra={110: line}))
    assert await drain(runner) == 3
    assert (await record_row(record))["state"] == "parsed"
    rows = await owner(
        """select body, pii, sensitivity, part, start_char, end_char from passage
            where record_id = $1 order by start_char""",
        record,
    )
    marked = [r for r in rows if r["pii"]]
    assert len(marked) == 1 and all(r["part"] is None for r in rows)
    row = marked[0]
    assert row["sensitivity"] >= 3
    spans = json.loads(row["pii"])
    assert {s["kind"] for s in spans} == {"tc_kimlik", "iban"}
    shown = {row["body"][s["start"] : s["end"]] for s in spans}
    assert {tc, iban} <= shown
    # The count is the parts' own: the last part's handover names it, the join's adds none.
    handovers = [r["handover"] for r in [await task_row(t["id"]) for t in await tasks_under(first)]]
    assert sum("1 with personal data." in x for x in handovers) == 1


@in_db
async def test_three_parts_read_in_any_order_join_once_into_one_text(h: Harness) -> None:
    cards = await card(h)
    brain, record, first, runner = await split(h, long_pdf(120), workers_dir=cards)
    await in_order([2, 0, 1], first)
    for step in range(3):
        assert await runner.run_once()
        row = await record_row(record)
        assert row["state"] == ("received" if step < 2 else "parsed")
    assert not await runner.run_once()

    row = await record_row(record)
    assert row["pages"] == 120
    assert (
        row["title"] == "Örnek Uzun Rapor"
        and row["lang"] == "tr"
        and row["mime"] == "application/pdf"
    )
    assert "reason" not in json.loads(row["meta"])
    text = await joined_text(h, record)
    parts = await parts_of(record)
    assert [(p["state"], p["reason"]) for p in parts] == [("parsed", None)] * 3
    assert sum(p["chars"] for p in parts) + 2 * 2 == len(text)  # two blank lines between three

    stored = await passages_of(record)
    assert len(stored) >= 120
    for got in stored:
        assert text[got["start_char"] : got["end_char"]] == got["body"]
    # Every page, in order, from 1 to 120.
    pages = [p["page"] for p in stored]
    assert pages == sorted(pages) and set(pages) == set(range(1, 121))
    assert "Sayfa 51 metni" in stored[[p["page"] for p in stored].index(51)]["body"]
    # Where each passage starts in its page: whole numbers, and none left pointing at a part.
    left = await one(
        """select count(*) filter (where part is not null) as parts,
                  count(*) filter (where page_char is null) as lost
             from passage where record_id = $1""",
        record,
    )
    assert (left["parts"], left["lost"]) == (0, 0)

    # One Reader is started, once, and its parent is the first parser task (never a part).
    under_first = [t for t in await tasks_under(first) if t["worker"] != "parser"]
    assert len(under_first) == 1 and under_first[0]["trigger"] == "event"
    parts_tasks = [t["id"] for t in await tasks_under(first) if t["worker"] == "parser"]
    for part_task in parts_tasks:
        assert await tasks_under(part_task) == []
        assert (await task_row(part_task))["state"] == "done"
    kinds = [s["verb"] for part_task in parts_tasks for s in await steps_of(part_task)]
    assert kinds.count("joined") == 1


@in_db
async def test_the_joined_text_is_the_whole_files_text_and_passages_keep_their_pages(
    h: Harness,
) -> None:
    pdf = long_pdf(120)
    brain, record, first, runner = await split(h, pdf)
    assert await drain(runner) == 3
    source = h.store.root.parent / "whole.pdf"
    source.write_bytes(pdf)
    whole = read_file(source)
    text = await joined_text(h, record)
    assert text == whole.text
    stored = await passages_of(record)
    assert [(p["page"], p["start_char"], p["end_char"], p["body"]) for p in stored] == [
        (p.page, p.start_char, p.end_char, p.body) for p in whole.passages
    ]


# ---------- two runners at once ----------


@in_db
async def test_two_runners_at_once_join_once_and_write_no_passage_twice(h: Harness) -> None:
    pdf = long_pdf(200)
    brain, record, first, runner = await split(h, pdf)
    pool = await connect(RECORD_URL)
    try:
        other = Runner(Data(pool), h.store, h.settings, log=h.logs.append)
        done = await asyncio.wait_for(asyncio.gather(drain(runner), drain(other)), 240)
        assert sum(done) == 4
    finally:
        await pool.close()
    row = await record_row(record)
    assert row["state"] == "parsed"
    stored = await passages_of(record)
    starts = [p["start_char"] for p in stored]
    assert len(starts) == len(set(starts))  # no passage twice
    text = await joined_text(h, record)
    assert all(text[p["start_char"] : p["end_char"]] == p["body"] for p in stored)
    assert set(p["page"] for p in stored) == set(range(1, 201))
    joins = [
        s
        for t in await tasks_under(first)
        if t["worker"] == "parser"
        for s in await steps_of(t["id"])
        if s["verb"] == "joined"
    ]
    assert len(joins) == 1


# ---------- a part that dies, a part that needs OCR ----------


async def kill(task: str) -> None:
    """The task has been taken as often as the runner allows: its next take is the last."""
    await owner("update task set attempts = 3 where id = $1", task)


async def part_task(first: str, n: int) -> str:
    return str(
        next(t["id"] for t in await tasks_under(first) if json.loads(t["input"]).get("part") == n)
    )


@pytest.mark.parametrize("order", [[0, 2, 1], [1, 0, 2]], ids=["dies last", "dies first"])
def test_a_part_whose_task_runs_out_of_tries_ends_failed_and_the_record_still_joins(
    tmp_path: Path, order: list[int]
) -> None:
    @in_db
    async def go(h: Harness) -> None:
        brain, record, first, runner = await split(h, long_pdf(120))
        await kill(await part_task(first, 1))
        await in_order(order, first)
        assert await drain(runner) == 3
        parts = await parts_of(record)
        assert [(p["state"], p["reason"]) for p in parts] == [
            ("parsed", None),
            ("failed", "timeout"),
            ("parsed", None),
        ]
        row = await record_row(record)
        assert (row["state"], json.loads(row["meta"])["reason"]) == ("parsed", "timeout")
        text = await joined_text(h, record)
        assert "Sayfa 10 metni" in text and "Sayfa 110 metni" in text
        assert "Sayfa 60 metni" not in text  # the dead part's pages are missing
        stored = await passages_of(record)
        assert not {p["page"] for p in stored} & set(range(51, 101))
        assert all(text[p["start_char"] : p["end_char"]] == p["body"] for p in stored)
        dead = await task_row(await part_task(first, 1))
        assert dead["state"] == "failed"
        assert parts[1]["task"] == await part_task(first, 1)

    go(tmp_path)


@in_db
async def test_when_every_part_fails_the_record_fails_with_the_first_reason(h: Harness) -> None:
    brain, record, first, runner = await split(h, long_pdf(120))
    for n in range(3):
        await kill(await part_task(first, n))
    assert await drain(runner) == 3
    row = await record_row(record)
    assert (row["state"], row["text_key"]) == ("failed", None)
    assert json.loads(row["meta"])["reason"] == "timeout"
    assert [p["state"] for p in await parts_of(record)] == ["failed"] * 3
    assert await passages_of(record) == []
    assert [t for t in await tasks_under(first) if t["worker"] != "parser"] == []


@in_db
async def test_a_part_that_only_has_pictures_makes_the_record_needs_ocr_and_keeps_the_rest(
    h: Harness,
) -> None:
    cards = await card(h)
    brain, record, first, runner = await split(
        h, long_pdf(120, scans=range(51, 101)), workers_dir=cards
    )
    assert await drain(runner) == 3
    row = await record_row(record)
    assert (row["state"], json.loads(row["meta"])["reason"]) == ("needs_ocr", "needs_ocr")
    assert [(p["state"], p["reason"]) for p in await parts_of(record)] == [
        ("parsed", None),
        ("needs_ocr", "needs_ocr"),
        ("parsed", None),
    ]
    text = await joined_text(h, record)
    stored = await passages_of(record)
    assert stored and all(text[p["start_char"] : p["end_char"]] == p["body"] for p in stored)
    assert {p["page"] for p in stored} == set(range(1, 51)) | set(range(101, 121))
    # The Reader starts only when the record is parsed.
    assert [t for t in await tasks_under(first) if t["worker"] != "parser"] == []


@in_db
async def test_a_range_with_no_text_is_a_part_that_failed_with_no_text(h: Harness) -> None:
    pages: list[list[Item]] = [
        [Line(f"Sayfa {i} metni. " + PAGE_WORDS.format(i=i) * 4)] for i in range(1, 51)
    ]
    pages += [[] for _ in range(50)]  # fifty blank pages
    pages += [[Line("Son sayfa metni. " + PAGE_WORDS.format(i=101) * 4)]]
    brain, record, first, runner = await split(h, build_pdf(pages))
    assert await drain(runner) == 3
    assert [(p["state"], p["reason"]) for p in await parts_of(record)] == [
        ("parsed", None),
        ("failed", "no_text"),
        ("parsed", None),
    ]
    row = await record_row(record)
    assert (row["state"], json.loads(row["meta"])["reason"]) == ("parsed", "no_text")


# ---------- retries ----------


@in_db
async def test_a_retried_first_task_and_a_retried_part_write_nothing_twice(h: Harness) -> None:
    brain, record, first, runner = await split(h, long_pdf(120))
    # The first task comes round again: the parts and their tasks are there already.
    await owner(
        "update task set state = 'queued', wake_at = now() - interval '1 h' where id = $1", first
    )
    assert await runner.run_once()
    assert len(await parts_of(record)) == 3
    assert len(await tasks_under(first)) == 3
    assert (await task_row(first))["state"] == "done"

    zero = await part_task(first, 0)
    for n in (0, 1, 2):  # a fixed order: part 0 first
        await owner(
            "update task set wake_at = now() - interval '1 h' + $2 * interval '1 min' "
            "where id = $1",
            await part_task(first, n),
            n,
        )
    assert await runner.run_once()  # part 0 (the oldest wake_at)
    again = len(await passages_of(record))
    assert again > 0
    await owner(
        "update task set state = 'queued', wake_at = now() - interval '1 h' where id = $1", zero
    )
    assert await runner.run_once()
    assert len(await passages_of(record)) == again
    row = await task_row(zero)
    assert row["state"] == "done" and "Already read" in row["handover"]
    # And after the join, a part's task that comes round again changes nothing either.
    assert await drain(runner) == 2
    total = len(await passages_of(record))
    before = await record_row(record)
    await owner(
        "update task set state = 'queued', wake_at = now() - interval '1 h' where id = $1", zero
    )
    assert await runner.run_once()
    assert len(await passages_of(record)) == total
    assert (await record_row(record))["text_key"] == before["text_key"]


# ---------- a file sent in parts, and the P0 test archive ----------


@in_db
async def test_a_long_pdf_sent_in_parts_gets_its_hash_before_it_is_split(h: Harness) -> None:
    import hashlib

    pdf = long_pdf(120)
    brain = await h.brain()
    record, _ = await h.drop_in_parts(brain, "örnek-uzun.pdf", pdf)
    first = await h.task(brain, record)
    runner = h.runner()
    assert await runner.run_once()
    row = await record_row(record)
    assert (row["state"], row["sha256"]) == ("received", hashlib.sha256(pdf).hexdigest())
    assert len(await parts_of(record)) == 3
    assert await drain(runner) == 3
    assert (await record_row(record))["state"] == "parsed"
    assert (await task_row(first))["state"] == "done"


@in_db
async def test_a_long_pdf_with_the_content_of_an_earlier_record_is_skipped_not_split(
    h: Harness,
) -> None:
    pdf = long_pdf(60)
    brain = await h.brain()
    await h.drop(brain, "örnek-önce.pdf", pdf)
    record, _ = await h.drop_in_parts(brain, "örnek-sonra.pdf", pdf)
    first = await h.task(brain, record)
    assert await h.runner().run_once()
    row = await record_row(record)
    assert (row["state"], row["sha256"]) == ("skipped", None)
    assert json.loads(row["meta"])["reason"] == "duplicate"
    assert await parts_of(record) == [] and await tasks_under(first) == []


@pytest.fixture(scope="module")
def ci_archive(tmp_path_factory: pytest.TempPathFactory) -> Any:
    from ornek_archive import make

    out = tmp_path_factory.mktemp("ornek-ci") / "archive"
    return out, make(out, "ci", 1, None, 1)


def test_the_ci_sets_60_page_pdf_reads_as_two_parts_and_joins(
    tmp_path: Path, ci_archive: Any
) -> None:
    @in_db
    async def go(h: Harness) -> None:
        out, manifest = ci_archive
        entry = next(e for e in manifest.files if e.path in manifest.sets.long_pdf)
        assert entry.pages == 60
        pdf = (out / entry.path).read_bytes()
        brain, record, first, runner = await split(h, pdf)
        assert len(await parts_of(record)) == 2
        assert await drain(runner) == 2
        whole = read_file(out / entry.path)
        text = await joined_text(h, record)
        # Equal but for the blank line at the join, which pages are joined by too.
        assert text.replace("\n", "") == whole.text.replace("\n", "")
        assert (await record_row(record))["state"] == "parsed"
        stored = await passages_of(record)
        assert all(text[p["start_char"] : p["end_char"]] == p["body"] for p in stored)
        assert {p["page"] for p in stored} <= set(range(1, 61))

    go(tmp_path)


# ---------- review F2: reading again, a join that cannot finish, the cap, the beat ----------


@in_db
async def test_a_long_pdf_whose_parts_all_failed_is_read_again_and_joins(h: Harness) -> None:
    brain, record, first, runner = await split(h, long_pdf(120))
    for n in range(3):
        await kill(await part_task(first, n))
    assert await drain(runner) == 3
    assert (await record_row(record))["state"] == "failed"

    again = await h.task(brain, record)  # a new first task: the record is read again
    assert await runner.run_once()
    assert (await task_row(again))["state"] == "done"
    assert (await record_row(record))["state"] == "received"
    assert [p["state"] for p in await parts_of(record)] == ["queued"] * 3
    got = await drain(runner)
    assert got == 3
    row = await record_row(record)
    assert (row["state"], row["pages"]) == ("parsed", 120)
    assert "reason" not in json.loads(row["meta"])
    text = await joined_text(h, record)
    stored = await passages_of(record)
    assert {p["page"] for p in stored} == set(range(1, 121))
    assert all(text[p["start_char"] : p["end_char"]] == p["body"] for p in stored)


@in_db
async def test_a_join_that_cannot_finish_ends_the_record_failed_and_the_task_failed(
    h: Harness,
) -> None:
    brain, record, first, runner = await split(h, long_pdf(120))
    await in_order([0, 1, 2], first)
    assert await runner.run_once() and await runner.run_once()
    lost = (await parts_of(record))[0]["text_key"]
    with h.store.local_copy(lost) as path:
        path.unlink()  # a stored part text is gone: the join cannot read it
    last = await part_task(first, 2)
    await kill(last)
    assert await runner.run_once()
    assert (await task_row(last))["state"] == "failed"
    row = await record_row(record)
    assert (row["state"], json.loads(row["meta"])["reason"]) == ("failed", "other")
    assert [(p["n"], p["state"]) for p in await parts_of(record)] == [
        (0, "parsed"),
        (1, "parsed"),
        (2, "failed"),
    ]
    assert not await runner.run_once()  # nothing is left to try, for ever


@in_db
async def test_a_join_over_the_cap_of_a_whole_read_skips_the_record_as_too_large(
    h: Harness,
) -> None:
    brain, record, first, runner = await split(h, long_pdf(120))
    runner.join_max_chars = 10_000  # three parts of about 15,000 characters each
    assert await drain(runner) == 3
    row = await record_row(record)
    assert (row["state"], row["text_key"]) == ("skipped", None)
    assert json.loads(row["meta"])["reason"] == "too_large"


@in_db
async def test_a_part_task_beat_does_not_call_a_finished_write_a_lost_lease(h: Harness) -> None:
    brain, record, first, runner = await split(h, long_pdf(120), beat_seconds=0.05)
    from record_service import joining

    real = joining.join_texts

    def slow(*args: Any) -> Any:
        time.sleep(0.6)  # the join holds the record and the task for much longer than a beat
        return real(*args)

    with patch("record_service.runner.join_texts", slow):
        assert await drain(runner) == 3
    assert (await record_row(record))["state"] == "parsed"
    verbs = [s["verb"] for t in await tasks_under(first) for s in await steps_of(t["id"])]
    assert "stopped" not in verbs and verbs.count("joined") == 1
    assert not any("Nothing was written" in line for line in h.logs)


@in_db
async def test_a_cached_raw_copy_that_is_gone_is_fetched_again(h: Harness) -> None:
    from record_service.runner import RawCache

    brain = await h.brain()
    record = await h.drop(brain, "örnek.pdf", long_pdf(3))
    key = (await record_row(record))["storage_key"]
    cache = RawCache(h.store)
    first = await cache.get(key)
    assert (await cache.get(key)) is first  # kept while it is there
    cache._copy = Copy(h.store.root.parent / "gone", None)  # a stale-folder clean-up took it
    second = await cache.get(key)
    assert second.path.exists() and second is not first
    await cache.drop()
