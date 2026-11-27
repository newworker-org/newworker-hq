// The steps for the Live page and the strip (docs/contracts/events.md, "Live").
//
// Steps are read by their number, seq. With a cursor: every step with a number above
// (cursor - OVERLAP), so a step that got a lower number but was saved a moment late still
// comes back. The screen drops the ones it has. Without a cursor: the latest LATEST steps.
//
// run_step is not sealed per Brain for hq_app (data.md, "What the seal stops": Live shows every
// Brain to a founder), so no Brain is named here. The Brain's slug and name come from "brain",
// which holds no knowledge. The kept request and reply (run_step.message) are never read here.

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
};

// Every column but "message", by name. Never "s.*".
const STEP_COLUMNS = `s.seq::text as seq, s.task_id, s.n, s.brain_id, s.worker, s.worker_version,
  s.kind, s.verb, left(s.target, ${TEXT_CUT}) as target, s.state, s.model, s.tokens_in,
  s.tokens_out, s.tokens_cache_read, s.tokens_cache_write, s.tokens_cache_write_1h,
  s.cost_usd::text as cost_usd, s.ms,
  s.claims, left(s.error, ${TEXT_CUT}) as error, s.at, b.slug as brain_slug, b.name as brain_name`;

async function latest(tx: Tx): Promise<LiveRow[]> {
  const rows = await tx.query<LiveRow>(
    `select ${STEP_COLUMNS} from run_step s left join brain b on b.id = s.brain_id
      order by s.seq desc limit $1`,
    [LATEST],
  );
  return rows.reverse();
}

/**
 * The steps to send, in the order they were numbered, and the cursor to send with them: the
 * highest seq sent, or the one asked with when nothing is new. A cursor above every step there
 * is (a screen from before the database was made again) is answered like no cursor at all.
 */
export async function liveSteps(
  tx: Tx,
  after: string | null,
): Promise<{ rows: LiveRow[]; cursor: string }> {
  const top = await tx.query<{ seq: string }>(
    "select coalesce(max(seq), 0)::text as seq from run_step",
  );
  const highest = BigInt(top[0]?.seq ?? "0");
  if (after === null || BigInt(after) > highest) {
    const rows = await latest(tx);
    return { rows, cursor: rows.at(-1)?.seq ?? highest.toString() };
  }
  const asked = BigInt(after).toString();
  const rows = await tx.query<LiveRow>(
    `select ${STEP_COLUMNS} from run_step s left join brain b on b.id = s.brain_id
      where s.seq > $1::bigint - $2 order by s.seq limit $3`,
    [asked, OVERLAP, MOST],
  );
  const last = rows.at(-1)?.seq;
  const cursor = last !== undefined && BigInt(last) > BigInt(asked) ? last : asked;
  return { rows, cursor };
}
