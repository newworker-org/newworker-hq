"""The parser end to end: a kept file becomes text, passages and a record state. Each reader
state, the offsets exactly, the dates, the levels, no passages twice, a lost lease, the kill
timer, the memory cap, a crash, the beat and one step per parse. Signed in as hq_record."""

import asyncio
import hashlib
import io
import json
import random
import sys
import zipfile
from dataclasses import replace
from datetime import date
from pathlib import Path

import asyncpg
import pytest
from db_support import (
    RECORD_URL,
    Harness,
    beat_of,
    fake,
    in_db,
    one,
    owner,
    passages_of,
    record_row,
    steps_of,
    task_row,
)
from ornek_archive import pii
from pdf_builder import Line, Picture, build_pdf

from record_service.db import Data, LeaseLost
from record_service.reader import read_file
from record_service.reading.wire import Reading
from record_service.settings import ReadLimits
from record_service.storage import text_key

NOTE = (
    "Örnek Rapor\n\n"
    "Örnek A.Ş. 2026 yılında İzmir'de yeni bir depo açtı. Depo kırk kişiye iş verdi. "
    "Şirketin satışları ilk yarıda yüzde on iki arttı ve ihracat payı büyüdü.\n\n"
    "İkinci bölüm: Örnek Lojistik ile yeni bir anlaşma imzalandı. Anlaşma üç yıl sürecek "
    "ve iki şehirde dağıtımı kapsıyor. 🙂 Yönetim yeni yatırımlar planlıyor.\n"
) * 6
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64


def zip_bytes() -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("örnek.txt", "Örnek içerik")
    return buffer.getvalue()


@in_db
async def test_a_text_file_is_read_into_exact_passages_and_stored_text(h: Harness) -> None:
    brain = await h.brain()
    content = NOTE.encode()
    record = await h.drop(brain, "örnek-rapor.txt", content, path="Örnek/Raporlar")
    task_id = await h.task(brain, record)
    assert await h.runner().run_once()

    source = h.store.root.parent / "örnek-rapor.txt"
    source.write_bytes(content)
    direct = read_file(source)

    row = await record_row(record)
    assert row["state"] == "parsed"
    assert row["title"] == direct.title
    assert row["lang"] == "tr"
    assert row["pages"] == 1
    # No date from the file where it came from, and the copy's date on disk is never used.
    assert (row["doc_date"], row["doc_date_basis"]) == (None, "none")
    assert row["text_key"] == text_key(
        brain, record, hashlib.sha256(direct.text.encode()).hexdigest()
    )
    assert row["mime"] == "text/plain"
    assert row["sensitivity"] == 3  # untouched: a dropped file stays 3 until it is sorted
    meta = json.loads(row["meta"])
    assert meta == {"file_name": "örnek-rapor.txt"}

    with h.store.local_copy(row["text_key"]) as path:
        text = path.read_text(encoding="utf-8")
    assert text == direct.text
    stored = await passages_of(record)
    assert len(stored) == len(direct.passages) > 1
    for got, want in zip(stored, direct.passages, strict=True):
        assert (got["page"], got["start_char"], got["end_char"]) == (
            want.page,
            want.start_char,
            want.end_char,
        )
        assert got["body"] == want.body == text[want.start_char : want.end_char]
        assert got["context"] == want.context
        assert got["sensitivity"] == 3  # the database gives each passage its record's level
        assert got["brain_id"] == brain
    # The database counts the same characters: the offsets agree in SQL too.
    check = await one(
        """select bool_and(char_length(body) = end_char - start_char) as lengths
             from passage where record_id = $1""",
        record,
    )
    assert check["lengths"] is True

    task = await task_row(task_id)
    assert task["state"] == "done"
    assert task["handover"] == f"Read 1 page into {len(direct.passages)} passages."
    assert task["lease_until"] is None
    steps = await steps_of(task_id)
    assert len(steps) == 1
    step = steps[0]
    assert (step["kind"], step["verb"], step["target"], step["state"]) == (
        "tool",
        "read",
        "örnek-rapor.txt",
        "ok",
    )
    assert (step["cost_usd"], step["claims"], step["error"], step["brain_id"]) == (
        0,
        0,
        None,
        brain,
    )
    assert step["ms"] is not None and step["ms"] >= 0
    assert await beat_of(task_id) is None


