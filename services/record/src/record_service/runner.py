"""The runner: takes the tasks of the record service's two workers and does them.

    pnpm record:run
    uv run --project services/record python -m record_service.runner

`parser` reads one kept file into text and passages (step 2 of docs/contracts/intake.md).
Its task's input is {"record_id": "<uuid>"}, and the task's own brain_id names the Brain.
`fetcher` is not built yet: each of its tasks ends as failed and says so.

A paused worker (its switch off in `worker_switch`) takes no task. When a file is read into
text (`record.parsed`), the runner starts a waiting task for each worker whose card starts on
that event, as far as the database allows (cards.py, and data.md "Follow-up tasks from the
record service"). Such a task has no money: the access service's worker loop gives it its
budget and starts it (task A2).

One task at a time per runner. More runners on more machines take more tasks: the database
hands each task to one of them. While a task runs, its beat is rewritten every 5 seconds and
its lease renewed with it. A runner that stops without a word leaves a lease that runs out,
and the next runner takes the task again, up to HQ_RECORD_MAX_ATTEMPTS takes.

The file itself is read in a child process (reading/isolate.py). Text from the file is data:
nothing in it decides what the runner does next.
"""

import asyncio
import contextlib
import hashlib
import os
import signal
import sys
import tempfile
import time
from collections.abc import AsyncIterator, Callable, Sequence
from pathlib import Path

from .cards import followers
from .db import (
    READABLE,
    Data,
    LeaseLost,
    RecordToRead,
    StepState,
    Task,
    connect,
    is_uuid,
    lost_words,
)
from .r2 import R2Storage
from .reading.confine import (
    RUNNER_CAPABILITIES,
    ancestors_holding,
    forget_environment,
    hide_from_same_user,
    keep_only_capabilities,
)
from .reading.isolate import CHILD, Failure, clear_stale_folders, own_users, read_in_child
from .reading.wire import Reading
from .settings import (
    SECRET_NAMES,
    RunnerSettings,
    SettingsError,
    load_env_file,
    read_settings,
)
from .storage import LocalStorage, Storage, StorageError, text_key

Log = Callable[[str], None]

_TARGET_MAX = 200
_STEP_STATE: dict[str, StepState] = {
    "parsed": "ok",
    "needs_ocr": "skipped",
    "skipped": "skipped",
}


def _say(line: str) -> None:
    print(line, flush=True)


def _target(record: RecordToRead) -> str:
    """The file's own name for steps and beats, never its content."""
    name = record.meta.get("file_name")
    shown = name if isinstance(name, str) and name.strip() else record.title
    return shown[:_TARGET_MAX]


def _pages(numbers: Sequence[int]) -> str:
    shown = ", ".join(str(n) for n in numbers[:10])
    return shown + (f" and {len(numbers) - 10} more" if len(numbers) > 10 else "")


def handover_for(reading: Reading) -> str:
    """A short note on how the task ended, for the next worker and for the screen."""
    if reading.state == "parsed":
        pages = "1 page" if reading.pages_count == 1 else f"{reading.pages_count} pages"
        count = len(reading.passages)
        note = f"Read {pages} into {count} passage{'s' if count != 1 else ''}."
        if reading.slow_pages:
            note += f" Pages still to recognise (OCR): {_pages(reading.slow_pages)}."
        if reading.cut:
            note += " Some of it was left out: see the record."
        return note
    if reading.state == "needs_ocr":
        return f"No text to read yet: {reading.reason}. It waits for text recognition."
    return f"Not read: {reading.reason}."


PASSAGES_ONLY = "passages_only"
"""The record.meta key that pnpm file:keep --passages-only sets. Value "yes": the record is read
into passages and no worker is started after it (no Reader)."""


