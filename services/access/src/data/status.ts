// What the worker loop and the queues are doing, as counts and times only (pnpm loop:status).
// Read only. It reads task, worker_beat and run_step, which hold no Brain's knowledge and are not sealed,
// so no Brain is named and no knowledge table is touched. It selects no name, id, address, note or text:
// only a worker name (a card's name, such as "reader"), a state, a reason code, counts and ages in seconds.
// The ages are worked out by the database's clock, in the one transaction. SQL takes parameters only.

import type { Tx } from "./tx.js";

/** A beat older than this many seconds is not counted as "a beat in the last N minutes". */
export const BEAT_WINDOW_SECONDS = 300;
/** The workers of the record service (services/record), whose queue is the file reader's. */
export const FILE_READER_WORKER = "parser";
const RESEARCH_ROOT = { worker: "research-plan", kind: "research" } as const;
const OPEN_STATES = ["queued", "running", "waiting"];
const ENDED_STATES = ["done", "failed", "stopped"];

export type LoopStatus = {
  beatWindowSeconds: number;
  /** Per worker name: how many beat rows exist, and seconds since the newest one. */
  beats: { worker: string; rows: number; secondsSince: number }[];
  /** Worker cards that are current, and queued or waiting tasks whose worker has none (the loop never takes those). */
  cards: { current: number; queuedWithout: number };
  /** Per worker name and state. */
  tasks: { worker: string; state: string; count: number }[];
  /** Queued tasks, the oldest one's age, and how many of them are due now. */
  queued: { count: number; due: number; oldestSeconds: number | null };
  /** The oldest running task's age since it was made, and whether its lease has run out. */
  oldestRunning: { ageSeconds: number; leaseRanOut: boolean } | null;
  /** Tasks made in the last hour. */
  createdLastHour: number;
  /** Tasks now done, failed or stopped that wrote a step in the last hour (a task has no end time). */
  endedLastHour: number;
  /** The last 5 failed tasks: worker, age (since the task's last step, or since it was made) and the reason code of its last step that had one. */
  failed: { worker: string; ageSeconds: number; reason: string | null }[];
  /** The file reader's queue (the worker "parser"): counts by state and the oldest queued task's age. */
  files: { states: { state: string; count: number }[]; oldestQueuedSeconds: number | null };
  /** Research rounds (root tasks): counts by state and the oldest open one's age. */
  rounds: { states: { state: string; count: number }[]; oldestOpenSeconds: number | null };
};

const secs = (n: unknown): number | null => (n === null || n === undefined ? null : Number(n));

export async function loopStatus(tx: Tx): Promise<LoopStatus> {
  const beats = await tx.query<{ worker: string; rows: number; seconds: number }>(
    `select worker, count(*)::int as rows, floor(extract(epoch from now() - max(at)))::int as seconds
       from worker_beat group by worker order by worker`,
  );
  const cards = await tx.query<{ current: number; without: number }>(
    `select (select count(*)::int from worker_card where status = 'current') as current,
            (select count(*)::int from task t where t.state in ('queued', 'waiting')
                and not exists (select 1 from worker_card w
                                 where w.worker = t.worker and w.status = 'current')) as without`,
  );
  const tasks = await tx.query<{ worker: string; state: string; count: number }>(
    `select worker, state, count(*)::int as count from task group by worker, state order by worker, state`,
  );
  const queued = await tx.query<{ count: number; due: number; oldest: number | null }>(
    `select count(*)::int as count, (count(*) filter (where wake_at <= now()))::int as due,
            floor(extract(epoch from now() - min(created_at) filter (where wake_at <= now())))::int as oldest
       from task where state = 'queued'`,
  );
  const running = await tx.query<{ age: number; ran_out: boolean }>(
    `select floor(extract(epoch from now() - created_at))::int as age,
            coalesce(lease_until < now(), false) as ran_out
       from task where state = 'running' order by created_at limit 1`,
  );
  const made = await tx.query<{ created: number }>(
    `select count(*)::int as created from task where created_at > now() - interval '1 hour'`,
  );
  const ended = await tx.query<{ ended: number }>(
    `select count(*)::int as ended from task t
      where t.state = any($1::text[])
        and t.id in (select s.task_id from run_step s where s.at > now() - interval '1 hour')`,
    [ENDED_STATES],
  );
  const failed = await tx.query<{ worker: string; age: number; reason: string | null }>(
    `select t.worker, floor(extract(epoch from now() - coalesce(l.at, t.created_at)))::int as age, r.reason
       from task t
       left join lateral (select s.at from run_step s where s.task_id = t.id order by s.n desc limit 1) l on true
       left join lateral (select s.reason from run_step s where s.task_id = t.id and s.reason is not null
                           order by s.n desc limit 1) r on true
      where t.state = 'failed'
      order by coalesce(l.at, t.created_at) desc limit 5`,
  );
  const files = await tx.query<{ state: string; count: number }>(
    `select state, count(*)::int as count from task where worker = $1 group by state order by state`,
    [FILE_READER_WORKER],
  );
  const filesOldest = await tx.query<{ oldest: number | null }>(
    `select floor(extract(epoch from now() - min(created_at)))::int as oldest
       from task where worker = $1 and state = 'queued'`,
    [FILE_READER_WORKER],
  );
  const rounds = await tx.query<{ state: string; count: number }>(
    `select state, count(*)::int as count from task
      where worker = $1 and kind = $2 and parent_id is null group by state order by state`,
    [RESEARCH_ROOT.worker, RESEARCH_ROOT.kind],
  );
  const roundsOldest = await tx.query<{ oldest: number | null }>(
    `select floor(extract(epoch from now() - min(created_at)))::int as oldest
       from task where worker = $1 and kind = $2 and parent_id is null and state = any($3::text[])`,
    [RESEARCH_ROOT.worker, RESEARCH_ROOT.kind, OPEN_STATES],
  );
  const q = queued[0];
  const run = running[0];
  return {
    cards: { current: cards[0]?.current ?? 0, queuedWithout: cards[0]?.without ?? 0 },
    beatWindowSeconds: BEAT_WINDOW_SECONDS,
    beats: beats.map((b) => ({ worker: b.worker, rows: b.rows, secondsSince: Number(b.seconds) })),
    tasks,
    queued: { count: q?.count ?? 0, due: q?.due ?? 0, oldestSeconds: secs(q?.oldest) },
    oldestRunning: run ? { ageSeconds: Number(run.age), leaseRanOut: run.ran_out } : null,
    createdLastHour: made[0]?.created ?? 0,
    endedLastHour: ended[0]?.ended ?? 0,
    failed: failed.map((f) => ({ worker: f.worker, ageSeconds: Number(f.age), reason: f.reason })),
    files: { states: files, oldestQueuedSeconds: secs(filesOldest[0]?.oldest) },
    rounds: { states: rounds, oldestOpenSeconds: secs(roundsOldest[0]?.oldest) },
  };
}
