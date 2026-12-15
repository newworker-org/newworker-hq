"""The record service's one data module. It is the only place with SQL in the service.

  - It signs in as hq_record (RECORD_DATABASE_URL), never as the owner of the tables.
  - Every function below is one piece of work: one transaction at "read committed" that steps
    into hq_ingest with "set local role". When it touches a record or a passage it also names
    the task's Brain with set_config('hq.brain', id, true), and says brain_id in every
    statement as well. Both last only until the transaction ends.
  - SQL takes parameters only. Every statement is a fixed text in this file.

The task is ours while `attempts` is still the number we took it with and its state is
"running". Every write that ends a task checks both, in the same statement, so a runner whose
lease ran out and was taken over can write nothing: neither the task, nor the record, nor its
passages.
"""

import json
import re
from collections.abc import AsyncIterator, Awaitable, Callable, Sequence
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any, Literal, TypeGuard

import asyncpg

from .reader.personal import Span, as_json
from .reading.wire import Reading
from .reasons import code_of

WORKERS = ("parser", "fetcher")
"""The record service's two workers. The database lets it take only their tasks."""

READABLE = ("received", "failed")
FETCH_KEYS = ("reason", "detail", "http_status", "final_url", "content_type", "duplicate_of")
"""What a fetch writes in `record.meta`. A new attempt clears them first, so a stale status or
reason of an earlier failed attempt never stands beside the new outcome."""
"""A record in one of these states waits to be read. Any later state means it was read, or
sorted, or moved: reading it again would set it back."""

_UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
_CHUNK = 2000
"""Passages per insert statement."""


class LoginError(Exception):
    """The login could do more than the record service may, or cannot step into hq_ingest."""


class LeaseLost(Exception):
    """The task is no longer ours. Nothing was written. The message says why, in plain words:
    another runner took it after our lease ran out, or somebody stopped or ended it."""


Lost = Literal["taken", "ended"]
"""Why a task is no longer ours: "taken" by another runner (a later take, still running), or
"ended" by somebody else (stopped by a person, or set to done or failed)."""


def lost_words(why: Lost, state: str | None) -> str:
    if why == "taken":
        return "the lease ran out and another runner took the task"
    return f"the task was set to {state or 'another state'} while it was being read"


@dataclass(frozen=True, slots=True)
class Task:
    id: str
    brain_id: str | None
    worker: str
    input: dict[str, Any]
    attempts: int
    """The number this runner took the task with. It is the lease's token."""
    parent_id: str | None = None
    """The task that started this one. For a page-range task: the file's first parser task."""


@dataclass(frozen=True, slots=True)
class RecordToRead:
    id: str
    brain_id: str
    title: str
    state: str
    storage_key: str | None
    mime: str | None
    sha256: str | None
    meta: dict[str, Any]
    file_day: date | None = None
    """The day of `record.file_date`, the file's own modification time as the Keep step gave
    it, taken in UTC. None when the Keep step gave none."""
    url: str | None = None
    """The web address of a placeholder record (origin crawl). None for a file."""
    origin: str = "upload"
    bytes: int | None = None
    """The stored copy's size, as the Keep step (or the end of a parts upload) wrote it."""


@dataclass(frozen=True, slots=True)
class RecordPart:
    """One range of pages of a long file (`record_part`)."""

    n: int
    page_from: int
    page_to: int
    state: str
    """queued, parsed, needs_ocr or failed. The last three are at rest."""
    text_key: str | None
    chars: int | None
    """Characters (code points) of the part's text."""
    reason: str | None


AT_REST = ("parsed", "needs_ocr", "failed")


@dataclass(frozen=True, slots=True)
class Joined:
    """What the joiner made of the parts' texts: the record's one text, and for each part that
    went into it how many characters stand before that part's text."""

    text_key: str | None
    chars: int
    shifts: dict[int, int]


PartJoiner = Callable[[Sequence[RecordPart]], Awaitable[Joined]]
"""Reads the parsed parts' texts in part order and writes the record's one text. Called inside
the transaction that holds the record's row, once, by the part that rests last."""

SplitOutcome = Literal["split", "already_split", "duplicate", "already_read", "not_found"]
PartOutcome = Literal["written", "already_read", "not_found"]


@dataclass(frozen=True, slots=True)
class PartWritten:
    outcome: PartOutcome
    joined: bool = False
    """True when this part was the last at rest and joined the record."""
    record_state: str | None = None
    started: tuple[str, ...] = ()
    """The workers whose follow-up task the join started."""


class JoinTooLarge(Exception):
    """The joined text of a split file would pass the cap that a whole read has too."""


StepState = Literal["ok", "failed", "skipped", "blocked"]
StepKind = Literal["tool", "action", "note"]
WriteOutcome = Literal["written", "already_read", "not_found", "duplicate"]


def is_uuid(value: object) -> TypeGuard[str]:
    return isinstance(value, str) and bool(_UUID.fullmatch(value))


async def connect(url: str, *, max_size: int = 4) -> asyncpg.Pool:
    """A small pool: one connection for the work, one for the beat, and a spare."""
    return await asyncpg.create_pool(url, min_size=1, max_size=max_size, command_timeout=60)