@in_db
async def test_a_pdf_keeps_its_page_numbers_dates_and_the_pages_still_to_recognise(
    h: Harness,
) -> None:
    brain = await h.brain()
    pdf = build_pdf(
        [
            [Line("Örnek Teklif"), Line("Birinci sayfa metni. " * 30)],
            [Picture()],
            [Line("Üçüncü sayfa metni. " * 30)],
        ],
        created="D:20250312101500+03'00'",
    )
    record = await h.drop(brain, "teklif.pdf", pdf, file_date="2024-01-05T09:30:00+00:00")
    await h.task(brain, record)
    assert await h.runner().run_once()
    row = await record_row(record)
    assert row["state"] == "parsed"
    assert row["pages"] == 3
    assert (row["doc_date"], row["doc_date_basis"]) == (date(2025, 3, 12), "stated")
    assert json.loads(row["meta"])["ocr_pages"] == [2]
    assert {p["page"] for p in await passages_of(record)} == {1, 3}
    # Each passage keeps where it starts in its page's text (page_last stays empty: none crosses).
    where = await owner(
        "select page, page_last, page_char, start_char from passage where record_id = $1", record
    )
    assert all(w["page_last"] is None and w["page_char"] is not None for w in where)
    first_of_page_three = min((w for w in where if w["page"] == 3), key=lambda w: w["start_char"])
    assert first_of_page_three["page_char"] == 0


@in_db
async def test_a_text_file_has_passages_with_no_page(h: Harness) -> None:
    brain = await h.brain()
    record = await h.drop(brain, "örnek-rapor.txt", NOTE.encode())
    await h.task(brain, record)
    assert await h.runner().run_once()
    rows = await owner(
        "select page, page_last, page_char from passage where record_id = $1", record
    )
    assert rows and {tuple(r) for r in rows} == {(None, None, None)}


@in_db
async def test_the_file_s_own_date_is_used_when_the_file_states_none(h: Harness) -> None:
    brain = await h.brain()
    record = await h.drop(brain, "not.txt", NOTE.encode(), file_date="2024-01-05T09:30:00+00:00")
    await h.task(brain, record)
    assert await h.runner().run_once()
    row = await record_row(record)
    assert (row["doc_date"], row["doc_date_basis"]) == (date(2024, 1, 5), "file")


@in_db
async def test_the_file_s_own_date_is_its_day_in_utc(h: Harness) -> None:
    """record.file_date is a moment. The document's date is the day of that moment in UTC,
    whatever the time zone it was given in, and whatever the session's own time zone is: the
    runner here signs in with UTC+14, where both moments fall on 6 January."""
    brain = await h.brain()
    late = await h.drop(brain, "geç.txt", NOTE.encode(), file_date="2024-01-05T23:30:00-05:00")
    early = await h.drop(
        brain, "erken.txt", NOTE.encode() + b"2", file_date="2024-01-06T01:30:00+03:00"
    )
    pool = await asyncpg.create_pool(
        RECORD_URL, min_size=1, max_size=4, server_settings={"timezone": "Pacific/Kiritimati"}
    )
    try:
        far_east = replace(h, data=Data(pool), logs=[])
        for record in (late, early):
            await h.task(brain, record)
            assert await far_east.runner().run_once()
    finally:
        await pool.close()
    assert (await record_row(late))["doc_date"] == date(2024, 1, 6)
    assert (await record_row(early))["doc_date"] == date(2024, 1, 5)


@in_db
async def test_a_date_in_the_record_s_meta_is_not_the_file_s_own_date(h: Harness) -> None:
    """Only record.file_date counts. The day "pnpm file:keep" once put into meta.file_date,
    before that column existed, is not read, and neither is the stored copy's date on disk."""
    brain = await h.brain()
    record = await h.drop(brain, "eski.txt", NOTE.encode(), meta={"file_date": "2024-01-05"})
    await h.task(brain, record)
    assert await h.runner().run_once()
    row = await record_row(record)
    assert (row["doc_date"], row["doc_date_basis"]) == (None, "none")


