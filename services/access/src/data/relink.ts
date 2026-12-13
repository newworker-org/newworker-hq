// Task S1.5: the link step for sources read before it was switched on. The link step (src/work/linker.ts) starts only
// as a follow-up of the Reader's claims.drafted, so a source the Reader read before config/links.yaml named its Brain
// never got a link task. These functions find those sources and queue one link task for each, by hand, the way
// pnpm engine:read queues a Reader task (reading.ts, queueReadTask). Ids and counts only: no title or text leaves here.
// Each function names the Brain for its own statements only (inBrain). SQL takes parameters only.

import type { PassageRow } from "./knowledge.js";
import { inBrain, type Tx } from "./tx.js";

/**
 * A link task in one of these states stands for its source: it waits, runs, waits for a person or the model, or is
 * done. A failed or stopped one does not (migration 0040, task_state_check): its source may be queued again.
 */
export const LINK_TASK_HOLDS = ["queued", "running", "waiting", "person", "done"] as const;

/** One source with passages and no link task that holds, with the pieces the link step would read in it. */
export type SourceToLink = { recordId: string; pieces: number };

/**
 * The Brain's sources that have passages and no link task that holds (LINK_TASK_HOLDS), oldest first. Removed sources
 * are left out. `piecesOf` counts a source's pieces from its passages, in the order the link step reads them
 * (passagesOf): the caller passes the link step's own linkPieces, so the count is the pieces the step will read.
 */
export async function sourcesToLink(
  tx: Tx,
  brainId: string,
  piecesOf: (passages: PassageRow[]) => number,
): Promise<SourceToLink[]> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<PassageRow>(
      `select p.id::text, p.record_id::text, p.page, p.body, p.context
         from record r
         join passage p on p.brain_id = r.brain_id and p.record_id = r.id
        where r.brain_id = $1 and r.removed_at is null
          and not exists (
            select 1 from task t
             where t.brain_id = r.brain_id and t.worker = 'linker'
               and t.input ->> 'record_id' = r.id::text
               and t.state = any($2::text[]))
        order by r.fetched_at, r.id, p.page nulls first, p.start_char nulls first, p.id`,
      [brainId, [...LINK_TASK_HOLDS]],
    );
    const byRecord = new Map<string, PassageRow[]>();
    for (const p of rows) {
      const list = byRecord.get(p.record_id);
      if (list) list.push(p);
      else byRecord.set(p.record_id, [p]);
    }
    return [...byRecord.entries()].map(([recordId, passages]) => ({
      recordId,
      pieces: piecesOf(passages),
    }));
  });
}

/**
 * One link task, queued by hand, for each of these sources that still has no link task that holds: trigger 'hand',
 * kind 'research' (as a hand Reader task), input {record_id}, the budget of the link step's current card. Safe to run
 * twice: a source that has a queued, running or done link task by now gets none. Null: the link step has no current
 * card with a budget, and nothing was queued. Answers the ids of the tasks it queued.
 */
export async function queueLinkTasks(
  tx: Tx,
  brainId: string,
  recordIds: string[],
): Promise<string[] | null> {
  const card = await tx.query<{ usd: string | null }>(
    `select card -> 'budget' ->> 'usd' as usd from worker_card
      where worker = 'linker' and status = 'current'`,
  );
  const usd = card[0]?.usd ?? null;
  if (usd === null || !/^\d+(\.\d+)?$/.test(usd) || /^[0.]+$/.test(usd)) return null;
  if (recordIds.length === 0) return [];
  return inBrain(tx, brainId, async () => {
    // Two runs at one moment: the second waits here, then finds the first one's tasks.
    await tx.query("select pg_advisory_xact_lock(hashtext('relink'), hashtext($1))", [brainId]);
    const rows = await tx.query<{ id: string }>(
      `insert into task (brain_id, worker, kind, trigger, input, budget_usd, state)
       select r.brain_id, 'linker', 'research', 'hand', jsonb_build_object('record_id', r.id::text),
              $3::numeric, 'queued'
         from record r
        where r.brain_id = $1 and r.id = any($2::uuid[]) and r.removed_at is null
          and exists (select 1 from passage p where p.brain_id = r.brain_id and p.record_id = r.id)
          and not exists (
            select 1 from task t
             where t.brain_id = r.brain_id and t.worker = 'linker'
               and t.input ->> 'record_id' = r.id::text
               and t.state = any($4::text[]))
       returning id::text`,
      [brainId, recordIds, usd, [...LINK_TASK_HOLDS]],
    );
    return rows.map((r) => r.id);
  });
}

/** The Brain's links (claims of kind relation) by state: proposed, live, closed, superseded, rejected (0001). */
export async function linkCounts(tx: Tx, brainId: string): Promise<Record<string, number>> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ state: string; n: number }>(
      `select state, count(*)::int as n from claim
        where brain_id = $1 and kind = 'relation' group by state`,
      [brainId],
    );
    const out: Record<string, number> = {
      proposed: 0,
      live: 0,
      closed: 0,
      superseded: 0,
      rejected: 0,
    };
    for (const r of rows) out[r.state] = r.n;
    return out;
  });
}
