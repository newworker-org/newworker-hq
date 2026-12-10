// What the Checker reads and writes in its task's Brain (docs/contracts/worker.md, "The engine's
// three workers"; spec section 3). Every statement names the Brain, so the seal decides row by
// row. The database itself refuses a verdict by the claim's own writer (migration 0006,
// claim_checker_not_writer): this module reports that refusal and never hides it.

import { lockSorterWrites } from "./sorting.js";
import { inBrain, type Tx } from "./tx.js";

export type DraftRow = {
  id: string;
  /** The task that wrote it: one Reader batch is one task. */
  task_id: string;
  kind: string;
  short: string;
  body: string;
  quote: string;
  passage_id: string;
  true_from: string | null;
  thing: string | null;
};

export type DraftView = {
  record: { title: string; date: string | null } | null;
  /** The record's passages in order, so the nearest heading can be found above a passage. */
  passages: { id: string; page: number | null; body: string; context: string | null }[];
  drafts: DraftRow[];
};

/**
 * The record's draft claims that have no verdict yet, with the record's title and date and all
 * its passages. A claim of another Brain, or one already checked, is never in it.
 */
export async function draftsOf(tx: Tx, brainId: string, recordId: string): Promise<DraftView> {
  return inBrain(tx, brainId, async () => {
    const record = await tx.query<{ title: string; date: string | null }>(
      `select title, coalesce(doc_date, (file_date at time zone 'UTC')::date)::text as date from record
        where brain_id = $1 and id = $2 and removed_at is null`,
      [brainId, recordId],
    );
    const passages = await tx.query<{
      id: string;
      page: number | null;
      body: string;
      context: string | null;
    }>(
      `select id::text, page, body, context from passage
        where brain_id = $1 and record_id = $2 and not exists (select 1 from record rr where rr.brain_id = $1 and rr.id = $2 and rr.removed_at is not null)
        order by page nulls first, start_char nulls first, id`,
      [brainId, recordId],
    );
    const drafts = await tx.query<DraftRow>(
      `select c.id::text, c.task_id::text, c.kind, c.short, c.body, c.quote, c.passage_id::text,
              c.true_from::text, t.name as thing
         from claim c left join thing t on t.brain_id = c.brain_id and t.id = c.about_id
        where c.brain_id = $1 and c.record_id = $2 and c.origin = 'worker'
          and not exists (select 1 from record rr where rr.brain_id = $1 and rr.id = $2 and rr.removed_at is not null)
          and c.trust = 'draft' and c.check_verdict is null
          and c.state in ('live', 'proposed')
          and c.quote is not null and c.passage_id is not null
        order by c.task_id, c.created_at, c.id`,
      [brainId, recordId],
    );
    return { record: record[0] ?? null, passages, drafts };
  });
}

export type Verdict = {
  claimId: string;
  verdict: "holds" | "broken" | "not_sure";
  /** Broken: the words kept as retired_reason. Not sure: the words of the person's list item. */
  reason: string;
};

export type VerdictResult =
  | { claimId: string; ok: true }
  | { claimId: string; ok: false; why: string };

/**
 * Writes the verdict columns, one claim at a time, each in its own savepoint so one refusal does
 * not undo the others. Holds: trust "checked". Broken: state "rejected" with its reason. Not
 * sure: the claim stays a draft, and a Queue item names it (ids only in its payload).
 * Refused, with the database's own words: a claim of another Brain, or already checked, or one
 * the checker wrote itself.
 */