class Data:
    def __init__(self, pool: asyncpg.Pool) -> None:
        self.pool = pool

    @asynccontextmanager
    async def _work(self, brain_id: str | None = None) -> AsyncIterator[Any]:
        """One transaction as hq_ingest. With a Brain, that Brain is named for it alone."""
        async with self.pool.acquire() as conn, conn.transaction(isolation="read_committed"):
            await conn.execute("set local role hq_ingest")
            if brain_id is not None:
                if not is_uuid(brain_id):
                    raise ValueError("a Brain id must be a uuid")
                await conn.execute("select set_config('hq.brain', $1, true)", brain_id)
            yield conn

    # ---------- the login ----------

    async def check_login(self) -> str:
        """Refuses a login that could skip the seal or step into another set of rights.

        A superuser, one that skips row rules, the owner of the tables or a member of its
        role, or one that can step into hq_app, hq_share or hq_maint is refused. It must be
        able to step into hq_ingest. The runner calls this before it takes a task.
        """
        async with self.pool.acquire() as conn, conn.transaction(readonly=True):
            row = await conn.fetchrow(
                """select session_user::text as login, (r.rolsuper or r.rolbypassrls) as superuser,
                          pg_catalog.pg_has_role(session_user, c.relowner, 'MEMBER') as owner,
                          array(select g from unnest(array['hq_app', 'hq_share', 'hq_maint']) as g
                                 where pg_catalog.pg_has_role(session_user, g, 'MEMBER')) as others,
                          pg_catalog.pg_has_role(session_user, 'hq_ingest', 'SET') as ingest
                     from pg_catalog.pg_roles r, pg_catalog.pg_class c
                    where r.rolname = session_user and c.oid = 'public.record'::regclass"""
            )
        if row is None:
            raise LoginError("The database did not say who this login is.")
        use = "Use the hq_record login made by pnpm db:logins (RECORD_DATABASE_URL)."
        login = row["login"]
        if row["superuser"] or row["owner"]:
            raise LoginError(
                f'The record service signs in to the database as "{login}", which can skip the '
                f"Brain seal (a superuser, or the owner of the tables or a member of its role). "
                f"{use}"
            )
        if row["others"]:
            raise LoginError(
                f'The record service signs in to the database as "{login}", which can step '
                f"into {', '.join(row['others'])}. It may step into hq_ingest only. {use}"
            )
        if not row["ingest"]:
            raise LoginError(
                f'The record service signs in to the database as "{login}", which cannot step '
                f"into hq_ingest. {use}"
            )
        async with self._work() as conn:
            await conn.execute("select 1")
        return str(login)

    # ---------- tasks ----------

    async def take_task(
        self, lease_seconds: float, workers: Sequence[str] = WORKERS
    ) -> Task | None:
        """The next due task of our workers, with a lease. None when nothing is due.

        Due means queued with `wake_at` passed, or running with a lease that ran out (its
        runner stopped). A task another runner is taking at this moment is passed over. A
        worker whose switch is off (`worker_switch.paused`) takes no task: its tasks wait,
        untouched, until it is switched on again (worker.md, loop step 2). That holds for a
        task whose runner died while the switch was off, too: it stays `running`, with its
        lease run out and no beat, so Live shows it as stuck until the switch goes on and
        the next runner takes it again. A team paused in one Brain (`brain.team_pauses`,
        0053) holds its jobs' tasks there the same way: `team_held(brain_id, root_id)` says
        yes or no without the runner seeing the job's first task or the reason.

        A Brain that is not active (paused, archived or to be deleted: `brain.life`, 0037)
        has its files left alone: none of its tasks is taken, the same rule as the access
        service's loop. A paused Brain's tasks wait, untouched, until it is active again. An
        archived one's are stopped here: those a follow-up queued after the archive, and a
        running one whose runner died (its lease ran out), which would otherwise stay stuck.
        """
        async with self._work() as conn:
            # An archived Brain (or one to be deleted) keeps no work of ours: what is still
            # queued, and what a stopped runner left running, stops with the handover the
            # access service's archive writes (ARCHIVED_HANDOVER in data/archive.ts).
            await conn.execute(
                """update public.task t
                      set state = 'stopped', handover = 'brain archived', lease_until = null
                    where t.worker = any($1::text[])
                      and (t.state = 'queued'
                        or (t.state = 'running'
                            and (t.lease_until is null or t.lease_until < now())))
                      and exists (select 1 from public.brain b
                                   where b.id = t.brain_id
                                     and b.life in ('archived', 'to_be_deleted'))""",
                list(workers),
            )
            row = await conn.fetchrow(
                """with next as (
                     select q.id from public.task q
                      where q.worker = any($1::text[])
                        and ((q.state = 'queued' and q.wake_at <= now())
                          or (q.state = 'running'
                              and (q.lease_until is null or q.lease_until < now())))
                        and not exists (select 1 from public.worker_switch s
                                         where s.worker = q.worker and s.paused)
                        and not public.team_held(q.brain_id, q.root_id)
                        and not exists (select 1 from public.brain b
                                         where b.id = q.brain_id and b.life <> 'active')
                      order by q.wake_at, q.created_at
                      limit 1
                      for update skip locked
                   )
                   update public.task t
                      set state = 'running', attempts = t.attempts + 1,
                          lease_until = now() + make_interval(secs => $2)
                     from next where t.id = next.id
                   returning t.id::text as id, t.brain_id::text as brain_id, t.worker,
                             t.input::text as input, t.attempts, t.parent_id::text as parent_id""",
                list(workers),
                float(lease_seconds),
            )
        if row is None:
            return None
        try:
            given = json.loads(row["input"])
        except ValueError:
            given = {}
        return Task(
            id=row["id"],
            brain_id=row["brain_id"],
            worker=row["worker"],
            input=given if isinstance(given, dict) else {},
            attempts=row["attempts"],
            parent_id=row["parent_id"],
        )

    async def beat(self, task: Task, target: str, lease_seconds: float) -> str | None:
        """Renews the lease and rewrites the beat. None while the task is ours; otherwise the
        plain words for why it is not, and nothing is written."""
        async with self._work() as conn:
            renewed = await conn.execute(
                """update public.task set lease_until = now() + make_interval(secs => $3)
                    where id = $1 and attempts = $2 and state = 'running'""",
                task.id,
                task.attempts,
                float(lease_seconds),
            )
            if renewed != "UPDATE 1":
                return await _why_not_ours(conn, task)
            await conn.execute(
                """insert into public.worker_beat (worker, task_id, state, target, at)
                   values ($1, $2, 'working', $3, now())
                   on conflict (worker, task_id) do update
                      set state = excluded.state, target = excluded.target, at = excluded.at""",
                task.worker,
                task.id,
                target,
            )
        return None

    async def house_beat(self, took: bool) -> None:
        """The file reader's house beat (0036): its row says it is alive, and when it last took
        a task. GET /api/health of the access service reads it. Every runner writes the same row."""
        async with self._work() as conn:
            await conn.execute(
                """insert into public.house_beat (part, at, took_at)
                   values ('reader', now(), case when $1 then now() end)
                   on conflict (part) do update
                      set at = excluded.at,
                          took_at = coalesce(excluded.took_at, public.house_beat.took_at)""",
                took,
            )

    # ---------- follow-ups that were not started (thread J, 10 Dec 2026) ----------

    async def read_parents(
        self, *, before: datetime, hours: int, limit: int, brain_id: str | None = None
    ) -> list[tuple[Task, str]]:
        """Tasks of the file reader that ended done, made before `before` and in the last
        `hours` hours, newest first, with their record's id: the parents a follow-up may hang on.
        A part's task is never one (its follow-up hangs on the parser task that split the file).
        Reads the task table only, which is not sealed; the record is looked at in its own Brain
        (`start_missing_follow_ups`). `brain_id` narrows it to one Brain (tests)."""
        if hours < 1 or limit < 1:
            raise ValueError("hours and limit are whole numbers above 0")
        if brain_id is not None and not is_uuid(brain_id):
            raise ValueError("a Brain id must be a uuid")
        async with self._work() as conn:
            rows = await conn.fetch(
                """select id::text as id, brain_id::text as brain_id, worker,
                          input ->> 'record_id' as record_id
                     from public.task
                    where worker in ('parser', 'fetcher') and state = 'done'
                      and brain_id is not null and not (input ? 'part')
                      and jsonb_typeof(input -> 'record_id') = 'string'
                      and created_at < $1
                      and created_at > now() - make_interval(hours => $2)
                      and ($4::uuid is null or brain_id = $4::uuid)
                    order by created_at desc, id
                    limit $3""",
                before,
                hours,
                limit,
                brain_id,
            )
        return [
            (Task(r["id"], r["brain_id"], r["worker"], {}, 0), r["record_id"])
            for r in rows
            if is_uuid(r["record_id"])
        ]

    async def start_missing_follow_ups(
        self, parent: Task, record_id: str, follow_ups: Sequence[str]
    ) -> tuple[tuple[str, ...], bool]:
        """Starts the follow-ups a read file should have and does not: the same rule and the
        same insert as at the end of a read (`_start_follow_up`), so the database decides and a
        follow-up that is there already is skipped ("on conflict do nothing"). Only for a record
        that is `parsed` and not passages-only, as at the end of a read. It gives no money: the
        access service's loop funds them under the month's cap.

        Returns the workers started, and whether the parent is settled: its record will never
        get a follow-up (not parsed, or passages only), or the database allowed every worker
        (each one's follow-up is there now). A worker with no current card leaves it unsettled."""
        brain = _brain_of(parent)
        if not is_uuid(record_id) or not follow_ups:
            return (), True
        started: list[str] = []
        settled = True
        async with self._work(brain) as conn:
            row = await conn.fetchrow(
                """select state, meta ->> 'passages_only' as passages_only
                     from public.record where brain_id = $1 and id = $2::uuid""",
                brain,
                record_id,
            )
            if row is None or row["state"] != "parsed" or row["passages_only"] == "yes":
                return (), True
            for worker in follow_ups:
                if not await conn.fetchval(
                    "select public.follow_up_allowed($1, $2)", parent.id, worker
                ):
                    settled = False
                    continue
                if await _start_follow_up(conn, parent, brain, record_id, worker):
                    started.append(worker)
        return tuple(started), settled

    async def end_beat(self, task: Task) -> None:
        """Removes the task's beat, on every way a run ends. It is left only when another
        runner holds the task now: the beat row (worker, task) is then that runner's."""
        async with self._work() as conn:
            await conn.execute(
                """delete from public.worker_beat b
                    where b.worker = $1 and b.task_id = $2
                      and not exists (select 1 from public.task t
                                       where t.id = $2 and t.state = 'running'
                                         and t.attempts <> $3)""",
                task.worker,
                task.id,
                task.attempts,
            )

    async def end_task(self, task: Task, state: Literal["done", "failed"], handover: str) -> bool:
        """Ends a task that touched no knowledge. False when it is no longer ours."""
        async with self._work() as conn:
            done = await conn.execute(
                """update public.task set state = $3, handover = $4, lease_until = null
                    where id = $1 and attempts = $2 and state = 'running'""",
                task.id,
                task.attempts,
                state,
                handover,
            )
        return bool(done == "UPDATE 1")

    async def give_back(self, task: Task, wait_seconds: float, handover: str) -> bool:
        """Puts the task back in the queue, due again after `wait_seconds`. The take stays
        counted, also when the runner gave it back because it was stopping: a task whose
        runner is stopped on every try still reaches the limit."""
        async with self._work() as conn:
            done = await conn.execute(
                """update public.task
                      set state = 'queued', wake_at = now() + make_interval(secs => $3),
                          lease_until = null, handover = $4
                    where id = $1 and attempts = $2 and state = 'running'""",
                task.id,
                task.attempts,
                float(wait_seconds),
                handover,
            )
        return bool(done == "UPDATE 1")

    # ---------- steps ----------

    async def add_step(
        self,
        task: Task,
        *,
        kind: StepKind,
        verb: str,
        target: str | None,
        state: StepState,
        ms: int | None = None,
        error: str | None = None,
        reason: str | None = None,
    ) -> int:
        """Writes one step, in a short piece of work of its own (events.md). Returns its n.

        A step that failed, was skipped or was blocked gets a reason code (`run_step.reason`):
        `reason` when given (an empty string: none, however it ended), else the code of its
        `error` words (reasons.py). The words stay in `error`.

        The next number is one past the task's highest, read in the task's Brain: hq_ingest
        may read `task_id` and `n` of its own workers' steps there. The task's row is locked
        first, so two runners that write a step of one task at the same moment take turns:
        neither writes a number the other just took, and no number is skipped. A task that
        names no Brain shows no steps; its numbers start at 1 and move up past any taken.
        """
        brain = task.brain_id if is_uuid(task.brain_id) else None
        if reason == "":  # a step that is no problem at all (a skip that only says "read before")
            reason = None
        elif reason is None and error and state != "ok":
            reason = code_of(error, "failed")
        async with self._work(brain) as conn:
            await conn.execute("select 1 from public.task where id = $1 for update", task.id)
            # Only task_id and n may be read, and only in the Brain named: the database's rule
            # holds the Brain, so the statement cannot name the column.
            start = await conn.fetchval(
                "select coalesce(max(n), 0) + 1 from public.run_step where task_id = $1", task.id
            )
            for n in range(int(start), int(start) + 1000):
                added = await conn.execute(
                    """insert into public.run_step
                         (task_id, n, brain_id, worker, kind, verb, target, state, cost_usd,
                          ms, error, reason)
                       values ($1, $2, $3, $4, $5, $6, $7, $8, 0, $9, $10, $11)
                       on conflict do nothing""",
                    task.id,
                    n,
                    task.brain_id,
                    task.worker,
                    kind,
                    verb,
                    target,
                    state,
                    ms,
                    error,
                    reason,
                )
                if added == "INSERT 0 1":
                    return n
        raise RuntimeError("no free step number in a thousand tries")

    # ---------- records and passages, in the task's Brain ----------

    async def record_to_read(self, task: Task, record_id: str) -> RecordToRead | None:
        """The record this task names, in the task's Brain. None when the Brain has no such
        record: also when the record is in another Brain, because the seal hides it."""
        brain = _brain_of(task)
        async with self._work(brain) as conn:
            row = await conn.fetchrow(
                """select id::text as id, brain_id::text as brain_id, title, state, storage_key,
                          mime, sha256, meta::text as meta,
                          (file_date at time zone 'UTC')::date as file_day, url, origin, bytes
                     from public.record where id = $1 and brain_id = $2""",
                record_id,
                brain,
            )
        if row is None:
            return None
        meta = json.loads(row["meta"])
        return RecordToRead(
            id=row["id"],
            brain_id=row["brain_id"],
            title=row["title"],
            state=row["state"],
            storage_key=row["storage_key"],
            mime=row["mime"],
            sha256=row["sha256"],
            meta=meta if isinstance(meta, dict) else {},
            file_day=row["file_day"],
            url=row["url"],
            origin=row["origin"],
            bytes=row["bytes"],
        )

    # ---------- views of files read before the view existed (record_service.views) ----------

    async def brains_of(self, which: str | None) -> list[tuple[str, str]]:
        """(id, slug) of one Brain (named by its slug or its id) or of all. hq_ingest may read
        these two columns of every Brain."""
        async with self._work() as conn:
            rows = await conn.fetch(
                """select id::text as id, slug from public.brain
                    where $1::text is null or slug = $1::text or id::text = $1::text
                    order by slug""",
                which,
            )
        return [(r["id"], r["slug"]) for r in rows]

    async def records_without_view(
        self, brain_id: str, kinds: Sequence[str], *, after: str | None, limit: int
    ) -> list[RecordToRead]:
        """Files of the Brain that were read, are of a kind with a view and have no
        `meta.view_key`, by id, `limit` at a time after `after`. A removed file counts too: the
        record service may not read `removed_at`."""
        async with self._work(brain_id) as conn:
            rows = await conn.fetch(
                """select id::text as id, brain_id::text as brain_id, title, state, storage_key,
                          mime, sha256, meta::text as meta,
                          (file_date at time zone 'UTC')::date as file_day, url, origin, bytes
                     from public.record
                    where brain_id = $1 and state = 'parsed'
                      and origin in ('upload', 'import', 'share_link')
                      and storage_key is not null and mime = any($2::text[])
                      and not (meta ? 'view_key') and ($3::uuid is null or id > $3::uuid)
                    order by id limit $4""",
                brain_id,
                list(kinds),
                after,
                limit,
            )
        return [
            RecordToRead(
                id=r["id"],
                brain_id=r["brain_id"],
                title=r["title"],
                state=r["state"],
                storage_key=r["storage_key"],
                mime=r["mime"],
                sha256=r["sha256"],
                meta=json.loads(r["meta"]),
                file_day=r["file_day"],
                url=r["url"],
                origin=r["origin"],
                bytes=r["bytes"],
            )
            for r in rows
        ]

    async def count_without_view(self, brain_id: str, kinds: Sequence[str]) -> int:
        async with self._work(brain_id) as conn:
            return int(
                await conn.fetchval(
                    """select count(*) from public.record
                        where brain_id = $1 and state = 'parsed'
                          and origin in ('upload', 'import', 'share_link')
                          and storage_key is not null and mime = any($2::text[])
                          and not (meta ? 'view_key')""",
                    brain_id,
                    list(kinds),
                )
            )

    async def set_view_key(self, brain_id: str, record_id: str, key: str) -> bool:
        """Writes `meta.view_key` of a record that has none. False when it was not written."""
        async with self._work(brain_id) as conn:
            done = await conn.execute(
                """update public.record
                      set meta = meta || jsonb_build_object('view_key', $3::text)
                    where id = $1 and brain_id = $2
                      and not (meta ? 'view_key')""",
                record_id,
                brain_id,
                key,
            )
        return str(done) == "UPDATE 1"

    async def write_reading(
        self,
        task: Task,
        record_id: str,
        reading: Reading,
        *,
        text_key: str | None,
        handover: str,
        follow_ups: Sequence[str] = (),
        extra_meta: dict[str, Any] | None = None,
        title: str | None = None,
        sha256: str | None = None,
        pii: Sequence[Sequence[Span]] = (),
    ) -> tuple[WriteOutcome, list[str]]:
        """Writes what the reader found and ends the task as done, in one transaction.

        `sha256` is for a file sent in parts, whose record keeps its hash empty until the
        record service has computed it: it is written with the reading. When another record
        of the Brain has that hash already (`record_brain_id_sha256_key`), nothing of the
        reading is written: the record ends `skipped`, reason `duplicate`, `meta.duplicate_of`
        the other record, its hash still empty, and the outcome is "duplicate".

        `pii` holds the personal-data spans of each passage, aligned with `reading.passages`
        (empty: none found); each passage's spans go to `passage.pii`, and the database makes a
        passage with a span level 3 or more.

        The passages are written only when the record waits to be read and has none yet. So
        a record read twice never has its passages twice. The record's level is not touched:
        each passage takes its record's level from the database.

        When the record is now `parsed`, the same transaction starts a task for each worker in
        `follow_ups` that the database allows (`_start_follow_up`). Returns the outcome and the
        workers whose task was started.
        Raises LeaseLost, and writes nothing, when the task is no longer ours.
        """
        if pii and len(pii) != len(reading.passages):
            raise ValueError("pii must hold one list of spans for each passage")
        brain = _brain_of(task)
        async with self._work(brain) as conn:
            found = await conn.fetchrow(
                """select r.state,
                          exists (select 1 from public.passage p
                                   where p.record_id = r.id and p.brain_id = $2) as has_passages
                     from public.record r where r.id = $1 and r.brain_id = $2
                      for update""",
                record_id,
                brain,
            )
            outcome: WriteOutcome
            if found is None:
                outcome = "not_found"
            elif found["state"] not in READABLE or found["has_passages"]:
                outcome = "already_read"
                handover = f"Already read (the record is {found['state']}). Nothing written again."
            else:
                outcome = "written"
            if outcome == "written" and sha256 is not None:
                other = await _set_sha256(conn, brain, record_id, sha256)
                if other is not None:
                    await _mark_duplicate(conn, brain, record_id, other)
                    await _end_ours(
                        conn, task, "done", "Not kept: the same content is already in this Brain."
                    )
                    return "duplicate", []
            if outcome == "not_found":
                handover = "Could not read the file: the record is not in this task's Brain."
            await _end_ours(conn, task, "done" if outcome != "not_found" else "failed", handover)
            if outcome != "written":
                return outcome, []

            if reading.state == "parsed":
                for at in range(0, len(reading.passages), _CHUNK):
                    chunk = reading.passages[at : at + _CHUNK]
                    await _insert_passages(
                        conn,
                        record_id,
                        chunk,
                        [reading.body(p) for p in chunk],
                        None,
                        pii[at : at + len(chunk)] if pii else (),
                    )
            meta: dict[str, Any] = {}
            if reading.reason:
                # A code, never the reader's words (those stay in the handover).
                meta["reason"] = code_of(reading.reason, reading.state)
            if reading.state == "parsed" and reading.slow_pages:
                meta["ocr_pages"] = list(reading.slow_pages)
            if reading.cut:
                meta["cut"] = list(reading.cut)
            if reading.author:
                meta["author"] = reading.author
            meta.update(extra_meta or {})
            await conn.execute(
                """update public.record
                      set state = $3, title = coalesce($4, title), lang = $5, pages = $6,
                          doc_date = $7, doc_date_basis = $8, text_key = $9,
                          mime = coalesce($10, mime),
                          meta = (meta - 'reason' - 'ocr_pages' - 'cut' - 'author' - 'view_key')
                                 || $11::jsonb
                    where id = $1 and brain_id = $2""",
                record_id,
                brain,
                reading.state,
                title or reading.title,
                None if reading.lang == "unknown" else reading.lang,
                reading.pages_count,
                reading.doc_date,
                reading.doc_date_basis,
                text_key,
                reading.mime,
                json.dumps(meta, ensure_ascii=False),
            )
            started: list[str] = []
            if reading.state == "parsed":
                for worker in follow_ups:
                    if await _start_follow_up(conn, task, brain, record_id, worker):
                        started.append(worker)
        return outcome, started

    async def find_duplicate(self, task: Task, record_id: str, sha256: str) -> str | None:
        """The id of another record of this Brain with the same content, or None."""
        brain = _brain_of(task)
        async with self._work(brain) as conn:
            found = await conn.fetchval(
                """select id::text from public.record
                    where brain_id = $1 and sha256 = $2 and id <> $3 limit 1""",
                brain,
                sha256,
                record_id,
            )
        return None if found is None else str(found)

    async def write_fetched(
        self,
        task: Task,
        record_id: str,
        *,
        storage_key: str,
        sha256: str,
        size: int,
        mime: str,
        title: str,
        meta: dict[str, Any],
    ) -> str | None:
        """The page's raw copy is kept: the placeholder record names it (its state stays
        `received`; the parser step comes next). Returns None when written, or the id of the
        record that already has this content (`unique (brain_id, sha256)`): nothing is then
        written. Raises LeaseLost, and writes nothing, when the task is no longer ours."""
        brain = _brain_of(task)
        async with self._work(brain) as conn:
            await _hold_ours(conn, task)
            try:
                async with conn.transaction():
                    done = await conn.execute(
                        """update public.record
                              set storage_key = $3, sha256 = $4, bytes = $5, mime = $6,
                                  title = $7, fetched_at = now(),
                                  meta = (meta - $10::text[]) || $8::jsonb
                            where id = $1 and brain_id = $2 and state = any($9::text[])""",
                        record_id,
                        brain,
                        storage_key,
                        sha256,
                        size,
                        mime,
                        title,
                        json.dumps(meta, ensure_ascii=False),
                        list(READABLE),
                        list(FETCH_KEYS),
                    )
            except asyncpg.UniqueViolationError:
                found = await conn.fetchval(
                    """select id::text from public.record
                        where brain_id = $1 and sha256 = $2 and id <> $3 limit 1""",
                    brain,
                    sha256,
                    record_id,
                )
                if found is None:
                    raise
                return str(found)
            if done != "UPDATE 1":
                raise LeaseLost("the record is not waiting to be fetched any more")
        return None

    async def write_fetch_end(
        self,
        task: Task,
        record_id: str,
        *,
        state: Literal["skipped", "failed"],
        meta: dict[str, Any],
        handover: str,
        mime: str | None = None,
        size: int | None = None,
    ) -> None:
        """The address was not read: the record ends as `skipped` or `failed` with its reason
        (and the HTTP status, where there is one) in `meta`, and the task ends with it: done for
        a skip, failed for a failure. Raises LeaseLost, and writes nothing, when the task is not
        ours."""
        brain = _brain_of(task)
        async with self._work(brain) as conn:
            await _end_ours(conn, task, "done" if state == "skipped" else "failed", handover)
            await conn.execute(
                """update public.record
                      set state = $3, meta = (meta - $8::text[]) || $4::jsonb,
                          mime = coalesce($5, mime), bytes = coalesce($6, bytes),
                          fetched_at = now()
                    where id = $1 and brain_id = $2 and state = any($7::text[])""",
                record_id,
                brain,
                state,
                json.dumps(meta, ensure_ascii=False),
                mime,
                size,
                list(READABLE),
                list(FETCH_KEYS),
            )

    # ---------- a long file read in page ranges ----------

    async def parts_of(self, task: Task, record_id: str) -> list[RecordPart]:
        """The page ranges of a record, in part order. Empty for a file read whole."""
        brain = _brain_of(task)
        async with self._work(brain) as conn:
            return await _parts(conn, brain, record_id)

    async def write_split(
        self,
        task: Task,
        record_id: str,
        *,
        pages: int,
        ranges: Sequence[tuple[int, int]],
        sha256: str | None,
        handover: str,
    ) -> SplitOutcome:
        """The first parser task opened a long PDF: one `record_part` and one task for each
        range of pages, and this task ends done. In one transaction, with the record's row
        locked. The record stays `received`. `sha256` is the computed hash of a file sent in
        parts (None when the record has it already). A retry that finds the parts there writes
        nothing new. The tasks are exactly what policy `task_ingest_part` allows. Raises
        LeaseLost, and writes nothing, when the task is not ours."""
        brain = _brain_of(task)
        async with self._work(brain) as conn:
            found = await conn.fetchrow(
                "select state from public.record where id = $1 and brain_id = $2 for update",
                record_id,
                brain,
            )
            if found is None:
                await _end_ours(
                    conn,
                    task,
                    "failed",
                    "Could not read the file: the record is not in this task's Brain.",
                )
                return "not_found"
            if found["state"] not in READABLE:
                await _end_ours(
                    conn,
                    task,
                    "done",
                    f"Already read (the record is {found['state']}). Nothing changed.",
                )
                return "already_read"
            if sha256 is not None:
                other = await _set_sha256(conn, brain, record_id, sha256)
                if other is not None:
                    await _mark_duplicate(conn, brain, record_id, other)
                    await _end_ours(
                        conn, task, "done", "Not kept: the same content is already in this Brain."
                    )
                    return "duplicate"
            had = await conn.fetchval(
                "select count(*) from public.record_part where record_id = $1 and brain_id = $2",
                record_id,
                brain,
            )
            wanted = list(range(len(ranges)))
            if had and found["state"] == "failed":
                wanted = await _read_parts_again(conn, brain, record_id)
                had = 0
            await conn.execute(
                "update public.record set pages = $3 where id = $1 and brain_id = $2",
                record_id,
                brain,
                pages,
            )
            await conn.execute(
                """insert into public.record_part (brain_id, record_id, n, page_from, page_to)
                   select $1, $2, r.n::smallint, r.f, r.t
                     from unnest($3::int[], $4::int[], $5::int[]) as r (n, f, t)
                   on conflict do nothing""",
                brain,
                record_id,
                list(range(len(ranges))),
                [first for first, _ in ranges],
                [last for _, last in ranges],
            )
            # One task for each part, in the shape policy task_ingest_part allows: the parser,
            # kind intake, by "ask", waiting, and the record and the part in its input.
            # "on conflict do nothing" has no target: a target would need a right to read the
            # new task. task_one_part keeps one task for each part.
            for n in wanted:
                await conn.execute(
                    """insert into public.task
                         (brain_id, worker, kind, trigger, state, input, parent_id)
                       values ($1, 'parser', 'intake', 'ask', 'queued',
                               jsonb_build_object('record_id', $2::text, 'part', $3::int), $4)
                       on conflict do nothing""",
                    brain,
                    record_id,
                    n,
                    task.id,
                )
            await _end_ours(conn, task, "done", handover)
        return "already_split" if had else "split"

    async def write_part(
        self,
        task: Task,
        record_id: str,
        n: int,
        *,
        state: Literal["parsed", "needs_ocr", "failed"],
        reason: str | None,
        reading: Reading | None,
        text_key: str | None,
        chars: int | None,
        task_state: Literal["done", "failed"],
        handover: str,
        joiner: PartJoiner,
        follow_ups: Sequence[str] = (),
        pii: Sequence[Sequence[Span]] = (),
    ) -> PartWritten:
        """Ends a part's task and writes what its range gave, in one transaction. The record's
        row is locked first, then the task's, as `write_reading` does.

        The part's passages are written only when the part was still `queued`, so a part read
        twice never has its passages twice. The part takes its state, text key and size; part 0
        also gives the record its title, language, date and kind; the pages to recognise and
        the notes on what was left out are added to the record's `meta`.

        Then, when every part of the record is at rest and the record is still `received`, this
        part is the last: `joiner` makes the one text from the parsed parts, each part's
        passages move by that part's start (one statement for each part, and `part` is left
        empty), and the record becomes `needs_ocr` if any part is, else `failed` if none is
        parsed, else `parsed`; `meta.reason` is the first failing part's code. A `parsed`
        record starts its follow-ups, with the file's first parser task as their parent: a
        part's task is never one. Raises LeaseLost, and writes nothing, when the task is not
        ours.

        `pii` is as in `write_reading`, for this part's passages: they keep it through the join
        (its shift moves only start_char and end_char)."""
        if pii and (reading is None or len(pii) != len(reading.passages)):
            raise ValueError("pii must hold one list of spans for each passage")
        brain = _brain_of(task)
        async with self._work(brain) as conn:
            record = await conn.fetchrow(
                "select state, meta::text as meta from public.record"
                " where id = $1 and brain_id = $2 for update",
                record_id,
                brain,
            )
            part = await conn.fetchrow(
                """select state from public.record_part
                    where record_id = $1 and brain_id = $2 and n = $3 for update""",
                record_id,
                brain,
                n,
            )
            outcome: PartOutcome
            if record is None or part is None:
                outcome = "not_found"
                handover = "Could not read the file: the part is not in this task's Brain."
                task_state = "failed"
            elif part["state"] != "queued":
                outcome = "already_read"
                handover = f"Already read (the part is {part['state']}). Nothing written again."
            else:
                outcome = "written"
            await _end_ours(conn, task, task_state, handover)
            if outcome == "not_found":
                return PartWritten(outcome)
            if outcome == "written" and reading is not None and state == "parsed":
                for at in range(0, len(reading.passages), _CHUNK):
                    chunk = reading.passages[at : at + _CHUNK]
                    await _insert_passages(
                        conn,
                        record_id,
                        chunk,
                        [reading.body(p) for p in chunk],
                        n,
                        pii[at : at + len(chunk)] if pii else (),
                    )
            if outcome == "written":
                await conn.execute(
                    """update public.record_part
                          set state = $4, reason = $5, text_key = $6, chars = $7, task_id = $8,
                              updated_at = now()
                        where record_id = $1 and brain_id = $2 and n = $3""",
                    record_id,
                    brain,
                    n,
                    state,
                    reason,
                    text_key,
                    chars,
                    task.id,
                )
                if reading is not None:
                    await _part_gives_record(conn, brain, record_id, n, state, reading)
            parts = await _parts(conn, brain, record_id)
            # A part read already still looks: a record read again after a join that could not
            # finish has all its parts at rest and waits for one of them to join it.
            if record["state"] != "received" or any(p.state not in AT_REST for p in parts):
                return PartWritten(outcome, record_state=record["state"])
            return await _join(conn, task, brain, record_id, parts, joiner, follow_ups)

    async def write_join_failed(
        self, task: Task, record_id: str, n: int, code: str | None, handover: str
    ) -> None:
        """The last part's tries are spent and the join itself cannot finish: the task ends
        failed, its part ends failed, and a record whose parts are all at rest ends `failed`
        with reason `other` rather than waiting for ever in `received`. Passages of the parts
        stay as they are (nothing is joined). One transaction, the record locked first."""
        brain = _brain_of(task)
        async with self._work(brain) as conn:
            record = await conn.fetchrow(
                "select state from public.record where id = $1 and brain_id = $2 for update",
                record_id,
                brain,
            )
            await conn.fetchrow(
                """select state from public.record_part
                    where record_id = $1 and brain_id = $2 and n = $3 for update""",
                record_id,
                brain,
                n,
            )
            await _end_ours(conn, task, "failed", handover)
            await conn.execute(
                """update public.record_part
                      set state = 'failed', reason = $4, task_id = $5, updated_at = now()
                    where record_id = $1 and brain_id = $2 and n = $3 and state = 'queued'""",
                record_id,
                brain,
                n,
                code,
                task.id,
            )
            if record is None or record["state"] != "received":
                return
            parts = await _parts(conn, brain, record_id)
            if all(p.state in AT_REST for p in parts):
                await conn.execute(
                    """update public.record
                          set state = 'failed', meta = meta || '{"reason": "other"}'::jsonb
                        where id = $1 and brain_id = $2""",
                    record_id,
                    brain,
                )

    async def write_duplicate(self, task: Task, record_id: str, other: str, handover: str) -> None:
        """A file sent in parts has the content of another record of the Brain: this record
        ends `skipped`, reason `duplicate`, `meta.duplicate_of` the other one, its SHA-256
        still empty. The task ends done. Raises LeaseLost, and writes nothing, when the task
        is not ours."""
        brain = _brain_of(task)
        async with self._work(brain) as conn:
            await _end_ours(conn, task, "done", handover)
            await conn.execute(
                """update public.record
                      set state = 'skipped',
                          meta = (meta - $4::text[]) || jsonb_build_object(
                                   'reason', 'duplicate', 'duplicate_of', $3::text)
                    where id = $1 and brain_id = $2 and state = any($5::text[])""",
                record_id,
                brain,
                other,
                list(FETCH_KEYS),
                list(READABLE),
            )

    async def write_failure(
        self,
        task: Task,
        record_id: str | None,
        reason: str,
        handover: str,
        code: str | None = None,
    ) -> None:
        """Ends the task as failed. A record that waits to be read becomes "failed", with the
        reason in its meta: `code` when given, else `reason`. Raises LeaseLost, and writes
        nothing, when the task is not ours."""
        async with self._work(_brain_of(task)) as conn:
            await _end_ours(conn, task, "failed", handover)
            if record_id is not None:
                await conn.execute(
                    """update public.record
                          set state = 'failed',
                              meta = meta || jsonb_build_object('reason', $3::text)
                        where id = $1 and brain_id = $2 and state = any($4::text[])""",
                    record_id,
                    task.brain_id,
                    code or code_of(reason, "failed"),
                    list(READABLE),
                )


