// The steps for the Live page and the strip (docs/contracts/events.md, "Live").
//
// Steps are read by their number, seq. The cursor is text the screen only sends back:
// "<seq>.<count>.<task_id>.<n>". "seq" is the highest step sent, "count" how many steps had numbers
// in (seq - OVERLAP, seq] when it was made, and "task_id.n" the step at seq. On each call one statement
// counts that range again and looks the step at seq up:
//   - the same step, the same count: only the steps above seq (usually none, a few bytes);
//   - the same step, another count: a step was saved late in the range, so the range comes again and
//     the screen drops what it has by seq;
//   - the step is gone or is another one (a database made again or restored), or the cursor is above
//     every step: the latest LATEST steps, with reset, and the screen replaces its list.
// The count in the new cursor is taken in that same statement, so a step saved between two reads is
// never counted without being sent. Without a cursor: the latest LATEST steps. A cursor of digits only,
// from an older screen, is answered as before: the range behind it again, or reset when it is above
// every step.
//
// run_step is not sealed per Brain for hq_app (data.md, "What the seal stops": Live shows every
// Brain to a founder), so no Brain is named here. The Brain's slug and name come from "brain",
// which holds no knowledge. The job (F3.7) joins task twice by its primary key: the step's task,
// then its root. The kept request and reply (run_step.message) are never read here.

import type { Tx } from "./tx.js";

/** How far behind the cursor each call reads again, in step numbers. */
export const OVERLAP = 500;
/** How many steps an answer with no cursor holds: the latest ones. */
export const LATEST = 50;
/**
 * The most steps one answer holds. It must be more than OVERLAP: at most OVERLAP of them are
 * steps from behind the cursor, so every answer that is full still moves the cursor on.
 */
export const MOST = 1000;
/** Longer texts in "target" and "error" are cut to this many characters. */
export const TEXT_CUT = 500;

export type LiveRow = {
  seq: string;
  task_id: string;
  n: number;
  brain_id: string | null;
  worker: string;
  worker_version: number | null;
  kind: string;
  verb: string;
  target: string | null;
  state: string;
  model: string | null;
  tokens_in: number | null;
  tokens_out: number | null;
  tokens_cache_read: number | null;
  tokens_cache_write: number | null;
  tokens_cache_write_1h: number | null;
  cost_usd: string;
  ms: number | null;
  claims: number;
  error: string | null;
  at: Date;
  brain_slug: string | null;
  brain_name: string | null;
  reason: string | null;
  // F3.7: the job (the step's task's root) and the worker and kind of the job's first task. All null with no root.
  job_id: string | null;
  job_worker: string | null;
  job_kind: string | null;
};

// Every column but "message", by name. Never "s.*".
const STEP_COLUMNS = `s.seq::text as seq, s.task_id, s.n, s.brain_id, s.worker, s.worker_version,
  s.kind, s.verb, left(s.target, ${TEXT_CUT}) as target, s.state, s.model, s.tokens_in,
  s.tokens_out, s.tokens_cache_read, s.tokens_cache_write, s.tokens_cache_write_1h,
  s.cost_usd::text as cost_usd, s.ms,
  s.claims, left(s.error, ${TEXT_CUT}) as error, s.reason, s.at, b.slug as brain_slug, b.name as brain_name,
  j.id as job_id, j.worker as job_worker, j.kind as job_kind`;

type Cursor = { seq: string; count: number; taskId: string | null; n: number | null };

function parseCursor(text: string): Cursor {
  const [seq = "0", count, taskId, n] = text.split(".");
  return taskId === undefined
    ? { seq: BigInt(seq).toString(), count: -1, taskId: null, n: null }
    : { seq: BigInt(seq).toString(), count: Number(count), taskId, n: Number(n) };
}

type LiveRead = Partial<LiveRow> & {
  same: boolean;
  new_count: string | null;
};

/**
 * The steps to send, in the order they were numbered, the cursor to send with them, and whether the
 * screen must replace its list. All of it from one statement, so it is one picture of the saved steps.
 */
export async function liveSteps(
  tx: Tx,
  after: string | null,
): Promise<{ rows: LiveRow[]; cursor: string; reset: boolean }> {
  const asked = after === null ? null : parseCursor(after);
  // $1 seq, $2 count (-1: an old cursor, so the range always comes again), $3 task, $4 n,
  // $5 whether a cursor came at all. "same": the cursor's step is still the step at seq.
  const read = await tx.query<LiveRead>(
    `with c as (
       select $5::boolean and (
                case when $3::uuid is null then $1::bigint <= (select coalesce(max(seq), 0) from run_step)
                     else exists (select from run_step where seq = $1::bigint and task_id = $3::uuid and n = $4::int) end
              ) as same,
              (select count(*) from run_step where seq > $1::bigint - $6 and seq <= $1::bigint) as count_now
     ),
     picked as (
       select s.seq from run_step s, c
        where c.same and s.seq > case when c.count_now <> $2::bigint then $1::bigint - $6 else $1::bigint end
        order by s.seq limit $7
     ),
     latest as (
       select s.seq from run_step s, c where not c.same order by s.seq desc limit $8
     ),
     sent as (select seq from picked union all select seq from latest),
     edge as (select max(seq) as seq from sent)
     select c.same,
            (select count(*) from run_step r, edge where r.seq > edge.seq - $6 and r.seq <= edge.seq)::text as new_count,
            x.*
       from c left join (
         select ${STEP_COLUMNS}
           from sent join run_step s on s.seq = sent.seq left join brain b on b.id = s.brain_id
           left join task t on t.id = s.task_id left join task j on j.id = t.root_id
       ) x on true
      order by x.seq::bigint`,
    [
      asked?.seq ?? "0",
      asked?.count ?? -1,
      asked?.taskId ?? null,
      asked?.n ?? null,
      asked !== null,
      OVERLAP,
      MOST,
      LATEST,
    ],
  );
  const same = read[0]?.same ?? false;
  const rows = read.filter((r): r is LiveRead & LiveRow => r.seq !== null && r.seq !== undefined);
  const last = rows.at(-1);
  let cursor: string;
  if (last) cursor = `${last.seq}.${read[0]?.new_count ?? "0"}.${last.task_id}.${last.n}`;
  else if (same && asked) cursor = after ?? "0";
  else cursor = "0";
  const steps = rows.map(({ same: _same, new_count: _count, ...row }) => row as LiveRow);
  return { rows: steps, cursor, reset: asked !== null && !same };
}
