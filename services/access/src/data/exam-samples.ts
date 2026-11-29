// What the samples and the results page read (task E6, second part). Separate from createData for
// the same reason as src/data/exam.ts: no worker handler is built with it. Read only: every
// function names its Brain (inBrain), runs in one transaction as hq_app, and takes parameters only.

import type { DbPool } from "../platform/types.js";
import { nameIndex } from "../work/match.js";
import { loadForMatch } from "./match.js";
import { inBrain, work } from "./tx.js";

export type FactDetail = {
  id: string;
  statement: string;
  quote: string;
  thing: string | null;
  true_from: string | null;
  true_to: string | null;
  date_basis: string | null;
  record: string;
  record_date: string | null;
  passage: string;
  context: string | null;
};

export type ThingView = {
  id: string;
  name: string;
  kind: string;
  aliases: string[];
  facts: { statement: string; quote: string | null; record: string | null }[];
};

export type CostRow = { worker: string; day: string; usd: string; steps: number };

export type Stats = {
  /** Facts the Reader wrote from records it finished, and the words of those records. */
  readerFacts: number;
  readWords: number;
  checked: number;
  verdicts: { holds: number; broken: number; not_sure: number };
  /** The cost of the workers that make facts (Reader, Checker, Matcher), in dollars as text. */
  makingCostUsd: string;
  perWorkerPerDay: CostRow[];
  /** One row per answer: the cost and the time of the steps of its task. */
  answers: { id: string; costUsd: string; ms: number }[];
};

const FACT_MAKERS = ["reader", "checker", "matcher"];

/** The exams in the order the page shows them. */
export const EXAM_ORDER = ["brain", "team", "system"] as const;

export type MarkFigures = { mark: string | null; made_up: boolean; leak: boolean };

/** One run whose marks answer questions of more than one exam. It cannot be named by one exam. */
export class MixedExamRun extends Error {
  constructor(
    readonly runId: string,
    readonly exams: string[],
  ) {
    super(`run ${runId} has marks for more than one exam (${exams.join(", ")})`);
  }
}