async def _set_sha256(conn: Any, brain: str, record_id: str, sha256: str) -> str | None:
    """Writes the computed hash of a file sent in parts. None when written. The id of the
    other record that has this hash already when the Brain's unique key refuses it: only the
    insert is undone (a savepoint), so the caller's transaction goes on."""
    try:
        async with conn.transaction():
            await conn.execute(
                """update public.record set sha256 = $3
                    where id = $1 and brain_id = $2 and sha256 is null""",
                record_id,
                brain,
                sha256,
            )
    except asyncpg.UniqueViolationError:
        found = await conn.fetchval(
            """select id::text from public.record
                where brain_id = $1 and sha256 = $2 and id <> $3 limit 1""",
            brain,
            sha256,
            record_id,
        )
        if found is None:
            raise
        return str(found)
    return None


async def _read_parts_again(conn: Any, brain: str, record_id: str) -> list[int]:
    """A failed long file is read again: its parts that did not parse go back to waiting, and
    the numbers of the parts that need a new task are returned (task_one_part keeps one task for
    each part under one parent, and the new first task is a new parent). The record waits
    again, and the part that rests last joins it. Parts that parsed keep their text and their
    passages: a record fails with parsed parts only when its join could not finish, and then
    a task for the last part is made so that some task looks at the join again."""
    again = await conn.fetch(
        """update public.record_part
              set state = 'queued', reason = null, text_key = null, chars = null,
                  task_id = null, updated_at = now()
            where record_id = $1 and brain_id = $2 and state in ('failed', 'needs_ocr')
        returning n""",
        record_id,
        brain,
    )
    numbers = [int(row["n"]) for row in again]
    if not numbers:
        last = await conn.fetchval(
            "select max(n) from public.record_part where record_id = $1 and brain_id = $2",
            record_id,
            brain,
        )
        numbers = [int(last)]
    await conn.execute(
        """update public.record set state = 'received', meta = meta - 'reason'
            where id = $1 and brain_id = $2""",
        record_id,
        brain,
    )
    return numbers


