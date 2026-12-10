// The house beat and alarm 1 (page 7 "upkeep and order", step 4d; migration 0036).
//
// The worker loop rewrites its `house_beat` row on every tick, idle or not, with the time it last took a task. The
// file reader writes its own row (services/record). GET /api/health runs houseCheck: it reads both rows and the queue,
// works out which alarms hold now, and keeps the `alarm` log in step: a new alarm opens a row, one still there is seen
// again, one gone is closed. Everything is worked out by the database's clock, in one transaction.
//
// It reads task, worker_card, brain.hold_level3, house_beat and alarm: none holds a Brain's knowledge, so no Brain is
// named. What it gives back is codes only: no Brain, no name, no text (what leaves the house carries no content).
// SQL takes parameters only.

import { RECORD_SERVICE_WORKERS } from "@hq/contracts";
import type { Tx } from "./tx.js";

/** A part that wrote no beat for this long, while it should be awake, is silent (page 7: 15 minutes). */
export const SILENT_MINUTES = 15;

/**
 * When the loop and the file reader are kept awake: the Cron Triggers of infra/work/wrangler.jsonc and
 * infra/record/wrangler.jsonc, "*\/5 5-16 * * 1-5", weekdays 05:00 to 16:59 UTC (08:00 to 19:59 Istanbul).
 * test/house.test.ts holds the three in step. A part is expected to beat from SILENT_MINUTES after the first hour.
 */
export const AWAKE = { days: [1, 2, 3, 4, 5], fromHour: 5, toHour: 16 } as const;

/** Alarm 1's three codes. The codes of alarms 3 to 6 are not checked here yet. */
export const HOUSE_CODES = ["loop_silent", "work_untaken", "reader_silent"] as const;
export type HouseCode = (typeof HOUSE_CODES)[number];

export type HouseCheck = { ok: boolean; alarms: HouseCode[] };

/** What the database says about the house now, as ages in seconds (null: no such row). */
export type HouseFacts = {
  /** The database's clock. */
  now: Date;
  loopBeatSeconds: number | null;
  loopTookSeconds: number | null;
  readerBeatSeconds: number | null;
  /**
   * Queued tasks of the loop, due for SILENT_MINUTES or more, of a Brain that does not hold level 3 back. `noCard`: of
   * these, whose worker has no current card (the loop never takes them). `byPerson`: started by a person (ask, hand).
   */
  due: { all: number; noCard: number; byPerson: number; byPersonNoCard: number };
};

/** The loop's beat, written on every tick. `took` says whether this tick took a task. */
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
    reader_beat: number | null;
    due_all: number;
    due_no_card: number;
    due_person: number;
    due_person_no_card: number;
  }>(
    `with due as (
       select t.trigger in ('ask', 'hand') as by_person,
              not exists (select 1 from worker_card w where w.worker = t.worker and w.status = 'current') as no_card
         from task t join brain b on b.id = t.brain_id
        where t.state = 'queued' and t.wake_at <= now() - make_interval(mins => $1)
          and t.worker <> all ($2::text[]) and not b.hold_level3
     )
     select now() as now,
            (select floor(extract(epoch from now() - at))::int from house_beat where part = 'loop') as loop_beat,
            (select floor(extract(epoch from now() - took_at))::int from house_beat where part = 'loop') as loop_took,
            (select floor(extract(epoch from now() - at))::int from house_beat where part = 'reader') as reader_beat,
            (select count(*)::int from due) as due_all,
            (select count(*)::int from due where no_card) as due_no_card,
            (select count(*)::int from due where by_person) as due_person,
            (select count(*)::int from due where by_person and no_card) as due_person_no_card`,
    [SILENT_MINUTES, [...RECORD_SERVICE_WORKERS]],
  );
  const r = rows[0];
  if (!r) throw new Error("the house check read no row");
  const n = (v: number | null) => (v === null ? null : Number(v));
  return {
    now: r.now,
    loopBeatSeconds: n(r.loop_beat),
    loopTookSeconds: n(r.loop_took),
    readerBeatSeconds: n(r.reader_beat),
    due: {
      all: r.due_all,
      noCard: r.due_no_card,
      byPerson: r.due_person,
      byPersonNoCard: r.due_person_no_card,
    },
  };
}

/** Whether the loop and the reader should be beating at this moment: in AWAKE, from SILENT_MINUTES after it starts. */
export function shouldBeAwake(at: Date): boolean {
  const day = at.getUTCDay() === 0 ? 7 : at.getUTCDay();
  const minute = at.getUTCHours() * 60 + at.getUTCMinutes();
  return (
    (AWAKE.days as readonly number[]).includes(day) &&
    minute >= AWAKE.fromHour * 60 + SILENT_MINUTES &&
    minute < (AWAKE.toHour + 1) * 60
  );
}

/**
 * Which of alarm 1's cases hold. Pure: the facts in, the codes out.
 * - loop_silent, reader_silent: the part should be awake, and wrote no beat for SILENT_MINUTES, or never did.
 * - work_untaken: a task of the loop has been due for SILENT_MINUTES, and either no current card names its worker (the
 *   loop never takes such a task: the lesson of 10 Dec), or the loop took no task for SILENT_MINUTES. Out of the awake
 *   hours only a task a person started counts: the loop is woken for those, and other work waits for the morning.
 */
export function houseAlarms(f: HouseFacts): HouseCode[] {
  const silent = (seconds: number | null) => seconds === null || seconds >= SILENT_MINUTES * 60;
  const awake = shouldBeAwake(f.now);
  const out: HouseCode[] = [];
  if (awake && silent(f.loopBeatSeconds)) out.push("loop_silent");
  const due = awake ? f.due.all : f.due.byPerson;
  const noCard = awake ? f.due.noCard : f.due.byPersonNoCard;
  if (noCard > 0 || (due > 0 && silent(f.loopTookSeconds))) out.push("work_untaken");
  if (awake && silent(f.readerBeatSeconds)) out.push("reader_silent");
  return out;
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
