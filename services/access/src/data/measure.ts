// What the question measure reads (task Q1). Separate from createData for the same reason as
// src/data/exam-samples.ts: it reads claim, record and thing for one Brain, inside inBrain, and
// takes parameters only. It never reads the exam tables. It also queues the measure's own tasks
// and adds up what they cost (run_step).

import type { DbPool } from "../platform/types.js";
import { inBrain, work } from "./tx.js";

/** What the asker may see: the highest level and the area codes. */
export type View = { level: number; sections: string[] };

export type FactRow = {
  id: string;
  kind: string;
  statement: string;
  quote: string;
  thing: string | null;
  true_from: string | null;
  section: string;
  /** The passage the fact was read from (null: none). */
  passage_id: string | null;
  /** The record (file) the fact was read from, its name and its content hash. */
  record: string;
  file: string;
  hash: string | null;
};

const COLUMNS = `c.id::text as id, c.kind, c.body as statement, c.quote, t.name as thing,
       c.true_from::text as true_from, c.section_code as section, r.id::text as record,
       r.title as file, r.sha256 as hash, c.passage_id::text as passage_id`;
const FROM = `from claim c
  join record r on r.brain_id = c.brain_id and r.id = c.record_id
  left join thing t on t.brain_id = c.brain_id and t.id = c.about_id`;

export function createMeasureData(pool: DbPool) {
  return {
    /** The Checked, live facts of the asker's view that have a quote and a file. Drafts and gaps never. */
    candidates: (brainId: string, view: View) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, () =>
          tx.query<FactRow>(
            `select ${COLUMNS} ${FROM}
              where c.brain_id = $1 and c.origin = 'worker' and c.trust = 'checked' and c.state = 'live'
                and c.kind not in ('gap', 'guess', 'idea') and coalesce(c.quote, '') <> ''
                and c.record_id is not null and c.sensitivity <= $2 and c.section_code = any($3::text[])`,
            [brainId, view.level, view.sections],
          ),
        ),
      ),

    /** These facts, with their file. A fact that is not in the Brain is not in the answer. */
    details: (brainId: string, ids: string[]) =>
      ids.length === 0
        ? Promise.resolve([] as FactRow[])
        : work(pool, (tx) =>
            inBrain(tx, brainId, () =>
              tx.query<FactRow>(
                `select ${COLUMNS} ${FROM} where c.brain_id = $1 and c.id = any($2::uuid[])`,
                [brainId, ids],
              ),
            ),
          ),

    /** The record of each of these passages (ids and ids only; the ranks of task D4 read kinds by record). */
    recordsOfPassages: async (brainId: string, ids: string[]) =>
      new Map(
        ids.length === 0
          ? []
          : (
              await work(pool, (tx) =>
                inBrain(tx, brainId, () =>
                  tx.query<{ id: string; record_id: string }>(
                    `select p.id::text, p.record_id::text as record_id from passage p
                      where p.brain_id = $1 and p.id = any($2::uuid[])`,
                    [brainId, ids],
                  ),
                ),
              )
            ).map((r) => [r.id, r.record_id] as const),
      ),

    /**
     * The whole text of each of these records (its passages in order, joined). The split of task I1 reads it to see which
     * names and numbers a look-alike changed; only counts are ever printed from it.
     */
    textsOfRecords: async (brainId: string, ids: string[]) =>
      new Map(
        ids.length === 0
          ? []
          : (
              await work(pool, (tx) =>
                inBrain(tx, brainId, () =>
                  tx.query<{ record_id: string; text: string }>(
                    `select p.record_id::text as record_id, string_agg(p.body, ' ' order by p.id) as text
                       from passage p where p.brain_id = $1 and p.record_id = any($2::uuid[]) group by p.record_id`,
                    [brainId, ids],
                  ),
                ),
              )
            ).map((r) => [r.record_id, r.text] as const),
      ),

    /** A task of the measurer that waits to be taken. The input holds one id (rule 8). */
    queue: (brainId: string, item: string, budgetUsd: string) =>
      work(pool, async (tx) => {
        const rows = await tx.query<{ id: string }>(
          `insert into task (brain_id, worker, kind, trigger, input, budget_usd, state)
           values ($1, 'measurer', 'test', 'hand', $2::jsonb, $3::numeric, 'queued') returning id::text`,
          [brainId, JSON.stringify({ item }), budgetUsd],
        );
        const id = rows[0]?.id;
        if (!id) throw new Error("the task was not written");
        return id;
      }),

    /**
     * Why a task's meaning call (target "meaning:question") did not give a meaning: the reason on its step
     * (refused or failed). Null when there is none. The measure stops on it rather than score on words.
     */
    meaningRefusal: (taskId: string) =>
      work(pool, async (tx) => {
        const rows = await tx.query<{ error: string | null }>(
          `select error from run_step
            where task_id = $1 and target = 'meaning:question' and state in ('skipped', 'failed')
            order by n limit 1`,
          [taskId],
        );
        return rows[0] ? (rows[0].error ?? "the meaning call did not give a meaning") : null;
      }),

    /** The `timed` step of an answer task (task P2): milliseconds by part, the whole as `total`. Null when there is none. */
    timedOf: (taskId: string) =>
      work(pool, async (tx) => {
        const rows = await tx.query<{ message: Record<string, number | null> | null }>(
          "select message from run_step where task_id = $1 and verb = 'timed' order by n limit 1",
          [taskId],
        );
        return rows[0] ? { parts: rows[0].message ?? {} } : null;
      }),

    /** The money these tasks spent, in dollars as text. */
    cost: (taskIds: string[]) =>
      work(pool, async (tx) => {
        const rows = await tx.query<{ usd: string }>(
          "select coalesce(sum(cost_usd), 0)::text as usd from run_step where task_id = any($1::uuid[])",
          [taskIds],
        );
        return rows[0]?.usd ?? "0";
      }),
  };
}
export type MeasureData = ReturnType<typeof createMeasureData>;