export async function writeVerdicts(
  tx: Tx,
  brainId: string,
  by: { taskId: string; worker: string; version: number; at: Date },
  verdicts: Verdict[],
): Promise<VerdictResult[]> {
  // A broken fact leaves its reports (claim_moves_reports, 0017), as a sorted fact does: the same lock as the Sorter's
  // writes, taken before any row, so the two never wait for each other in a ring (thread M).
  if (verdicts.some((v) => v.verdict === "broken")) await lockSorterWrites(tx, brainId);
  return inBrain(tx, brainId, async () => {
    const results: VerdictResult[] = [];
    for (const v of verdicts) {
      await tx.query("savepoint one_verdict");
      try {
        const rows = await tx.query<{ id: string; record_id: string | null }>(
          `update claim
              set trust = case when $2::text = 'holds' then 'checked' else trust end,
                  check_verdict = $2::text,
                  checked_by_worker = $3, checked_by_version = $4, checked_task_id = $5,
                  checked_at = $6,
                  state = case when $2::text = 'broken' then 'rejected' else state end,
                  retired_reason = case when $2::text = 'broken' then $7 else retired_reason end
            where id = $1 and brain_id = $8 and origin = 'worker'
              and trust = 'draft' and check_verdict is null
            returning id::text, record_id::text`,
          [v.claimId, v.verdict, by.worker, by.version, by.taskId, by.at, v.reason, brainId],
        );
        const row = rows[0];
        if (!row) {
          results.push({
            claimId: v.claimId,
            ok: false,
            why: "no draft of this Brain with that id and no verdict yet",
          });
        } else {
          if (v.verdict === "not_sure") {
            await tx.query(
              `insert into queue_item (brain_id, kind, title, payload, claim_id, record_id, task_id, worker)
               values ($1, 'approve', $2, $3::jsonb, $4, $5, $6, $7)`,
              [
                brainId,
                v.reason,
                JSON.stringify({ claim_id: row.id, record_id: row.record_id, task_id: by.taskId }),
                row.id,
                row.record_id,
                by.taskId,
                by.worker,
              ],
            );
          }
          results.push({ claimId: v.claimId, ok: true });
        }
        await tx.query("release savepoint one_verdict");
      } catch (cause) {
        await tx.query("rollback to savepoint one_verdict");
        await tx.query("release savepoint one_verdict");
        const code = (cause as { code?: string }).code;
        const text = cause instanceof Error ? cause.message : String(cause);
        results.push({
          claimId: v.claimId,
          ok: false,
          why: `the database refused it${code ? ` (${code})` : ""}: ${text}`,
        });
      }
    }
    return results;
  });
}

export type CheckSummary = {
  holds: number;
  broken: { reason: string; n: number }[];
  notSure: number;
  open: number;
};

/** What the Checker found for one record: for pnpm engine:check. */
export async function checkSummary(
  tx: Tx,
  brainId: string,
  recordId: string,
): Promise<CheckSummary> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ verdict: string | null; reason: string | null; n: string }>(
      `select check_verdict as verdict, split_part(retired_reason, ' The model says: ', 1) as reason, count(*)::text as n
         from claim
        where brain_id = $1 and record_id = $2 and origin = 'worker' and quote is not null
        group by 1, 2`,
      [brainId, recordId],
    );
    const out: CheckSummary = { holds: 0, broken: [], notSure: 0, open: 0 };
    for (const r of rows) {
      const n = Number(r.n);
      if (r.verdict === "holds") out.holds += n;
      else if (r.verdict === "broken") out.broken.push({ reason: r.reason ?? "", n });
      else if (r.verdict === "not_sure") out.notSure += n;
      else out.open += n;
    }
    return out;
  });
}

/** A queued check task for one record, with the card's money. Answers its id. */
export async function queueCheck(
  tx: Tx,
  brainId: string,
  recordId: string,
  budgetUsd: string,
): Promise<string> {
  const rows = await tx.query<{ id: string }>(
    `insert into task (brain_id, worker, kind, trigger, input, budget_usd, state)
     values ($1, 'checker', 'check', 'hand', $2::jsonb, $3::numeric, 'queued') returning id::text`,
    [brainId, JSON.stringify({ record_id: recordId }), budgetUsd],
  );
  const id = rows[0]?.id;
  if (!id) throw new Error("the task was not written");
  return id;
}
