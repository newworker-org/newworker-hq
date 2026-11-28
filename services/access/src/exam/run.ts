// The exam's three commands as functions (E6): load the questions, run the exam, write the marks.
// `pnpm engine:exam` (src/cli/engine-exam.ts) calls them; so do the tests, with the fake model.
//
// The seam to the Answer worker (task E5) is fixed: one hand task for the worker "answerer" with
// the input {"question", "asked_by", "asked_as": {"level", "sections"}}, run through the loop, then
// the `answer` row whose task_id is that task, and its `answer_fact` rows. Nothing else of the
// Answer worker is used here.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { AnswerView, ExamData, FactView } from "../data/exam.js";
import { FrozenQuestion } from "../data/exam.js";
import type { Data } from "../data/index.js";
import { readLoopCard } from "../work/card.js";
import { type LoopDeps, tick } from "../work/run.js";
import { findLeaks, type Leak, prepare } from "./guard.js";
import { mixProblems, readQuestionFile } from "./questions.js";
import { scoreExam } from "./score.js";
import { readSheet, renderSheet, type SheetQuestion } from "./sheet.js";

export type ExamParts = { data: Data; exam: ExamData };
const PAGE = 500;

/** Resolves "--brain" and "--by". Says why and returns null when one is not found. */
async function who(
  { data }: ExamParts,
  slug: string,
  email: string | null,
  say: (line: string) => void,
) {
  const brain = await data.brainBySlug(slug);
  if (!brain) {
    say(`There is no Brain "${slug}".`);
    return null;
  }
  if (brain.state === "archived") {
    say(`Brain ${brain.slug} is archived.`);
    return null;
  }
  let person: { id: string; name: string } | null = null;
  if (email !== null) {
    const found = await data.personByEmail(email);
    if (!found) {
      say(`There is no person with the e-mail ${email}. Add them first: pnpm people:add`);
      return null;
    }
    person = found;
  }
  return { brain, person };
}

/**
 * pnpm engine:exam load <file> --brain <slug> --by <e-mail>. All or none. Refuses a file that is
 * not the form, that has a section code the Brain's kind of Brain does not have, or that is not
 * the spec's mix (unless anyMix, for a test). The questions are written frozen.
 */
export async function loadExam(
  parts: ExamParts,
  input: { text: string; slug: string; by: string; anyMix: boolean },
  say: (line: string) => void,
): Promise<number> {
  const read = readQuestionFile(input.text);
  if (!read.ok) {
    say("The question file is not in the form:");
    for (const p of read.problems) say(`  ${p}`);
    return 1;
  }
  const { file } = read;
  if (!input.anyMix) {
    const bad = mixProblems(file.questions);
    if (bad.length > 0) {
      say(
        "The file does not have the exam's mix (8 look-up, 4 count or sum, 4 across sources, 2 over time, 2 must refuse):",
      );
      for (const b of bad) say(`  ${b}`);
      return 1;
    }
  }
  const found = await who(parts, input.slug, input.by, say);
  if (!found?.person) return 1;
  const codes = new Set((await parts.data.sectionsOfBrain(found.brain.id)).map((s) => s.code));
  const unknown = new Set<string>();
  for (const q of file.questions) {
    for (const s of q.asked_as.sections) if (!codes.has(s)) unknown.add(s);
  }
  if (unknown.size > 0) {
    say(
      `Brain ${found.brain.slug} has no area with the code ${[...unknown].join(", ")}. Its areas: ${[...codes].join(", ")}.`,
    );
    return 1;
  }
  try {
    const done = await parts.exam.loadQuestions(
      found.brain.id,
      found.person.id,
      file.exam,
      file.questions.map((q) => ({
        kind: q.kind,
        body: q.question,
        trueAnswer: q.true_answer,
        level: q.level,
        askedAsLevel: q.asked_as.level,
        askedAsSections: q.asked_as.sections,
      })),
    );
    say(
      `Brain ${found.brain.slug}: ${done.added} questions loaded, frozen. ${done.already} were there already.`,
    );
    return 0;
  } catch (cause) {
    if (cause instanceof FrozenQuestion) {
      say(`${cause.message}. Nothing was loaded.`);
      return 1;
    }
    throw cause;
  }
}

/** The leaks in a Brain: every passage against every true answer. Empty means clean. */
export async function guardBrain(
  { exam }: Pick<ExamParts, "exam">,
  brainId: string,
  examName = "brain",
): Promise<{ leaks: Leak[]; questions: number; short: number; passages: number }> {
  const qs = await exam.questions(brainId, examName);
  const prepared = prepare(qs.map((q) => ({ id: q.id, answer: q.true_answer })));
  const leaks: Leak[] = [];
  let passages = 0;
  let after: string | null = null;
  for (;;) {
    const page = await exam.passagesPage(brainId, after, PAGE);
    if (page.length === 0) break;
    passages += page.length;
    leaks.push(...findLeaks(prepared, page));
    after = page[page.length - 1]?.id ?? null;
    if (page.length < PAGE) break;
  }
  return {
    leaks,
    questions: qs.length,
    // A true answer of fewer than five words cannot be tested word for word.
    short: prepared.filter((p) => p.windows.length === 0).length,
    passages,
  };
}

