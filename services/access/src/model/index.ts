// The money wrapper: the one door for every model call (docs/contracts/events.md, "Money").
//
// Before a call:
//   1. The task is read from the database. Its Brain and worker must be the ones the caller
//      names, and it must be running. Its budget is the one in the task row, never the caller's.
//   2. The model comes from model_route by job. No model is named in code.
//   3. The price is the model_price row valid on the day of the call (UTC). No price: no call.
//   4. The worst case is worked out: the input tokens, counted by the provider (or, if counting
//      fails, one per byte of the request), plus 10 percent, at the dearest input price the call
//      may pay, plus max_tokens at the output price.
//   5. Three caps: the worker's own (its card), the run's (task.budget_usd) and the month's
//      (budget "month", against every step of the calendar month in UTC). When the money spent
//      plus the worst case would pass a cap, no request is sent.
// A refusal at 2, 3 or 5 writes one step "skipped" with the reason, stops the task and opens a
// "spend" item in the Queue, all in one piece of work.
//
// After a call: exactly one step, in its own short piece of work, before this returns. The
// tokens exactly as the provider gave them, the cost from the price row, how long it took. A
// call that failed writes a step "failed" with a cost of 0: a provider does not bill a request
// it refused or could not answer.
//
// What this does not stop: two calls at the same moment, in two tasks, each see the month
// before the other's step is written. Each one alone fits the cap, so the month can be passed by
// at most their worst cases together. One task runs in one runner at a time (its lease), so the
// run's and the worker's caps are not passed that way.

import type Anthropic from "@anthropic-ai/sdk";
import { ROUTING_JOBS, type RoutingJob } from "@hq/contracts";
import type { Data, NewStep, WrittenStep } from "../data/index.js";
import type { Cards, Clock, ModelProvider, ModelRequest, WorkerCard } from "../platform/types.js";
import {
  attoToUsd,
  type BilledTokens,
  type CacheUse,
  costOf,
  MissingPrice,
  type PriceRow,
  usdToAtto,
  worstCase,
} from "./price.js";

/** Above this a request must stream, which the wrapper does not do yet. */
export const MAX_TOKENS_LIMIT = 16_000;
/** Counted input tokens are raised by this share for the worst case: a count is an estimate. */
export const COUNT_MARGIN_PERCENT = 10;

/** The counted tokens with the margin, in whole numbers only (110 percent of 100 is 110, not 111). */
export const withMargin = (counted: number) =>
  counted + Math.ceil((counted * COUNT_MARGIN_PERCENT) / 100);
/** Texts in a step (target, error) are cut to this many characters. */
const STEP_TEXT = 500;

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export type Ask = {
  job: RoutingJob;
  task: { id: string; brainId: string | null; worker: string };
  /** What the call works on: an address, a file name, a thing. Never content. */
  target?: string | null;
  system?: ModelRequest["system"];
  messages: Anthropic.MessageParam[];
  /** Tools the worker's code runs. Tools that run at the provider (web search) are not taken. */
  tools?: Anthropic.Tool[];
  maxTokens: number;
  effort?: Effort;
};

export type Refused = "cap" | "no_route" | "no_price";

export type Answer =
  | { ok: true; message: Anthropic.Message; costUsd: string; step: WrittenStep }
  | { ok: false; why: Refused; reason: string; step: WrittenStep }
  | { ok: false; why: "failed"; reason: string; step: WrittenStep }
  | { ok: false; why: "task_not_running"; reason: string; step: null };

export type ModelDeps = {
  data: Data;
  provider: ModelProvider;
  cards: Cards;
  clock: Clock;
  log: (line: string) => void;
};

/** The calendar month of a moment, in UTC: [first moment, first moment of the next]. */
export function monthOf(at: Date): [Date, Date] {
  const y = at.getUTCFullYear();
  const m = at.getUTCMonth();
  return [new Date(Date.UTC(y, m, 1)), new Date(Date.UTC(y, m + 1, 1))];
}

/** The day of a moment, in UTC, as YYYY-MM-DD. */
export const dayOf = (at: Date) => at.toISOString().slice(0, 10);

