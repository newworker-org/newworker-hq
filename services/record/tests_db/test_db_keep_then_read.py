"""Both services, meeting only in the database and the store: "pnpm file:keep" (the access
service, as hq_access) keeps a folder, and the runner (as hq_record) reads every file of it."""

import hashlib
import json
import os
import shutil
import subprocess
import tempfile
from collections.abc import Iterator
from datetime import UTC, date, datetime
from pathlib import Path

import pytest
from db_support import (
    ACCESS_URL,
    REPO,
    Harness,
    in_db,
    one,
    owner,
    passages_of,
    record_row,
    steps_of,
    task_row,
)
from fake_r2 import fake_r2

from record_service.r2 import R2Storage
from record_service.runner import Runner


@pytest.mark.skipif(not ACCESS_URL, reason="needs ACCESS_DATABASE_URL, which pnpm with-db sets")
@in_db
async def test_a_folder_kept_by_the_access_service_is_read_by_the_runner(h: Harness) -> None:
    brain = await h.brain()
    slug = (await one("select slug from brain where id = $1", brain))["slug"]
    drop = h.store.root.parent / "Örnek"
    (drop / "Raporlar").mkdir(parents=True)
    (drop / "Raporlar" / "rapor.md").write_text(
        "# Örnek Rapor\n\nÖrnek A.Ş. yeni bir depo açtı. Depo kırk kişiye iş verdi.\n",
        encoding="utf-8",
    )
    (drop / "resim.png").write_bytes(b"\x89PNG\r\n\x1a\n" + b"\x00" * 64)
    # The file's own modification time on the sender's side.
    sent = datetime(2024, 1, 5, 12, 30, tzinfo=UTC)
    os.utime(drop / "Raporlar" / "rapor.md", (sent.timestamp(), sent.timestamp()))
    done = subprocess.run(
        ["pnpm", "--silent", "file:keep", slug, str(drop)],
        cwd=REPO,
        env={**os.environ, "STORAGE_DIR": str(h.store.root), "ACCESS_DATABASE_URL": ACCESS_URL},
        capture_output=True,
        text=True,
        timeout=60,
    )
    assert done.returncode == 0, done.stdout + done.stderr
    assert done.stdout.splitlines()[:2] == [
        "kept: Örnek/Raporlar/rapor.md",
        "kept: Örnek/resim.png",
    ]

    runner = h.runner()
    assert await runner.run_once()
    assert await runner.run_once()
    assert not await runner.run_once()

    rows = await owner(
        """select r.id::text as id, r.path, r.state, r.meta::text as meta, t.id::text as task
             from record r join task t on t.input ->> 'record_id' = r.id::text
            where r.brain_id = $1 order by r.path desc""",
        brain,
    )
    assert [(r["path"], r["state"]) for r in rows] == [
        ("Örnek/Raporlar", "parsed"),
        ("Örnek", "needs_ocr"),
    ]
    assert len(await passages_of(rows[0]["id"])) == 1
    # The file's own modification time is in record.file_date, not in meta. The markdown file
    # states no date of its own, so its document date is the day of that time, in UTC.
    assert "file_date" not in json.loads(rows[0]["meta"])
    kept = await one(
        "select file_date, doc_date, doc_date_basis from record where id = $1", rows[0]["id"]
    )
    assert kept["file_date"] == sent
    assert (kept["doc_date"], kept["doc_date_basis"]) == (date(2024, 1, 5), "file")
    assert [s["target"] for s in await steps_of(rows[0]["task"])] == ["rapor.md"]


# ---------- a file sent in parts: its hash is checked before it is believed ----------

NOTE = "Örnek Rapor\n\nÖrnek A.Ş. yeni bir depo açtı. Depo kırk kişiye iş verdi.\n" * 5


@pytest.fixture(autouse=True)
def own_temp(
    monkeypatch: pytest.MonkeyPatch, tmp_path_factory: pytest.TempPathFactory
) -> Iterator[Path]:
    tmp_path_factory.getbasetemp()  # made before the temporary folder moves
    folder = Path(tempfile.mkdtemp(prefix="hq-test-"))
    folder.chmod(0o711)
    monkeypatch.setattr(tempfile, "tempdir", str(folder))
    yield folder
    shutil.rmtree(folder, ignore_errors=True)