@pytest.mark.parametrize(
    ("name", "content", "state", "reason", "code", "handover"),
    [
        (
            "tarama.png",
            PNG,
            "needs_ocr",
            "a picture: its text needs text recognition (OCR)",
            "needs_ocr",
            "No text to read yet: a picture: its text needs text recognition (OCR). "
            "It waits for text recognition.",
        ),
        (
            "arşiv.zip",
            zip_bytes(),
            "skipped",
            "a kind we do not read: a zip file",
            "unsupported",
            "Not read: a kind we do not read: a zip file.",
        ),
    ],
    ids=["needs_ocr", "skipped"],
)
def test_each_reader_state_maps_to_the_record(
    tmp_path: Path, name: str, content: bytes, state: str, reason: str, code: str, handover: str
) -> None:
    @in_db
    async def go(h: Harness) -> None:
        brain = await h.brain()
        record = await h.drop(brain, name, content)
        task_id = await h.task(brain, record)
        assert await h.runner().run_once()
        row = await record_row(record)
        assert row["state"] == state
        assert json.loads(row["meta"])["reason"] == code  # a code; the words stay in the handover
        assert row["text_key"] is None
        assert await passages_of(record) == []
        task = await task_row(task_id)
        assert (task["state"], task["handover"]) == ("done", handover)
        steps = await steps_of(task_id)
        assert [(s["verb"], s["state"], s["error"]) for s in steps] == [("read", "skipped", reason)]
        reasons = await owner("select reason from run_step where task_id = $1", task_id)
        assert [r["reason"] for r in reasons] == [code]

    go(tmp_path)


@in_db
async def test_a_record_read_twice_does_not_get_its_passages_twice(h: Harness) -> None:
    brain = await h.brain()
    record = await h.drop(brain, "örnek.txt", NOTE.encode())
    await h.task(brain, record)
    assert await h.runner().run_once()
    first = await passages_of(record)
    again = await h.task(brain, record)
    assert await h.runner().run_once()
    assert await passages_of(record) == first
    assert (await task_row(again))[
        "handover"
    ] == "Already read (the record is parsed). Nothing changed."
    assert [s["verb"] for s in await steps_of(again)] == ["skipped"]


@in_db
async def test_a_runner_whose_lease_was_taken_over_writes_nothing(h: Harness) -> None:
    brain = await h.brain()
    record = await h.drop(brain, "örnek.txt", NOTE.encode())
    task_id = await h.task(brain, record)
    stale = await h.data.take_task(30)
    assert stale is not None
    await owner("update task set lease_until = now() - interval '1 second' where id = $1", task_id)
    assert await h.runner().run_once()  # the next runner takes it and reads it
    count = len(await passages_of(record))

    source = h.store.root.parent / "again.txt"
    source.write_bytes(NOTE.encode())
    from record_service.reading.wire import from_wire, to_wire

    reading = from_wire(to_wire(read_file(source)))
    with pytest.raises(LeaseLost):
        await h.data.write_reading(stale, record, reading, text_key=None, handover="Örnek")
    with pytest.raises(LeaseLost):
        await h.data.write_failure(stale, record, "Örnek", "Örnek")
    assert len(await passages_of(record)) == count
    assert (await record_row(record))["state"] == "parsed"
    assert (await task_row(task_id))["state"] == "done"


def _reading(h: Harness) -> Reading:
    """What the child would answer for NOTE."""
    from record_service.reading.wire import from_wire, to_wire

    source = h.store.root.parent / "örnek-guard.txt"
    source.write_bytes(NOTE.encode())
    return from_wire(to_wire(read_file(source)))


@in_db
async def test_a_runner_whose_lease_another_runner_now_holds_writes_nothing(h: Harness) -> None:
    """The other runner is still reading: the task is running, only its take differs. So
    the lease token alone stops the first runner."""
    brain = await h.brain()
    record = await h.drop(brain, "örnek.txt", NOTE.encode())
    task_id = await h.task(brain, record)
    stale = await h.data.take_task(30)
    assert stale is not None
    await owner("update task set lease_until = now() - interval '1 second' where id = $1", task_id)
    holder = await h.data.take_task(30)
    assert holder is not None and holder.attempts == stale.attempts + 1
    with pytest.raises(LeaseLost, match="another runner took the task"):
        await h.data.write_reading(stale, record, _reading(h), text_key=None, handover="Örnek")
    with pytest.raises(LeaseLost, match="another runner took the task"):
        await h.data.write_failure(stale, record, "Örnek", "Örnek")
    assert await passages_of(record) == []
    assert (await record_row(record))["state"] == "received"
    task = await task_row(task_id)
    assert (task["state"], task["attempts"]) == ("running", holder.attempts)


