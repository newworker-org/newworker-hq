"""A long PDF of P0's `scale` (300 pages) or `large` (600 pages) archive, read by three runners
at once. Local only: skipped unless HQ_ARCHIVE_DIR names an archive made with

    pnpm archive:make --size scale --jobs 1 --out <a folder outside the repository>

and prints what it measured (pages, parts, seconds from the first task to the join, the peak
resident memory of this process and of its reading children). Run with `pytest -s` to see it."""

import asyncio
import json
import os
import resource
import time
from pathlib import Path

import pytest
from db_support import Harness, in_db, owner, passages_of, record_row

from record_service.runner import Runner

ARCHIVE = os.environ.get("HQ_ARCHIVE_DIR", "")

pytestmark = pytest.mark.skipif(
    not ARCHIVE or not (Path(ARCHIVE) / "exam" / "manifest.json").is_file(),
    reason="HQ_ARCHIVE_DIR names no made archive (see the docstring)",
)

PEAK_RSS_MIB = 512


def _peak(who: int) -> float:
    return resource.getrusage(who).ru_maxrss / 1024  # KiB on Linux


async def _drain(runner: Runner) -> int:
    done = 0
    while await runner.run_once():
        done += 1
    return done


@in_db
async def test_a_long_pdf_of_the_archive_is_read_by_three_runners_and_joined_once(
    h: Harness,
) -> None:
    manifest = json.loads((Path(ARCHIVE) / "exam" / "manifest.json").read_text(encoding="utf-8"))
    entry = next(f for f in manifest["files"] if f["path"] == manifest["sets"]["long_pdf"][0])
    content = (Path(ARCHIVE) / entry["path"]).read_bytes()
    brain = await h.brain()
    record = await h.drop(brain, Path(entry["path"]).name, content)
    del content
    await h.task(brain, record)
    runners = [h.runner() for _ in range(3)]

    started = time.monotonic()
    assert await runners[0].run_once()  # the first task: the split
    parts = await owner("select n from record_part where record_id = $1 order by n", record)
    counts = await asyncio.gather(*(_drain(r) for r in runners))
    seconds = time.monotonic() - started

    row = await record_row(record)
    assert (row["state"], row["pages"]) == ("parsed", entry["pages"])
    assert sum(counts) == len(parts)
    stored = await passages_of(record)
    assert {p["page"] for p in stored if p["page"]} == set(range(1, entry["pages"] + 1))
    with h.store.local_copy(row["text_key"]) as path:
        text = path.read_text(encoding="utf-8")
    assert all(text[p["start_char"] : p["end_char"]] == p["body"] for p in stored)
    mine, child = _peak(resource.RUSAGE_SELF), _peak(resource.RUSAGE_CHILDREN)
    print(
        f"\nscale: {entry['pages']} pages, {entry['bytes'] / 2**20:.1f} MiB, {len(parts)} parts, "
        f"runs by runner {counts}, {seconds:.1f} s from the first task to the join, "
        f"{len(text):,} characters, {len(stored)} passages; "
        f"peak RSS of this process {mine:.0f} MiB, of the largest reading child {child:.0f} MiB"
    )
    assert mine < PEAK_RSS_MIB
