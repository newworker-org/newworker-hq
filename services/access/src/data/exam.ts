// The exam's own data module (task E6). It is separate from createData on purpose: the object
// every worker handler is built with (Data) has no function for exam_question, exam_run or
// exam_mark, so no worker tool can read a true answer. Only the exam command (src/cli/) and the
// results page make this one. test/db/exam.ts checks both halves of that.
//
// Every function names its Brain (inBrain) and runs in one transaction as hq_app. SQL takes
// parameters only.

import { randomUUID } from "node:crypto";
import type { DbPool } from "../platform/types.js";
import { quotedPassages } from "./answer.js";
import { writeAudit } from "./audit.js";
import { createScoreData } from "./exam-score.js";
import { inBrain, type Tx, work } from "./tx.js";

export type ExamKindName = "lookup" | "count" | "across" | "over_time" | "refuse";

export type QuestionRow = {
  id: string;
  exam: string;
  kind: ExamKindName;
  body: string;
  true_answer: string;
  asked_as_level: number;
  asked_as_sections: string[];
  sensitivity_stated: number;
  frozen: boolean;
};

export type NewQuestion = {
  kind: ExamKindName;
  body: string;
  trueAnswer: string;
  level: number;
  askedAsLevel: number;
  askedAsSections: string[];
};

export type AnswerView = {
  id: string;
  question: string;
  known: unknown[];
  thinking: string | null;
  found: boolean;
  ms_total: number | null;
  sensitivity: number;
  facts: { claim_id: string; use: "seen" | "used"; sentence: number | null }[];
  /** The passages the Known sentences quote, with their record's title (task S1b). */
  passages: { sentence: number; passage_id: string; quote: string; record_title: string }[];
};

export type FactView = {
  id: string;
  statement: string;
  quote: string | null;
  true_from: string | null;
  true_to: string | null;
  section: string;
  level: number;
  record: string | null;
};

export type MarkRow = {
  question_id: string;
  answer_id: string | null;
  code_check: Record<string, unknown>;
  mark: string | null;
  made_up: boolean;
  leak: boolean;
  why: string | null;
  marked_by: string | null;
  marked_at: string | null;
};

export type NewMark = {
  questionId: string;
  mark: "right" | "partly" | "wrong" | "missed";
  madeUp: boolean;
  leak: boolean;
  why: "fact_missing" | "fact_wrong" | "wording" | null;
};

/** A run that already has marks, marked again without saying so. */
export class AlreadyMarked extends Error {
  constructor(
    readonly runId: string,
    readonly marked: number,
  ) {
    super(`run ${runId} already has ${marked} mark(s)`);
  }
}

/** A question already in the Brain, frozen, that the file words the same and answers differently. */
export class FrozenQuestion extends Error {
  constructor(readonly position: number) {
    super(
      `question number ${position} of the file is already loaded and frozen, with another true answer or another asker`,
    );
  }
}

