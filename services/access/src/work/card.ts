// A worker's card as the worker loop reads it (docs/contracts/worker.md, "The card"). The money
// part is read by readCard (src/model/cards.ts), which every card must pass. This adds the parts
// the loop needs: the routing job, the seconds cap, what the worker may write, its starts_on
// rules and its instructions. Pure: the file is read by the command, the row by the data module.

import { CLAIM_KINDS, cardRubric, ROUTING_JOBS, type RoutingJob } from "@hq/contracts";
import { z } from "zod";
import { readCard } from "../model/cards.js";
import type { WorkerCard } from "../platform/types.js";

/** A card's rubric: the items a grader scores and the share of the weight that passes. */
export type CardRubric = z.infer<typeof cardRubric>;

const loopShape = z.object({
  // No job: a worker done by code only (the Matcher). It may then call no model.
  job: z.enum(ROUTING_JOBS).optional(),
  // More kinds of call this one card may make, besides "job" (the Answerer sorts, answers and
  // checks). Needs a "job". The money is still the card's one budget.
  more_jobs: z.array(z.enum(ROUTING_JOBS)).optional(),
  starts_on: z.array(z.string().min(1)).optional(),
  // The tools the loop hands the handler besides the model and the Brain: "search_web" gives it
  // tools.web, the searcher on the same money wrapper (src/work/run.ts).
  tools: z.array(z.string()).optional(),
  writes: z.array(z.enum(CLAIM_KINDS)).optional(),
  budget: z
    .object({
      tool_calls: z.number().int().nonnegative().optional(),
      seconds: z.number().positive().finite().optional(),
    })
    .optional(),
  instructions: z.string().optional(),
  // What a grader scores the card's final output against (worker.md, "The card").
  rubric: cardRubric.optional(),
});

/** A card as the loop runs it. "version" is its row's number in worker_card. */
export type LoopCard = WorkerCard & {
  job: RoutingJob | null;
  /** Other jobs tools.ask may name, besides "job". Empty for most cards. */
  moreJobs: RoutingJob[];
  /** The run's cap in seconds. Null: none, and then the loop does not run the card. */
  seconds: number | null;
  toolCalls: number | null;
  writes: string[];
  startsOn: string[];
  /** The tools the card lists: "search_web" is the only one the loop gives. */
  tools: string[];
  instructions: string;
  /** The rubric a grader scores this card's final output against. Null: none. */
  rubric: CardRubric | null;
};

/**
 * The card for "worker" from what its file or its row holds. Throws when it is not a card the
 * loop can run: it must pass readCard first, and then the parts above.
 */
export function readLoopCard(worker: string, parsed: unknown, version = 1): LoopCard {
  const money = readCard(worker, parsed);
  const card = loopShape.safeParse(parsed);
  if (!card.success) throw new Error(`the card of ${worker} is not a card: ${card.error.message}`);
  const c = card.data;
  if ((c.more_jobs?.length ?? 0) > 0 && c.job === undefined) {
    throw new Error(`the card of ${worker} has more_jobs and no job`);
  }
  return {
    ...money,
    version,
    job: c.job ?? null,
    moreJobs: c.more_jobs ?? [],
    seconds: c.budget?.seconds ?? null,
    toolCalls: c.budget?.tool_calls ?? null,
    writes: c.writes ?? [],
    startsOn: c.starts_on ?? [],
    tools: c.tools ?? [],
    instructions: c.instructions ?? "",
    rubric: c.rubric ?? null,
  };
}
