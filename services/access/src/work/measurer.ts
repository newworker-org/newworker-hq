// The measurer's handler (task Q1). Its two kinds of task come from `pnpm engine:measure`, which
// keeps the work in memory and puts only an id in the task's input (rule 8): "write" makes the
// question for one fact (job read), "sort" runs the Answerer's own sort step for one question.
// It writes nothing to a Brain. The results are handed back through `plan`.

import { z } from "zod";
import type { Mode } from "../measure/draw.js";
import { type QuestionFact, type Written, writeQuestion } from "../measure/write.js";
import type { Sorted } from "./answerer.js";
import { askForText } from "./reply.js";
import type { Handler } from "./run.js";
import { prepareSearch } from "./search-prep.js";

export type MeasureJob =
  | { kind: "write"; fact: QuestionFact; mode: Mode }
  /** "rewrites": also ask the small model for three rewrites and give their meaning (the grid, task S2). */
  | { kind: "sort"; question: string; rewrites?: boolean };
export type MeasureResult =
  | { kind: "write"; written: Written }
  | {
      kind: "sort";
      sorted: Sorted;
      /** The question's meaning for the search, when the meaning door gave it. Otherwise "why" says it was not used. */
      meaning: string | null;
      meaningWhy: string | null;
      /** The numbers of the question, then of each rewrite that could be read. Null: not used. */
      vectors: string[] | null;
      /** The words of each rewrite. */
      alsoWords: string[][];
      /** How many rewrites could be read: 0 or 3. */
      rewrites: number;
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
      // As the Answerer does (one function): the sort, the rewrites when asked, and the meaning of the texts.
      const rewrites = job.rewrites === true;
      const prepared = await prepareSearch(tools, plan.sortInstructions, job.question, {
        ...tools.search,
        meaning: true,
        rewrites,
        rewriteWords: rewrites,
      });
      plan.results.set(item, {
        kind: "sort",
        sorted: prepared.sorted,
        meaning: prepared.vectors?.[0] ?? null,
        meaningWhy: prepared.vectors === null ? "not used" : null,
        vectors: prepared.vectors,
        alsoWords: prepared.alsoWords,
        rewrites: prepared.rewrites.length,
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