async def _insert_passages(
    conn: Any,
    record_id: str,
    chunk: Sequence[Any],
    texts: list[str],
    part: int | None,
    pii: Sequence[Sequence[Span]] = (),
) -> None:
    """Writes passages. `pii` holds each passage's spans (relative to its body, so a join's
    shift of start_char and end_char leaves them right), or nothing at all."""
    await conn.execute(
        """insert into public.passage
             (record_id, page, page_last, page_char, start_char, end_char, body, context, part,
              pii)
           select $1, page, page_last, page_char, start_char, end_char, body, context,
                  $9::smallint, pii::jsonb
             from unnest($2::int[], $3::int[], $4::int[], $5::int[], $6::int[], $7::text[],
                         $8::text[], $10::text[])
                  as p (page, page_last, page_char, start_char, end_char, body, context, pii)""",
        record_id,
        [p.page for p in chunk],
        [p.page_last for p in chunk],
        [p.page_char for p in chunk],
        [p.start_char for p in chunk],
        [p.end_char for p in chunk],
        texts,
        [p.context or None for p in chunk],
        part,
        [as_json(pii[i]) if pii else None for i in range(len(chunk))],
    )


async def _parts(conn: Any, brain: str, record_id: str) -> list[RecordPart]:
    rows = await conn.fetch(
        """select n, page_from, page_to, state, text_key, chars, reason
             from public.record_part where record_id = $1 and brain_id = $2 order by n""",
        record_id,
        brain,
    )
    return [RecordPart(**dict(row)) for row in rows]