@in_db
async def test_a_failed_record_that_has_passages_does_not_get_them_twice(h: Harness) -> None:
    """A failed record waits to be read again, unless it already has passages."""
    brain = await h.brain()
    record = await h.drop(brain, "örnek.txt", NOTE.encode())
    await h.task(brain, record)
    assert await h.runner().run_once()
    first = await passages_of(record)
    assert first
    await owner("update record set state = 'failed' where id = $1", record)
    again = await h.task(brain, record)
    taken = await h.data.take_task(30)
    assert taken is not None and taken.id == again
    outcome = await h.data.write_reading(
        taken, record, _reading(h), text_key=None, handover="Örnek"
    )
    assert outcome == ("already_read", [])
    assert await passages_of(record) == first
    assert (await task_row(again))["handover"] == (
        "Already read (the record is failed). Nothing written again."
    )


@in_db
async def test_a_failed_record_with_no_passages_is_read_again(h: Harness) -> None:
    brain = await h.brain()
    record = await h.drop(brain, "örnek.txt", NOTE.encode(), state="failed")
    await h.task(brain, record)
    assert await h.runner().run_once()
    assert (await record_row(record))["state"] == "parsed"
    assert await passages_of(record)


@in_db
async def test_a_record_with_no_sha256_must_keep_its_copy_under_its_own_brain(h: Harness) -> None:
    """A file sent in parts has no hash to check its copy by, so its key must at least lie
    under its own Brain: a key naming another Brain's copy is not read."""
    brain = await h.brain()
    other = await h.brain()
    record, _ = await h.drop_in_parts(other, "örnek.txt", NOTE.encode())
    stolen = await one("select storage_key from record where id = $1", record)
    mine = await h.drop(brain, "örnek.txt", NOTE.encode())
    await owner(
        "update record set storage_key = $2, sha256 = null where id = $1",
        mine,
        stolen["storage_key"],
    )
    task_id = await h.task(brain, mine)
    assert await h.runner().run_once()
    row = await record_row(mine)
    assert row["state"] == "failed"
    assert json.loads(row["meta"])["reason"] == "other"
    assert await passages_of(mine) == []
    assert (await task_row(task_id))["state"] == "failed"


@in_db
async def test_a_reader_answer_with_no_sha256_is_not_written(h: Harness) -> None:
    """Without it, nothing shows the text came from the copy this record names."""
    brain = await h.brain()
    record = await h.drop(brain, "örnek.txt", NOTE.encode())
    task_id = await h.task(brain, record)
    assert await h.runner(child=fake("no_sha")).run_once()
    row = await record_row(record)
    assert row["state"] == "failed"
    assert json.loads(row["meta"])["reason"] == "other"
    assert await passages_of(record) == []
    assert (await task_row(task_id))["state"] == "failed"


@in_db
async def test_a_lost_lease_kills_the_child_and_leaves_the_record_alone(h: Harness) -> None:
    brain = await h.brain()
    record = await h.drop(brain, "örnek.txt", NOTE.encode())
    task_id = await h.task(brain, record)
    runner = h.runner(child=fake("sleeps"), beat_seconds=0.2)
    work = asyncio.create_task(runner.run_once())
    for _ in range(100):
        if await beat_of(task_id):
            break
        await asyncio.sleep(0.05)
    # Another runner took the task: its take counts one more attempt.
    await owner("update task set attempts = attempts + 1 where id = $1", task_id)
    assert await asyncio.wait_for(work, 10)
    row = await record_row(record)
    assert row["state"] == "received"
    assert await passages_of(record) == []
    assert [(s["verb"], s["state"]) for s in await steps_of(task_id)] == [("stopped", "failed")]
    assert (await task_row(task_id))["state"] == "running"  # it is the other runner's now
    assert any("another runner took the task" in line for line in h.logs)
    # The beat row (parser, task) is the new holder's now: it stays.
    assert await beat_of(task_id) is not None


