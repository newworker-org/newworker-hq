"""The parser end to end with R2 as the store: the raw copy comes from the stand-in on
127.0.0.1 (tests/fake_r2.py), the text goes back to it, and nothing stays on the disk.
Signed in as hq_record."""

import hashlib
import tempfile
from pathlib import Path

import pytest
from db_support import Harness, in_db, passages_of, record_row, task_row
from fake_r2 import fake_r2

from record_service.r2 import R2Storage
from record_service.runner import Runner
from record_service.storage import raw_key

NOTE = (
    "Örnek Rapor\n\nÖrnek A.Ş. 2026 yılında İzmir'de yeni bir depo açtı. Depo kırk kişiye iş "
    "verdi. Şirketin satışları ilk yarıda yüzde on iki arttı.\n\n"
    "İkinci bölüm: Örnek Lojistik ile yeni bir anlaşma imzalandı. Anlaşma üç yıl sürecek.\n"
) * 4


@pytest.fixture(autouse=True)
def own_temp(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    folder = tmp_path / "temp"
    folder.mkdir()
    monkeypatch.setattr(tempfile, "tempdir", str(folder))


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
