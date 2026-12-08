// Grades: queueing a grader task, reading the work it grades, writing the grade, and listing grades
// (docs/contracts/data.md, "Grades, gold cases, change sets"; api.md, "Grades"). Every statement names
// the Brain, so the seal decides row by row. A grade is added once and never changed.
//
// The grader sees the graded work and the rubric only. Nothing here reads the producer's steps,
// messages, handover or card instructions.

import { companyCard, type gradeScores } from "@hq/contracts";
import type { z } from "zod";
import { readCloseConfig } from "../work/close-config.js";
import { givenSite, hostOf, standing } from "../work/site-rules.js";
import { type NewStep, writeStep } from "./money.js";
import { inBrain, type Tx } from "./tx.js";

export const GRADER_WORKER = "grader";

export type GradeInput = {
  /** The graded work's task. */
  taskId: string;
  /** The graded worker, and the version of the card that made the work. */
  worker: string;
  cardN: number;
  /** Exactly one of the three forms: a report, an output, or a meeting record (the task's facts). */
  reportId?: string;
  outputId?: string;
  recordId?: string;
  /** Ignored when the grader has a current card: its budget.usd is the cap. Only a fallback before the card is synced. */
  budgetUsd?: string;
};

/** The form of a grader task's input, read back. */
export type GradeTarget =
  | { form: "report"; taskId: string; worker: string; cardN: number; id: string }
  | { form: "output"; taskId: string; worker: string; cardN: number; id: string }
  | { form: "meeting"; taskId: string; worker: string; cardN: number; id: string };

/**
 * A queued grader task for one graded output. Answers its id. Asked twice for the same output, it
 * answers the first task's id and writes nothing. It has no parent: a grade is not starved by a
 * round's cap (it is still inside the grader card's cap and the month's).
 */
export async function queueGrade(tx: Tx, brainId: string, input: GradeInput): Promise<string> {
  const forms = [input.reportId, input.outputId, input.recordId].filter((x) => x !== undefined);
  if (forms.length !== 1) {
    throw new Error("a grade names a report, an output or a meeting record, and only one of them");
  }
  const dedupe = input.reportId
    ? `grade:report:${input.reportId}`
    : input.outputId
      ? `grade:output:${input.outputId}`
      : `grade:task:${input.taskId}`;
  const card = await tx.query<{ usd: string | null }>(
    "select card->'budget'->>'usd' as usd from worker_card where worker = $1 and status = 'current'",
    [GRADER_WORKER],
  );
  const budgetUsd = card[0]?.usd ?? input.budgetUsd;
  if (!budgetUsd) throw new Error("the grader has no current card, and no budget was given");
  const body: Record<string, unknown> = {
    task_id: input.taskId,
    worker: input.worker,
    card_n: input.cardN,
  };
  if (input.reportId) body.report_id = input.reportId;
  if (input.outputId) body.output_id = input.outputId;
  if (input.recordId) body.record_id = input.recordId;
  const made = await tx.query<{ id: string }>(
    `insert into task (brain_id, worker, kind, trigger, input, budget_usd, state, dedupe)
     values ($1, $2, 'check', 'hand', $3::jsonb, $4::numeric, 'queued', $5)
     on conflict (dedupe) do nothing returning id::text`,
    [brainId, GRADER_WORKER, JSON.stringify(body), budgetUsd, dedupe],
  );
  if (made[0]) return made[0].id;
  const there = await tx.query<{ id: string }>(
    "select id::text from task where dedupe = $1 and brain_id = $2",
    [dedupe, brainId],
  );
  if (!there[0]) throw new Error("the grader task was not written");
  return there[0].id;
}