class Runner:
    def __init__(
        self,
        data: Data,
        storage: Storage,
        settings: RunnerSettings,
        *,
        child_command: Sequence[str] = CHILD,
        log: Log = _say,
    ) -> None:
        self.data = data
        self.storage = storage
        self.settings = settings
        self.child_command = tuple(child_command)
        self.log = log
        found = followers(settings.workers_dir)
        self.follow_ups = found.workers
        for problem in found.problems:
            log(f"record runner: a worker card was left out: {problem}")

    # ---------- the loop ----------

    async def run_forever(self, stop: asyncio.Event) -> None:
        """Takes tasks until `stop` is set. A task under way when it is set is given back."""
        while not stop.is_set():
            work = asyncio.create_task(self.run_once())
            stopping = asyncio.create_task(stop.wait())
            await asyncio.wait({work, stopping}, return_when=asyncio.FIRST_COMPLETED)
            if not work.done():
                work.cancel()
            stopping.cancel()
            took = False
            try:
                took = await work
            except asyncio.CancelledError:
                if not stop.is_set():
                    raise
            except Exception as error:  # the loop must outlive one bad turn
                self.log(f"a turn failed: {type(error).__name__}: {error}")
            if not took and not stop.is_set():
                with contextlib.suppress(TimeoutError):
                    await asyncio.wait_for(stop.wait(), self.settings.poll_seconds)

    async def run_once(self) -> bool:
        """Takes one due task and does it. False when no task was due."""
        task = await self.data.take_task(self.settings.lease_seconds)
        if task is None:
            return False
        self.log(f"took {task.worker} task {task.id} (take {task.attempts})")
        try:
            await self._do(task)
        except LeaseLost as lost:
            self.log(f"task {task.id}: {lost}. Nothing was written.")
        except asyncio.CancelledError:
            # The take counts: a file whose every read is cut short still reaches the limit.
            with contextlib.suppress(Exception):
                await self.data.give_back(task, 0, "The runner stopped. Given back.")
            raise
        except Exception as error:
            await self._after_error(task, error)
        finally:
            # Every way out removes the beat, unless another runner holds the task now.
            with contextlib.suppress(Exception):
                await self.data.end_beat(task)
        return True

    async def _do(self, task: Task) -> None:
        if task.attempts > self.settings.max_attempts:
            await self._fail(
                task,
                task.input.get("record_id"),
                f"tried {self.settings.max_attempts} times, and each time the runner stopped "
                "before it finished",
            )
            return
        if task.worker == "fetcher":
            await self.data.add_step(
                task,
                kind="note",
                verb="failed",
                target=None,
                state="failed",
                error="fetching is not built yet",
            )
            await self.data.end_task(task, "failed", "Fetching is not built yet.")
            return
        await self._parse(task)

    async def _fail(self, task: Task, record_id: object, reason: str) -> None:
        """Ends the task as failed, and its record too when it waits to be read."""
        named = record_id if is_uuid(record_id) else None
        await self.data.add_step(
            task, kind="note", verb="failed", target=None, state="failed", error=reason
        )
        if task.brain_id is None or not is_uuid(task.brain_id):
            await self.data.end_task(task, "failed", f"Could not read the file: {reason}.")
        else:
            await self.data.write_failure(
                task, named, reason, f"Could not read the file: {reason}."
            )

    async def _after_error(self, task: Task, error: Exception) -> None:
        """Our own error, not the file's: give the task back to try later, or give up."""
        what = f"{type(error).__name__}: {error}"
        self.log(f"task {task.id}: {what}")
        try:
            if task.attempts >= self.settings.max_attempts:
                await self._fail(task, task.input.get("record_id"), "the runner ran into an error")
            else:
                wait = self.settings.retry_seconds * task.attempts
                await self.data.add_step(
                    task,
                    kind="note",
                    verb="failed",
                    target=None,
                    state="failed",
                    error="the runner ran into an error; it will try again",
                )
                await self.data.give_back(
                    task, wait, "The runner ran into an error. It will try again."
                )
        except Exception as second:
            self.log(f"task {task.id}: could not hand it back either ({type(second).__name__})")

    # ---------- the parser ----------

    async def _parse(self, task: Task) -> None:
        record_id = task.input.get("record_id")
        if task.brain_id is None:
            await self._fail(task, None, "this task names no Brain")
            return
        if not is_uuid(record_id):
            await self._fail(task, None, "this task names no record")
            return
        record = await self.data.record_to_read(task, record_id)
        if record is None:
            await self._fail(task, None, "the record is not in this task's Brain")
            return
        target = _target(record)
        if record.state not in READABLE:
            await self.data.add_step(
                task,
                kind="note",
                verb="skipped",
                target=target,
                state="skipped",
                error=f"the record is {record.state}, not waiting to be read",
            )
            await self.data.end_task(
                task, "done", f"Already read (the record is {record.state}). Nothing changed."
            )
            return
        if not record.storage_key:
            await self._fail(task, record.id, "the record names no stored copy")
            return
        if not record.sha256:
            # Without it the stored copy cannot be checked: the key could name any file.
            await self._fail(task, record.id, "the record has no SHA-256 to check its copy by")
            return

        why = await self.data.beat(task, target, self.settings.lease_seconds)
        if why is not None:
            raise LeaseLost(why)
        lost: list[str] = []
        losing = asyncio.Event()
        beating = asyncio.create_task(self._beat(task, target, lost, losing))
        reading = asyncio.create_task(self._read(record))
        waiting = asyncio.create_task(losing.wait())
        try:
            started = time.monotonic()
            await asyncio.wait({reading, waiting}, return_when=asyncio.FIRST_COMPLETED)
            if lost:
                await _cancel(reading)  # the child is killed
                taken = lost[0] == lost_words("taken", None)
                await self.data.add_step(
                    task,
                    kind="note",
                    verb="stopped",
                    target=target,
                    state="failed" if taken else "skipped",
                    error=lost[0],
                )
                raise LeaseLost(lost[0])
            outcome = reading.result()
            ms = int((time.monotonic() - started) * 1000)
            await _cancel(beating)
            await self._write(task, record, outcome, target, ms)
        finally:
            # Also when this coroutine is cancelled: the child is killed, nothing is left running.
            for job in (reading, waiting, beating):
                await _cancel(job)

    async def _beat(self, task: Task, target: str, lost: list[str], losing: asyncio.Event) -> None:
        """Every 5 seconds: the beat and the lease. When the task is no longer ours, puts the
        reason in `lost` and sets `losing`."""
        while True:
            await asyncio.sleep(self.settings.beat_seconds)
            try:
                why = await self.data.beat(task, target, self.settings.lease_seconds)
                if why is not None:
                    lost.append(why)
                    losing.set()
                    return
            except Exception as error:  # one missed beat is not the end: the lease is longer
                self.log(f"task {task.id}: a beat failed ({type(error).__name__})")

    async def _read(self, record: RecordToRead) -> Reading | Failure:
        assert record.storage_key is not None
        try:
            async with _copy_of(self.storage, record.storage_key) as path:
                name = record.meta.get("file_name")
                return await read_in_child(
                    path,
                    mime=record.mime,
                    name=name if isinstance(name, str) else record.title,
                    # The file's own date as the Keep step gave it. Never the stored copy's date
                    # on disk: that is only the day the copy was made.
                    file_date=record.file_day,
                    limits=self.settings.read,
                    command=self.child_command,
                )
        except StorageError as error:
            return Failure(str(error))

    async def _write(
        self,
        task: Task,
        record: RecordToRead,
        outcome: Reading | Failure,
        target: str,
        ms: int,
    ) -> None:
        if isinstance(outcome, Reading) and outcome.state != "skipped":
            if outcome.sha256 is None:
                outcome = Failure("the reader gave no SHA-256 for the stored copy")
            elif outcome.sha256 != record.sha256:
                outcome = Failure(
                    "the stored copy is not the file that was kept (its SHA-256 differs)"
                )
        if isinstance(outcome, Failure):
            if outcome.detail:
                self.log(f"task {task.id}: the child said: {outcome.detail}")
            await self.data.write_failure(
                task, record.id, outcome.reason, f"Could not read the file: {outcome.reason}."
            )
            await self.data.add_step(
                task,
                kind="tool",
                verb="read",
                target=target,
                state="failed",
                ms=ms,
                error=outcome.reason,
            )
            self.log(f"task {task.id}: failed: {outcome.reason}")
            return

        # The text's own SHA-256 is in its key: two runs of one record never overwrite each
        # other's text, and the record points at the text its passages were cut from.
        key = (
            text_key(record.brain_id, record.id, hashlib.sha256(outcome.text.encode()).hexdigest())
            if outcome.state == "parsed"
            else None
        )
        if key is not None:
            await keep_text(self.storage, key, outcome.text)
        # A file kept with "passages only" (record.meta) is read into passages and starts no Reader.
        passages_only = record.meta.get(PASSAGES_ONLY) == "yes"
        written, started = await self.data.write_reading(
            task,
            record.id,
            outcome,
            text_key=key,
            handover=handover_for(outcome),
            follow_ups=() if passages_only else self.follow_ups,
        )
        if written == "written":
            await self.data.add_step(
                task,
                kind="tool",
                verb="read",
                target=target,
                state=_STEP_STATE[outcome.state],
                ms=ms,
                error=outcome.reason,
            )
            self.log(f"task {task.id}: {outcome.state}. {handover_for(outcome)}")
            for worker in started:
                await self.data.add_step(
                    task, kind="action", verb="queued", target=worker, state="ok"
                )
                self.log(f"task {task.id}: started a waiting task for {worker}")
        else:
            await self.data.add_step(
                task,
                kind="note",
                verb="skipped",
                target=target,
                state="skipped",
                ms=ms,
                error="the record was read already, nothing written again"
                if written == "already_read"
                else "the record is gone from this Brain",
            )


