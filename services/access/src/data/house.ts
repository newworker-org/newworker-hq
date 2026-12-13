// The house beat and alarm 1 (page 7 "upkeep and order", step 4d; migration 0036).
//
// The worker loop rewrites its `house_beat` row on every tick, idle or not, with the time it last took a task. The
// file reader writes its own row (services/record). GET /api/health runs houseCheck: it reads both rows and the queue,
// works out which alarms hold now, and keeps the `alarm` log in step: a new alarm opens a row, one still there is seen
// again, one gone is closed. Everything is worked out by the database's clock, in one transaction.
//
// It reads task, worker_card, worker_switch, brain.team_pauses (A1.3), worker_beat, brain.hold_level3, house_beat and alarm: none holds a Brain's
// knowledge, so no Brain is named. What it gives back is codes only: no Brain, no name, no text (what leaves the house carries no content).
// SQL takes parameters only.

import { RECORD_SERVICE_WORKERS } from "@hq/contracts";
import { teamFree } from "./team-pause.js";
import type { Tx } from "./tx.js";

/** A part that wrote no beat for this long, while it should be awake, is silent (page 7: 15 minutes). */
export const SILENT_MINUTES = 15;

/** Alarm 1's three codes. The codes of alarms 3 to 6 are not checked here yet. */
export const HOUSE_CODES = ["loop_silent", "work_untaken", "reader_silent"] as const;
export type HouseCode = (typeof HOUSE_CODES)[number];

export type HouseCheck = { ok: boolean; alarms: HouseCode[] };

/**
 * The workers the loop has a handler for (src/work/handlers.ts, createHandlers). The loop takes no other worker's task:
 * a task of measurer, replacer or model-try waits for a person's command, not for the loop. test/house.test.ts holds
 * this list equal to the handlers.
 */
export const LOOP_WORKERS = [
  "answerer",
  "change-apply",
  "checker",
  "duzeltici",
  "grader",
  "linker",
  "matcher",
  "reader",
  "reporter",
  "research-close",
  "research-plan",
  "resection",
  "sorter",
] as const;

/** What the database says about the house now, as ages in seconds (null: no such row). */
export type HouseFacts = {
  /** The database's clock. */
  now: Date;
  /** The newest of the loop's house beat and the beats of its running tasks (worker_beat, every 5 seconds). */
  loopBeatSeconds: number | null;
  loopTookSeconds: number | null;
  /**
   * Every slot is taken: a task of the loop wrote its worker beat in the last minute while the loop itself did not tick
   * for a minute (it ticks every few seconds, and naps only while it waits for a free slot). Due work then waits.
   */
  loopBusy: boolean;
  readerBeatSeconds: number | null;
  readerTookSeconds: number | null;
  /**
   * A file task wrote its worker beat in the last minute. The three reader runners share one row, so while one reads,
   * a stuck second runner is not seen (a known limit).
   */
  readerBusy: boolean;
  /**
   * Queued tasks, due for SILENT_MINUTES or more, whose worker is not paused, of a Brain (if any) that does not hold
   * level 3 back. `loop`: of the loop's workers; `loopNoCard`: of these, whose worker has no current card (the loop
   * never takes them). `reader`: of the record service's workers.
   */
  due: { loop: number; loopNoCard: number; reader: number };
};

/**
 * The loop's beat, written on every tick. `took`: this tick took a task, or left the work on purpose because the open
 * run's cap is reached (a cap has its own card; it is not a stuck loop).
 */
export async function writeLoopBeat(tx: Tx, took: boolean): Promise<void> {
  await tx.query(
    `insert into house_beat (part, at, took_at) values ('loop', now(), case when $1 then now() end)
     on conflict (part) do update
       set at = excluded.at, took_at = coalesce(excluded.took_at, house_beat.took_at)`,
    [took],
  );
}