/** Which cache writes a request marks, anywhere in it. */
export function cacheUse(request: unknown): CacheUse {
  const use: CacheUse = { m5: false, h1: false };
  const visit = (value: unknown) => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    if (value === null || typeof value !== "object") return;
    for (const [key, inner] of Object.entries(value)) {
      if (key === "cache_control" && inner && typeof inner === "object") {
        if ((inner as { ttl?: unknown }).ttl === "1h") use.h1 = true;
        else use.m5 = true;
      } else {
        visit(inner);
      }
    }
  };
  visit(request);
  return use;
}

/** One token per byte of what is sent: more than a model's tokenizer ever makes of text. */
export function byteEstimate(request: ModelRequest): number {
  const sent = JSON.stringify({
    system: request.system,
    messages: request.messages,
    tools: request.tools,
  });
  return new TextEncoder().encode(sent).length;
}

/** The tokens of a reply, split the way they are priced. */
export function billedTokens(usage: Anthropic.Usage): BilledTokens {
  const written = usage.cache_creation_input_tokens ?? 0;
  const m5 = usage.cache_creation?.ephemeral_5m_input_tokens ?? 0;
  const h1 = usage.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  // Writes the provider did not split by time are priced as 1-hour writes, the dearer kind.
  const unsplit = Math.max(0, written - m5 - h1);
  return {
    input: usage.input_tokens,
    output: usage.output_tokens,
    cacheRead: usage.cache_read_input_tokens ?? 0,
    cacheWrite5m: m5,
    cacheWrite1h: h1 + unsplit,
  };
}

const cut = (text: string | null | undefined) =>
  text === null || text === undefined ? null : text.slice(0, STEP_TEXT);

/** A provider error in a few words, for the step. Never the request. */
export function errorText(cause: unknown): string {
  if (cause instanceof Error) {
    const status = (cause as { status?: unknown }).status;
    const head = typeof status === "number" ? `${status} ${cause.name}` : cause.name;
    return `${head}: ${cause.message}`;
  }
  return String(cause);
}

const usd = (atto: bigint) => `$${attoToUsd(atto)}`;