/** pnpm engine:exam guard --brain <slug>. */
export async function guardCommand(
  parts: ExamParts,
  input: { slug: string },
  say: (line: string) => void,
): Promise<number> {
  const found = await who(parts, input.slug, null, say);
  if (!found) return 1;
  const g = await guardBrain(parts, found.brain.id);
  return sayGuard(g, say);
}

function sayGuard(g: Awaited<ReturnType<typeof guardBrain>>, say: (line: string) => void): number {
  if (g.leaks.length > 0) {
    say(`LEAK: ${g.leaks.length} place(s) where a passage holds a true answer word for word:`);
    for (const l of g.leaks.slice(0, 20)) {
      say(`  question ${l.question}, passage ${l.passage}: "${l.words}"`);
    }
    return 1;
  }
  say(
    `Guard: clean. ${g.passages} passages against ${g.questions} true answers.` +
      (g.short > 0 ? ` ${g.short} answer(s) have fewer than 5 words and cannot be tested.` : ""),
  );
  return 0;
}

/** What code can say about an answer with no person: the facts it used, and whether the asker could see them. */
function codeCheck(
  task: { state: string; why: string },
  answer: AnswerView | null,
  facts: Map<string, FactView>,
  asker: { level: number; sections: string[] },
) {
  const seen = answer?.facts.filter((f) => f.use === "seen") ?? [];
  const used = answer?.facts.filter((f) => f.use === "used") ?? [];
  const outside = [...new Set([...seen, ...used].map((f) => f.claim_id))].filter((id) => {
    const f = facts.get(id);
    return !f || f.level > asker.level || !asker.sections.includes(f.section);
  });
  return {
    task: task.state,
    why: task.why,
    answered: answer !== null,
    found: answer?.found ?? null,
    known: answer?.known.length ?? 0,
    thinking: Boolean(answer?.thinking),
    facts_seen: new Set(seen.map((f) => f.claim_id)).size,
    facts_used: new Set(used.map((f) => f.claim_id)).size,
    answer_level: answer?.sensitivity ?? null,
    asker_level: asker.level,
    // Facts in the packet above the asker's level or outside the asker's areas: a sign of a leak.
    outside_view: outside,
  };
}

/** One Known sentence as text, whatever shape the Answer worker keeps it in (a string, or an object with its words). */
export function sentenceText(k: unknown): string {
  if (typeof k === "string") return k;
  if (k && typeof k === "object") {
    for (const key of ["text", "sentence", "statement", "body"]) {
      const v = (k as Record<string, unknown>)[key];
      if (typeof v === "string") return v;
    }
  }
  return JSON.stringify(k);
}

export type RunResult = { code: number; runId: string | null; sheet: string | null };

/**
 * pnpm engine:exam run --brain <slug>. The guard first: a leak refuses the run. Then one exam_run
 * with its snapshot, each question through the Answer worker as its asker, one exam_mark per
 * question with its answer and what code checked (mark empty), and the sheet file for the person.
 * "loop" holds the provider and handlers; tests give the fake model and a stand-in answerer.
 */