export function createExamData(pool: DbPool) {
  return {
    ...createScoreData(pool),
    /** The exam's questions of one Brain, in the order they were loaded. */
    questions: (brainId: string, exam = "brain") =>
      work(pool, (tx) => questions(tx, brainId, exam)),

    /**
     * The Known sentences of the exam's newest run (the newest run with a mark on one of the exam's
     * questions), by the question's words. Only that run: a question with no answer in it has no
     * entry, and an older run never stands in for it. Only `known`, never Thinking.
     */
    latestKnown: (brainId: string, exam: string) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, async () => {
          const runs = await tx.query<{ id: string; started_at: string }>(
            `select r.id::text, r.started_at::text
               from exam_run r
              where r.brain_id = $1 and exists (
                select 1 from exam_mark m join exam_question q
                    on q.brain_id = m.brain_id and q.id = m.question_id
                 where m.brain_id = r.brain_id and m.run_id = r.id and q.exam = $2)
              order by r.started_at desc, r.id desc limit 1`,
            [brainId, exam],
          );
          const run = runs[0] ?? null;
          if (!run) return { run, rows: [] as { body: string; known: unknown[] }[] };
          const rows = await tx.query<{ body: string; known: unknown[] }>(
            `select q.body, a.known
               from exam_mark m
               join exam_question q on q.brain_id = m.brain_id and q.id = m.question_id
               join answer a on a.brain_id = m.brain_id and a.id = m.answer_id
              where m.brain_id = $1 and m.run_id = $2 and q.exam = $3`,
            [brainId, run.id, exam],
          );
          return { run, rows };
        }),
      ),

    /**
     * Writes questions, frozen, all or none. A question already in the Brain (same exam, same
     * words) is not written again and is counted as "already".
     */
    loadQuestions: (brainId: string, personId: string, exam: string, list: NewQuestion[]) =>
      work(pool, async (tx) => {
        const have = new Map((await questions(tx, brainId, exam)).map((q) => [q.body, q]));
        let added = 0;
        let already = 0;
        for (const q of list) {
          const old = have.get(q.body);
          if (old) {
            // A frozen question is never changed by code. Another file that words it the same
            // but answers it differently is refused, not merged in silence.
            const same =
              old.kind === q.kind &&
              old.true_answer === q.trueAnswer &&
              old.asked_as_level === q.askedAsLevel &&
              old.asked_as_sections.join("\u0000") === q.askedAsSections.join("\u0000");
            if (!same) throw new FrozenQuestion(list.indexOf(q) + 1);
            already += 1;
            continue;
          }
          await inBrain(tx, brainId, () =>
            tx.query(
              `insert into exam_question (brain_id, exam, kind, body, true_answer, true_by, true_at,
                      asked_as_level, asked_as_sections, frozen, sensitivity_stated, created_at)
               values ($1, $2, $3, $4, $5, $6, clock_timestamp(), $7, $8::text[], true, $9, clock_timestamp())`,
              [
                brainId,
                exam,
                q.kind,
                q.body,
                q.trueAnswer,
                personId,
                q.askedAsLevel,
                q.askedAsSections,
                q.level,
              ],
            ),
          );
          have.set(q.body, {
            id: "",
            exam,
            kind: q.kind,
            body: q.body,
            true_answer: q.trueAnswer,
            asked_as_level: q.askedAsLevel,
            asked_as_sections: q.askedAsSections,
            sensitivity_stated: q.level,
            frozen: true,
          });
          added += 1;
        }
        return { added, already };
      }),

    /** A page of the Brain's passages for the leak guard, in id order. */
    passagesPage: (brainId: string, after: string | null, limit: number) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, () =>
          tx.query<{ id: string; body: string }>(
            `select id::text, body from passage
              where brain_id = $1 and ($2::uuid is null or id > $2::uuid)
              order by id limit $3`,
            [brainId, after, limit],
          ),
        ),
      ),

    /** The card versions and the model routes in force now: what a run used. */
    snapshot: () =>
      work(pool, async (tx) => {
        const cards = await tx.query<{ worker: string; n: number }>(
          "select worker, n from worker_card where status = 'current' order by worker",
        );
        const routes = await tx.query<{ job: string; model: string }>(
          "select job, model from model_route order by job",
        );
        return {
          cards: Object.fromEntries(cards.map((c) => [c.worker, c.n])),
          routes: Object.fromEntries(routes.map((r) => [r.job, r.model])),
        };
      }),

    startRun: (brainId: string, startedBy: string | null, snapshot: unknown) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, async () => {
          const rows = await tx.query<{ id: string }>(
            // 0039: the run keeps the sections_version it ran on.
            `insert into exam_run (brain_id, started_by, snapshot, sections_version)
             values ($1, $2, $3::jsonb, (select sections_version from brain where id = $1))
             returning id::text`,
            [brainId, startedBy, JSON.stringify(snapshot)],
          );
          const id = rows[0]?.id;
          if (!id) throw new Error("the exam run was not written");
          return id;
        }),
      ),

    /**
     * A hand task for the Answer worker, in the shape task E5 reads (ids only in the input): an
     * answer id made here, the task with {answer_id, asked_by, asked_as}, and in the same
     * transaction the `answer` row with that id (the question, found false, known empty, ms_total
     * null). The handler fills the row; ms_total null means not finished. Answers the task's id.
     */
    queueAsk: (
      brainId: string,
      input: {
        question: string;
        askedBy: string | null;
        level: number;
        sections: string[];
        budgetUsd: string;
      },
    ) =>
      work(pool, async (tx) => {
        const answerId = randomUUID();
        const rows = await tx.query<{ id: string }>(
          `insert into task (brain_id, worker, kind, trigger, asked_by, input, budget_usd, state)
           values ($1, 'answerer', 'ask', 'hand', $2, $3::jsonb, $4::numeric, 'queued')
           returning id::text`,
          [
            brainId,
            input.askedBy,
            JSON.stringify({
              answer_id: answerId,
              asked_by: input.askedBy,
              asked_as: { level: input.level, sections: input.sections },
            }),
            input.budgetUsd,
          ],
        );
        const id = rows[0]?.id;
        if (!id) throw new Error("the task was not written");
        await inBrain(tx, brainId, () =>
          tx.query(
            `insert into answer (id, brain_id, task_id, question, asked_by, known, found, ms_total, sensitivity)
             values ($1, $2, $3, $4, $5, '[]'::jsonb, false, null, 1)`,
            [answerId, brainId, id, input.question, input.askedBy],
          ),
        );
        return id;
      }),

    /** The answer a task wrote, with its answer_fact rows. Null when the task wrote none. */
    answerOfTask: (brainId: string, taskId: string) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, async (): Promise<AnswerView | null> => {
          const rows = await tx.query<Omit<AnswerView, "facts" | "passages">>(
            `select id::text, question, known, thinking, found, ms_total, sensitivity
               from answer where brain_id = $1 and task_id = $2 order by created_at desc, id limit 1`,
            [brainId, taskId],
          );
          const a = rows[0];
          if (!a) return null;
          const facts = await tx.query<AnswerView["facts"][number]>(
            `select claim_id::text, use, sentence from answer_fact
              where brain_id = $1 and answer_id = $2 order by use, sentence nulls first, claim_id`,
            [brainId, a.id],
          );
          const passages = await quotedPassages(
            tx,
            brainId,
            a.known as { n?: number; passages?: { id: string; quote: string }[] }[],
          );
          return { ...a, facts, passages };
        }),
      ),

    /** Facts by id, with what a person needs to judge a sentence that names them. */
    factsByIds: (brainId: string, ids: string[]) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, () =>
          tx.query<FactView>(
            `select c.id::text, c.body as statement, c.quote, c.true_from::text, c.true_to::text,
                    c.section_code as section, c.sensitivity as level, r.title as record
               from claim c left join record r on r.id = c.record_id
              where c.brain_id = $1 and c.id = any($2::uuid[]) order by c.id`,
            [brainId, ids],
          ),
        ),
      ),

    writeMark: (
      brainId: string,
      row: { runId: string; questionId: string; answerId: string | null; codeCheck: unknown },
    ) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, () =>
          tx.query(
            `insert into exam_mark (brain_id, run_id, question_id, answer_id, code_check)
             values ($1, $2, $3, $4, $5::jsonb)`,
            [brainId, row.runId, row.questionId, row.answerId, JSON.stringify(row.codeCheck)],
          ),
        ),
      ),

    endRun: (brainId: string, runId: string) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, () =>
          tx.query("update exam_run set ended_at = now() where brain_id = $1 and id = $2", [
            brainId,
            runId,
          ]),
        ),
      ),

    run: (brainId: string, runId: string) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, async () => {
          const rows = await tx.query<{
            id: string;
            started_at: string;
            ended_at: string | null;
            snapshot: unknown;
            score: string | null;
          }>(
            `select id::text, started_at::text, ended_at::text, snapshot, score::text
               from exam_run where brain_id = $1 and id = $2`,
            [brainId, runId],
          );
          return rows[0] ?? null;
        }),
      ),

    /** The marks of a run, in the order the questions were loaded. */
    marksOfRun: (brainId: string, runId: string) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, () =>
          tx.query<MarkRow & { body: string; kind: string }>(
            `select m.question_id::text, m.answer_id::text, m.code_check, m.mark, m.made_up, m.leak,
                    m.why, m.marked_by::text, m.marked_at::text, q.body, q.kind
               from exam_mark m join exam_question q on q.brain_id = m.brain_id and q.id = m.question_id
              where m.brain_id = $1 and m.run_id = $2 order by q.created_at, q.id`,
            [brainId, runId],
          ),
        ),
      ),

    /**
     * A person's marks, with who and when, all or none. Each mark must belong to a question of
     * this run. The run's score is written by the caller through setScore.
     */
    writeMarks: (
      brainId: string,
      runId: string,
      personId: string,
      marks: NewMark[],
      again = false,
    ) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, async () => {
          // A mark is never written over in silence. A second marking needs "again", and each
          // mark it changes is first kept in the audit trail, with who made it and when.
          const old = await tx.query<{
            question_id: string;
            mark: string;
            made_up: boolean;
            leak: boolean;
            marked_by: string | null;
            marked_at: string | null;
          }>(
            `select question_id::text, mark, made_up, leak, marked_by::text, marked_at::text
               from exam_mark where brain_id = $1 and run_id = $2 and mark is not null`,
            [brainId, runId],
          );
          if (old.length > 0 && !again) throw new AlreadyMarked(runId, old.length);
          for (const o of old) {
            await writeAudit(tx, personId, "exam.mark.again", `exam_mark:${o.question_id}`, {
              run: runId,
              old_mark: o.mark,
              old_made_up: o.made_up,
              old_leak: o.leak,
              old_by: o.marked_by,
              old_at: o.marked_at,
            });
          }
          for (const m of marks) {
            const rows = await tx.query(
              `update exam_mark set mark = $4, made_up = $5, leak = $6, why = $7,
                      marked_by = $8, marked_at = now()
                where brain_id = $1 and run_id = $2 and question_id = $3 returning 1`,
              [brainId, runId, m.questionId, m.mark, m.madeUp, m.leak, m.why, personId],
            );
            if (rows.length !== 1) {
              throw new Error(
                `question ${m.questionId} is not in run ${runId}: no mark was written`,
              );
            }
          }
        }),
      ),

    /** What code checked for each question of a run: the facts it found outside the asker's view. */
    codeChecks: (brainId: string, runId: string) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, () =>
          tx.query<{ question_id: string; code_check: { outside_view?: string[] } }>(
            `select question_id::text, code_check from exam_mark where brain_id = $1 and run_id = $2`,
            [brainId, runId],
          ),
        ),
      ),

    /** How many of a run's questions were never asked because its cap was reached or its run closed. */
    cutOfRun: (brainId: string, runId: string) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, async () => {
          const rows = await tx.query<{ cut: string; answered: string; total: string }>(
            `select count(*) filter (where code_check->>'why' like '%run cap reached%'
                           or code_check->>'why' like 'the run was closed%')::text as cut,
                    count(*) filter (where (code_check->>'answered')::boolean)::text as answered,
                    count(*)::text as total
               from exam_mark where brain_id = $1 and run_id = $2`,
            [brainId, runId],
          );
          return {
            cut: Number(rows[0]?.cut ?? 0),
            answered: Number(rows[0]?.answered ?? 0),
            total: Number(rows[0]?.total ?? 0),
          };
        }),
      ),

    setScore: (brainId: string, runId: string, score: number) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, () =>
          tx.query("update exam_run set score = $3::numeric where brain_id = $1 and id = $2", [
            brainId,
            runId,
            String(score),
          ]),
        ),
      ),
  };
}

export type ExamData = ReturnType<typeof createExamData>;

async function questions(tx: Tx, brainId: string, exam: string): Promise<QuestionRow[]> {
  return inBrain(tx, brainId, () =>
    tx.query<QuestionRow>(
      `select id::text, exam, kind, body, true_answer, asked_as_level::int, asked_as_sections,
              sensitivity_stated::int, frozen
         from exam_question where brain_id = $1 and exam = $2 order by created_at, id`,
      [brainId, exam],
    ),
  );
}
