// S2.2. A Brain's own limits lift: the steps that wait on them go on (plan 6, thread S2; S3-13).
//
// A step stopped at a Brain's month or a team's month waits for a person on one "spend" card (S2.1; data/money.ts,
// WAITS_AT_CAP and BRAIN_CAPS). Three things lift those limits, and each puts the steps back to their step, as a
// person's answer does (answeredItem in ./jobs.ts):
//   - a lift for this month (addLift, ./package.ts), in the same piece of work;
//   - a new package (setPackage, ./package.ts), in the same piece of work;
//   - a new month: the loop's upkeep round (work/loop.ts, newMonthRound) puts back the steps whose card was written
//     in an earlier Brain's month (the card's payload.month, the first day of the month its limit was reached in, by
//     the wrapper's clock; the month turns at midnight in config/packages.yaml's month_time_zone).
// The card is closed with the decision "lifted" and no person: the lift itself is its Geçmiş line (0057's trigger on
// package_lift), so no decision line is written twice. Each step put back writes one log line (a note, verb
// cap_lifted), and that is its Geçmiş line. A step that waits on its own cap or its round's (a number a person
// raises) is not touched: it still needs its person. If the room a lift gives is not enough, the step waits again,
// on a new card.

import type { Tx } from "./tx.js";

/** What lifted the limit, as the step's log line says it. */
export type CapLift = "lift" | "package" | "month";

const SAID: Record<CapLift, string> = {
  lift: "Went on: the Brain's limit for this month was lifted.",
  package: "Went on: the Brain has a new package.",
  month: "Went on: a new month began.",
};

/**
 * The caps each lift lifts. A lift adds to the Brain's month only: a team's month is its package's per-team number,
 * which no lift raises, so a lift leaves those steps waiting. A new package or a new month lifts both.
 */
const LIFTS: Record<CapLift, readonly string[]> = {
  lift: ["brain_month"],
  package: ["brain_month", "team"],
  month: ["brain_month", "team"],
};

/**
 * Puts back the steps that wait on a Brain's month or a team's month: in one Brain (`brainId`), or in every Brain
 * (null), and only on cards of a month before `monthFirst` (YYYY-MM-01) when it is given: the new month. A card with
 * no month counts as an old one. Returns the steps put back.
 *
 * The locks, in the order every other path takes them, so none waits in a circle and no step is left on a closed card:
 *   1. each card's own lock (`spend-item:<brain>:<cap>:<team>`, the one refuse takes in data/money.ts). A refusal
 *      that is putting a step on the card at this moment finishes first, and the next statement sees its step;
 *      a refusal that comes later finds the card closed and writes a new one;
 *   2. the waiting tasks' rows, in id order (refuse and a person's decision take a task's row first, too);
 *   3. the cards' rows.
 * Each is its own statement, so each sees what the one before it waited for.
 */
export async function liftCapWaits(
  tx: Tx,
  input: { brainId: string | null; why: CapLift; monthFirst?: string },
): Promise<string[]> {
  const caps = LIFTS[input.why];
  const found = await tx.query<{ id: string; lock: string }>(
    `select q.id::text as id,
            'spend-item:' || q.brain_id::text || ':' || (q.payload->>'cap') || ':' || coalesce(q.payload->>'team', '')
              as lock
       from queue_item q
      where q.kind = 'spend' and q.state = 'open' and q.payload->>'cap' = any($3::text[])
        and ($1::uuid is null or q.brain_id = $1::uuid)
        and ($2::text is null or coalesce(q.payload->>'month', '') < $2::text)
      order by 2`,
    [input.brainId, input.monthFirst ?? null, caps],
  );
  if (found.length === 0) return [];
  for (const lock of new Set(found.map((c) => c.lock))) {
    await tx.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [lock]);
  }
  const ids = found.map((c) => c.id);
  await tx.query(
    `select t.id from task t where t.wait_item = any($1::uuid[]) and t.state = 'person' order by t.id for update`,
    [ids],
  );
  const rows = await tx.query<{ id: string }>(
    `with cards as (
       select q.id from queue_item q where q.id = any($1::uuid[]) and q.state = 'open' order by q.id for update),
     back as (
       update task t set state = 'queued', wake_at = now(),
                         wait_reason = null, wait_since = null, wait_until = null, wait_item = null
        where t.wait_item in (select id from cards) and t.state = 'person'
       returning t.id, t.brain_id, t.worker),
     closed as (
       update queue_item q set state = 'done', decision = 'lifted', decided_at = now()
        where q.id in (select id from cards)
       returning q.id)
     insert into run_step (task_id, n, brain_id, worker, kind, verb, state, error, at)
     select b.id, (select coalesce(max(r.n), 0) + 1 from run_step r where r.task_id = b.id), b.brain_id, b.worker,
            'note', 'cap_lifted', 'ok', $2, clock_timestamp()
       from back b
     returning task_id::text as id`,
    [ids, SAID[input.why]],
  );
  return rows.map((r) => r.id);
}