async def _in_parts_on_r2(h: Harness, content: bytes, claim: str | None) -> tuple[str, str, str]:
    """A parts record in R2 whose object carries `claim`. Returns Brain, record and task."""
    with fake_r2() as r2:
        store = R2Storage(r2.settings())
        brain = await h.brain()
        record, key = await h.drop_in_parts(brain, "örnek-büyük.txt", content, store=store)
        if claim is not None:
            r2.claims[key] = claim
        task_id = await h.task(brain, record)
        runner = Runner(h.data, store, h.settings, log=h.logs.append)
        assert await runner.run_once()
    return brain, record, task_id


@in_db
async def test_a_parts_file_whose_claim_is_right_gets_its_hash_and_is_read(h: Harness) -> None:
    content = NOTE.encode()
    sha = hashlib.sha256(content).hexdigest()
    _, record, task_id = await _in_parts_on_r2(h, content, sha)
    row = await record_row(record)
    assert (row["state"], row["sha256"]) == ("parsed", sha)
    assert (await task_row(task_id))["state"] == "done"
    assert await passages_of(record)
    assert not any("no hash claim" in line for line in h.logs)


@in_db
async def test_a_parts_file_whose_claim_is_wrong_fails_with_hash_mismatch(h: Harness) -> None:
    _, record, task_id = await _in_parts_on_r2(h, NOTE.encode(), "0" * 64)
    row = await record_row(record)
    assert (row["state"], row["sha256"]) == ("failed", None)
    assert json.loads(row["meta"])["reason"] == "hash_mismatch"
    assert (await task_row(task_id))["state"] == "failed"
    assert await passages_of(record) == []


@in_db
async def test_a_parts_file_with_the_content_of_an_earlier_record_is_skipped(h: Harness) -> None:
    content = NOTE.encode()
    sha = hashlib.sha256(content).hexdigest()
    with fake_r2() as r2:
        store = R2Storage(r2.settings())
        brain = await h.brain()
        earlier = await h.drop(brain, "örnek-önce.txt", content, keep_copy=False)
        source = h.store.root.parent / "in-earlier"
        source.write_bytes(content)
        store.put_file(
            (await record_row(earlier))["storage_key"],
            source,
        )
        record, key = await h.drop_in_parts(brain, "örnek-büyük.txt", content, store=store)
        r2.claims[key] = sha
        task_id = await h.task(brain, record)
        assert await Runner(h.data, store, h.settings, log=h.logs.append).run_once()
    row = await record_row(record)
    assert (row["state"], row["sha256"]) == ("skipped", None)
    assert json.loads(row["meta"]) == {
        "file_name": "örnek-büyük.txt",
        "reason": "duplicate",
        "duplicate_of": earlier,
    }
    assert (await task_row(task_id))["state"] == "done"
    assert await passages_of(record) == []


@in_db
async def test_a_parts_file_with_no_claim_is_read_on_its_computed_hash(h: Harness) -> None:
    content = NOTE.encode()
    # The laptop's folder store keeps no metadata: no claim.
    brain = await h.brain()
    record, _ = await h.drop_in_parts(brain, "örnek-büyük.txt", content)
    await h.task(brain, record)
    assert await h.runner().run_once()
    row = await record_row(record)
    assert (row["state"], row["sha256"]) == ("parsed", hashlib.sha256(content).hexdigest())
    assert any("no hash claim on the stored copy" in line for line in h.logs)


@in_db
async def test_two_parts_files_of_one_content_end_one_kept_one_skipped(h: Harness) -> None:
    content = NOTE.encode()
    brain = await h.brain()
    first, _ = await h.drop_in_parts(brain, "örnek-bir.txt", content)
    second, _ = await h.drop_in_parts(brain, "örnek-iki.txt", content)
    await h.task(brain, first)
    await h.task(brain, second)
    runner = h.runner()
    assert await runner.run_once()
    assert await runner.run_once()
    states = sorted([(await record_row(first))["state"], (await record_row(second))["state"]])
    assert states == ["parsed", "skipped"]