@contextlib.asynccontextmanager
async def _copy_of(storage: Storage, key: str) -> AsyncIterator[Path]:
    """storage.local_copy in a thread: a download from R2 waits on the network, and the beat
    must go on meanwhile. When the read is cancelled while the copy is still coming, the copy
    is removed once its thread has finished: no raw copy is left on the disk."""
    manager = storage.local_copy(key)
    entering = asyncio.ensure_future(asyncio.to_thread(manager.__enter__))
    try:
        path = await asyncio.shield(entering)
    except asyncio.CancelledError:

        def clear(done: "asyncio.Future[Path]") -> None:
            if not done.cancelled() and done.exception() is None:
                manager.__exit__(None, None, None)

        entering.add_done_callback(clear)
        raise
    try:
        yield path
    finally:
        await asyncio.shield(asyncio.to_thread(manager.__exit__, None, None, None))


async def keep_text(storage: Storage, key: str, text: str) -> None:
    """storage.put_text in a thread: a write to R2 waits on the network, and the beat must go
    on meanwhile."""
    await asyncio.to_thread(storage.put_text, key, text)


def storage_for(settings: RunnerSettings) -> tuple[Storage, str]:
    """The store the settings name, and how the log names it. Never the key."""
    if settings.r2 is not None:
        where = f"R2 bucket {settings.r2.bucket}"
        return R2Storage(settings.r2), where
    return LocalStorage(settings.storage_dir), str(settings.storage_dir)


