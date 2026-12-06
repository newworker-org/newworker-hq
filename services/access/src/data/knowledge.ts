// Knowledge a worker reads and writes in its task's Brain (docs/contracts/worker.md, step 6).
// Each function names the Brain for its own statements only (inBrain), so the seal decides row
// by row. A worker reaches these through src/work/run.ts, bound to its task's Brain.

import type { ClaimKind } from "@hq/contracts";
import { inBrain, type Tx } from "./tx.js";

export type PassageRow = {
  id: string;
  record_id: string;
  page: number | null;
  body: string;
  /** The record service's line that places the passage: title, headings, a table's header row. */
  context: string | null;
};

/** The passages of one record of this Brain, in order. A record of another Brain, or a removed one, gives none. */
export async function passagesOf(tx: Tx, brainId: string, recordId: string): Promise<PassageRow[]> {
  return inBrain(tx, brainId, () =>
    tx.query<PassageRow>(
      `select id::text, record_id::text, page, body, context from passage
        where brain_id = $1 and record_id = $2 and not exists (select 1 from record rr where rr.brain_id = $1 and rr.id = $2 and rr.removed_at is not null)
        order by page nulls first, start_char nulls first, id`,
      [brainId, recordId],
    ),
  );
}

/** A claim as a worker writes it. Its Brain, origin, worker and task come from the run. */
export type WorkerClaim = {
  kind: ClaimKind;
  section: string;
  short: string;
  body: string;
  recordId?: string | null;
  passageId?: string | null;
  /** The source's own words, found in the passage. Needed with a passage (migration 0006). */
  quote?: string | null;
  aboutId?: string | null;
  trueFrom?: string | null;
  dateBasis?: "stated" | "relative" | "assumed" | "file" | null;
  /** A hard key the text states, in its one written form (migration 0006). Both or neither. */
  keyKind?: "email" | "tax_no" | "registry_no" | "contract_no" | null;
  keyValue?: string | null;
  /** What the writer may say about its level. An e-mail key needs 3 or more. */
  sensitivityStated?: number | null;
  /** The hole of a research round this fact answers: the question's code, like "B3" (task W4). */
  questionCode?: string | null;
  /** The gap of a research round this fact closes: a "closes" tie from this fact to it, in the same piece of work. */
  closesId?: string | null;
};

/** Writes the claims, all or none, in this Brain. Answers their ids. */
export async function writeClaims(
  tx: Tx,
  brainId: string,
  by: { taskId: string; worker: string; version: number },
  claims: WorkerClaim[],
): Promise<string[]> {
  return inBrain(tx, brainId, async () => {
    const ids: string[] = [];
    // The records are read `for share` first. Kaldır takes `for no key update` on its record, which conflicts with it:
    // so either the remove waits for this write (and its closing sweep sees these facts) or this write waits for the
    // remove and sees `removed_at`. A plain read would see the old row and leave a live fact on a removed file.
    const records = [...new Set(claims.flatMap((c) => (c.recordId ? [c.recordId] : [])))];
    if (records.length > 0) {
      const read = await tx.query<{ removed: boolean }>(
        `select removed_at is not null as removed from record
          where brain_id = $1 and id = any($2::uuid[]) order by id for share`,
        [brainId, records],
      );
      if (read.some((r) => r.removed))
        throw new Error("the claim was not written: its file is removed");
    }
    for (const c of claims) {
      const rows = await tx.query<{ id: string }>(
        `insert into claim (brain_id, kind, section_code, short, body, origin, record_id,
                            passage_id, about_id, task_id, worker, worker_version, true_from,
                            date_basis, quote, trust, key_kind, key_value, sensitivity_stated,
                            question_code)
         select $1::uuid, $2, $3, $4, $5, 'worker', $6::uuid, $7::uuid, $8::uuid, $9::uuid, $10, $11::int,
                $12::date, $13, $14, 'draft', $15, $16, $17::smallint, $18
          where not exists (select 1 from record rr where rr.brain_id = $1 and rr.id = $6::uuid
                              and rr.removed_at is not null)
         returning id::text`,
        [
          brainId,
          c.kind,
          c.section,
          c.short,
          c.body,
          c.recordId ?? null,
          c.passageId ?? null,
          c.aboutId ?? null,
          by.taskId,
          by.worker,
          by.version,
          c.trueFrom ?? null,
          c.dateBasis ?? null,
          c.quote ?? null,
          c.keyKind ?? null,
          c.keyValue ?? null,
          c.sensitivityStated ?? null,
          c.questionCode ?? null,
        ],
      );
      const id = rows[0]?.id;
      // No row: the file was removed (record.removed_at). A removed file takes no new fact; the work rolls back.
      if (!id) throw new Error("the claim was not written: its file is removed");
      ids.push(id);
      // A gap is closed by a tie, never by changing it (data.md, rule 2). Both ends are in this Brain: a key says so.
      if (c.closesId) {
        await tx.query(
          "insert into claim_tie (brain_id, from_id, to_id, tie) values ($1, $2, $3, 'closes') on conflict do nothing",
          [brainId, id, c.closesId],
        );
      }
    }
    return ids;
  });
}
