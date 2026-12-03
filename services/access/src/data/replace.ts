// Task R20b: step (c), the replaced-fact pass, in the database (switch replace_on_write, off).
//
// Reads the facts the pass compares, the passages of a paper and the Brain's own party keys, and
// writes the marks the pure code decided. Every function names the Brain first (inBrain) and takes
// parameters only. The write reuses step (a)'s applyEndDates: both facts must be held (live, checked
// or confirmed), only empty fields are filled, the old fact stays live with its period closed.
// The run_step note holds ids, offsets, labels and codes, never quote text. Undo clears exactly what
// a run's note names, where the values still hold.

import type { FactRow, Mark, PassageText } from "../replace/types.js";
import { type AppliedEnd, applyEndDates, type EndNote, undoEndDates } from "./end-dates.js";
import { writeStep } from "./money.js";
import { ownerRead } from "./owner.js";
import { inBrain, type Tx } from "./tx.js";

/** The run_step verb of one replace run's marks; undo reads only this verb. */
export const REPLACE_VERB = "replace_applied";
/** The worker name on the replace run's task and step. */
export const REPLACE_WORKER = "replacer";

type FactSql = {
  id: string;
  about_id: string | null;
  section_code: string;
  short: string;
  quote: string;
  passage_id: string | null;
  passage_order: number | null;
  true_from: string | null;
  date_basis: string | null;
  true_to: string | null;
  replaces: string | null;
  replaced_by: boolean;
  key_kind: string | null;
  key_value: string | null;
  state: string;
  trust: string;
  record_id: string;
  title: string;
  doc_kind: string | null;
  doc_date: string | null;
  doc_date_basis: "stated" | "file" | "none" | null;
  meta: unknown;
  seen_level: number | null;
  seen_areas: string[] | null;
};

/**
 * The facts the pass compares: kind 'fact' with a quote, live, of this Brain, each with its paper.
 * `about_id` follows `merged_into` to its end (a set merged_into is a real merge; a suggested
 * thing_match is not one). A fact with no paper is left out (call: nothing to judge its owner or date by).
 * Ordered by order date (stated true_from, or assumed equal to a stated doc_date; nulls last), then id.
 */
export async function replaceFacts(tx: Tx, brainId: string): Promise<FactRow[]> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<FactSql>(
      `with recursive chain (start_id, id, depth) as (
         select t.id, t.id, 0 from thing t where t.brain_id = $1
         union all
         select ch.start_id, t.merged_into, ch.depth + 1
           from chain ch join thing t on t.id = ch.id and t.brain_id = $1
          where t.merged_into is not null and ch.depth < 32
       ),
       ends as (
         select distinct on (start_id) start_id, id from chain order by start_id, depth desc
       ),
       ordered as (
         select p.id,
                case when p.start_char is null then null
                     else (row_number() over (partition by p.record_id order by p.start_char, p.id) - 1)::int
                end as n
           from passage p where p.brain_id = $1
       )
       select c.id::text, e.id::text as about_id, c.section_code, c.short, c.quote,
              c.passage_id::text, o.n as passage_order,
              c.true_from::text, c.date_basis, c.true_to::text, c.replaces::text,
              exists (select 1 from claim n where n.brain_id = $1 and n.replaces = c.id
                         and n.state = 'live' and n.trust in ('checked', 'confirmed')) as replaced_by,
              c.key_kind, c.key_value, c.state, c.trust,
              r.id::text as record_id, r.title, r.doc_kind, r.doc_date::text, r.doc_date_basis, r.meta,
              s.level as seen_level, s.areas as seen_areas
         from claim c
         join record r on r.id = c.record_id and r.brain_id = c.brain_id
         left join ends e on e.start_id = c.about_id
         left join ordered o on o.id = c.passage_id
         left join record_seen s on s.brain_id = r.brain_id and s.record_id = r.id
        where c.brain_id = $1 and c.kind = 'fact' and c.state = 'live'
          and c.quote is not null and c.quote <> ''
        order by case
                   when c.date_basis = 'stated' then c.true_from
                   when c.date_basis = 'assumed' and r.doc_date_basis = 'stated'
                        and c.true_from = r.doc_date then c.true_from
                 end nulls last, c.id`,
      [brainId],
    );
    return rows.map((r) => ({
      id: r.id,
      aboutId: r.about_id,
      section: r.section_code,
      statement: r.short,
      quote: r.quote,
      passageId: r.passage_id,
      passageOrder: r.passage_order,
      trueFrom: r.true_from,
      dateBasis: r.date_basis,
      trueTo: r.true_to,
      replaces: r.replaces,
      replacedBy: r.replaced_by,
      keyKind: r.key_kind,
      keyValue: r.key_value,
      state: r.state,
      trust: r.trust,
      paper: {
        recordId: r.record_id,
        title: r.title,
        docKind: r.doc_kind,
        docDate: r.doc_date,
        docDateBasis: r.doc_date_basis,
        meta: r.meta,
        seenLevel: r.seen_level,
        seenAreas: r.seen_areas ?? [],
      },
    }));
  });
}