async def _cancel(job: "asyncio.Task[object]") -> None:
    """Cancels a job and waits until it has ended."""
    if not job.done():
        job.cancel()
    with contextlib.suppress(asyncio.CancelledError, Exception):
        await job


class NotClosedOff(RuntimeError):
    """The reading child cannot be closed off on this machine. The runner does not start."""


async def prepare(
    settings: RunnerSettings, log: Log = _say, *, child_command: Sequence[str] = CHILD
) -> None:
    """Before the first task: hides the runner from its own user's other processes, gives up
    every right a root runner does not use, removes reading folders a killed runner left, and
    reads one small file in a child, to be sure the child can be closed off here. On Linux it
    raises NotClosedOff when it cannot.

    In production every reading folder found at start is removed, whatever its age: the
    container holds one runner (docs/deploy.md), so none of them belongs to a read under way.
    Elsewhere only folders older than any read are removed: another runner on the same
    machine may be reading."""
    if not sys.platform.startswith("linux"):
        log(
            "This is not Linux: the child that reads a file runs without a memory cap or a "
            "filter, can start other programs, and is not killed if this runner dies."
        )
    else:
        hide_from_same_user()
        if own_users() and not keep_only_capabilities(tuple(RUNNER_CAPABILITIES.values())):
            raise NotClosedOff(
                "The record runner does not start: it runs as root and could not give up "
                "the rights it does not use (it keeps only " + ", ".join(RUNNER_CAPABILITIES) + ")."
            )
    stale_after = 0.0 if settings.production else settings.read.timeout_seconds * 2 + 60
    left = clear_stale_folders(older_than_seconds=stale_after)
    if left:
        log(f"record runner: removed {left} reading folder(s) a killed runner left behind")
    with tempfile.TemporaryDirectory(prefix="hq-check-") as folder:
        sample = Path(folder) / "örnek.txt"
        sample.write_text("Örnek: the runner checks that it can read a file.\n", encoding="utf-8")
        found = await read_in_child(
            sample,
            mime="text/plain",
            name=sample.name,
            file_date=None,
            limits=settings.read,
            command=child_command,
        )
    if isinstance(found, Reading) and found.state != "parsed":
        # The child ran but could not read its file: as another user it may not reach the
        # reading folder (a TMPDIR that others cannot enter), or not read its copy.
        found = Failure(f"the child could not read the check file: {found.reason}")
    if isinstance(found, Failure) and sys.platform.startswith("linux"):
        raise NotClosedOff(
            f"The record runner does not start: its check read failed ({found.reason}). "
            f"{found.detail}".strip()
        )
    if isinstance(found, Failure):
        log(f"record runner: the check read failed ({found.reason})")


