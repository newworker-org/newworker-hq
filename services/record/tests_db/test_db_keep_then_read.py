"""Both services, meeting only in the database and the store: "pnpm file:keep" (the access
service, as hq_access) keeps a folder, and the runner (as hq_record) reads every file of it."""

import json
import os
import subprocess
from datetime import UTC, date, datetime

import pytest
from db_support import ACCESS_URL, REPO, Harness, in_db, one, owner, passages_of, steps_of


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