export function createModel(deps: ModelDeps) {
  const { data, provider, cards, clock, log } = deps;

  async function ask(input: Ask): Promise<Answer> {
    if (!(ROUTING_JOBS as readonly string[]).includes(input.job)) {
      throw new Error(`"${input.job}" is not a job (events.md, "Routing")`);
    }
    if (!Number.isInteger(input.maxTokens) || input.maxTokens < 1) {
      throw new Error("max_tokens must be a whole number above 0");
    }
    if (input.maxTokens > MAX_TOKENS_LIMIT) {
      throw new Error(`max_tokens above ${MAX_TOKENS_LIMIT} needs streaming, which is not built`);
    }
    const card: WorkerCard | null = await cards.get(input.task.worker);
    const now = clock.now();
    const plan = await data.moneyPlan({
      taskId: input.task.id,
      worker: input.task.worker,
      job: input.job,
      day: dayOf(now),
      month: monthOf(now),
    });
    const task = plan.task;
    if (!task) throw new Error(`there is no task ${input.task.id}`);
    // The Brain and the worker are the task's. A caller that names others is a fault: no step.
    if (task.brain_id !== input.task.brainId || task.worker !== input.task.worker) {
      throw new Error(`task ${task.id} is not a task of this Brain and worker`);
    }
    if (task.state !== "running") {
      return {
        ok: false,
        why: "task_not_running",
        reason: `the task is ${task.state}`,
        step: null,
      };
    }

    const base: Omit<NewStep, "state" | "verb" | "kind" | "error" | "costUsd" | "at"> = {
      taskId: task.id,
      worker: task.worker,
      workerVersion: card?.version ?? null,
      target: cut(input.target ?? null),
      model: plan.model,
      tokensIn: null,
      tokensOut: null,
      tokensCacheRead: null,
      tokensCacheWrite: null,
      ms: null,
      message: null,
    };

    async function refuse(
      why: Refused,
      reason: string,
      payload: Record<string, string | number | boolean | null>,
    ): Promise<Answer> {
      const step = await data.refuseCall({
        step: {
          ...base,
          kind: "note",
          verb: "skipped",
          state: "skipped",
          costUsd: "0",
          error: cut(reason),
          at: now,
        },
        title: `A model call by ${task?.worker} was not made: ${reason}`.slice(0, 200),
        payload: { why, job: input.job, model: plan.model, ...payload },
      });
      log(`model call refused for task ${step.brain_id ?? "-"}/${base.taskId}: ${reason}`);
      return { ok: false, why, reason, step };
    }

    if (plan.model === null) {
      return refuse("no_route", `no model is routed for the job "${input.job}"`, {});
    }
    const price: PriceRow | null = plan.price;
    if (price === null) {
      return refuse("no_price", `model_price has no price for ${plan.model} on ${dayOf(now)}`, {});
    }

    const request: ModelRequest = {
      model: plan.model,
      max_tokens: input.maxTokens,
      messages: input.messages,
      ...(input.system === undefined ? {} : { system: input.system }),
      ...(input.tools === undefined ? {} : { tools: input.tools }),
      ...(input.effort === undefined ? {} : { output_config: { effort: input.effort } }),
    };

    let counted: number;
    try {
      counted = await provider.countTokens(request);
    } catch (cause) {
      counted = byteEstimate(request);
      log(`counting tokens failed (${errorText(cause)}); took one per byte: ${counted}`);
    }
    let worst: bigint;
    try {
      worst = worstCase(price, {
        inputTokens: withMargin(counted),
        maxTokens: input.maxTokens,
        cache: cacheUse(request),
      }).atto;
    } catch (cause) {
      if (!(cause instanceof MissingPrice)) throw cause;
      return refuse("no_price", `${cause.message} (valid from ${price.valid_from})`, {});
    }

    const caps: { cap: string; name: string; limit: string; spent: string }[] = [];
    if (card?.budgetUsd != null) {
      caps.push({
        cap: "worker",
        name: `the worker's own cap`,
        limit: card.budgetUsd,
        spent: plan.spent.worker,
      });
    }
    caps.push({
      cap: "run",
      name: "the run's cap",
      limit: task.budget_usd,
      spent: plan.spent.task,
    });
    if (plan.monthCapUsd === null) {
      return refuse("cap", "the budget table has no cap for the month", { cap: "month" });
    }
    caps.push({
      cap: "month",
      name: "the month's cap",
      limit: plan.monthCapUsd,
      spent: plan.spent.month,
    });
    for (const c of caps) {
      const limit = usdToAtto(c.limit, "down");
      const spent = usdToAtto(c.spent, "up");
      if (spent + worst > limit) {
        return refuse(
          "cap",
          `${c.name} of ${usd(limit)} would be passed: ${usd(spent)} spent, up to ${usd(worst)} more`,
          {
            cap: c.cap,
            cap_usd: attoToUsd(limit),
            spent_usd: attoToUsd(spent),
            worst_usd: attoToUsd(worst),
          },
        );
      }
    }

    const started = clock.now();
    let reply: Anthropic.Message;
    try {
      reply = await provider.create(request);
    } catch (cause) {
      const ended = clock.now();
      const reason = errorText(cause);
      const step = await data.writeStep({
        ...base,
        kind: "model",
        verb: "asked",
        state: "failed",
        costUsd: "0",
        ms: ended.getTime() - started.getTime(),
        error: cut(reason),
        message: card?.keepMessages ? { request, error: reason } : null,
        at: ended,
      });
      return { ok: false, why: "failed", reason, step };
    }
    const ended = clock.now();
    const usage = reply.usage;
    const cost = costOf(price, billedTokens(usage), { guess: true });
    const guessed =
      cost.guessed.length === 0
        ? null
        : `priced without ${cost.guessed.join(", ")} of ${price.model} from ${price.valid_from}`;
    if (guessed) log(`model call for task ${task.id}: ${guessed}`);
    const costUsd = attoToUsd(cost.atto);
    const step = await data.writeStep({
      ...base,
      kind: "model",
      verb: "asked",
      state: "ok",
      model: reply.model,
      tokensIn: usage.input_tokens,
      tokensOut: usage.output_tokens,
      tokensCacheRead: usage.cache_read_input_tokens,
      tokensCacheWrite: usage.cache_creation_input_tokens,
      costUsd,
      ms: ended.getTime() - started.getTime(),
      error: guessed,
      message: card?.keepMessages ? { request, reply } : null,
      at: ended,
    });
    return { ok: true, message: reply, costUsd, step };
  }

  return { ask };
}

export type Model = ReturnType<typeof createModel>;