@pytest.mark.parametrize(
    ("which", "limits", "reason", "code"),
    [
        (
            "sleeps",
            ReadLimits(timeout_seconds=1),
            "reading took longer than 1 second, so it was stopped",
            "timeout",
        ),
        ("aborts", ReadLimits(), "the reader crashed (SIGABRT)", "damaged"),
        pytest.param(
            "eats_memory",
            ReadLimits(memory_bytes=300 * 1024**2),
            "reading needed more memory than the cap of 300 MB",
            "too_large",
            marks=pytest.mark.skipif(
                not sys.platform.startswith("linux"), reason="RLIMIT_AS is Linux only"
            ),
        ),
    ],
    ids=["kill timer", "crash", "memory cap"],
)
def test_a_child_that_dies_fails_the_record_with_a_plain_reason(
    tmp_path: Path, which: str, limits: ReadLimits, reason: str, code: str
) -> None:
    @in_db
    async def go(h: Harness) -> None:
        brain = await h.brain()
        record = await h.drop(brain, "örnek.txt", NOTE.encode())
        task_id = await h.task(brain, record)
        assert await h.runner(child=fake(which), read=limits).run_once()
        row = await record_row(record)
        assert row["state"] == "failed"
        assert json.loads(row["meta"]) == {"file_name": "örnek.txt", "reason": code}
        assert await passages_of(record) == []
        task = await task_row(task_id)
        assert (task["state"], task["handover"]) == (
            "failed",
            f"Could not read the file: {reason}.",
        )
        steps = await steps_of(task_id)
        assert [(s["kind"], s["verb"], s["state"], s["error"]) for s in steps] == [
            ("tool", "read", "failed", reason)
        ]
        assert await beat_of(task_id) is None

    go(tmp_path)


@in_db
async def test_the_beat_is_written_while_reading_renews_the_lease_and_goes_after(
    h: Harness,
) -> None:
    brain = await h.brain()
    record = await h.drop(brain, "örnek.txt", NOTE.encode())
    task_id = await h.task(brain, record)
    work = asyncio.create_task(h.runner(child=fake("slow"), beat_seconds=0.2).run_once())
    seen = []
    leases = set()
    while not work.done():
        beat = await beat_of(task_id)
        if beat is not None:
            seen.append((beat["worker"], beat["state"], beat["target"]))
            leases.add((await task_row(task_id))["lease_until"])
        await asyncio.sleep(0.1)
    assert await work
    assert seen and set(seen) == {("parser", "working", "örnek.txt")}
    assert len(leases) > 2  # renewed with each beat
    assert await beat_of(task_id) is None
    assert (await record_row(record))["state"] == "parsed"


@in_db
async def test_a_stored_copy_that_is_not_the_kept_file_fails(h: Harness) -> None:
    brain = await h.brain()
    record = await h.drop(brain, "örnek.txt", NOTE.encode())
    row = await one("select storage_key from record where id = $1", record)
    other = h.store.root.parent / "başka.txt"
    other.write_bytes("Örnek başka içerik.".encode())
    h.store.put_file(row["storage_key"], other)
    await h.task(brain, record)
    assert await h.runner().run_once()
    meta = json.loads((await record_row(record))["meta"])
    assert meta["reason"] == "hash_mismatch"
    assert await passages_of(record) == []


@in_db
async def test_a_missing_stored_copy_fails_with_a_plain_reason(h: Harness) -> None:
    brain = await h.brain()
    record = await h.drop(brain, "örnek.txt", NOTE.encode(), keep_copy=False)
    task_id = await h.task(brain, record)
    assert await h.runner().run_once()
    row = await record_row(record)
    assert (row["state"], json.loads(row["meta"])["reason"]) == (
        "failed",
        "other",
    )
    assert (await task_row(task_id))["state"] == "failed"


@in_db
async def test_a_record_that_was_sorted_already_is_not_read_again(h: Harness) -> None:
    brain = await h.brain()
    record = await h.drop(brain, "örnek.txt", NOTE.encode(), state="sorted")
    task_id = await h.task(brain, record)
    assert await h.runner().run_once()
    assert (await record_row(record))["state"] == "sorted"
    assert await passages_of(record) == []
    task = await task_row(task_id)
    assert (task["state"], task["handover"]) == (
        "done",
        "Already read (the record is sorted). Nothing changed.",
    )