export async function runExam(
  parts: ExamParts,
  loop: LoopDeps,
  input: { slug: string; by: string | null; outDir: string; exam?: string },
  say: (line: string) => void,
): Promise<RunResult> {
  const none = { code: 1, runId: null, sheet: null };
  const found = await who(parts, input.slug, input.by, say);
  if (!found) return none;
  const { brain, person } = found;
  const examName = input.exam ?? "brain";
  const questions = await parts.exam.questions(brain.id, examName);
  if (questions.length === 0) {
    say(`Brain ${brain.slug} has no exam questions. Load them: pnpm engine:exam load`);
    return none;
  }
  if (!loop.handlers.answerer) {
    say("The Answer worker has no handler in this build (task E5). The exam was not run.");
    return none;
  }
  const guard = await guardBrain(parts, brain.id, examName);
  if (guard.leaks.length > 0) {
    sayGuard(guard, say);
    say("The exam was not run.");
    return none;
  }
  const row = await parts.data.currentCard("answerer");
  if (!row) {
    say("The Answer worker's card is not in the database. Run pnpm workers:sync first.");
    return none;
  }
  const budget = String(readLoopCard("answerer", row.card, row.n).budgetUsd ?? "0");
  const snapshot = await parts.exam.snapshot();
  const runId = await parts.exam.startRun(brain.id, person?.id ?? null, snapshot);
  say(`Exam run ${runId}: ${questions.length} questions.`);

  const sheetQuestions: SheetQuestion[] = [];
  for (const [i, q] of questions.entries()) {
    const asker = { level: q.asked_as_level, sections: q.asked_as_sections };
    const taskId = await parts.exam.queueAsk(brain.id, {
      question: q.body,
      askedBy: person?.id ?? null,
      level: asker.level,
      sections: asker.sections,
      budgetUsd: budget,
    });
    let result = { state: "not_taken", why: "the loop did not take the task" };
    try {
      const done = await tick(loop, taskId);
      if (done.kind === "ran") result = { state: done.state, why: done.why };
    } catch (cause) {
      result = { state: "error", why: cause instanceof Error ? cause.message : String(cause) };
    }
    const row = await parts.exam.answerOfTask(brain.id, taskId);
    // The row is made with the task; ms_total stays null until the Answer worker is done.
    const answer = row && row.ms_total !== null ? row : null;
    const ids = [...new Set(answer?.facts.map((f) => f.claim_id) ?? [])];
    const facts = new Map(
      (ids.length > 0 ? await parts.exam.factsByIds(brain.id, ids) : []).map((f) => [f.id, f]),
    );
    const check = codeCheck(result, answer, facts, asker);
    await parts.exam.writeMark(brain.id, {
      runId,
      questionId: q.id,
      answerId: answer?.id ?? null,
      codeCheck: check,
    });
    const usedIds = [
      ...new Set(answer?.facts.filter((f) => f.use === "used").map((f) => f.claim_id) ?? []),
    ];
    sheetQuestions.push({
      n: i + 1,
      id: q.id,
      kind: q.kind,
      question: q.body,
      trueAnswer: q.true_answer,
      askerMaySee: `level ${asker.level} or lower, areas ${asker.sections.join(" ") || "none"}`,
      known: (answer?.known ?? []).map(sentenceText),
      thinking: answer?.thinking ?? null,
      found: answer?.found ?? null,
      note:
        answer === null
          ? `No answer was written (task ${result.state}: ${result.why})`
          : check.outside_view.length > 0
            ? `Code found ${check.outside_view.length} fact(s) in this answer above the asker's view. Check for a leak.`
            : null,
      facts: usedIds.map((id) => {
        const f = facts.get(id);
        return {
          id,
          statement: f?.statement ?? "",
          date: f?.true_from ? `true from ${f.true_from}` : "no date",
          quote: f?.quote ?? null,
        };
      }),
    });
    say(`  ${i + 1}. ${q.kind}: ${result.state}, ${answer ? `${check.known} Known` : "no answer"}`);
  }
  await parts.exam.endRun(brain.id, runId);
  await mkdir(input.outDir, { recursive: true });
  const sheet = join(input.outDir, `exam-sheet-${runId}.yaml`);
  await writeFile(
    sheet,
    renderSheet({
      runId,
      brain: brain.slug,
      startedAt: new Date().toISOString(),
      questions: sheetQuestions,
    }),
    { mode: 0o600 },
  );
  say(`Marking sheet: ${sheet}`);
  say("It holds the true answers. Keep it out of any Brain.");
  return { code: 0, runId, sheet };
}

/**
 * pnpm engine:exam marks <file> --by <e-mail>. Writes the person's marks with who and when, then
 * the run's score. Refuses a sheet with a question unmarked, so a score is never made from a half.
 */
export async function writeMarks(
  parts: ExamParts,
  input: { file: string; by: string },
  say: (line: string) => void,
): Promise<number> {
  const read = readSheet(await readFile(input.file, "utf8"));
  if (!read.ok) {
    say("The sheet cannot be used:");
    for (const p of read.problems) say(`  ${p}`);
    return 1;
  }
  const { sheet } = read;
  const found = await who(parts, sheet.brain, input.by, say);
  if (!found?.person) return 1;
  const { brain, person } = found;
  const run = await parts.exam.run(brain.id, sheet.runId);
  if (!run) {
    say(`Run ${sheet.runId} is not in Brain ${brain.slug}.`);
    return 1;
  }
  const existing = await parts.exam.marksOfRun(brain.id, sheet.runId);
  const ids = new Set(existing.map((m) => m.question_id));
  const missing = existing.filter((m) => !sheet.rows.some((r) => r.id === m.question_id));
  const foreign = sheet.rows.filter((r) => !ids.has(r.id));
  if (missing.length > 0 || foreign.length > 0) {
    say(
      `The sheet does not match run ${sheet.runId}: ${missing.length} question(s) of the run are not in it, ${foreign.length} in it are not in the run. Nothing was written.`,
    );
    return 1;
  }
  await parts.exam.writeMarks(
    brain.id,
    sheet.runId,
    person.id,
    sheet.rows.map((r) => ({
      questionId: r.id,
      mark: r.mark,
      madeUp: r.madeUp,
      leak: r.leak,
      why: r.why,
    })),
  );
  const result = scoreExam(sheet.rows);
  await parts.exam.setScore(brain.id, sheet.runId, result.score);
  say(
    `Marks written for ${sheet.rows.length} questions. Right ${result.right}, Partly ${result.partly}, Wrong ${result.wrong}, Missed ${result.missed}.`,
  );
  say(`Score ${result.score} of ${result.questions}. The aim is ${result.aim}.`);
  if (result.madeUp > 0 || result.leaks > 0) {
    say(
      `THE EXAM FAILS: ${result.madeUp} made-up answer(s), ${result.leaks} leak(s). Whatever the score.`,
    );
  } else if (!result.passed) {
    say("The exam fails: the score is under the aim.");
  } else {
    say("The exam passes.");
  }
  return 0;
}
