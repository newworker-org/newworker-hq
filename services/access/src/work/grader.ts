// The grader (job score; workers/grader.yaml). It scores one final output against the rubric of the card
// that made it, one item at a time, and writes one grade. The model gives each item 0, 1 or 2 with a reason
// first; the total and the pass are made here. It sees the rubric and the output only: never the producer's
// steps, messages, handover or card instructions. The work is data between the DATA lines (repository rule 7).
//
// The grade, its note step and the producer's release hook are written in one piece of work, so a producer's
// item reaches Bekleyen only when its grade is there (docs/contracts/api.md, "Grades").

import type { Grade } from "../data/grades.js";
import type { Data } from "../data/index.js";
import type { Tx } from "../data/tx.js";
import { readLoopCard } from "./card.js";
import { readCloseConfig } from "./close-config.js";
import type { GraderConfig } from "./grader-config.js";
import {
  gradeRequest,
  NOT_IN_FORM,
  newFence,
  passedAt,
  readGrades,
  totalOf,
} from "./grader-rules.js";
import { askForText } from "./reply.js";
import type { Handler, LoopTask } from "./run.js";

/**
 * What a producer does in the grade's own piece of work, by worker: puts its item in Bekleyen. With a grade
 * when it was written; with null when the grader task ended failed or stopped (a bad reply twice, a refused
 * budget, the seconds, a missing card): the output is released anyway, marked not graded by the grader task's
 * "not graded" step, so it never stays held for good.
 */
export type Release = Record<
  string,
  (tx: Tx, brainId: string, grade: Grade | null) => Promise<void>
>;

/** A handler that also knows what to do when its task ends with no result. The loop calls giveUp (run.ts). */
export type GivesUp = Handler & {
  giveUp: (task: LoopTask, why: string) => Promise<void>;
};

const percent = (total: number) => `${Math.round(total * 10000) / 100}%`;

export function graderHandler(data: Data, config: GraderConfig, release: Release): GivesUp {
  const handler: Handler = async (task, card, tools) => {
    if (!task.brainId) throw new Error("a grader task needs a Brain");
    const brainId = task.brainId;
    const target = data.grades.readInput(task.input);
    if (typeof target === "string") throw new Error(target);
    if (target.worker === task.worker) throw new Error("the grader does not grade its own work");

    // A take after the grade was written: nothing to ask, nothing to write.
    const earlier = await data.grades.ofGrader(brainId, task.id);
    if (earlier) {
      return {
        handover: `graded ${percent(earlier.total)}, ${earlier.passed ? "passed" : "not passed"}`,
      };
    }

    // The rubric of the card version that made the work, never the current one.
    const row = await data.grades.cardVersion(target.worker, target.cardN);
    if (!row) throw new Error(`there is no card ${target.worker}/${target.cardN}`);
    const rubric = readLoopCard(target.worker, row.card, row.n).rubric;
    if (!rubric) throw new Error(`the card ${target.worker}/${target.cardN} has no rubric`);

    const where = `grade:${target.form === "report" ? "report" : target.form === "output" ? "output" : "task"}:${
      target.form === "meeting" ? target.taskId : target.id
    }`;
    let work: string;
    // The level of what the call carries: a report's own level; else none stated (4, held back in a held Brain).
    let level: 1 | 2 | 3 | 4 | undefined;
    const notes: string[] = [];
    if (target.form === "report") {
      const report = await data.grades.readReport(
        brainId,
        target.id,
        config.maxFacts,
        readCloseConfig(),
      );
      if (!report) throw new Error("no such report in this Brain");
      level = report.level;
      if (report.factsLeftOut > 0) {
        notes.push(
          `${report.factsLeftOut} more cited facts are not shown, so some lines show fewer facts than they cite.`,
        );
      }
      work =
        `Şirket: ${report.about.name}. Verilen adres: ${report.about.address ?? "adres verilmedi"}.\n\n` +
        report.lists
          .map((l) => {
            const lines = l.lines
              .map((line) =>
                [
                  line.text,
                  ...line.facts.map((f) => `- ${f.body} (source: ${f.source}, ${f.date})`),
                ].join("\n"),
              )
              .join("\n");
            return `${l.name.toUpperCase()}\n${lines === "" ? "(none)" : lines}`;
          })
          .join("\n\n");
    } else if (target.form === "meeting") {
      const meeting = await data.grades.readMeeting(brainId, target.id, target.taskId, {
        maxFacts: config.maxFacts,
        maxChars: config.maxSourceChars,
      });
      if (!meeting) throw new Error("no such meeting record in this Brain");
      if (meeting.sourceCut) {
        notes.push(`The meeting's text is cut at ${config.maxSourceChars} characters.`);
      }
      if (meeting.factsLeftOut > 0) {
        notes.push(`${meeting.factsLeftOut} more facts are not shown.`);
      }
      work =
        `SOURCE (the meeting's text)\n${meeting.source}\n\nWORK (the facts written from it)\n` +
        (meeting.facts.length === 0
          ? "(none)"
          : meeting.facts
              .map(
                (f) =>
                  `- [${f.kind}]${f.rejected ? " [rejected by the checker]" : ""} ${f.body} (quote: ${f.quote})`,
              )
              .join("\n"));
    } else {
      // S2 adds the deck's reader here, and writes the grade's output_id.
      throw new Error("no reader for a deck yet (task S2)");
    }

    // A word the work cannot know: drawn again in the (unlikely) case the work holds it.
    let fence = newFence();
    while (work.includes(fence)) fence = newFence();
    const request = gradeRequest(rubric, work, fence, notes);
    const ask = async (content: string) => {
      const got = await askForText(
        tools,
        {
          target: where,
          system: card.instructions,
          messages: [{ role: "user", content }],
          maxTokens: config.maxTokens,
          effort: "low",
          level,
        },
        { target: where },
      );
      if (!got.ok) throw new Error(`the grader's call gave no answer (${got.why})`);
      return readGrades(got.text, rubric);
    };
    let scores = await ask(request);
    if (!scores) scores = await ask(`${request}\n\n${NOT_IN_FORM}`);
    if (!scores) throw new Error("the grader's answer was not in the form twice");

    const total = totalOf(rubric, scores);
    const passed = passedAt(rubric, total);
    const written = await data.grades.write(
      brainId,
      { graderTaskId: task.id, worker: task.worker, version: card.version, at: tools.now() },
      {
        taskId: target.taskId,
        reportId: target.form === "report" ? target.id : null,
        outputId: null,
        worker: target.worker,
        cardN: target.cardN,
        scores,
        total,
        passed,
        target: where,
      },
      release[target.worker] ?? (async () => {}),
    );
    const done = written.grade;
    return { handover: `graded ${percent(done.total)}, ${done.passed ? "passed" : "not passed"}` };
  };

  return Object.assign(handler, {
    async giveUp(task: LoopTask, why: string) {
      if (!task.brainId) return;
      const target = data.grades.readInput(task.input);
      if (typeof target === "string") return;
      await data.grades.giveUp(
        task.brainId,
        { graderTaskId: task.id, worker: task.worker, version: null, at: new Date() },
        `grade:${target.form}:${target.id}`,
        why,
        release[target.worker],
      );
    },
  });
}
