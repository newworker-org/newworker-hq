// Knowledge a worker reads and writes in its task's Brain (docs/contracts/worker.md, step 6).
// Each function names the Brain for its own statements only (inBrain), so the seal decides row
// by row. A worker reaches these through src/work/run.ts, bound to its task's Brain.

import type { CLAIM_SCOPES, ClaimKind, RULE_STATUSES, TIME_KINDS } from "@hq/contracts";
import { noteRoundEvents } from "./round-events.js";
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
  /** T8-3: a link (kind "relation"): its second end and its word, a key of the Brain's relation_kind list (0055). */
  toId?: string | null;
  relation?: string | null;
  /** R4.2 (0071): whom the fact is about, a rule's state, a measure or an event. Empty: not said. */
  scope?: (typeof CLAIM_SCOPES)[number] | null;
  ruleStatus?: (typeof RULE_STATUSES)[number] | null;
  timeKind?: (typeof TIME_KINDS)[number] | null;
  /** R4.3 (0075): how many people the fact counts, never who. */
  count?: number | null;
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
    if (claims.length === 0) return ids;
    // Thread M: all the claims in one statement, so the statement triggers (record_seen, the counts) run once a
    // batch, not once a fact. The ids are made here, so each claim keeps its own id in its own place; "with
    // ordinality" keeps the rows in the order given.
    for (const _ of claims) ids.push(crypto.randomUUID());
    const col = <T>(pick: (c: WorkerClaim) => T) => claims.map(pick);
    const rows = await tx.query<{ n: number }>(
      `with x as (
         select * from unnest($2::uuid[], $3::text[], $4::text[], $5::text[], $6::text[], $7::uuid[], $8::uuid[],
                              $9::uuid[], $10::date[], $11::text[], $12::text[], $13::text[], $14::text[],
                              $15::smallint[], $16::text[], $20::uuid[], $21::text[], $22::text[], $23::text[],
                              $24::text[], $25::int[])
           with ordinality as u(id, kind, section_code, short, body, record_id, passage_id, about_id, true_from,
                                date_basis, quote, key_kind, key_value, sensitivity_stated, question_code, to_id,
                                relation, scope, rule_status, time_kind, count, n)),
       kept as (
         insert into claim (id, brain_id, kind, section_code, short, body, origin, record_id,
                            passage_id, about_id, task_id, worker, worker_version, true_from,
                            date_basis, quote, trust, key_kind, key_value, sensitivity_stated,
                            question_code, to_id, relation, scope, rule_status, time_kind, count)
         select x.id, $1::uuid, x.kind, x.section_code, x.short, x.body, 'worker', x.record_id, x.passage_id,
                x.about_id, $17::uuid, $18, $19::int, x.true_from, x.date_basis, x.quote, 'draft', x.key_kind,
                x.key_value, x.sensitivity_stated, x.question_code, x.to_id, x.relation, x.scope, x.rule_status,
                x.time_kind, x.count
           from x
          where not exists (select 1 from record rr where rr.brain_id = $1 and rr.id = x.record_id
                              and rr.removed_at is not null)
          order by x.n
         returning 1)
       select count(*)::int as n from kept`,
      [
        brainId,
        ids,
        col((c) => c.kind),
        col((c) => c.section),
        col((c) => c.short),
        col((c) => c.body),
        col((c) => c.recordId ?? null),
        col((c) => c.passageId ?? null),
        col((c) => c.aboutId ?? null),
        col((c) => c.trueFrom ?? null),
        col((c) => c.dateBasis ?? null),
        col((c) => c.quote ?? null),
        col((c) => c.keyKind ?? null),
        col((c) => c.keyValue ?? null),
        col((c) => c.sensitivityStated ?? null),
        col((c) => c.questionCode ?? null),
        by.taskId,
        by.worker,
        by.version,
        col((c) => c.toId ?? null),
        col((c) => c.relation ?? null),
        col((c) => c.scope ?? null),
        col((c) => c.ruleStatus ?? null),
        col((c) => c.timeKind ?? null),
        col((c) => c.count ?? null),
      ],
    );
    // Fewer rows: a file was removed (record.removed_at). A removed file takes no new fact; the work rolls back.
    if ((rows[0]?.n ?? 0) !== claims.length)
      throw new Error("the claim was not written: its file is removed");
    // R2.1 (0068): under a research round, each fact and link is an event of the round, in the order written.
    await noteRoundEvents(
      tx,
      brainId,
      by.taskId,
      claims.flatMap((c, n) =>
        c.kind === "gap"
          ? []
          : [
              {
                kind: c.kind === "relation" ? ("link" as const) : ("fact" as const),
                claimId: ids[n] as string,
                recordId: c.recordId ?? null,
              },
            ],
      ),
    );
    // A gap is closed by a tie, never by changing it (data.md, rule 2). Both ends are in this Brain: a key says so.
    const ties = claims.flatMap((c, n) =>
      c.closesId ? [{ from: ids[n] as string, to: c.closesId }] : [],
    );
    if (ties.length > 0) {
      await tx.query(
        `insert into claim_tie (brain_id, from_id, to_id, tie)
         select $1, f, t, 'closes' from unnest($2::uuid[], $3::uuid[]) as u(f, t) on conflict do nothing`,
        [brainId, ties.map((t) => t.from), ties.map((t) => t.to)],
      );
    }
    return ids;
  });
}
