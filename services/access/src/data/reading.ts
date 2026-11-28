// What the Reader needs from the Brain, beyond passages and claims (task E2). Each function names
// the Brain for its own statements only (inBrain). SQL takes parameters only.

import { inBrain, type Tx } from "./tx.js";

export type RecordInfo = {
  title: string;
  doc_date: string | null;
  doc_date_basis: string | null;
  /** The record service's guess: "tr", "en", or null when it had none. */
  lang: string | null;
};

/** A record of this Brain: its title and its own date. Null when the Brain has no such record. */
export async function recordInfo(
  tx: Tx,
  brainId: string,
  recordId: string,
): Promise<RecordInfo | null> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<RecordInfo>(
      `select title, doc_date::text, doc_date_basis, lang from record where brain_id = $1 and id = $2`,
      [brainId, recordId],
    );
    return rows[0] ?? null;
  });
}

/** The area codes of this Brain's kind of Brain, with their names. */
export async function sectionsOfBrain(
  tx: Tx,
  brainId: string,
): Promise<{ code: string; name: string }[]> {
  return tx.query<{ code: string; name: string }>(
    `select s.code, s.name from section s join brain b on b.kind = s.brain_kind
      where b.id = $1 order by s.pos`,
    [brainId],
  );
}

export type KeptClaim = {
  kind: string;
  passage_id: string | null;
  about_id: string | null;
  quote: string | null;
  body: string;
};

/** The claims the Reader already wrote for one record, so a second run writes no doubles. */
export async function keptOfRecord(
  tx: Tx,
  brainId: string,
  recordId: string,
): Promise<KeptClaim[]> {
  return inBrain(tx, brainId, () =>
    tx.query<KeptClaim>(
      `select kind, passage_id::text, about_id::text, quote, body from claim
        where brain_id = $1 and record_id = $2 and origin = 'worker' and worker = 'reader'
          and state in ('proposed', 'live')`,
      [brainId, recordId],
    ),
  );
}

/** A thing of this Brain by its exact name and kind. Never a merged one. Null when none. */
export async function findThing(
  tx: Tx,
  brainId: string,
  name: string,
  kind: string,
): Promise<string | null> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ id: string }>(
      `select id::text from thing
        where brain_id = $1 and name = $2 and kind = $3 and merged_into is null
        order by created_at, id limit 1`,
      [brainId, name, kind],
    );
    return rows[0]?.id ?? null;
  });
}

/** The thing by its exact name, or a new one. The Reader never merges. */
export async function findOrMakeThing(
  tx: Tx,
  brainId: string,
  input: { name: string; kind: string; section: string },
): Promise<string> {
  const found = await findThing(tx, brainId, input.name, input.kind);
  if (found) return found;
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ id: string }>(
      `insert into thing (brain_id, kind, name, section_code) values ($1, $2, $3, $4)
       returning id::text`,
      [brainId, input.kind, input.name, input.section],
    );
    const id = rows[0]?.id;
    if (!id) throw new Error("the thing was not written");
    return id;
  });
}

/** A Reader task for one record, queued by hand (pnpm engine:read). Answers its id. */
export async function queueReadTask(
  tx: Tx,
  input: { brainId: string; recordId: string; budgetUsd: string; dryRun: boolean },
): Promise<string> {
  const rows = await tx.query<{ id: string }>(
    `insert into task (brain_id, worker, kind, trigger, input, budget_usd, dry_run, state)
     values ($1, 'reader', 'research', 'hand', jsonb_build_object('record_id', $2::text), $3::numeric,
             $4, 'queued') returning id::text`,
    [input.brainId, input.recordId, input.budgetUsd, input.dryRun],
  );
  const id = rows[0]?.id;
  if (!id) throw new Error("the task was not written");
  return id;
}