async def _mark_duplicate(conn: Any, brain: str, record_id: str, other: str) -> None:
    await conn.execute(
        """update public.record
              set state = 'skipped',
                  meta = (meta - $3::text[]) || jsonb_build_object(
                           'reason', 'duplicate', 'duplicate_of', $4::text)
            where id = $1 and brain_id = $2""",
        record_id,
        brain,
        list(FETCH_KEYS),
        other,
    )


async def _part_gives_record(
    conn: Any, brain: str, record_id: str, n: int, state: str, reading: Reading
) -> None:
    """What a part's reading adds to its record's own row."""
    if n == 0:
        # The first range gives the record what a whole read would: its title, language, date
        # and kind (the facts the file states are on its first pages).
        await conn.execute(
            """update public.record
                  set title = coalesce($3, title), lang = $4, doc_date = $5,
                      doc_date_basis = $6, mime = coalesce($7, mime)
                where id = $1 and brain_id = $2""",
            record_id,
            brain,
            reading.title,
            None if reading.lang == "unknown" else reading.lang,
            reading.doc_date,
            reading.doc_date_basis,
            reading.mime,
        )
    # The record's lock makes adding to a list in `meta` safe.
    if state == "parsed" and reading.slow_pages:
        await conn.execute(
            """update public.record
                  set meta = meta || jsonb_build_object(
                        'ocr_pages', coalesce(meta -> 'ocr_pages', '[]'::jsonb) || $3::jsonb)
                where id = $1 and brain_id = $2""",
            record_id,
            brain,
            json.dumps(list(reading.slow_pages)),
        )
    if reading.cut:
        await conn.execute(
            """update public.record
                  set meta = meta || jsonb_build_object(
                        'cut', coalesce(meta -> 'cut', '[]'::jsonb) || $3::jsonb)
                where id = $1 and brain_id = $2""",
            record_id,
            brain,
            json.dumps(list(reading.cut), ensure_ascii=False),
        )