/** The card row of a worker's version, for its rubric. Null: there is none. */
export async function cardVersion(
  tx: Tx,
  worker: string,
  n: number,
): Promise<{ n: number; card: unknown } | null> {
  const rows = await tx.query<{ n: number; card: unknown }>(
    "select n, card from worker_card where worker = $1 and n = $2",
    [worker, n],
  );
  return rows[0] ?? null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The input of a grader task as one of the three forms, or the plain reason it is not. */
export function readGradeInput(input: Record<string, unknown>): GradeTarget | string {
  const id = (k: string) => (typeof input[k] === "string" && UUID.test(input[k]) ? input[k] : null);
  const taskId = id("task_id");
  const worker = typeof input.worker === "string" && input.worker !== "" ? input.worker : null;
  const cardN =
    typeof input.card_n === "number" && Number.isInteger(input.card_n) ? input.card_n : 0;
  if (!taskId || !worker || cardN < 1)
    return "the task names no graded task, worker and card version";
  const report = id("report_id");
  const output = id("output_id");
  const record = id("record_id");
  const given = [report, output, record].filter((x) => x !== null).length;
  const present = ["report_id", "output_id", "record_id"].filter((k) => input[k] !== undefined);
  if (given !== 1 || present.length !== 1) {
    return "the task names a report, an output or a meeting record, and only one of them";
  }
  const base = { taskId, worker, cardN };
  if (report) return { form: "report", ...base, id: report };
  if (output) return { form: "output", ...base, id: output };
  return { form: "meeting", ...base, id: record as string };
}

/** The words the grader reads for where a web record stands (brief R4, item 1). */
export const STANDING_WORDS = {
  own: "dosya",
  given: "verilen site",
  unconfirmed: "ad ile bulunan site, doğrulanmadı",
} as const;

export type GradedReport = {
  /** The Brain's name and the address our team gave ("adres verilmedi" when none): the work's first line. */
  about: { name: string; address: string | null };
  /** The report's level (report.sensitivity, the database's): what a call that carries it states. */
  level: 1 | 2 | 3 | 4;
  /** Each list of the body: its name, and its lines with the facts each cites. */
  lists: { name: string; lines: { text: string; facts: GradedFact[] }[] }[];
  /** Cited facts left out because of the limit. */
  factsLeftOut: number;
};
export type GradedFact = { body: string; source: string; date: string };

const LISTS = ["lead", "notable", "people", "changed", "gaps", "next"] as const;

/** The report's words and its cited facts (report_claim.used), at most maxFacts (the rest counted). Null: no such report in this Brain. */
export async function readReport(
  tx: Tx,
  brainId: string,
  reportId: string,
  maxFacts: number,
  site: { webLabel: string; sharedHosts: readonly string[] } = readCloseConfig(),
): Promise<GradedReport | null> {
  return inBrain(tx, brainId, async () => {
    const reports = await tx.query<{ body: Record<string, unknown>; level: 1 | 2 | 3 | 4 }>(
      "select body, sensitivity::int as level from report where brain_id = $1 and id = $2",
      [brainId, reportId],
    );
    const report = reports[0];
    if (!report) return null;
    const brains = await tx.query<{ name: string; card: unknown }>(
      "select name, card from brain where id = $1",
      [brainId],
    );
    const stored = companyCard.safeParse(brains[0]?.card ?? null);
    const given = givenSite(stored.success ? stored.data : null, site);
    const facts = await tx.query<{
      id: string;
      body: string;
      source: string | null;
      origin: string | null;
      url: string | null;
      trust: string;
      date: string;
    }>(
      `select c.id::text, c.body, r.title as source, r.origin, r.url, c.trust::text as trust,
              (c.created_at at time zone 'UTC')::date::text as date
         from report_claim rc
         join claim c on c.brain_id = rc.brain_id and c.id = rc.claim_id
         left join record r on r.brain_id = c.brain_id and r.id = c.record_id
        where rc.report_id = $2 and rc.brain_id = $1 and rc.used
        order by c.created_at, c.id limit $3`,
      [brainId, reportId, maxFacts],
    );
    const cited = await tx.query<{ n: string }>(
      "select count(*)::text as n from report_claim where report_id = $2 and brain_id = $1 and used",
      [brainId, reportId],
    );
    // A web record shows where it stands: our own file, the site our team gave, or a site found by name (a guess).
    const sourceOf = (f: (typeof facts)[number]): string => {
      const title = f.source ?? "no source";
      if (f.origin === null) return title;
      let where = standing(f.origin, f.url, given);
      if (where === "unconfirmed" && f.trust === "confirmed") where = "given";
      if (f.origin !== "crawl" && f.origin !== "lookup") return title;
      const host = f.url === null ? null : hostOf(f.url);
      return `${title} (${STANDING_WORDS[where]}${host === null ? "" : `: ${host}`})`;
    };
    const byId = new Map(
      facts.map((f) => [f.id, { body: f.body, source: sourceOf(f), date: f.date }]),
    );
    const lists = LISTS.map((name) => {
      const raw = report.body[name];
      const lines = (Array.isArray(raw) ? raw : raw ? [raw] : []) as {
        text?: unknown;
        claims?: unknown;
      }[];
      return {
        name,
        lines: lines.map((l) => ({
          text: String(l.text ?? ""),
          facts: (Array.isArray(l.claims) ? l.claims : [])
            .map((id) => byId.get(String(id)))
            .filter((f): f is GradedFact => f !== undefined),
        })),
      };
    });
    return {
      about: { name: brains[0]?.name ?? "", address: given?.host ?? null },
      level: report.level,
      lists,
      factsLeftOut: Math.max(0, Number(cited[0]?.n ?? 0) - facts.length),
    };
  });
}

export type GradedMeeting = {
  source: string;
  /** The text was longer than the limit and is cut. */
  sourceCut: boolean;
  facts: { kind: string; body: string; quote: string; rejected: boolean }[];
  /** Facts left out because of the limit. */
  factsLeftOut: number;
};

/**
 * A meeting record's text (its passages in order, cut at maxChars) and the facts the Debriefer task
 * wrote from it, at most maxFacts. Null: no such record in this Brain. A fact the Checker broke is left out.
 */
export async function readMeeting(
  tx: Tx,
  brainId: string,
  recordId: string,
  taskId: string,
  limits: { maxFacts: number; maxChars: number },
): Promise<GradedMeeting | null> {
  return inBrain(tx, brainId, async () => {
    const record = await tx.query<{ id: string }>(
      "select id::text from record where brain_id = $1 and id = $2",
      [brainId, recordId],
    );
    if (!record[0]) return null;
    const passages = await tx.query<{ body: string }>(
      `select body from passage where brain_id = $1 and record_id = $2
        order by page nulls first, start_char nulls first, id limit $3`,
      [brainId, recordId, 5000],
    );
    let source = "";
    for (const p of passages) {
      source += (source ? "\n" : "") + p.body;
      if (source.length > limits.maxChars) break;
    }
    const sourceCut = source.length > limits.maxChars;
    const facts = await tx.query<{
      kind: string;
      body: string;
      quote: string | null;
      passage: string | null;
      state: string;
    }>(
      `select c.kind, c.body, c.quote, p.body as passage, c.state
         from claim c left join passage p on p.brain_id = c.brain_id and p.id = c.passage_id
        where c.brain_id = $1 and c.record_id = $2 and c.task_id = $3
        order by c.created_at, c.id limit $4`,
      [brainId, recordId, taskId, limits.maxFacts],
    );
    const all = await tx.query<{ n: string }>(
      "select count(*)::text as n from claim where brain_id = $1 and record_id = $2 and task_id = $3",
      [brainId, recordId, taskId],
    );
    return {
      source: source.slice(0, limits.maxChars),
      sourceCut,
      facts: facts.map((f) => ({
        kind: f.kind,
        body: f.body,
        quote: (f.quote ?? f.passage ?? "").slice(0, 300),
        rejected: f.state === "rejected",
      })),
      factsLeftOut: Math.max(0, Number(all[0]?.n ?? 0) - facts.length),
    };
  });
}

export type Grade = {
  /** Only in a list: when the grade was written. */
  createdAt?: Date;
  id: string;
  taskId: string;
  reportId: string | null;
  outputId: string | null;
  worker: string;
  cardN: number;
  graderTaskId: string;
  scores: z.infer<typeof gradeScores>;
  total: number;
  passed: boolean;
};

type GradeRow = {
  id: string;
  task_id: string;
  report_id: string | null;
  output_id: string | null;
  worker: string;
  card_n: number;
  grader_task_id: string;
  scores: z.infer<typeof gradeScores>;
  total: string;
  passed: boolean;
};

const GRADE_COLUMNS = `id::text, task_id::text, report_id::text, output_id::text, worker, card_n,
  grader_task_id::text, scores, total::text, passed`;

const gradeOf = (r: GradeRow): Grade => ({
  id: r.id,
  taskId: r.task_id,
  reportId: r.report_id,
  outputId: r.output_id,
  worker: r.worker,
  cardN: r.card_n,
  graderTaskId: r.grader_task_id,
  scores: r.scores,
  total: Number(r.total),
  passed: r.passed,
});

/** The grade a grader task wrote, or null. */
export async function gradeOfGrader(
  tx: Tx,
  brainId: string,
  graderTaskId: string,
): Promise<Grade | null> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<GradeRow>(
      `select ${GRADE_COLUMNS} from grade where brain_id = $1 and grader_task_id = $2`,
      [brainId, graderTaskId],
    );
    return rows[0] ? gradeOf(rows[0]) : null;
  });
}