export async function houseFacts(tx: Tx): Promise<HouseFacts> {
  const rows = await tx.query<{
    now: Date;
    loop_beat: number | null;
    loop_took: number | null;
    loop_busy: boolean;
    reader_beat: number | null;
    reader_took: number | null;
    reader_busy: boolean;
    due_loop: number;
    due_loop_no_card: number;
    due_reader: number;
  }>(
    `with due as (
       select t.worker = any ($2::text[]) as loop_task,
              not exists (select 1 from worker_card w where w.worker = t.worker and w.status = 'current') as no_card
         from task t left join brain b on b.id = t.brain_id
        where t.state = 'queued' and t.wake_at <= now() - make_interval(mins => $1)
          and (t.worker = any ($2::text[]) or t.worker = any ($3::text[]))
          and not coalesce(b.hold_level3, false)
          and not exists (select 1 from worker_switch s where s.worker = t.worker and s.paused)
          and ${teamFree("t")}
     ),
     beats as (
       select worker = any ($2::text[]) as loop_beat, max(at) as at from worker_beat
        where worker = any ($2::text[]) or worker = any ($3::text[]) group by 1
     ),
     house as (select part, at, took_at from house_beat)
     select now() as now,
            floor(extract(epoch from now() - greatest((select at from house where part = 'loop'),
                                                      (select at from beats where loop_beat))))::int as loop_beat,
            (select floor(extract(epoch from now() - took_at))::int from house where part = 'loop') as loop_took,
            coalesce((select at > now() - interval '1 minute' from beats where loop_beat), false)
              and coalesce((select at < now() - interval '1 minute' from house where part = 'loop'), true) as loop_busy,
            (select floor(extract(epoch from now() - at))::int from house where part = 'reader') as reader_beat,
            (select floor(extract(epoch from now() - took_at))::int from house where part = 'reader') as reader_took,
            coalesce((select at > now() - interval '1 minute' from beats where not loop_beat), false) as reader_busy,
            (select count(*)::int from due where loop_task) as due_loop,
            (select count(*)::int from due where loop_task and no_card) as due_loop_no_card,
            (select count(*)::int from due where not loop_task) as due_reader`,
    [SILENT_MINUTES, [...LOOP_WORKERS], [...RECORD_SERVICE_WORKERS]],
  );
  const r = rows[0];
  if (!r) throw new Error("the house check read no row");
  const n = (v: number | null) => (v === null ? null : Number(v));
  return {
    now: r.now,
    loopBeatSeconds: n(r.loop_beat),
    loopTookSeconds: n(r.loop_took),
    loopBusy: r.loop_busy,
    readerBeatSeconds: n(r.reader_beat),
    readerTookSeconds: n(r.reader_took),
    readerBusy: r.reader_busy,
    due: { loop: r.due_loop, loopNoCard: r.due_loop_no_card, reader: r.due_reader },
  };
}

/**
 * Which of alarm 1's cases hold. Pure: the facts in, the codes out. At any hour (task G7E): the loop and the reader
 * sleep when they have nothing to do, so silence alone is no alarm. Work that waits is.
 * - loop_silent: a task of the loop has been due for SILENT_MINUTES, and the loop wrote no beat for that long (neither
 *   its own nor one of its running tasks'), or never: neither a press nor the timer woke it.
 * - work_untaken: a task of the loop has been due for SILENT_MINUTES, and no current card names its worker (the loop
 *   never takes such a task: the lesson of 10 Dec); or the loop, not busy, took no task for SILENT_MINUTES.
 * - reader_silent: a file task has been due for SILENT_MINUTES, and the reader wrote no beat for that long, or, not
 *   busy, took none (its beat goes on in a task of its own, so a stuck reading loop shows here).
 */
export function houseAlarms(f: HouseFacts): HouseCode[] {
  const silent = (seconds: number | null) => seconds === null || seconds >= SILENT_MINUTES * 60;
  const out: HouseCode[] = [];
  if (f.due.loop > 0 && silent(f.loopBeatSeconds)) out.push("loop_silent");
  if (f.due.loopNoCard > 0 || (f.due.loop > 0 && !f.loopBusy && silent(f.loopTookSeconds)))
    out.push("work_untaken");
  if (
    f.due.reader > 0 &&
    (silent(f.readerBeatSeconds) || (!f.readerBusy && silent(f.readerTookSeconds)))
  )
    out.push("reader_silent");
  return out;
}