async def _join(
    conn: Any,
    task: Task,
    brain: str,
    record_id: str,
    parts: Sequence[RecordPart],
    joiner: PartJoiner,
    follow_ups: Sequence[str],
) -> PartWritten:
    """The last part at rest joins the record. The caller holds the record's row."""
    try:
        joined = await joiner(parts)
    except JoinTooLarge:
        # As a whole read that is too large: the record is skipped, with its reason, and no
        # text is joined (the parts' own passages stay where they are, not moved).
        await conn.execute(
            """update public.record
                  set state = 'skipped', meta = meta || '{"reason": "too_large"}'::jsonb
                where id = $1 and brain_id = $2""",
            record_id,
            brain,
        )
        return PartWritten("written", joined=True, record_state="skipped")
    for part in parts:
        if part.state == "parsed" and part.n in joined.shifts:
            await conn.execute(
                """update public.passage
                      set start_char = start_char + $3, end_char = end_char + $3, part = null
                    where record_id = $1 and brain_id = $2 and part = $4""",
                record_id,
                brain,
                joined.shifts[part.n],
                part.n,
            )
    failing = next((p for p in parts if p.state in ("failed", "needs_ocr")), None)
    state = (
        "needs_ocr"
        if any(p.state == "needs_ocr" for p in parts)
        else "parsed"
        if any(p.state == "parsed" for p in parts)
        else "failed"
    )
    ocr = await conn.fetchval(
        "select meta -> 'ocr_pages' from public.record where id = $1 and brain_id = $2",
        record_id,
        brain,
    )
    await conn.execute(
        """update public.record
              set state = $3, text_key = $4,
                  meta = case when $5::text is null then meta - 'reason'
                              else meta || jsonb_build_object('reason', $5::text) end
                         || case when $6::jsonb is null then '{}'::jsonb
                                 else jsonb_build_object('ocr_pages', $6::jsonb) end
            where id = $1 and brain_id = $2""",
        record_id,
        brain,
        state,
        joined.text_key,
        failing.reason or "other" if failing else None,
        None if ocr is None else json.dumps(sorted(set(json.loads(ocr)))),
    )
    started: list[str] = []
    if state == "parsed" and task.parent_id is not None:
        parent = Task(task.parent_id, brain, "parser", {}, 0)
        for worker in follow_ups:
            if await _start_follow_up(conn, parent, brain, record_id, worker):
                started.append(worker)
    return PartWritten("written", joined=True, record_state=state, started=tuple(started))


