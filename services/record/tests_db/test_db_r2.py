"""The parser end to end with R2 as the store: the raw copy comes from the stand-in on
127.0.0.1 (tests/fake_r2.py), the text goes back to it, and nothing stays on the disk.
Signed in as hq_record."""

import hashlib
import shutil
import tempfile
from collections.abc import Iterator
from pathlib import Path

import pytest
from db_support import Harness, in_db, owner, passages_of, record_row, steps_of, task_row
from fake_r2 import SECRET, fake_r2

from record_service.r2 import R2Storage
from record_service.runner import Runner
from record_service.storage import raw_key

NOTE = (
    "Örnek Rapor\n\nÖrnek A.Ş. 2026 yılında İzmir'de yeni bir depo açtı. Depo kırk kişiye iş "
    "verdi. Şirketin satışları ilk yarıda yüzde on iki arttı.\n\n"
    "İkinci bölüm: Örnek Lojistik ile yeni bir anlaşma imzalandı. Anlaşma üç yıl sürecek.\n"
) * 4


@pytest.fixture(autouse=True)
def own_temp(
    monkeypatch: pytest.MonkeyPatch, tmp_path_factory: pytest.TempPathFactory
) -> Iterator[Path]:
    """Downloads and reading folders go to a temporary folder of this test's own, so a test
    can see it is empty. Under the system's own one, and enterable by others: a root runner's
    child reads as another user, and must reach its reading folder (reading/isolate.py)."""
    tmp_path_factory.getbasetemp()  # made before the temporary folder moves
    folder = Path(tempfile.mkdtemp(prefix="hq-test-"))
    folder.chmod(0o711)
    monkeypatch.setattr(tempfile, "tempdir", str(folder))
    yield folder
    shutil.rmtree(folder, ignore_errors=True)


@in_db
async def test_a_file_kept_in_r2_is_read_and_its_text_kept_in_r2(h: Harness) -> None:
    with fake_r2() as r2:
        store = R2Storage(r2.settings())
        brain = await h.brain()
        content = NOTE.encode()
        record = await h.drop(brain, "örnek-rapor.txt", content, keep_copy=False)
        source = h.store.root.parent / "in-r2.txt"
        source.write_bytes(content)
        store.put_file(raw_key(brain, hashlib.sha256(content).hexdigest()), source)
        task_id = await h.task(brain, record)

        runner = Runner(h.data, store, h.settings, log=h.logs.append)
        assert await runner.run_once()

        row = await record_row(record)
        assert row["state"] == "parsed"
        text = r2.objects[row["text_key"]].decode("utf-8")
        assert row["text_key"].endswith(f"/{hashlib.sha256(text.encode()).hexdigest()}.txt")
        stored = await passages_of(record)
        assert stored and all(p["body"] == text[p["start_char"] : p["end_char"]] for p in stored)
        assert (await task_row(task_id))["state"] == "done"
        # Only the R2 calls the read needs: one download, one upload.
        assert [method for method, _ in r2.seen] == ["PUT", "GET", "PUT"]
        temp = Path(tempfile.gettempdir())
        assert list(temp.iterdir()) == []  # the downloaded copy is gone
        # The folder store was never used.
        assert not any(p.is_file() for p in h.store.root.rglob("*"))


@in_db
async def test_a_copy_missing_from_r2_fails_the_record_plainly(h: Harness) -> None:
    with fake_r2() as r2:
        brain = await h.brain()
        record = await h.drop(brain, "örnek.txt", NOTE.encode(), keep_copy=False)
        await h.task(brain, record)
        runner = Runner(h.data, R2Storage(r2.settings()), h.settings, log=h.logs.append)
        assert await runner.run_once()
        assert (await record_row(record))["state"] == "failed"
        assert any("the stored copy is missing" in line for line in h.logs)


async def _given_back_then_read(h: Harness, wish: str) -> None:
    """R2 misbehaves once (`wish`): the task goes back to wait and the record stays as it was.
    The next take, once R2 behaves, reads the file."""
    with fake_r2() as r2:
        store = R2Storage(r2.settings(), call_seconds=1.0, socket_seconds=0.5)
        brain = await h.brain()
        content = NOTE.encode()
        record = await h.drop(brain, "örnek-rapor.txt", content, keep_copy=False)
        source = h.store.root.parent / "in-r2.txt"
        source.write_bytes(content)
        store.put_file(raw_key(brain, hashlib.sha256(content).hexdigest()), source)
        task_id = await h.task(brain, record)
        if wish == "slow":
            r2.trickle_seconds = 0.01  # well past the call's 1 s for this many bytes
        else:
            r2.statuses = [int(wish)]
        runner = Runner(h.data, store, h.settings, log=h.logs.append)
        assert await runner.run_once()

        row = await task_row(task_id)
        assert (row["state"], row["attempts"], row["later"]) == ("queued", 1, True)
        assert (await record_row(record))["state"] == "received"  # not failed for good
        steps = await steps_of(task_id)
        assert [(s["state"], s["error"]) for s in steps] == [
            ("failed", "the runner ran into an error; it will try again")
        ]
        assert any("StorageUnavailable" in line for line in h.logs)
        assert not any(SECRET in line for line in h.logs)

        r2.trickle_seconds = 0.0
        await owner("update task set wake_at = now() where id = $1", task_id)
        assert await runner.run_once()
        assert (await record_row(record))["state"] == "parsed"
        assert (await task_row(task_id))["state"] == "done"
        assert list(Path(tempfile.gettempdir()).iterdir()) == []


@in_db
async def test_r2_answering_503_gives_the_task_back_to_try_again(h: Harness) -> None:
    await _given_back_then_read(h, "503")


@in_db
async def test_r2_answering_429_gives_the_task_back_to_try_again(h: Harness) -> None:
    await _given_back_then_read(h, "429")


@in_db
async def test_r2_answering_403_gives_the_task_back_to_try_again(h: Harness) -> None:
    await _given_back_then_read(h, "403")


@in_db
async def test_r2_too_slow_gives_the_task_back_to_try_again(h: Harness) -> None:
    await _given_back_then_read(h, "slow")
