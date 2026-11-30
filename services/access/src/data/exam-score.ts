// What the exam scoreboard (exam/scoreboard.ts, task C1) reads of a run, in its own file so it does
// not touch the rest of the exam module. Same rules: every function names its Brain, runs in one
// transaction as hq_app, and takes parameters only. It reads the answers of one run, the cost and
// the "sent" step of each answer's task, and the passages that step names. It reads no true answer.

import type { DbPool } from "../platform/types.js";
import { inBrain, work } from "./tx.js";

export type ScoredAnswer = {
  /** The question's words, to match it with the question file. */
  body: string;
  ms: number | null;
  cost: number;
  /** The ids in the answer's latest "sent" step, or null when it has none or not in the shape. */
  sentIds: string[] | null;
  /** How many passages the search could be asked to give: min(asked, visible) from the step, or null for a step from before B2. */
  asked: number | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The passage ids of a "sent" step: its `message` must be `{ passages: [id, ...] }` with every id
 * a uuid. Any other shape is "no sent step" (null), never a guess from other text. The Answerer
 * writes them in `message` because `error` is cut at 500 characters.
 */
export function sentIdsOf(message: unknown): string[] | null {
  if (typeof message !== "object" || message === null) return null;
  const list = (message as { passages?: unknown }).passages;
  if (!Array.isArray(list)) return null;
  if (!list.every((id) => typeof id === "string" && UUID.test(id))) return null;
  return [...new Set((list as string[]).map((id) => id.toLowerCase()))];
}

/** min(asked, visible) from a "sent" step's message, or null when it does not carry both as whole numbers. */
export function askedOf(message: unknown): number | null {
  if (typeof message !== "object" || message === null) return null;
  const { asked, visible } = message as { asked?: unknown; visible?: unknown };
  if (!Number.isInteger(asked) || !Number.isInteger(visible)) return null;
  return Math.max(0, Math.min(asked as number, visible as number));
}

export function createScoreData(pool: DbPool) {
  return {
    /** The answers of one run of one exam: time, cost of the task's steps, and passages sent. */
    scoredAnswers: (brainId: string, runId: string, exam: string) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, async (): Promise<ScoredAnswer[]> => {
          const rows = await tx.query<{
            body: string;
            ms: number | null;
            cost: string;
            message: unknown;
          }>(
            `select q.body, a.ms_total as ms,
                    (select coalesce(sum(s.cost_usd), 0)::text from run_step s
                      where s.task_id = a.task_id) as cost,
                    (select s.message
                       from run_step s
                      where s.task_id = a.task_id and s.kind = 'note'
                        and s.verb = 'sent' and s.target = 'passages'
                      order by s.n desc limit 1) as message
               from exam_mark m
               join exam_question q on q.brain_id = m.brain_id and q.id = m.question_id
               join answer a on a.brain_id = m.brain_id and a.id = m.answer_id
              where m.brain_id = $1 and m.run_id = $2 and q.exam = $3`,
            [brainId, runId, exam],
          );
          return rows.map((r) => ({
            body: r.body,
            ms: r.ms,
            cost: Number(r.cost),
            sentIds: sentIdsOf(r.message),
            asked: askedOf(r.message),
          }));
        }),
      ),

    /** The bodies of passages, with the file name of their record, in the Brain. */
    passagesWithFile: (brainId: string, ids: string[]) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, () =>
          ids.length === 0
            ? Promise.resolve([] as { id: string; file: string | null; body: string }[])
            : tx.query<{ id: string; file: string | null; body: string }>(
                `select p.id::text, r.meta->>'file_name' as file, p.body
                   from passage p
                   join record r on r.brain_id = p.brain_id and r.id = p.record_id
                  where p.brain_id = $1 and p.id = any($2::uuid[])`,
                [brainId, ids],
              ),
        ),
      ),
  };
}