/** The newest grade of a task (`grade_task`), for the trace. Null: it has none. */
export async function gradeOfTask(tx: Tx, brainId: string, taskId: string): Promise<Grade | null> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<GradeRow>(
      `select ${GRADE_COLUMNS} from grade where brain_id = $1 and task_id = $2
        order by created_at desc, id limit 1`,
      [brainId, taskId],
    );
    return rows[0] ? gradeOf(rows[0]) : null;
  });
}

/**
 * Writes the grade, its one note step and the producer's release hook in one piece of work. A taken
 * task written again writes nothing and calls no hook (the unique grader_task_id). A hook that throws
 * rolls the grade back with it.
 */
export async function writeGrade(
  tx: Tx,
  brainId: string,
  by: { graderTaskId: string; worker: string; version: number; at: Date },
  grade: {
    taskId: string;
    reportId: string | null;
    outputId: string | null;
    worker: string;
    cardN: number;
    scores: z.infer<typeof gradeScores>;
    total: number;
    passed: boolean;
    target: string;
  },
  release: (tx: Tx, brainId: string, grade: Grade) => Promise<void>,
): Promise<{ grade: Grade; already: boolean }> {
  return inBrain(tx, brainId, async () => {
    const made = await tx.query<GradeRow>(
      `insert into grade (brain_id, task_id, report_id, output_id, worker, card_n, grader_task_id, scores, total, passed)
       values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::numeric, $10)
       on conflict (grader_task_id) do nothing returning ${GRADE_COLUMNS}`,
      [
        brainId,
        grade.taskId,
        grade.reportId,
        grade.outputId,
        grade.worker,
        grade.cardN,
        by.graderTaskId,
        JSON.stringify(grade.scores),
        grade.total,
        grade.passed,
      ],
    );
    if (!made[0]) {
      const there = await tx.query<GradeRow>(
        `select ${GRADE_COLUMNS} from grade where brain_id = $1 and grader_task_id = $2`,
        [brainId, by.graderTaskId],
      );
      if (!there[0]) throw new Error("the grade was not written");
      return { grade: gradeOf(there[0]), already: true };
    }
    const written = gradeOf(made[0]);
    const step: NewStep = {
      taskId: by.graderTaskId,
      worker: by.worker,
      workerVersion: by.version,
      kind: "note",
      verb: "scored",
      target: grade.target,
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
      message: { total: grade.total, passed: grade.passed },
      at: by.at,
    };
    await writeStep(tx, step);
    await release(tx, brainId, written);
    return { grade: written, already: false };
  });
}