async def _start_follow_up(
    conn: Any, parent: Task, brain: str, record_id: str, worker: str
) -> bool:
    """Starts the next worker's task after `parent`, the way data.md ("Follow-up tasks from the
    record service") allows: waiting, kind intake, by an event, the record's id and nothing
    else, no money. True when it was written. False when the database does not allow it for
    this worker (its current card does not start on record.parsed, or it has none), or when
    this parent already has one for this worker.

    The database is asked first (`follow_up_allowed`), and the insert runs in a savepoint: a
    card that changes between the two refuses the insert, and only that insert is undone.
    "on conflict do nothing" has no target: a target would need a right to read the new task.
    """
    if not await conn.fetchval("select public.follow_up_allowed($1, $2)", parent.id, worker):
        return False
    try:
        async with conn.transaction():
            done = await conn.execute(
                """insert into public.task
                     (brain_id, worker, kind, trigger, state, input, parent_id)
                   values ($1, $2, 'intake', 'event', 'waiting',
                           jsonb_build_object('record_id', $3::text), $4)
                   on conflict do nothing""",
                brain,
                worker,
                record_id,
                parent.id,
            )
    except asyncpg.InsufficientPrivilegeError:
        return False
    return bool(done == "INSERT 0 1")


def _brain_of(task: Task) -> str:
    if task.brain_id is None:
        raise ValueError("this task names no Brain")
    return task.brain_id


async def _end_ours(conn: Any, task: Task, state: str, handover: str) -> None:
    done = await conn.execute(
        """update public.task set state = $3, handover = $4, lease_until = null
            where id = $1 and attempts = $2 and state = 'running'""",
        task.id,
        task.attempts,
        state,
        handover,
    )
    if done != "UPDATE 1":
        raise LeaseLost(await _why_not_ours(conn, task))


async def _hold_ours(conn: Any, task: Task) -> None:
    """Locks the task's row for this transaction. Raises LeaseLost when it is not ours."""
    held = await conn.fetchval(
        """select 1 from public.task where id = $1 and attempts = $2 and state = 'running'
            for update""",
        task.id,
        task.attempts,
    )
    if held is None:
        raise LeaseLost(await _why_not_ours(conn, task))


async def _why_not_ours(conn: Any, task: Task) -> str:
    row = await conn.fetchrow("select state, attempts from public.task where id = $1", task.id)
    if row is not None and row["state"] == "running" and row["attempts"] != task.attempts:
        return lost_words("taken", None)
    return lost_words("ended", row["state"] if row is not None else None)