/** The passages of one paper of this Brain, in order (start_char, then id), for the quote finder. */
export async function replacePassages(
  tx: Tx,
  brainId: string,
  recordId: string,
): Promise<PassageText[]> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ id: string; body: string }>(
      `select id::text, body from passage
        where brain_id = $1 and record_id = $2
        order by start_char nulls last, id`,
      [brainId, recordId],
    );
    return rows.map((r, i) => ({ id: r.id, order: i, body: r.body }));
  });
}

/** The Brain's own party keys, as O1 builds them (load/owner.ts brainKeys, read by data/owner.ts). */
export async function replaceOwnKeys(tx: Tx, brainId: string): Promise<Set<string>> {
  return inBrain(tx, brainId, async () => (await ownerRead(tx, brainId, [])).own);
}

/** One written mark in the run's note: the applied link and where the replacing words sit. */
export type ReplaceItem = Extract<AppliedEnd, { kind: "link" }> &
  Pick<Mark, "passageId" | "start" | "end" | "status" | "scope">;

/**
 * Writes the marks of one run under its task (a task of this Brain), then one run_step with verb
 * replace_applied. The write is applyEndDates' link: both facts held, the old fact's period closed on
 * `closeOn`, the new fact's `replaces` filled only when empty. A mark naming a fact of another Brain
 * finds nothing and writes nothing. The note's counts are the caller's counts plus the write's own
 * refusals as `write_<code>` (call). Ids, offsets, labels and codes only.
 */
export async function writeReplaceMarks(
  tx: Tx,
  brainId: string,
  taskId: string,
  marks: Mark[],
  counts: Record<string, number>,
): Promise<{ applied: number; refused: Record<string, number> }> {
  const task = await tx.query<{ id: string }>(
    "select id::text from task where id = $1 and brain_id = $2",
    [taskId, brainId],
  );
  if (!task[0]) throw new Error("the task is not of this Brain: no mark was written");
  const refused: Record<string, number> = {};
  const usable = marks.filter((m) => {
    if (m.newId !== m.oldId) return true;
    refused.same_fact = (refused.same_fact ?? 0) + 1;
    return false;
  });
  const notes: EndNote[] = usable.map((m) => ({
    kind: "link",
    claim: m.newId,
    old: m.oldId,
    closeOn: m.closeOn,
  }));
  const done = await applyEndDates(tx, brainId, notes);
  for (const [k, n] of Object.entries(done.refused)) if (n > 0) refused[k] = n;
  const items: ReplaceItem[] = [];
  for (const a of done.applied) {
    if (a.kind !== "link") continue;
    const m = usable.find((x) => x.newId === a.claim && x.oldId === a.old);
    if (!m) continue;
    items.push({
      ...a,
      passageId: m.passageId,
      start: m.start,
      end: m.end,
      status: m.status,
      scope: m.scope,
    });
  }
  const noteCounts: Record<string, number> = { ...counts };
  for (const [k, n] of Object.entries(refused)) noteCounts[`write_${k}`] = n;
  await writeStep(tx, {
    taskId,
    worker: REPLACE_WORKER,
    workerVersion: null,
    kind: "action",
    verb: REPLACE_VERB,
    target: `replace ${items.length} of ${marks.length}`,
    state: "ok",
    model: null,
    tokensIn: null,
    tokensOut: null,
    tokensCacheRead: null,
    tokensCacheWrite: null,
    tokensCacheWrite1h: null,
    costUsd: "0",
    ms: null,
    error: null,
    message: { items, counts: noteCounts },
    at: new Date(),
    claims: 0,
  });
  return { applied: items.length, refused };
}

/** Undo of one replace run: clears what its replace_applied note names, where the values still hold. */
export async function undoReplace(
  tx: Tx,
  brainId: string,
  taskId: string,
): Promise<{ cleared: number; steps: number }> {
  return undoEndDates(tx, brainId, taskId, REPLACE_VERB);
}