/** The statement GET grades sends: the test explains this exact text. */
export const LIST_GRADES_SQL = `select ${GRADE_COLUMNS}, created_at from grade
        where brain_id = $1 and ($2::text is null or worker = $2)
          and ($3::timestamptz is null or created_at < $3)
        order by created_at desc, id desc limit $4`;

export type GradesPage = { before: Date | null; limit: number; worker: string | null };

/**
 * The Brain's grades, newest first (`grade_brain`). Null: no Brain with this slug.
 * Known limit: `before` is a moment to the millisecond and created_at keeps microseconds, so a row that shares
 * the last row's millisecond can fall between two pages. A key of (created_at, id) needs a contract change.
 * A filter on a rare worker walks the Brain's grades on grade_brain: fine at a handful of workers.
 */
export async function listGrades(tx: Tx, slug: string, page: GradesPage): Promise<Grade[] | null> {
  const brains = await tx.query<{ id: string }>("select id::text from brain where slug = $1", [
    slug,
  ]);
  const brain = brains[0];
  if (!brain) return null;
  return inBrain(tx, brain.id, async () => {
    const rows = await tx.query<GradeRow & { created_at: Date }>(LIST_GRADES_SQL, [
      brain.id,
      page.worker,
      page.before,
      page.limit,
    ]);
    return rows.map((r) => ({ ...gradeOf(r), createdAt: r.created_at }));
  });
}

/**
 * A grader task that ended failed or stopped, with no grade written: the producer's output must not stay
 * held. In one piece of work: one note step on the grader task, "not graded" with the plain reason (the
 * contract has no field for it on the grade), then the producer's release called with no grade. Does
 * nothing when the grade is there, or when the producer has no hook. A hook that throws rolls the note back.
 */
export async function giveUpGrade(
  tx: Tx,
  brainId: string,
  by: { graderTaskId: string; worker: string; version: number | null; at: Date },
  target: string,
  why: string,
  release: ((tx: Tx, brainId: string, grade: Grade | null) => Promise<void>) | undefined,
): Promise<boolean> {
  return inBrain(tx, brainId, async () => {
    const there = await tx.query<{ id: string }>(
      "select id::text from grade where brain_id = $1 and grader_task_id = $2",
      [brainId, by.graderTaskId],
    );
    if (there[0]) return false;
    await writeStep(tx, {
      taskId: by.graderTaskId,
      worker: by.worker,
      workerVersion: by.version,
      kind: "note",
      verb: "not graded",
      target,
      state: "skipped",
      model: null,
      tokensIn: null,
      tokensOut: null,
      tokensCacheRead: null,
      tokensCacheWrite: null,
      tokensCacheWrite1h: null,
      costUsd: "0",
      ms: null,
      error: why.slice(0, 500),
      message: null,
      at: by.at,
    });
    if (release) await release(tx, brainId, null);
    return true;
  });
}
