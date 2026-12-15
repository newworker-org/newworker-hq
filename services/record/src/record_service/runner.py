"""The runner: takes the tasks of the record service's two workers and does them.

    pnpm record:run
    uv run --project services/record python -m record_service.runner

`parser` reads one kept file into text and passages (step 2 of docs/contracts/intake.md).
Its task's input is {"record_id": "<uuid>"}, and the task's own brain_id names the Brain.
`fetcher` gets one web address into its placeholder record (fetching/), keeps the raw bytes as
a dropped file is kept, and then goes on through the same parser step. Every way it can end is
on the record: parsed, skipped or failed, with `meta.reason`.

A paused worker (its switch off in `worker_switch`) takes no task, nor does a team paused in
the task's Brain (`brain.team_pauses`, 0053). When a file is read into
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
import dataclasses
import hashlib
import os
import re
import signal
import sys
import tempfile
import time
from collections.abc import AsyncIterator, Awaitable, Callable, Iterator, Sequence
from contextlib import AbstractAsyncContextManager, AbstractContextManager
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal, TypeVar

from .cards import followers
from .db import (
    READABLE,
    Data,
    Joined,
    LeaseLost,
    PartJoiner,
    PartWritten,
    RecordPart,
    RecordToRead,
    StepState,
    Task,
    connect,
    is_uuid,
    lost_words,
)
from .fetching.client import Fetched, Fetcher
from .fetching.guard import Refused
from .joining import join_texts
from .r2 import Copy, R2Storage
from .ranges import PAGE_RANGE_PAGES
from .reader import detect, personal
from .reader.result import Limits
from .reader.tidy import one_line
from .reading.confine import (
    RUNNER_CAPABILITIES,
    ancestors_holding,
    forget_environment,
    hide_from_same_user,
    keep_only_capabilities,
)
from .reading.isolate import (
    CHILD,
    Failure,
    clear_stale_folders,
    count_in_child,
    own_users,
    read_in_child,
)
from .reading.wire import Counted, Reading
from .reasons import code_of
from .settings import (
    SECRET_NAMES,
    RunnerSettings,
    SettingsError,
    load_env_file,
    read_settings,
)
from .storage import LocalStorage, Storage, StorageError, raw_key, text_key, view_key

Log = Callable[[str], None]
T = TypeVar("T")

_TARGET_MAX = 200
# The house beat (0036): once a minute. The health check calls a part silent after 15 minutes
# without one.
HOUSE_BEAT_SECONDS = 60.0
# Thread J (10 Dec 2026): production had no current worker card until the deploy of 10 Dec,
# 15:25 Istanbul, so the files read before then never got their next task and stayed at "Okundu".
# Every FOLLOW_UP_SWEEP_SECONDS the runner starts what those reads lack, by the same rule as at
# the end of a read. Only reads made before FOLLOW_UP_SWEEP_BEFORE count, and only those of the
# last FOLLOW_UP_SWEEP_HOURS hours, so the sweep ends by itself on 17 Dec: a card that becomes
# current later never starts work for files read before it (the normal read would not either).
# Since that deploy the deploy writes the cards itself (step "The worker cards"), and
# pnpm loop:status warns when a task waits with no card. Money is the access service's: its loop
# funds the tasks under the month's cap.
FOLLOW_UP_SWEEP_BEFORE = datetime(2026, 12, 10, 12, 30, tzinfo=UTC)
FOLLOW_UP_SWEEP_SECONDS = 600.0
FOLLOW_UP_SWEEP_HOURS = 168
# Production had a handful of reads before the cutoff; this limit leaves room to spare, so the
# newest-first list never cuts an older read off.
FOLLOW_UP_SWEEP_LIMIT = 5000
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


def handover_for(reading: Reading, found: int = 0) -> str:
    """A short note on how the task ended, for the next worker and for the screen."""
    if reading.state == "parsed":
        pages = "1 page" if reading.pages_count == 1 else f"{reading.pages_count} pages"
        count = len(reading.passages)
        note = f"Read {pages} into {count} passage{'s' if count != 1 else ''}."
        if reading.slow_pages:
            note += f" Pages still to recognise (OCR): {_pages(reading.slow_pages)}."
        if reading.cut:
            note += " Some of it was left out: see the record."
        if found:
            note += f" {found} with personal data."
        return note
    if reading.state == "needs_ocr":
        return f"No text to read yet: {reading.reason}. It waits for text recognition."
    return f"Not read: {reading.reason}."


def handover_for_part(reading: Reading, part: RecordPart, found: int = 0) -> str:
    """The same note for one range of pages of a long file."""
    where = f"pages {part.page_from} to {part.page_to}"
    if reading.state == "parsed":
        count = len(reading.passages)
        note = f"Read {where} into {count} passage{'s' if count != 1 else ''}."
        if reading.slow_pages:
            note += f" Pages still to recognise (OCR): {_pages(reading.slow_pages)}."
        if found:
            note += f" {found} with personal data."
        return note
    if reading.state == "needs_ocr":
        return f"No text to read yet in {where}: {reading.reason}. It waits for text recognition."
    return f"Not read, {where}: {reading.reason}."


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
        fetcher: Fetcher | None = None,
    ) -> None:
        self.data = data
        # One fetcher for the life of the runner: it keeps robots.txt files and the pace of each
        # host. The pace holds per process; v1 runs one record container.
        self.fetcher = fetcher or Fetcher(settings.fetch)
        self.fetch_limit = settings.fetch.overall_timeout
        """The last limit on one whole fetch, in seconds (tests set it short)."""
        self.storage = storage
        self.raw = RawCache(storage)
        self.join_max_chars = Limits().max_chars
        """The most characters a joined text may hold: the cap of a whole read."""
        """The raw copy of the file whose page ranges this runner is reading: one at most."""
        self.settings = settings
        self.child_command = tuple(child_command)
        self.log = log
        found = followers(settings.workers_dir)
        self.follow_ups = found.workers
        self.swept: set[str] = set()
        """Parents whose follow-ups this process has made sure of (sweep_follow_ups)."""
        for problem in found.problems:
            log(f"record runner: a worker card was left out: {problem}")

    # ---------- the loop ----------

    async def run_forever(self, stop: asyncio.Event) -> None:
        """Takes tasks until `stop` is set. A task under way when it is set is given back."""
        beating = asyncio.create_task(self._house_beats(stop))
        try:
            await self._loop(stop)
        finally:
            beating.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await beating
            await self.raw.drop()  # the runner stops: no raw copy stays on the disk

    async def _house_beats(self, stop: asyncio.Event) -> None:
        """The house beat (0036), every HOUSE_BEAT_SECONDS while the runner runs, also while it
        reads a long file. A beat that cannot be written is logged: the health check then says the
        reader is silent."""
        last_sweep: float | None = None
        loop = asyncio.get_running_loop()
        while not stop.is_set():
            await self._house_beat(took=False)
            if last_sweep is None or loop.time() - last_sweep >= FOLLOW_UP_SWEEP_SECONDS:
                last_sweep = loop.time()
                await self.sweep_follow_ups()
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(stop.wait(), HOUSE_BEAT_SECONDS)

    async def sweep_follow_ups(
        self, *, before: datetime = FOLLOW_UP_SWEEP_BEFORE, brain_id: str | None = None
    ) -> int:
        """Starts the follow-ups that files read before `before` lack (thread J). Returns how
        many were started. A parent is remembered once it is settled (start_missing_follow_ups):
        a worker with no current card yet is asked again on the next sweep. One parent that
        fails is logged and skipped; the others go on. Never raises; logs no file name."""
        if not self.follow_ups:
            return 0
        started = 0
        try:
            parents = await self.data.read_parents(
                before=before,
                hours=FOLLOW_UP_SWEEP_HOURS,
                limit=FOLLOW_UP_SWEEP_LIMIT,
                brain_id=brain_id,
            )
        except Exception as error:  # the sweep must never stop the reading
            self.log(
                f"the follow-up sweep failed, the next one tries again: {type(error).__name__}"
            )
            return 0
        for parent, record_id in parents:
            if parent.id in self.swept:
                continue
            try:
                made, settled = await self.data.start_missing_follow_ups(
                    parent, record_id, self.follow_ups
                )
                started += len(made)
                if settled:
                    self.swept.add(parent.id)
                for worker in made:
                    self.log(f"task {parent.id}: started a missing waiting task for {worker}")
                    await self.data.add_step(
                        parent, kind="action", verb="queued", target=worker, state="ok"
                    )
            except Exception as error:
                self.log(f"task {parent.id}: the follow-up sweep failed: {type(error).__name__}")
        return started

    async def _house_beat(self, took: bool) -> None:
        try:
            await self.data.house_beat(took)
        except Exception as error:  # a lost beat must not stop the reading
            self.log(f"the reader's house beat was not written: {type(error).__name__}: {error}")

    async def _loop(self, stop: asyncio.Event) -> None:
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
        task = await self.data.take_task(self.settings.lease_seconds, self.settings.workers)
        if task is None:
            return False
        self.log(f"took {task.worker} task {task.id} (take {task.attempts})")
        await self._house_beat(took=True)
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
            await self._fetch(task)
            return
        await self._parse(task)

    async def _fail(self, task: Task, record_id: object, reason: str) -> None:
        """Ends the task as failed, and its record too when it waits to be read. A page-range
        task fails its part instead, and the last part at rest still joins the record."""
        named = record_id if is_uuid(record_id) else None
        await self.data.add_step(
            task, kind="note", verb="failed", target=None, state="failed", error=reason
        )
        if _part_of(task) is not None and named is not None and is_uuid(task.brain_id):
            await self._fail_part(task, named, reason)
        elif task.brain_id is None or not is_uuid(task.brain_id):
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

    # ---------- the fetcher ----------

    async def _under_beat(self, task: Task, target: str, work: Awaitable[T]) -> T:
        """Runs `work` while the beat and the lease go on every 5 seconds. Raises LeaseLost, and
        cancels the work, when the task stops being ours."""
        why = await self.data.beat(task, target, self.settings.lease_seconds)
        if why is not None:
            raise LeaseLost(why)
        lost: list[str] = []
        losing = asyncio.Event()
        beating = asyncio.create_task(self._beat(task, target, lost, losing))
        job = asyncio.ensure_future(work)
        waiting = asyncio.create_task(losing.wait())
        try:
            await asyncio.wait({job, waiting}, return_when=asyncio.FIRST_COMPLETED)
            if lost:
                got = (
                    job.result()
                    if job.done() and not job.cancelled() and not job.exception()
                    else None
                )
                await _cancel(job)
                if isinstance(got, Fetched):  # it finished as the lease went: the file is ours
                    got.path.unlink(missing_ok=True)
                await self.data.add_step(
                    task,
                    kind="note",
                    verb="stopped",
                    target=target,
                    state="failed" if lost[0] == lost_words("taken", None) else "skipped",
                    error=lost[0],
                )
                raise LeaseLost(lost[0])
            return job.result()
        finally:
            for pending in (job, waiting, beating):
                await _cancel(pending)

    async def _fetch(self, task: Task) -> None:
        """A placeholder record (kind web, origin crawl, a url, state received) becomes a kept
        page: the bytes are fetched, the raw copy stored, and the parser step goes on from there
        (`_parse`), for HTML with the page's main text only."""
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
        if record.state not in READABLE:
            target = record.url or record.title
            await self.data.add_step(
                task,
                kind="note",
                verb="skipped",
                target=target[:_TARGET_MAX],
                state="skipped",
                error=f"the record is {record.state}, not waiting to be fetched",
            )
            await self.data.end_task(
                task, "done", f"Already fetched (the record is {record.state}). Nothing changed."
            )
            return
        if not record.url:
            await self._fail(task, record.id, "the record names no address")
            return
        if record.storage_key and record.sha256:
            # An earlier take kept the page and was stopped before it was read: go on from there.
            await self._parse(task)
            return
        url = record.url
        target = url[:_TARGET_MAX]
        started = time.monotonic()
        try:
            fetched = await self._under_beat(task, target, self._fetch_within(url))
        except Refused as refused:
            ms = int((time.monotonic() - started) * 1000)
            await self._stop(task, record.id, target, refused, ms)
            return
        try:
            kept = await self._keep(
                task, record, fetched, target, int((time.monotonic() - started) * 1000)
            )
        finally:
            fetched.path.unlink(missing_ok=True)
        if kept:
            # Fetched and kept: now the same step a dropped file goes through.
            await self._parse(task)

    async def _fetch_within(self, url: str) -> Fetched:
        """The fetch, with a last limit on all of it. The socket is cut at each request's total
        time already; this is the backstop if anything else (a lookup, a pause) holds it."""
        try:
            return await asyncio.wait_for(self.fetcher.fetch(url), self.fetch_limit)
        except TimeoutError:
            raise Refused("timeout", "failed", "the fetch took too long") from None

    async def _stop(
        self, task: Task, record_id: str, target: str, refused: Refused, ms: int
    ) -> None:
        meta: dict[str, object] = {"reason": refused.reason}
        if refused.detail:
            meta["detail"] = refused.detail
        if refused.status is not None:
            meta["http_status"] = refused.status
        state: Literal["skipped", "failed"] = "skipped" if refused.state == "skipped" else "failed"
        words = f"Not fetched: {refused.words}."
        await self.data.write_fetch_end(task, record_id, state=state, meta=meta, handover=words)
        await self.data.add_step(
            task,
            kind="tool",
            verb="fetched",
            target=target,
            state="skipped" if state == "skipped" else "failed",
            ms=ms,
            error=refused.reason,
        )
        self.log(f"task {task.id}: {state}: {refused.reason}")

    async def _keep(
        self, task: Task, record: RecordToRead, fetched: Fetched, target: str, ms: int
    ) -> bool:
        """Stores the raw bytes under the same key a dropped file has, and names them on the
        record. The same content under another address ends as skipped, reason duplicate (the task
        is over then: False). True: the page is kept and waits to be read."""
        assert task.brain_id is not None
        meta: dict[str, object] = {"http_status": fetched.status}
        if fetched.url != record.url:
            meta["final_url"] = fetched.url[:2000]
        if fetched.mime:
            meta["content_type"] = fetched.mime
        other = await self.data.find_duplicate(task, record.id, fetched.sha256)
        if other is None:
            key = raw_key(task.brain_id, fetched.sha256)
            # A big file takes a while to send: the beat goes on meanwhile.
            await self._under_beat(
                task, target, asyncio.to_thread(self.storage.put_file, key, fetched.path)
            )
            other = await self.data.write_fetched(
                task,
                record.id,
                storage_key=key,
                sha256=fetched.sha256,
                size=fetched.size,
                mime=fetched.mime or "application/octet-stream",
                title=(record.url or record.title)[:500],
                meta=meta,
            )
        if other is None:
            await self.data.add_step(
                task, kind="tool", verb="fetched", target=target, state="ok", ms=ms
            )
            return True
        meta = {"reason": "duplicate", "duplicate_of": other, "http_status": fetched.status}
        await self.data.write_fetch_end(
            task,
            record.id,
            state="skipped",
            meta=meta,
            handover="Not kept: the same content is already in this Brain.",
            mime=fetched.mime or None,
            size=fetched.size,
        )
        await self.data.add_step(
            task,
            kind="tool",
            verb="fetched",
            target=target,
            state="skipped",
            ms=ms,
            error="duplicate",
        )
        self.log(f"task {task.id}: skipped: duplicate of {other}")
        return False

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
        if "part" in task.input:
            await self._parse_part(task, record, target)
            return
        # A record with no SHA-256 and a stored copy is a file sent in parts (F1): its hash is
        # computed while the child reads it and checked after (`_write`), against the claim
        # (`_claim_of`: the record's `meta.sha256_claim`, else the stored object's header)
        # and against the Brain's other records. With no hash to
        # check the copy by, its key must at least lie under its own Brain.
        if not record.sha256 and not record.storage_key.startswith(f"brains/{record.brain_id}/"):
            await self._fail(task, record.id, "the stored copy is not under this Brain")
            return

        why = await self.data.beat(task, target, self.settings.lease_seconds)
        if why is not None:
            raise LeaseLost(why)
        lost: list[str] = []
        losing = asyncio.Event()
        beating = asyncio.create_task(self._beat(task, target, lost, losing))
        reading = asyncio.create_task(self._first_read(task, record, target))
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
            outcome, claim = reading.result()
            ms = int((time.monotonic() - started) * 1000)
            await _cancel(beating)
            if isinstance(outcome, Counted):
                await self._split(task, record, outcome, claim, target, ms)
            else:
                await self._write(task, record, outcome, target, ms, claim)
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

    def _hints(self, record: RecordToRead) -> tuple[bool, str | None]:
        """What the child is told of the file besides its path: whether it is a fetched web
        page, and its name (a page's address is its name, so a page with no title of its own
        takes the address)."""
        web = record.origin == "crawl" and record.url is not None
        name = record.meta.get("file_name")
        return web, record.url if web else (name if isinstance(name, str) else record.title)

    async def _first_read(
        self, task: Task, record: RecordToRead, target: str
    ) -> tuple[Reading | Failure | Counted, str | None]:
        """The child's first look at the stored copy, and the SHA-256 the browser claimed for it
        (the record's `meta.sha256_claim`, else the stored object's own header; None when
        there is none, as on a laptop).

        A PDF (and any file with no hash yet) is counted first: its hash, its kind and the
        pages it states, and no text. A PDF of more than PAGE_RANGE_PAGES pages is not read
        here: the answer is the count, and the raw copy stays for the page ranges
        (`_split`). Anything else is read whole, in one go."""
        assert record.storage_key is not None
        keep = False
        try:
            copy = await self.raw.get(record.storage_key, record.bytes)
            web, name = self._hints(record)
            if record.sha256 is None or _may_be_pdf(record):
                counted = await count_in_child(
                    copy.path,
                    mime=record.mime,
                    name=name,
                    limits=self.settings.read,
                    command=self.child_command,
                )
                if isinstance(counted, Failure):
                    return counted, _claim_of(record, copy)
                # Only a parser task splits: policy task_ingest_part takes a parser task as the
                # parts' parent. A fetched file (the fetcher's own task goes on into here) is
                # read whole, as before the ranges; fetch.yaml caps its size.
                if (
                    task.worker == "parser"
                    and counted.mime == detect.PDF
                    and counted.pages_count > PAGE_RANGE_PAGES
                ):
                    keep = True
                    return counted, _claim_of(record, copy)
            read = await read_in_child(
                copy.path,
                mime=record.mime,
                name=name,
                web=web,
                # The file's own date as the Keep step gave it. Never the stored copy's date
                # on disk: that is only the day the copy was made.
                file_date=record.file_day,
                limits=self.settings.read,
                command=self.child_command,
            )
            return read, _claim_of(record, copy)
        except StorageError as error:
            return Failure(str(error)), None
        finally:
            if not keep:
                await self.raw.drop()

    async def _read_range(self, record: RecordToRead, part: RecordPart) -> Reading | Failure:
        """One page range of the stored copy, read in the child. The raw copy is the one the
        runner kept for the last range of this file, or a new download."""
        assert record.storage_key is not None
        try:
            copy = await self.raw.get(record.storage_key, record.bytes)
            _, name = self._hints(record)
            return await read_in_child(
                copy.path,
                mime=record.mime,
                name=name,
                file_date=record.file_day,
                limits=self.settings.read,
                command=self.child_command,
                pages=(part.page_from, part.page_to),
            )
        except StorageError as error:
            await self.raw.drop()
            return Failure(str(error))

    # ---------- a long file, in page ranges ----------

    async def _split(
        self,
        task: Task,
        record: RecordToRead,
        counted: Counted,
        claim: str | None,
        target: str,
        ms: int,
    ) -> None:
        """The first task found a long PDF: after the same hash checks as a whole read, one
        part and one task for each range of pages, and this task ends."""
        sha = counted.sha256
        if record.sha256 is not None:
            if sha != record.sha256:
                await self.raw.drop()
                await self._write(
                    task,
                    record,
                    Failure("the stored copy is not the file that was kept (its SHA-256 differs)"),
                    target,
                    ms,
                )
                return
            computed = None
        else:
            computed = sha
            if claim is None:
                self.log(f"task {task.id}: no hash claim on the stored copy")
            elif claim != sha:
                await self.raw.drop()
                await self._write(
                    task,
                    record,
                    Failure(
                        "the stored copy is not the file the sender hashed (its SHA-256 "
                        "differs from the claim)",
                        code="hash_mismatch",
                    ),
                    target,
                    ms,
                )
                return
            other = sha and await self.data.find_duplicate(task, record.id, sha)
            if other:
                await self.raw.drop()
                await self._end_duplicate(task, record, other, target, ms)
                return
        ranges = [
            (first, min(first + PAGE_RANGE_PAGES - 1, counted.pages_count))
            for first in range(1, counted.pages_count + 1, PAGE_RANGE_PAGES)
        ]
        outcome = await self.data.write_split(
            task,
            record.id,
            pages=counted.pages_count,
            ranges=ranges,
            sha256=computed,
            handover=f"Split into {len(ranges)} page ranges.",
        )
        if outcome in ("split", "already_split"):
            await self.data.add_step(
                task,
                kind="tool",
                verb="split",
                target=target,
                state="ok",
                ms=ms,
            )
            self.log(f"task {task.id}: split into {len(ranges)} page ranges ({outcome})")
            return
        await self.raw.drop()  # no part will be read here
        await self.data.add_step(
            task,
            kind="note",
            verb="skipped",
            target=target,
            state="skipped",
            ms=ms,
            reason="" if outcome == "already_read" else None,
            error="duplicate"
            if outcome == "duplicate"
            else "the record was read already, nothing written again"
            if outcome == "already_read"
            else "the record is gone from this Brain",
        )

    def _joiner(self, brain_id: str, record_id: str) -> PartJoiner:
        async def join(parts: Sequence[RecordPart]) -> Joined:
            return await asyncio.to_thread(
                join_texts, self.storage, brain_id, record_id, parts, self.join_max_chars
            )

        return join

    async def _parse_part(self, task: Task, record: RecordToRead, target: str) -> None:
        """One range of pages of a long PDF: read it, keep its text, and write its passages and
        its part. The part that rests last joins the record (`Data.write_part`)."""
        n = _part_of(task)
        if n is None:
            await self.data.add_step(
                task,
                kind="note",
                verb="failed",
                target=target,
                state="failed",
                error="this task names no page range",
            )
            await self.data.end_task(task, "failed", "Could not read the file: no page range.")
            return
        parts = await self.data.parts_of(task, record.id)
        part = next((p for p in parts if p.n == n), None)
        if part is None:
            await self.data.add_step(
                task,
                kind="note",
                verb="failed",
                target=target,
                state="failed",
                error="the record has no such page range",
            )
            await self.data.end_task(
                task, "failed", "Could not read the file: the record has no such page range."
            )
            return
        if (
            part.state != "queued"
            and record.state == "received"
            and all(p.state in ("parsed", "needs_ocr", "failed") for p in parts)
        ):
            # Every part is at rest and the record waits: a join that could not finish, and the
            # record was read again. This task only looks at the join (it writes nothing else).
            passages_only = record.meta.get(PASSAGES_ONLY) == "yes"
            joined = await self.data.write_part(
                task,
                record.id,
                n,
                state="failed",
                reason=None,
                reading=None,
                text_key=None,
                chars=None,
                task_state="done",
                handover="Joined the page ranges.",
                joiner=self._joiner(record.brain_id, record.id),
                follow_ups=() if passages_only else self.follow_ups,
            )
            self.log(f"task {task.id}: joined again; the record is {joined.record_state}")
            await self.data.add_step(
                task, kind="action", verb="joined", target=target, state="ok", reason=""
            )
            return
        if part.state != "queued":
            await self.data.add_step(
                task,
                kind="note",
                verb="skipped",
                target=target,
                state="skipped",
                reason="",
                error=f"the page range is {part.state}, not waiting to be read",
            )
            await self.data.end_task(
                task, "done", f"Already read (the part is {part.state}). Nothing changed."
            )
            return
        if not record.sha256:
            await self._fail(task, record.id, "the file's SHA-256 is not set")
            return
        where = f"{target}, pages {part.page_from} to {part.page_to}"
        started = time.monotonic()
        outcome = await self._under_beat(task, where, self._read_range(record, part))
        ms = int((time.monotonic() - started) * 1000)
        if isinstance(outcome, Reading) and outcome.sha256 != record.sha256:
            outcome = Failure(
                "the stored copy is not the file that was kept (its SHA-256 differs)",
                code="hash_mismatch",
            )
        spans: list[list[personal.Span]] = []
        if isinstance(outcome, Failure):
            state: Literal["parsed", "needs_ocr", "failed"] = "failed"
            reason: str | None = outcome.code or code_of(outcome.reason, "failed")
            reading: Reading | None = None
            task_state: Literal["done", "failed"] = "failed"
            handover = f"Could not read the file: {outcome.reason}, {_pages_of(part)}."
            words: str | None = outcome.reason
            step_state: StepState = "failed"
            if outcome.detail:
                self.log(f"task {task.id}: the child said: {outcome.detail}")
        else:
            reading, task_state = outcome, "done"
            spans = (
                [personal.find(outcome.body(p)) for p in outcome.passages]
                if outcome.state == "parsed"
                else []
            )
            # The count is from the parts, each counting its own passages once; the join's note
            # ("Joined the page ranges.") adds none, so nothing is counted twice.
            handover = handover_for_part(outcome, part, sum(1 for f in spans if f))
            if outcome.state == "parsed":
                state, reason, words, step_state = "parsed", None, None, "ok"
            elif outcome.state == "needs_ocr":
                state, reason, words, step_state = (
                    "needs_ocr",
                    "needs_ocr",
                    outcome.reason,
                    "skipped",
                )
            else:
                # Skipped: a range with no text, or one the reader refused. It is a part that
                # failed, with the reason the reader gave.
                state, reason = "failed", code_of(outcome.reason, "skipped")
                words, step_state, reading = outcome.reason, "skipped", None

        async def keep() -> tuple[str | None, int | None]:
            if reading is None or state != "parsed":
                return None, None
            key = text_key(
                record.brain_id, record.id, hashlib.sha256(reading.text.encode()).hexdigest()
            )
            await keep_text(self.storage, key, reading.text)
            return key, len(reading.text)

        # The beat goes before the write, as in `_parse`: the write ends the task in its own
        # transaction (`_end_ours` checks the lease there), and a beat that waited on the task's
        # row meanwhile would call a finished write a lost lease.
        key, chars = await self._under_beat(task, where, keep())
        passages_only = record.meta.get(PASSAGES_ONLY) == "yes"
        written = await self.data.write_part(
            task,
            record.id,
            n,
            state=state,
            reason=reason,
            reading=reading if state != "failed" else None,
            text_key=key,
            chars=chars,
            task_state=task_state,
            handover=handover,
            joiner=self._joiner(record.brain_id, record.id),
            follow_ups=() if passages_only else self.follow_ups,
            pii=spans if state == "parsed" and reading is not None else (),
        )
        assert isinstance(written, PartWritten)
        if written.outcome != "written":
            await self.data.add_step(
                task,
                kind="note",
                verb="skipped",
                target=where,
                state="skipped",
                ms=ms,
                reason="",
                error="the page range was read already, nothing written again"
                if written.outcome == "already_read"
                else "the record is gone from this Brain",
            )
            if not written.joined:
                return
        else:
            await self.data.add_step(
                task, kind="tool", verb="read", target=where, state=step_state, ms=ms, error=words
            )
            self.log(f"task {task.id}: {state}. {handover}")
        if written.joined:
            self.log(
                f"task {task.id}: the last page range: the record is now {written.record_state}"
            )
            await self.data.add_step(
                task,
                kind="action",
                verb="joined",
                target=target,
                state="ok" if written.record_state == "parsed" else "skipped",
                error=None,
            )
            for worker in written.started:
                await self.data.add_step(
                    task, kind="action", verb="queued", target=worker, state="ok"
                )
                self.log(f"task {task.id}: started a waiting task for {worker}")

    async def _fail_part(self, task: Task, record_id: str, words: str) -> None:
        """A page-range task that cannot go on (its tries are spent, or the file is wrong):
        the task ends failed and its part ends failed, with `timeout` when it only ran out of
        tries, else the code the words say, in one transaction. Then, like any part at rest,
        it joins the record when it is the last. The record itself is never failed from here:
        it takes the state of its parts (docs/contracts/intake.md)."""
        n = _part_of(task)
        record = await self.data.record_to_read(task, record_id)
        if n is None or record is None:
            await self.data.end_task(task, "failed", f"Could not read the file: {words}.")
            return
        out_of_tries = words.startswith("tried ") or words == "the runner ran into an error"
        code = "timeout" if out_of_tries else code_of(words, "failed")
        passages_only = record.meta.get(PASSAGES_ONLY) == "yes"
        handover = f"Could not read the file: {words}."
        try:
            await self.data.write_part(
                task,
                record_id,
                n,
                state="failed",
                reason=code,
                reading=None,
                text_key=None,
                chars=None,
                task_state="failed",
                handover=handover,
                joiner=self._joiner(record.brain_id, record.id),
                follow_ups=() if passages_only else self.follow_ups,
            )
        except LeaseLost:
            raise
        except Exception as error:
            # The join could not finish (a part's text is gone, the store is down): this is the
            # last try, so the record must still leave `received`. It ends failed, and the
            # reason says only that the runner could not finish it.
            self.log(f"task {task.id}: could not join ({type(error).__name__}); failing the record")
            await self.data.write_join_failed(task, record_id, n, code, handover)

    async def _write(
        self,
        task: Task,
        record: RecordToRead,
        outcome: Reading | Failure,
        target: str,
        ms: int,
        claim: str | None = None,
    ) -> None:
        # A file sent in parts has no hash yet: the one the reader computed is checked against
        # the claim (`_claim_of`: the record's `meta.sha256_claim`, else the stored object's
        # header), and against the Brain's other records, and then written.
        computed: str | None = None
        if record.sha256 is None and isinstance(outcome, Reading):
            computed = outcome.sha256
            if computed is None:
                if outcome.state != "skipped":  # a skip for size is refused before any byte
                    outcome = Failure("the reader gave no SHA-256 for the stored copy")
            elif claim is None:
                self.log(f"task {task.id}: no hash claim on the stored copy")
            elif claim != computed:
                outcome = Failure(
                    "the stored copy is not the file the sender hashed (its SHA-256 differs "
                    "from the claim)",
                    code="hash_mismatch",
                )
            if computed is not None and isinstance(outcome, Reading):
                other = await self.data.find_duplicate(task, record.id, computed)
                if other is not None:
                    await self._end_duplicate(task, record, other, target, ms)
                    return
        elif isinstance(outcome, Reading) and outcome.state != "skipped":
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
                task,
                record.id,
                outcome.reason,
                f"Could not read the file: {outcome.reason}.",
                code=outcome.code,
            )
            await self.data.add_step(
                task,
                kind="tool",
                verb="read",
                target=target,
                state="failed",
                ms=ms,
                error=outcome.reason,
                reason=outcome.code,
            )
            self.log(f"task {task.id}: failed: {outcome.reason}")
            return

        extra: dict[str, object] = {}
        title: str | None = None
        if record.origin == "crawl" and record.url is not None:
            outcome, extra, title = _as_web_page(
                outcome, record, self.settings.fetch.min_text_chars
            )
        # The text's own SHA-256 is in its key: two runs of one record never overwrite each
        # other's text, and the record points at the text its passages were cut from.
        key = (
            text_key(record.brain_id, record.id, hashlib.sha256(outcome.text.encode()).hexdigest())
            if outcome.state == "parsed"
            else None
        )
        if key is not None:
            await keep_text(self.storage, key, outcome.text)
        if outcome.state == "parsed":
            await self._keep_view(task, record, outcome, extra)
        # A file kept with "passages only" (record.meta) is read into passages and starts no Reader.
        passages_only = record.meta.get(PASSAGES_ONLY) == "yes"
        spans = (
            [personal.find(outcome.body(p)) for p in outcome.passages]
            if outcome.state == "parsed"
            else []
        )
        with_personal = sum(1 for found in spans if found)
        written, started = await self.data.write_reading(
            task,
            record.id,
            outcome,
            text_key=key,
            handover=handover_for(outcome, with_personal),
            pii=spans,
            follow_ups=() if passages_only else self.follow_ups,
            extra_meta=extra,
            title=title,
            sha256=computed,
        )
        if written == "duplicate":
            await self.data.add_step(
                task,
                kind="tool",
                verb="read",
                target=target,
                state="skipped",
                ms=ms,
                error="duplicate",
            )
            self.log(f"task {task.id}: skipped: the same content is in this Brain already")
            return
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
            self.log(f"task {task.id}: {outcome.state}. {handover_for(outcome, with_personal)}")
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

    async def _keep_view(
        self, task: Task, record: RecordToRead, outcome: Reading, extra: dict[str, object]
    ) -> None:
        """Keeps the file's view in R2 and names it in `extra["view_key"]`. A view that fails
        never fails the reading: the reason goes to the log and the record has no view_key."""
        if outcome.view is None:
            if outcome.view_why:
                self.log(f"task {task.id}: no view ({outcome.view_why})")
            return
        ext, body = outcome.view
        try:
            key = view_key(
                record.brain_id, record.id, hashlib.sha256(body.encode()).hexdigest(), ext
            )
            await keep_text(self.storage, key, body)
            extra["view_key"] = key
        except Exception as error:  # the reading goes on without it
            self.log(f"task {task.id}: the view was not kept ({type(error).__name__})")

    async def _end_duplicate(
        self, task: Task, record: RecordToRead, other: str, target: str, ms: int
    ) -> None:
        """A file sent in parts that has the content of another record of the Brain: skipped,
        reason duplicate, its hash left empty."""
        await self.data.write_duplicate(
            task, record.id, other, "Not kept: the same content is already in this Brain."
        )
        await self.data.add_step(
            task,
            kind="tool",
            verb="read",
            target=target,
            state="skipped",
            ms=ms,
            error="duplicate",
        )
        self.log(f"task {task.id}: skipped: duplicate of {other}")