/** Whether the loop and the file reader have work now: a task due to be taken, or one running. */
export type DueWork = { loop: boolean; reader: boolean };

/**
 * The wake timer's question (task G7E): has the loop, or the file reader, a task it would take now, or one running?
 * The same tests as each side's take (src/data/loop.ts; services/record db.py): the worker is not paused, the Brain
 * (if any) is active, and a loop worker has a current card (the file reader's two workers have no card) and is not
 * held back by its Brain's level-3 hold (the loop takes with waitWhenHeld, src/work/run.ts). A running task counts only
 * with a lease: a task written running with none (model:try) is never taken again and must not keep the loop up. A running task counts, so a long reading keeps its container up. A task that waits for a
 * person, its money or its time does not. One small read of the task table (task_due), no Brain named.
 */
export async function dueWork(tx: Tx): Promise<DueWork> {
  const rows = await tx.query<{ loop: boolean; reader: boolean }>(
    `with due as (
       select t.worker = any ($1::text[]) as loop_task from task t
        where (t.worker = any ($1::text[]) or t.worker = any ($2::text[]))
          and ((t.state = 'queued' and t.wake_at <= now())
            or (t.state = 'running' and t.lease_until is not null))
          and (not t.worker = any ($1::text[])
               or exists (select 1 from worker_card w where w.worker = t.worker and w.status = 'current'))
          and not (t.worker = any ($1::text[]) and exists (
                select 1 from brain b where b.id = t.brain_id and b.hold_level3
                   and exists (select 1 from worker_card w where w.worker = t.worker and w.status = 'current'
                                  and w.card ->> 'job' is not null and w.card ->> 'job' <> 'meaning')))
          and not exists (select 1 from worker_switch s where s.worker = t.worker and s.paused)
          -- A1.3: a paused team's steps keep nothing up, except one running on a live lease, so it can end
          -- cleanly. A dead runner's step waits like the rest until the team runs again.
          and ((t.state = 'running' and t.lease_until > now()) or ${teamFree("t")})
          and not exists (select 1 from brain b where b.id = t.brain_id and b.life <> 'active')
     )
     select exists (select 1 from due where loop_task) as loop,
            exists (select 1 from due where not loop_task) as reader`,
    [[...LOOP_WORKERS], [...RECORD_SERVICE_WORKERS]],
  );
  const r = rows[0];
  return { loop: r?.loop === true, reader: r?.reader === true };
}

/**
 * Keeps the alarm log in step with alarm 1's codes that hold now: opens a row for each that is new, sees again each one
 * that is still there, closes each of alarm 1's that is gone. Two checks at once cannot open the same alarm twice: the
 * database keeps one open row a code (alarm_one_open), and "on conflict do nothing" lets the second one pass.
 */
export async function keepAlarmLog(tx: Tx, alarms: readonly HouseCode[]): Promise<void> {
  const gone = HOUSE_CODES.filter((c) => !alarms.includes(c));
  if (gone.length > 0) {
    await tx.query(
      `update alarm set closed_at = greatest(now(), last_seen_at) where closed_at is null and code = any($1::text[])`,
      [gone],
    );
  }
  if (alarms.length > 0) {
    await tx.query(
      `update alarm set seen = seen + 1, last_seen_at = greatest(now(), last_seen_at)
        where closed_at is null and code = any($1::text[])`,
      [[...alarms]],
    );
    await tx.query(
      `insert into alarm (code) select unnest($1::text[])
       on conflict (code) where closed_at is null do nothing`,
      [[...alarms]],
    );
  }
}

/**
 * The health check: reads the facts, judges alarm 1 and keeps the log. `judge` false (not production): the database is
 * read, and no alarm is judged or written.
 */
export async function houseCheck(tx: Tx, judge: boolean): Promise<HouseCheck> {
  const facts = await houseFacts(tx);
  if (!judge) return { ok: true, alarms: [] };
  const alarms = houseAlarms(facts);
  await keepAlarmLog(tx, alarms);
  return { ok: alarms.length === 0, alarms };
}