export function createSampleData(pool: DbPool) {
  return {
    /** Checked or Broken worker facts, with their record. A Checked fact is live; a Broken one was retired by the Checker. */
    factCandidates: (brainId: string, kind: "checked" | "broken") =>
      work(pool, (tx) =>
        inBrain(tx, brainId, () =>
          tx.query<{ claim: string; record: string }>(
            kind === "checked"
              ? `select id::text as claim, record_id::text as record from claim
                  where brain_id = $1 and origin = 'worker' and kind = 'fact' and trust = 'checked'
                    and state in ('live', 'proposed') and quote is not null and record_id is not null`
              : `select id::text as claim, record_id::text as record from claim
                  where brain_id = $1 and origin = 'worker' and kind = 'fact' and check_verdict = 'broken'
                    and quote is not null and record_id is not null`,
            [brainId],
          ),
        ),
      ),

    factDetails: (brainId: string, ids: string[]) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, () =>
          tx.query<FactDetail>(
            `select c.id::text, c.body as statement, c.quote, t.name as thing, c.true_from::text,
                    c.true_to::text, c.date_basis, r.title as record,
                    coalesce(r.doc_date, (r.file_date at time zone 'UTC')::date)::text as record_date,
                    p.body as passage, p.context
               from claim c
               join record r on r.brain_id = c.brain_id and r.id = c.record_id
               join passage p on p.id = c.passage_id
               left join thing t on t.brain_id = c.brain_id and t.id = c.about_id
              where c.brain_id = $1 and c.id = any($2::uuid[])`,
            [brainId, ids],
          ),
        ),
      ),

    /** The three pools of pairs. "apart" are near-name pairs (the name index) with no merged or suggested match. */
    pairPools: (brainId: string, shared: ReadonlySet<string>) =>
      work(pool, async (tx) => {
        const rows = await inBrain(tx, brainId, () =>
          tx.query<{ a: string; b: string; basis: string; state: string }>(
            `select a_id::text as a, b_id::text as b, basis, state from thing_match where brain_id = $1`,
            [brainId],
          ),
        );
        const input = await loadForMatch(tx, brainId, shared);
        const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
        const matched = new Set(
          rows.filter((r) => r.state !== "refused").map((r) => key(r.a, r.b)),
        );
        const live = new Set(input.things.filter((t) => t.mergedInto === null).map((t) => t.id));
        const apart = nameIndex(input.things.filter((t) => t.mergedInto === null)).pairs.filter(
          (p) => live.has(p.a) && live.has(p.b) && !matched.has(key(p.a, p.b)),
        );
        return {
          merged: rows.filter((r) => r.basis === "hard_key" && r.state === "merged"),
          suggested: rows.filter((r) => r.state === "suggested"),
          apart: apart.map((p) => ({ a: p.a, b: p.b })),
        };
      }),

    /** Things with up to `facts` of their checked facts each, for a person to judge a pair. */
    thingViews: (brainId: string, ids: string[], facts = 3) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, async () => {
          const things = await tx.query<Omit<ThingView, "facts">>(
            `select id::text, name, kind, aliases from thing where brain_id = $1 and id = any($2::uuid[])`,
            [brainId, ids],
          );
          const out: ThingView[] = [];
          for (const t of things) {
            const f = await tx.query<ThingView["facts"][number]>(
              `select c.body as statement, c.quote, r.title as record
                 from claim c left join record r on r.id = c.record_id
                where c.brain_id = $1 and c.about_id = $2 and c.state in ('live', 'proposed')
                order by c.created_at, c.id limit $3`,
              [brainId, t.id, facts],
            );
            out.push({ ...t, facts: f });
          }
          return out;
        }),
      ),

    /** Passages of records the Reader finished, with their words. */
    pieceCandidates: (brainId: string) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, () =>
          tx.query<{ passage: string; record: string; words: number }>(
            `select p.id::text as passage, p.record_id::text as record,
                    coalesce(array_length(regexp_split_to_array(btrim(p.body), '\\s+'), 1), 0)::int as words
               from passage p
              where p.brain_id = $1
                and exists (select 1 from task t where t.brain_id = $1 and t.worker = 'reader'
                               and t.state = 'done' and t.input->>'record_id' = p.record_id::text)`,
            [brainId],
          ),
        ),
      ),

    pieceDetails: (brainId: string, passageIds: string[]) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, async () => {
          const rows = await tx.query<{
            passage: string;
            record: string;
            title: string;
            date: string | null;
            body: string;
          }>(
            `select p.id::text as passage, p.record_id::text as record, r.title,
                    coalesce(r.doc_date, (r.file_date at time zone 'UTC')::date)::text as date, p.body
               from passage p join record r on r.id = p.record_id
              where p.brain_id = $1 and p.id = any($2::uuid[])`,
            [brainId, passageIds],
          );
          const facts = await tx.query<{
            passage: string;
            statement: string;
            trust: string;
            verdict: string | null;
          }>(
            `select passage_id::text as passage, body as statement, trust, check_verdict as verdict
               from claim
              where brain_id = $1 and passage_id = any($2::uuid[]) and origin = 'worker' and kind = 'fact'
              order by created_at, id`,
            [brainId, passageIds],
          );
          return { pieces: rows, facts };
        }),
      ),

    /** The numbers the results page shows from the database, other than the exam's marks. */
    stats: (brainId: string): Promise<Stats> =>
      work(pool, async (tx) => {
        const knowledge = await inBrain(tx, brainId, async () => {
          const reads = await tx.query<{ facts: string; words: string }>(
            `with done as (
               select distinct t.input->>'record_id' as record from task t
                where t.brain_id = $1 and t.worker = 'reader' and t.state = 'done')
             select (select count(*) from claim c
                      where c.brain_id = $1 and c.origin = 'worker' and c.kind = 'fact' and c.quote is not null
                        and c.record_id::text in (select record from done))::text as facts,
                    (select coalesce(sum(array_length(regexp_split_to_array(btrim(p.body), '\\s+'), 1)), 0)
                       from passage p where p.brain_id = $1 and p.record_id::text in (select record from done))::text as words`,
            [brainId],
          );
          const verdicts = await tx.query<{ verdict: string | null; trust: string; n: string }>(
            `select check_verdict as verdict, trust, count(*)::text as n from claim
              where brain_id = $1 and origin = 'worker' and kind = 'fact' and quote is not null
              group by 1, 2`,
            [brainId],
          );
          return { reads: reads[0], verdicts };
        });
        const v = { holds: 0, broken: 0, not_sure: 0 };
        let checked = 0;
        for (const r of knowledge.verdicts) {
          const n = Number(r.n);
          if (r.verdict === "holds" || r.verdict === "broken" || r.verdict === "not_sure")
            v[r.verdict] += n;
          if (r.trust === "checked") checked += n;
        }
        // Steps are not sealed per Brain, but each names its Brain.
        const making = await tx.query<{ usd: string }>(
          `select coalesce(sum(cost_usd), 0)::text as usd from run_step where brain_id = $1 and worker = any($2::text[])`,
          [brainId, FACT_MAKERS],
        );
        const perDay = await tx.query<{ worker: string; day: string; usd: string; steps: string }>(
          `select worker, to_char(at at time zone 'UTC', 'YYYY-MM-DD') as day, sum(cost_usd)::text as usd, count(*)::text as steps
             from run_step where brain_id = $1 group by 1, 2 order by 2, 1`,
          [brainId],
        );
        const answers = await inBrain(tx, brainId, () =>
          tx.query<{ id: string; usd: string; ms: string }>(
            `select a.id::text, coalesce(sum(s.cost_usd), 0)::text as usd, coalesce(sum(s.ms), 0)::text as ms
               from answer a left join run_step s on s.task_id = a.task_id
              where a.brain_id = $1 and a.ms_total is not null group by a.id order by a.created_at, a.id`,
            [brainId],
          ),
        );
        return {
          readerFacts: Number(knowledge.reads?.facts ?? 0),
          readWords: Number(knowledge.reads?.words ?? 0),
          checked,
          verdicts: v,
          makingCostUsd: making[0]?.usd ?? "0",
          perWorkerPerDay: perDay.map((r) => ({ ...r, steps: Number(r.steps) })),
          answers: answers.map((a) => ({ id: a.id, costUsd: a.usd, ms: Number(a.ms) })),
        };
      }),

    /**
     * For each exam of the Brain (brain, team, system, in that order) that has a marked run: its
     * newest marked run and the marks of it. The exam of a run is found through its marks and
     * their questions. A run whose marks span two exams is refused (MixedExamRun), not guessed.
     */
    markedRunsByExam: (brainId: string) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, async () => {
          const runs = await tx.query<{ id: string; exams: string[] }>(
            `select r.id::text, array_agg(distinct q.exam order by q.exam) as exams
               from exam_run r
               join exam_mark m on m.run_id = r.id and m.brain_id = r.brain_id
               join exam_question q on q.id = m.question_id and q.brain_id = m.brain_id
              where r.brain_id = $1
                and exists (select 1 from exam_mark k where k.run_id = r.id and k.brain_id = r.brain_id and k.mark is not null)
              group by r.id, r.started_at
              order by r.started_at desc, r.id`,
            [brainId],
          );
          const newest = new Map<string, string>();
          for (const r of runs) {
            const [only, ...more] = r.exams;
            if (only === undefined || more.length > 0) throw new MixedExamRun(r.id, r.exams);
            if (!newest.has(only)) newest.set(only, r.id);
          }
          const out: { exam: string; id: string; marks: MarkFigures[] }[] = [];
          for (const exam of EXAM_ORDER) {
            const id = newest.get(exam);
            if (!id) continue;
            const marks = await tx.query<MarkFigures>(
              `select mark, made_up, leak from exam_mark where brain_id = $1 and run_id = $2`,
              [brainId, id],
            );
            out.push({ exam, id, marks });
          }
          return out;
        }),
      ),
  };
}

export type SampleData = ReturnType<typeof createSampleData>;
