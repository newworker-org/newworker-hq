"""Makes the views of files that were read before views existed (Dosyalar, D-F3).

    python -m record_service.views [--brain <slug or id>] [--dry-run]

For one Brain or all of them: every Word, Excel, CSV or PowerPoint file that was read and has no
`meta.view_key` is read again in the closed-off child, as the runner reads a file, and its view
is kept in R2 and named on the record. Nothing else of the record changes: no text, no passages,
no task. A file whose view cannot be made is left without one and the run goes on.
`--dry-run` only counts what it would do. Safe to run twice: it skips what has a view.
"""

import argparse
import asyncio
import hashlib
import os
import sys
from collections.abc import Callable, Sequence

from . import runner
from .db import Data, connect
from .reader import detect
from .reading.confine import forget_environment, hide_from_same_user
from .reading.isolate import CHILD, Failure, read_in_child
from .reading.wire import Reading
from .settings import SECRET_NAMES, RunnerSettings, SettingsError, load_env_file, read_settings
from .storage import Storage, StorageError, view_key

KINDS = (detect.DOCX, detect.XLSX, detect.PPTX, detect.CSV)
PAGE = 200


async def make_views(
    data: Data,
    storage: Storage,
    settings: RunnerSettings,
    which: str | None,
    *,
    dry_run: bool,
    log: Callable[[str], None] = print,
    child_command: Sequence[str] = CHILD,
) -> tuple[int, int, int]:
    """Returns (files without a view, views made, files left without one)."""
    waiting = made = left = 0
    brains = await data.brains_of(which)
    if not brains:
        log("no such Brain")
    raw = runner.RawCache(storage)
    for brain_id, slug in brains:
        if dry_run:
            count = await data.count_without_view(brain_id, KINDS)
            waiting += count
            log(f"{slug}: {count} file(s) without a view")
            continue
        after: str | None = None
        while records := await data.records_without_view(brain_id, KINDS, after=after, limit=PAGE):
            after = records[-1].id
            for record in records:
                waiting += 1
                try:
                    assert record.storage_key is not None
                    copy = await raw.get(record.storage_key, record.bytes)
                    name = record.meta.get("file_name")
                    outcome = await read_in_child(
                        copy.path,
                        mime=record.mime,
                        name=name if isinstance(name, str) else record.title,
                        file_date=record.file_day,
                        limits=settings.read,
                        command=child_command,
                    )
                except StorageError as error:
                    outcome = Failure(str(error))
                finally:
                    await raw.drop()
                if not isinstance(outcome, Reading) or outcome.view is None:
                    why = outcome.reason if isinstance(outcome, Failure) else outcome.view_why
                    log(f"{slug}: {record.id}: no view ({why})")
                    left += 1
                    continue
                ext, body = outcome.view
                try:
                    key = view_key(
                        brain_id, record.id, hashlib.sha256(body.encode()).hexdigest(), ext
                    )
                    await runner.keep_text(storage, key, body)
                    if await data.set_view_key(brain_id, record.id, key):
                        made += 1
                    else:
                        left += 1
                except Exception as error:
                    log(f"{slug}: {record.id}: the view was not kept ({type(error).__name__})")
                    left += 1
        log(f"{slug}: done so far, {made} made, {left} left without")
    return waiting, made, left


async def serve(settings: RunnerSettings, brain: str | None, dry_run: bool) -> int:
    pool = await connect(settings.database_url)
    try:
        data = Data(pool)
        await data.check_login()
        if not dry_run:
            await runner.prepare(settings)
        storage, where = runner.storage_for(settings)
        print(f"views: files in {where}{', dry run' if dry_run else ''}")
        waiting, made, left = await make_views(data, storage, settings, brain, dry_run=dry_run)
    finally:
        await pool.close()
    if dry_run:
        print(f"views: {waiting} file(s) would be read again to make a view")
    else:
        print(f"views: {waiting} file(s) looked at, {made} view(s) made, {left} left without")
    return 0


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="record_service.views", description=__doc__)
    parser.add_argument("--brain", help="one Brain, by slug or id (default: all)")
    parser.add_argument("--dry-run", action="store_true", help="only count")
    args = parser.parse_args(argv)
    if sys.platform.startswith("linux"):
        hide_from_same_user()
    env = dict(os.environ)
    load_env_file(env)
    try:
        settings = read_settings(env)
    except SettingsError as error:
        print(error, file=sys.stderr)
        return 2
    forget_environment(SECRET_NAMES)
    del env
    return asyncio.run(serve(settings, args.brain, args.dry_run))


if __name__ == "__main__":
    sys.exit(main())
