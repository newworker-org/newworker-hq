// What the Checker reads and writes in its task's Brain (docs/contracts/worker.md, "The engine's
// three workers"; spec section 3). Every statement names the Brain, so the seal decides row by
// row. The database itself refuses a verdict by the claim's own writer (migration 0006,
// claim_checker_not_writer): this module reports that refusal and never hides it.

import { coreWords, partyKey } from "../load/owner.js";
import { CAPITALS, foldSql, LATIN_FROM, LATIN_TO, latinSql, SMALLS } from "../work/fold.js";
import { NOT_PACKED } from "../work/name-fold.js";
import { noteRoundEvents } from "./round-events.js";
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
  /** The thing's id: null when the fact is about the Brain's own subject. */
  about_id: string | null;
  /** When the Reader wrote it: of two repeats, the first written is kept (R1.3). */
  created_at: string;
};

/**
 * R4.1: who the Brain is about, for the second reader's scope check: its name, the legal name read on the site, the
 * unit (company, network, group) and "this company since" (0051). Null for a sector Brain, which is about no company.
 */
export type Subject = {
  name: string;
  legal_name: string | null;
  unit: string | null;
  since: string | null;
};

export type DraftView = {
  /**
   * `date` the page's or the file's day; `page_date` the day a web page states for itself only (R4.1's "before since"
   * rule reads only that); `kind` the record's kind.
   */
  record: { title: string; date: string | null; page_date?: string | null; kind?: string } | null;
  /** R4.1: the Brain's subject. Missing or null: none is told (a sector Brain, or a caller from before R4.1). */
  subject?: Subject | null;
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
    const record = await tx.query<{
      title: string;
      date: string | null;
      page_date: string | null;
      kind: string;
    }>(
      `select title, coalesce(doc_date, (file_date at time zone 'UTC')::date)::text as date,
              doc_date::text as page_date, kind from record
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
              c.true_from::text, t.name as thing, c.about_id::text,
              to_char(c.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') as created_at
         from claim c left join thing t on t.brain_id = c.brain_id and t.id = c.about_id
        where c.brain_id = $1 and c.record_id = $2 and c.origin = 'worker'
          and not exists (select 1 from record rr where rr.brain_id = $1 and rr.id = $2 and rr.removed_at is not null)
          and c.trust = 'draft' and c.check_verdict is null
          and c.state in ('live', 'proposed')
          and c.quote is not null and c.passage_id is not null
        order by c.task_id, c.created_at, c.id`,
      [brainId, recordId],
    );
    const brain = await tx.query<Subject & { kind: string }>(
      `select name, legal_name, unit, since::text as since, kind from brain where id = $1`,
      [brainId],
    );
    const b = brain[0];
    const subject =
      b && b.kind !== "sector"
        ? { name: b.name, legal_name: b.legal_name, unit: b.unit, since: b.since }
        : null;
    return { record: record[0] ?? null, subject, passages, drafts };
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
          // R2.1 (0068): under a research round, a fact passed or thrown out is an event of the round.
          if (v.verdict === "holds" || v.verdict === "broken") {
            await noteRoundEvents(tx, brainId, by.taskId, [
              {
                kind: v.verdict === "holds" ? "passed" : "thrown",
                claimId: row.id,
                recordId: row.record_id,
              },
            ]);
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

// ---------- Task R1.3: twins merged before the check ----------

/** A thing's name packed in SQL (name-fold.ts namePacked), the letter pairs and the pattern as parameters $3 to $7. */
const PACKED_NAME = `regexp_replace(${latinSql(foldSql("t.name", 3, 4), 5, 6)}, $7, '', 'g')`;
const PACKED_PARAMS = [CAPITALS, SMALLS, LATIN_FROM, LATIN_TO, NOT_PACKED];

/** At most this many facts checked elsewhere are read for one record (call: far above a record's drafts). */
export const TWINS_READ_MAX = 5000;

export type CheckedFact = {
  id: string;
  thing: string | null;
  body: string;
  quote: string | null;
  true_from: string | null;
};

/**
 * Facts of this Brain that a Checker held in another record, about a thing whose packed name is one of `names` (or
 * about the Brain's own subject, with `noThing`), newest first. A first, generous lookup: code compares the folded
 * names after. The database packs only the Turkish letters: a name with another accent (Café) is missed here, so its
 * twin goes to the model as any fact (the safe side).
 */
export async function checkedElsewhere(
  tx: Tx,
  brainId: string,
  recordId: string,
  names: string[],
  noThing: boolean,
): Promise<CheckedFact[]> {
  if (names.length === 0 && !noThing) return [];
  return inBrain(tx, brainId, () =>
    tx.query<CheckedFact>(
      `select c.id::text, t.name as thing, c.body, c.quote, c.true_from::text
         from claim c left join thing t on t.brain_id = c.brain_id and t.id = c.about_id
        where c.brain_id = $1 and c.record_id is distinct from $2
          and c.trust = 'checked' and c.check_verdict = 'holds' and c.state in ('live', 'proposed')
          and c.quote is not null
          and ((c.about_id is null and $9::boolean) or ${PACKED_NAME} = any($8::text[]))
        order by c.created_at desc, c.id
        limit $10`,
      [brainId, recordId, ...PACKED_PARAMS, names, noThing, TWINS_READ_MAX],
    ),
  );
}

/** At most this many things are read as the company's parts (call). */
export const PARTS_READ_MAX = 2000;

/**
 * The Brain's name and the things whose packed name holds the company's own name, packed and without its company
 * form: the parts of the company are among them (twins.ts partsOf decides). Merged things are left out. No thing when
 * the name is only the sample prefix or empty.
 */
export async function companyThings(
  tx: Tx,
  brainId: string,
): Promise<{ company: string | null; things: { id: string; name: string }[] }> {
  return inBrain(tx, brainId, async () => {
    const brain = await tx.query<{ name: string; kind: string }>(
      "select name, kind from brain where id = $1",
      [brainId],
    );
    // A sector Brain is about no one company: it has no parts.
    const company = brain[0] && brain[0].kind !== "sector" ? brain[0].name : null;
    const packed =
      company !== null && partyKey(company) !== null ? coreWords(company).join("") : "";
    if (packed === "") return { company, things: [] };
    const things = await tx.query<{ id: string; name: string }>(
      `select t.id::text, t.name from thing t
        where t.brain_id = $1 and t.merged_into is null and strpos(${PACKED_NAME}, $2::text) > 0
        order by t.created_at, t.id
        limit $8`,
      [brainId, packed, ...PACKED_PARAMS, PARTS_READ_MAX],
    );
    return { company, things };
  });
}

/** The words kept as retired_reason on a repeat: the fact kept is named by its id. */
export const repeatReason = (keptId: string) =>
  `A repeat in the same source of fact ${keptId}, which was kept and checked.`;

/**
 * Retires repeats in one source before the check: state "rejected", no verdict, the reason naming the fact kept.
 * Only a draft of this Brain with no verdict yet; the fact kept must be of the same record. Answers the ids retired.
 */
export async function retireRepeats(
  tx: Tx,
  brainId: string,
  repeats: { id: string; keptId: string }[],
): Promise<string[]> {
  if (repeats.length === 0) return [];
  // A retired fact leaves its reports, as a broken one does: the Sorter's lock first (writeVerdicts).
  await lockSorterWrites(tx, brainId);
  return inBrain(tx, brainId, async () => {
    const done: string[] = [];
    for (const r of repeats) {
      const rows = await tx.query<{ id: string }>(
        `update claim c set state = 'rejected', retired_reason = $3
          where c.id = $1 and c.brain_id = $2 and c.origin = 'worker'
            and c.trust = 'draft' and c.check_verdict is null and c.state in ('live', 'proposed')
            and exists (select 1 from claim k where k.brain_id = $2 and k.id = $4 and k.id <> c.id
                         and k.record_id = c.record_id and k.state in ('live', 'proposed'))
          returning c.id::text`,
        [r.id, brainId, repeatReason(r.keptId), r.keptId],
      );
      if (rows[0]) done.push(rows[0].id);
    }
    return done;
  });
}

/**
 * Moves drafts from the company's own name to a part of it, before the check. Only a draft of this Brain with no
 * verdict yet, still on the thing it was read on (`from`, null for the Brain's own subject), never a link. Answers the
 * ids moved.
 */
export async function moveToParts(
  tx: Tx,
  brainId: string,
  moves: { claimId: string; from: string | null; to: string }[],
): Promise<string[]> {
  if (moves.length === 0) return [];
  return inBrain(tx, brainId, async () => {
    const done: string[] = [];
    for (const m of moves) {
      const rows = await tx.query<{ id: string }>(
        `update claim set about_id = $3
          where id = $1 and brain_id = $2 and origin = 'worker' and kind <> 'relation'
            and trust = 'draft' and check_verdict is null and state in ('live', 'proposed')
            and about_id is not distinct from $4::uuid
            and exists (select 1 from thing t where t.brain_id = $2 and t.id = $3 and t.merged_into is null)
          returning id::text`,
        [m.claimId, brainId, m.to, m.from],
      );
      if (rows[0]) done.push(rows[0].id);
    }
    return done;
  });
}