@pytest.mark.parametrize(
    ("given", "reason"),
    [({}, "this task names no record"), ({"record_id": "örnek"}, "this task names no record")],
)
def test_a_task_that_names_no_record_fails(
    tmp_path: Path, given: dict[str, str], reason: str
) -> None:
    @in_db
    async def go(h: Harness) -> None:
        brain = await h.brain()
        task_id = await h.task(brain, None, input=given)
        assert await h.runner().run_once()
        task = await task_row(task_id)
        assert (task["state"], task["handover"]) == (
            "failed",
            f"Could not read the file: {reason}.",
        )

    go(tmp_path)


@in_db
async def test_a_task_that_names_no_brain_fails(h: Harness) -> None:
    brain = await h.brain()
    record = await h.drop(brain, "örnek.txt", NOTE.encode())
    task_id = await h.task(None, record)
    assert await h.runner().run_once()
    task = await task_row(task_id)
    assert (task["state"], task["handover"]) == (
        "failed",
        "Could not read the file: this task names no Brain.",
    )
    assert (await record_row(record))["state"] == "received"


def _staff_line() -> tuple[str, dict[str, str]]:

    values = {
        "tc_kimlik": pii.tckn_spaced(pii.TCKN_POOL[3]),
        "iban": pii.iban_spaced(pii.make_iban(random.Random(5))),
        "phone": "0528 123 45 67",
        "email": "ali.veli@örnek-gıda.example",
        "plate": "34 QX 1234",
    }
    line = (
        f"Örnek personel kaydı: Ali Veli, T.C. {values['tc_kimlik']}, IBAN {values['iban']}, "
        f"telefon {values['phone']}, e-posta {values['email']}, araç plakası {values['plate']}."
    )
    return line, values


@in_db
async def test_personal_data_is_marked_at_intake_and_lifts_its_passage_to_level_3(
    h: Harness,
) -> None:
    line, values = _staff_line()
    content = f"{line}\n\n{NOTE}".encode()
    brain = await h.brain()
    batch = (
        await one(
            "insert into batch (id, brain_id) values (gen_random_uuid(), $1) returning id::text",
            brain,
        )
    )["id"]
    record = await h.drop(brain, "örnek-personel.txt", content)
    await owner(
        """update record set sensitivity = 2, sorted_by = 'hand', batch_id = $2::text::uuid
            where id = $1""",
        record,
        batch,
    )
    task_id = await h.task(brain, record)
    assert await h.runner().run_once()

    assert (await record_row(record))["sensitivity"] == 2
    rows = await owner(
        """select body, pii, sensitivity from passage where record_id = $1 order by start_char""",
        record,
    )
    assert len(rows) > 1
    with_values, *others = rows
    assert all(r["pii"] is None and r["sensitivity"] == 2 for r in others)
    assert with_values["sensitivity"] == 3
    spans = json.loads(with_values["pii"])
    assert [s["kind"] for s in spans] == ["tc_kimlik", "iban", "phone", "email", "plate"]
    for s in spans:
        assert with_values["body"][s["start"] : s["end"]] == values[s["kind"]]

    counted = await owner(
        "select n from tally_sum where brain_id = $1 and batch_id = $2::text::uuid and key = 'pii'",
        brain,
        batch,
    )
    assert [r["n"] for r in counted] == [1]

    handover = (await task_row(task_id))["handover"]
    assert handover == f"Read 1 page into {len(rows)} passages. 1 with personal data."
    seen = [handover, *[str(dict(s)) for s in await steps_of(task_id)]]
    seen.append(str((await record_row(record))["meta"]))
    for value in values.values():
        assert all(value not in text for text in seen)

    # Read twice, the spans stay as they were.
    again = await h.task(brain, record)
    assert await h.runner().run_once()
    assert (await task_row(again))["state"] == "done"
    after = await owner("select pii from passage where record_id = $1 order by start_char", record)
    assert [json.loads(r["pii"]) if r["pii"] else None for r in after] == [
        spans,
        *[None] * len(others),
    ]
    counted = await owner(
        "select n from tally_sum where brain_id = $1 and batch_id = $2::text::uuid and key = 'pii'",
        brain,
        batch,
    )
    assert [r["n"] for r in counted] == [1]