def _part_of(task: Task) -> int | None:
    """The page range a task reads: its input's `part`. None for a first parser task (or a
    task whose input is not a part number)."""
    part = task.input.get("part")
    return part if type(part) is int and part >= 0 else None


def _pages_of(part: RecordPart) -> str:
    return f"pages {part.page_from} to {part.page_to}"


def _may_be_pdf(record: RecordToRead) -> bool:
    """Whether to count the pages first: what the sender said it is, or its name. The child
    decides by the file's content; a wrong guess only costs a second look."""
    name = record.meta.get("file_name")
    named = name if isinstance(name, str) else (record.url or "")
    return record.mime == detect.PDF or named.lower().split("?")[0].endswith(".pdf")


class RawCache:
    """The raw copy of the one file whose page ranges this runner reads, kept from one task to
    the next: a long PDF is downloaded once, not once for each range. At most one file. It
    lives in the runner's own 0700 folder (R2Storage.copy_of, named with READ_FOLDER_PREFIX, so
    a restart clears one a killed runner left), and goes when a different file is needed, when
    the file's ranges are done with (`drop`) and when the runner stops. The child still gets
    its own private copy (isolate._hand_over)."""

    def __init__(self, storage: Storage) -> None:
        self.storage = storage
        self._key: str | None = None
        self._copy: Copy | None = None
        self._manager: AbstractAsyncContextManager[Copy] | None = None

    async def get(self, key: str, size: int | None = None) -> Copy:
        if self._key == key and self._copy is not None:
            if self._copy.path.exists():
                return self._copy
            # Another runner's start cleared the folder (clear_stale_folders): download again.
            await self.drop()
        await self.drop()
        manager = _copy_of(self.storage, key, size)
        copy = await manager.__aenter__()
        self._key, self._copy, self._manager = key, copy, manager
        return copy

    async def drop(self) -> None:
        manager, self._manager = self._manager, None
        self._key = self._copy = None
        if manager is not None:
            await manager.__aexit__(None, None, None)


