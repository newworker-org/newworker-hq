// The measurer's handler (task Q1). Its two kinds of task come from `pnpm engine:measure`, which
// keeps the work in memory and puts only an id in the task's input (rule 8): "write" makes the
// question for one fact (job read), "sort" runs the Answerer's own sort step for one question.
// It writes nothing to a Brain. The results are handed back through `plan`.

import { z } from "zod";
import type { PacketPassage } from "../data/passages.js";
import { type Entity, listNames } from "../lookalike/names.js";
import type { Mode } from "../measure/draw.js";
import { type ShortWritten, shortQuestion } from "../measure/typed.js";
import { type QuestionFact, type Written, writeQuestion } from "../measure/write.js";
import type { Sorted } from "./answerer.js";
import { type CallFailure, failureOf } from "./fail.js";
import { askForText } from "./reply.js";
import { modelSorter } from "./resort.js";
import type { Handler, Tools } from "./run.js";
import { madeUpAnswer, prepareSearch, rewriteQuestion } from "./search-prep.js";

export type MeasureJob =
  | { kind: "write"; fact: QuestionFact; mode: Mode }
  /** Task B1b: the question as a person types it into a search box (3 to 6 words). */
  | { kind: "short"; question: string }
  /** Task B1b: the names in one file's text, as a list. */
  | { kind: "names"; text: string }
  /** "rewrites": also ask the small model for three rewrites and give their meaning (the grid, task S2). */
  | { kind: "sort"; question: string; rewrites?: boolean }
  /** Task S20: the Answerer's three rewrites of one question (the same call), alone. */
  | { kind: "rewrites"; question: string }
  /** Task S20: the made-up answer of one question (m1), alone. `prompt` is config/made-up-answer.txt. */
  | { kind: "madeup"; question: string; prompt: string }
  /** Task S4: the second sorting of one question's mix (the passages are kept in memory, never in the task). */
  | {
      kind: "resort";
      question: string;
      passages: PacketPassage[];
      cutChars: number;
      lines?: Map<string, string>;
    };
export type MeasureResult =
  | { kind: "rewrites"; rewrites: string[]; ms: number }
  | { kind: "madeup"; text: string | null; ms: number }
  /** The sorter's picks (zero-based places in `passages`), or null (a step says why), and the seconds of the call. */
  | { kind: "resort"; order: number[] | null; ms: number }
  | { kind: "write"; written: Written }
  | { kind: "short"; written: ShortWritten }
  | { kind: "names"; entities: Entity[]; pieces: number; failed: number; dropped: number }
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
      /** Task P11: milliseconds of the sort call (the part of the preparation the split changes). */
      sortMs?: number;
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
/** The list of names of one piece of a file: a few hundred names at most. */
const NAMES_MAX_TOKENS = 8000;

/**
 * Review R2, finding 8: a measure item whose model call failed is never a measurement with a fallback in it (the
 * question alone, the mix's order). Every call of the item is watched: a failure that can pass and the task waits (a
 * named task, as engine:measure runs it, ends failed with the reason and can be asked again); one that cannot and the
 * task ends failed with its reason. Either way the item has no result.
 */
export const measurer = (plan: MeasurePlan): Handler =>
  async function watched(task, card, tools) {
    const failures: CallFailure[] = [];
    const ask: Tools["ask"] = async (input) => {
      const answer = await tools.ask(input);
      if (!answer.ok) failures.push(failureOf(answer));
      return answer;
    };
    const result = await measureOne(plan, task, card, { ...tools, ask });
    if (failures.length === 0) return result;
    const item = String(task.input.item ?? "");
    plan.results.delete(item);
    const lasting = failures.find((f) => !f.passing);
    if (lasting) {
      return {
        handover: `The item was not measured: ${lasting.words}.`,
        failed: { reason: lasting.code, why: `a call failed: ${lasting.words}` },
      };
    }
    return {
      handover: `Waiting for the model: ${(failures[0] as CallFailure).words}.`,
      later: { seconds: 60, wait: "model_down" },
    };
  };

const measureOne = async (
  plan: MeasurePlan,
  ...[task, card, tools]: Parameters<Handler>
): ReturnType<Handler> => {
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
      sortMs: prepared.ms.sort,
    });
    return { handover: "Sorted one test question." };
  }
  if (job.kind === "rewrites") {
    const began = Date.now();
    const rewrites = await rewriteQuestion(tools, job.question);
    plan.results.set(item, { kind: "rewrites", rewrites, ms: Date.now() - began });
    return { handover: "Wrote the rewrites of one test question." };
  }
  if (job.kind === "madeup") {
    const began = Date.now();
    const text = await madeUpAnswer(tools, job.prompt, job.question);
    plan.results.set(item, { kind: "madeup", text, ms: Date.now() - began });
    return { handover: text ? "Wrote one made-up answer." : "The made-up answer was not used." };
  }
  if (job.kind === "resort") {
    const began = Date.now();
    const order = await modelSorter(tools, job.cutChars, job.lines)(job.question, job.passages);
    plan.results.set(item, { kind: "resort", order, ms: Date.now() - began });
    return { handover: order ? "Sorted one question's passages." : "The sorting was not used." };
  }
  const modelText = async (content: string, maxTokens: number, target: string) => {
    const call = await askForText(
      tools,
      {
        job: "read",
        target,
        system: card.instructions,
        messages: [{ role: "user", content }],
        maxTokens,
      },
      { target },
    );
    return call.ok ? call.text : null;
  };
  if (job.kind === "short") {
    const written = await shortQuestion(
      (content) => modelText(content, WRITE_MAX_TOKENS, "question"),
      job.question,
    );
    plan.results.set(item, { kind: "short", written });
    return {
      handover: written.ok ? "Wrote one short question." : `Skipped the question: ${written.why}.`,
    };
  }
  if (job.kind === "names") {
    const listed = await listNames(
      (content) => modelText(content, NAMES_MAX_TOKENS, "file"),
      job.text,
    );
    plan.results.set(item, { kind: "names", ...listed });
    return { handover: `Listed ${listed.entities.length} names in ${listed.pieces} piece(s).` };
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
