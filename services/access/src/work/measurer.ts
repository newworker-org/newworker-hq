// The measurer's handler (task Q1). Its two kinds of task come from `pnpm engine:measure`, which
// keeps the work in memory and puts only an id in the task's input (rule 8): "write" makes the
// question for one fact (job read), "sort" runs the Answerer's own sort step for one question.
// It writes nothing to a Brain. The results are handed back through `plan`.

import { z } from "zod";
import type { Mode } from "../measure/draw.js";
import { type QuestionFact, type Written, writeQuestion } from "../measure/write.js";
import { type Sorted, sortQuestion } from "./answerer.js";
import { askForText } from "./reply.js";
import type { Handler } from "./run.js";

export type MeasureJob =
  | { kind: "write"; fact: QuestionFact; mode: Mode }
  | { kind: "sort"; question: string };
export type MeasureResult =
  | { kind: "write"; written: Written }
  | {
      kind: "sort";
      sorted: Sorted;
      /** The question's meaning for the search, when the meaning door gave it. Otherwise "why" says it was not used. */
      meaning: string | null;
      meaningWhy: string | null;
    };

export type MeasurePlan = {
  jobs: Map<string, MeasureJob>;
  results: Map<string, MeasureResult>;
  /** The Answerer card's instructions: the sort asks with them, as an answer does. */
  sortInstructions: string;
};

export const newPlan = (sortInstructions: string): MeasurePlan => ({
  jobs: new Map(),
  results: new Map(),
  sortInstructions,
});

const Input = z.object({ item: z.string().uuid() });
const WRITE_MAX_TOKENS = 1500;

export const measurer = (plan: MeasurePlan): Handler =>
  async function run(task, card, tools) {
    const input = Input.safeParse(task.input);
    if (!input.success) throw new Error("the task's input is not a measure item");
    const item = input.data.item;
    const job = plan.jobs.get(item);
    if (!job) throw new Error("this measure item is not in the plan");
    if (job.kind === "sort") {
      const sorted = await sortQuestion(tools, plan.sortInstructions, job.question);
      // As the Answerer does: the question's meaning, so that the search measured is the search that answers.
      const meant = await tools.brain.answers.meaningOf(job.question);
      plan.results.set(item, {
        kind: "sort",
        sorted,
        meaning: "vector" in meant ? meant.vector : null,
        meaningWhy: "why" in meant ? meant.why : null,
      });
      return { handover: "Sorted one test question." };
    }
    const written = await writeQuestion(
      async (content) => {
        const call = await askForText(
          tools,
          {
            job: "read",
            target: "fact",
            system: card.instructions,
            messages: [{ role: "user", content }],
            maxTokens: WRITE_MAX_TOKENS,
          },
          { target: "fact" },
        );
        return call.ok ? call.text : null;
      },
      job.fact,
      job.mode,
    );
    plan.results.set(item, { kind: "write", written });
    return {
      handover: written.ok ? "Wrote one test question." : `Skipped the fact: ${written.why}.`,
    };
  };