@in_db
async def test_a_record_with_its_hash_set_is_checked_as_before(h: Harness) -> None:
    brain = await h.brain()
    record = await h.drop(brain, "örnek.txt", NOTE.encode())
    await owner("update record set sha256 = $2 where id = $1", record, "1" * 64)
    await h.task(brain, record)
    assert await h.runner().run_once()
    row = await record_row(record)
    assert (row["state"], row["sha256"]) == ("failed", "1" * 64)
    assert json.loads(row["meta"])["reason"] == "hash_mismatch"


@in_db
async def test_a_parts_file_is_checked_against_the_claim_on_its_record(h: Harness) -> None:
    content = NOTE.encode()
    sha = hashlib.sha256(content).hexdigest()
    brain = await h.brain()
    # No R2 header (a plain store): the claim is on the record's meta.
    right, _ = await h.drop_in_parts(brain, "örnek-doğru.txt", content, meta={"sha256_claim": sha})
    wrong, _ = await h.drop_in_parts(
        brain, "örnek-yanlış.txt", content + b" ", meta={"sha256_claim": sha}
    )
    await h.task(brain, right)
    await h.task(brain, wrong)
    runner = h.runner()
    assert await runner.run_once()
    assert await runner.run_once()
    ok = await record_row(right)
    assert (ok["state"], ok["sha256"]) == ("parsed", sha)
    bad = await record_row(wrong)
    assert (bad["state"], bad["sha256"]) == ("failed", None)
    assert json.loads(bad["meta"])["reason"] == "hash_mismatch"


# ---------- the running totals of files (D-F11): kept by one service, read into passages by the other ----------


@pytest.mark.skipif(not ACCESS_URL, reason="needs ACCESS_DATABASE_URL, which pnpm with-db sets")
@in_db
async def test_the_totals_follow_a_kept_folder_and_its_reading(h: Harness) -> None:
    brain = await h.brain()
    slug = (await one("select slug from brain where id = $1", brain))["slug"]
    drop = h.store.root.parent / "ÖrnekToplam"
    (drop / "Raporlar").mkdir(parents=True)
    (drop / "Raporlar" / "rapor.md").write_text(
        "# Örnek Rapor\n\nÖrnek A.Ş. yeni bir depo açtı. Depo kırk kişiye iş verdi.\n",
        encoding="utf-8",
    )
    (drop / "resim.png").write_bytes(b"\x89PNG\r\n\x1a\n" + b"\x00" * 64)
    done = subprocess.run(
        ["pnpm", "--silent", "file:keep", slug, str(drop)],
        cwd=REPO,
        env={**os.environ, "STORAGE_DIR": str(h.store.root), "ACCESS_DATABASE_URL": ACCESS_URL},
        capture_output=True,
        text=True,
        timeout=60,
    )
    assert done.returncode == 0, done.stdout + done.stderr

    async def totals() -> dict[str, tuple[int, int, int, int, int]]:
        rows = await owner(
            """select path, files, listed, searchable, reading + read as later, faults
                 from file_total where brain_id = $1""",
            brain,
        )
        return {
            r["path"]: (r["files"], r["listed"], r["searchable"], r["later"], r["faults"])
            for r in rows
        }

    # Kept by the access service: two files, both listed, in two folders and the Brain.
    assert await totals() == {
        "": (2, 2, 0, 0, 0),
        "ÖrnekToplam": (2, 2, 0, 0, 0),
        "ÖrnekToplam/Raporlar": (1, 1, 0, 0, 0),
    }
    runner = h.runner()
    assert await runner.run_once()
    assert await runner.run_once()
    # Read by the record service: the markdown file has passages, the picture needs OCR (a fault).
    assert await totals() == {
        "": (2, 1, 1, 0, 1),
        "ÖrnekToplam": (2, 1, 1, 0, 1),
        "ÖrnekToplam/Raporlar": (1, 0, 1, 0, 0),
    }
