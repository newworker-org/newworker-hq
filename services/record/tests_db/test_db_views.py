"""Views of files: made at the read (meta.view_key, kept in the store), and made again for
files read before views existed by the runner command (record_service.views)."""

import json
from pathlib import Path

from db_support import Harness, in_db, one, owner, record_row
from office_builder import build_docx, w_heading, w_para

from record_service import views
from record_service.storage import LocalStorage


def stored(store: LocalStorage, key: str) -> str:
    return store.path_of(key).read_text(encoding="utf-8")


@in_db
async def test_a_read_word_file_has_a_view_and_the_command_makes_one_for_an_old_file(
    h: Harness,
) -> None:
    brain = await h.brain()
    docx = build_docx(w_heading("Örnek başlık") + w_para("Örnek paragraf."))
    record = await h.drop(brain, "örnek.docx", docx)
    await h.task(brain, record)
    assert await h.runner().run_once()

    row = await record_row(record)
    meta = json.loads(row["meta"])
    key = meta["view_key"]
    assert key.startswith(f"brains/{brain}/view/{record}/") and key.endswith(".html")
    assert "<h1>Örnek başlık</h1>" in stored(h.store, key)

    # A file read before this task has no key: the command counts it, then makes it.
    await owner("update record set meta = meta - 'view_key' where id = $1", record)
    lines: list[str] = []
    waiting, made, left = await views.make_views(
        h.data, h.store, h.settings, brain, dry_run=True, log=lines.append
    )
    assert (waiting, made, left) == (1, 0, 0)
    assert "view_key" not in json.loads((await record_row(record))["meta"])

    waiting, made, left = await views.make_views(
        h.data, h.store, h.settings, brain, dry_run=False, log=lines.append
    )
    assert (waiting, made, left) == (1, 1, 0)
    assert json.loads((await record_row(record))["meta"])["view_key"] == key
    # Run again: nothing waits.
    again = await views.make_views(
        h.data, h.store, h.settings, brain, dry_run=False, log=lines.append
    )
    assert again == (0, 0, 0)
    other = await one("select count(*) as n from passage where record_id = $1", record)
    assert other["n"] >= 1  # the command did not touch the passages


@in_db
async def test_a_plain_text_file_has_no_view_key(h: Harness) -> None:
    brain = await h.brain()
    record = await h.drop(brain, "not.txt", "Örnek not metni burada.\n".encode())
    await h.task(brain, record)
    assert await h.runner().run_once()
    assert "view_key" not in json.loads((await record_row(record))["meta"])
    assert isinstance(h.store.root, Path)