class HeldAbove(RuntimeError):
    """In production, a process that started the runner holds its secrets."""


def check_ancestors(settings: RunnerSettings, log: Log = _say) -> None:
    """A shell, `uv run` or `pnpm` that started the runner keeps its own copy of the settings,
    which a reading child of the same user could read from /proc. In production the runner
    must be the container's first process, started with exec: it refuses to start otherwise.
    Elsewhere it says so."""
    holders = ancestors_holding(SECRET_NAMES)
    if not holders:
        return
    words = (
        f"process {', '.join(str(p) for p in holders)} above the runner holds its secrets "
        "(RECORD_DATABASE_URL or R2_*) in its environment, where a reading child of the same "
        "user could read them"
    )
    if settings.production:
        raise HeldAbove(
            f"The record runner does not start: {words}. Start it with exec as the container's "
            "first process, with no shell, uv or pnpm around it (docs/deploy.md, step 9)."
        )
    log(f"record runner: note: {words}. On a laptop that is expected (reading/child.py).")


async def serve(settings: RunnerSettings, log: Log = _say) -> None:
    check_ancestors(settings, log)
    pool = await connect(settings.database_url)
    try:
        data = Data(pool)
        login = await data.check_login()
        await prepare(settings, log)
        storage, where = storage_for(settings)
        log(
            f"record runner: signed in as {login}, files in {where}, "
            f"kill timer {settings.read.timeout_seconds:g} s, "
            f"memory cap {settings.read.memory_bytes // 1024**2} MB"
        )
        stop = asyncio.Event()
        loop = asyncio.get_running_loop()
        for name in ("SIGINT", "SIGTERM"):
            with contextlib.suppress(NotImplementedError, AttributeError):
                loop.add_signal_handler(getattr(signal, name), stop.set)
        runner = Runner(data, storage, settings, log=log)
        await runner.run_forever(stop)
        log("record runner: stopped")
    finally:
        await pool.close()


def main() -> int:
    # Before anything else: no other process of this user may read this one's environment or
    # memory under /proc (the reading child included).
    if sys.platform.startswith("linux"):
        hide_from_same_user()
    env = dict(os.environ)
    load_env_file(env)
    try:
        settings = read_settings(env)
    except SettingsError as error:
        print(error, file=sys.stderr)
        return 2
    # The settings are read: the secrets leave the environment, and the kernel's copy of it.
    forget_environment(SECRET_NAMES)
    del env
    try:
        asyncio.run(serve(settings))
    except Exception as error:
        print(f"{type(error).__name__}: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