def _as_web_page(
    outcome: Reading, record: RecordToRead, min_chars: int
) -> tuple[Reading, dict[str, object], str | None]:
    """What a fetched page adds to the reader's answer: the lines that address an AI go on the
    record (the text itself stays untouched), a page with almost no text is skipped (reason
    no_text: built by scripts), and a page with no title of its own is titled by its address."""
    extra: dict[str, object] = {}
    if outcome.ai_lines:
        extra["ai_addressed"] = True
        extra["ai_lines"] = list(outcome.ai_lines)
        extra["ai_hidden"] = outcome.ai_hidden
    url = record.url or ""
    title = one_line(outcome.title or "")
    # The reader falls back to the last part of the name when a page states no title.
    if not title or title == (one_line(Path(url).stem) or one_line(url)):
        title = url
    nothing = (outcome.state == "parsed" and len(outcome.text.strip()) < min_chars) or (
        outcome.state == "skipped" and (outcome.reason or "").startswith("empty")
    )
    if outcome.mime == "text/html" and nothing:
        outcome = dataclasses.replace(
            outcome,
            state="skipped",
            reason="no_text",
            text="",
            passages=(),
            slow_pages=(),
            cut=(),
            pages_count=0,
        )
    return outcome, extra, title[:500]


@contextlib.asynccontextmanager
async def _copy_of(storage: Storage, key: str, size: int | None = None) -> AsyncIterator[Copy]:
    """storage.local_copy in a thread: a download from R2 waits on the network, and the beat
    must go on meanwhile. When the read is cancelled while the copy is still coming, the copy
    is removed once its thread has finished: no raw copy is left on the disk.

    Gives the copy's path and the SHA-256 the stored object claims for itself. R2 answers the
    claim in the same call, and gives a big file (`size`) more time. A store that knows no
    claims (the folder on a laptop) gives None."""
    manager = _open(storage, key, size)
    entering = asyncio.ensure_future(asyncio.to_thread(manager.__enter__))
    try:
        path = await asyncio.shield(entering)
    except asyncio.CancelledError:

        def clear(done: "asyncio.Future[Copy]") -> None:
            if not done.cancelled() and done.exception() is None:
                manager.__exit__(None, None, None)

        entering.add_done_callback(clear)
        raise
    try:
        yield path
    finally:
        await asyncio.shield(asyncio.to_thread(manager.__exit__, None, None, None))


def _open(storage: Storage, key: str, size: int | None) -> AbstractContextManager[Copy]:
    """The store's copy with its claim. Only R2Storage has `copy_of`; any other store's
    local_copy gives a path and no claim."""
    opener = getattr(storage, "copy_of", None)
    if opener is not None:
        return opener(key, size)  # type: ignore[no-any-return]
    return _without_claim(storage.local_copy(key))


_HEX64 = re.compile(r"[0-9a-f]{64}")


def _claim_of(record: RecordToRead, copy: Copy) -> str | None:
    """The hash the browser claimed: `meta.sha256_claim` when it is 64 small hex letters,
    else the stored object's own header (records made before the key have only that)."""
    claim = record.meta.get("sha256_claim")
    if isinstance(claim, str) and _HEX64.fullmatch(claim):
        return claim
    return copy.claim


@contextlib.contextmanager
def _without_claim(manager: AbstractContextManager[Path]) -> Iterator[Copy]:
    with manager as path:
        yield Copy(path, None)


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
