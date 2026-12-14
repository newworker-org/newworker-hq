// The meaning door of the money wrapper (docs/contracts/events.md, "Routing", job "meaning").
//
// A meaning call turns texts into numbers (BGE-M3, 1,024 per text) on our own machine, through a small
// server (infra/meaning/server.py). Nothing goes to an outside service. The model's name comes from
// model_route and its price (0) from model_price, as for every call. The call does the same checks as
// the others that can be done without money: the task must be running and belong to this Brain and
// worker, a route and a price must exist, and an open named run that is full refuses it (a "skipped" step,
// the task stopped, a Queue item), so a run stops at its cap whatever kind of call comes next. A caller that can do
// without meaning (the search) asks with onRefusal "carry_on": then a refusal writes only the skipped step and the
// task goes on with words alone. At price 0
// nothing is held. Every call that is sent writes one step: kind model, verb "ran", the model, the tokens
// the server counted, cost 0, and the time. The step's target is a label, never a text.

import type { Data, Refusal, WrittenStep } from "../data/index.js";
import type { Cards, Clock } from "../platform/types.js";
import { spendTitle } from "./spend-title.js";

/** How many numbers a meaning has. The database column is vector(1024). */
export const MEANING_DIMENSIONS = 1024;
/** The most texts in one call to the server. */
export const MEANING_BATCH = 16;

export type Embedding = { vectors: number[][]; tokens: number };

/** The server on our own machine. A fake takes its place in tests. */
export interface MeaningProvider {
  embed(texts: string[]): Promise<Embedding>;
}

/** What the server answered, checked: one vector of the right size per text, all finite numbers. */
export function checkEmbedding(reply: unknown, texts: number): Embedding {
  const r = reply as { vectors?: unknown; tokens?: unknown } | null;
  const vectors = r?.vectors;
  if (!Array.isArray(vectors) || vectors.length !== texts) {
    throw new Error(`the meaning server did not answer with ${texts} vectors`);
  }
  for (const v of vectors) {
    if (
      !Array.isArray(v) ||
      v.length !== MEANING_DIMENSIONS ||
      !v.every((x) => typeof x === "number" && Number.isFinite(x))
    ) {
      throw new Error(`the meaning server sent a vector that is not ${MEANING_DIMENSIONS} numbers`);
    }
  }
  const tokens = typeof r?.tokens === "number" && Number.isFinite(r.tokens) ? r.tokens : 0;
  return { vectors: vectors as number[][], tokens: Math.max(0, Math.round(tokens)) };
}

/** The real one: POST {texts} to HQ_MEANING_URL/embed. The URL is a local address, never a key. */
export function httpMeaning(
  baseUrl: string,
  fetcher: typeof fetch = fetch,
  timeoutMs = 120_000,
): MeaningProvider {
  return {
    async embed(texts) {
      const reply = await fetcher(`${baseUrl.replace(/\/+$/, "")}/embed`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ texts }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!reply.ok) throw new Error(`the meaning server answered ${reply.status}`);
      return checkEmbedding(await reply.json(), texts.length);
    },
  };
}

/**
 * For tests: the same text always gives the same vector, and texts that share words are close. Each word
 * (letters and digits, in small letters) adds one place of the vector; the result has length 1. No model,
 * nothing downloaded.
 */
export function fakeMeaning(): MeaningProvider {
  return {
    async embed(texts) {
      const vectors = texts.map((text) => {
        const v = new Array<number>(MEANING_DIMENSIONS).fill(0);
        for (const w of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
          let h = 2166136261;
          for (const ch of w) h = Math.imul(h ^ (ch.codePointAt(0) ?? 0), 16777619) >>> 0;
          const at = h % MEANING_DIMENSIONS;
          v[at] = (v[at] ?? 0) + (h & 0x10000 ? 1 : -1);
        }
        const size = Math.sqrt(v.reduce((a, x) => a + x * x, 0)) || 1;
        return v.map((x) => x / size);
      });
      return { vectors, tokens: texts.reduce((n, t) => n + t.split(/\s+/).length, 0) };
    },
  };
}

/** A vector as pgvector reads it from a parameter: "[0.1,0.2,...]". */
export const vectorText = (v: number[]) => `[${v.join(",")}]`;

export type EmbedAsk = {
  task: { id: string; brainId: string | null; worker: string };
  /** What the call works on: a label such as "meaning:question". Never a text. */
  target?: string | null;
  texts: string[];
  /**
   * What a refusal does. "stop" (the default): the task stops and a Queue item waits, as for every other call.
   * "carry_on": only a skipped step says why and the task goes on. A search that can do without meaning uses it:
   * the question is answered by words alone.
   */
  onRefusal?: "stop" | "carry_on";
};

export type Embedded =
  | { ok: true; vectors: number[][]; tokens: number; step: WrittenStep }
  | { ok: false; why: "cap" | "no_route" | "no_price"; reason: string; step: WrittenStep }
  | { ok: false; why: "failed"; reason: string; step: WrittenStep }
  | { ok: false; why: "task_not_running"; reason: string; step: null };

export type MeaningDeps = {
  data: Data;
  provider: MeaningProvider;
  cards: Cards;
  clock: Clock;
  log: (line: string) => void;
};

const cut = (text: string | null | undefined) => (text ? text.slice(0, 500) : null);
const dayOf = (at: Date) => at.toISOString().slice(0, 10);
const monthOf = (at: Date) => ({
  from: new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1)),
  to: new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1)),
});

export function createMeaning(deps: MeaningDeps) {
  const { data, provider, cards, clock, log } = deps;

  async function embed(input: EmbedAsk): Promise<Embedded> {
    if (input.texts.length === 0 || input.texts.length > MEANING_BATCH) {
      throw new Error(`a meaning call takes 1 to ${MEANING_BATCH} texts`);
    }
    const card = await cards.get(input.task.worker);
    const now = clock.now();
    const plan = await data.moneyPlan({
      taskId: input.task.id,
      job: "meaning",
      day: dayOf(now),
      month: monthOf(now),
    });
    const task = plan.task;
    if (!task) throw new Error(`there is no task ${input.task.id}`);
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
    const base = {
      taskId: task.id,
      worker: task.worker,
      workerVersion: card?.version ?? null,
      target: cut(input.target ?? null),
      model: plan.model,
      tokensIn: null,
      tokensOut: null,
      tokensCacheRead: null,
      tokensCacheWrite: null,
      tokensCacheWrite1h: null,
      ms: null,
      message: null,
    };
    const refuse = async (
      why: "cap" | "no_route" | "no_price",
      reason: string,
      payload: Refusal["payload"],
    ): Promise<Embedded> => {
      log(`meaning call refused for task ${task.id}: ${reason}`);
      if (input.onRefusal === "carry_on") {
        const step = await data.writeStep({
          ...base,
          kind: "note",
          verb: "skipped",
          state: "skipped",
          costUsd: "0",
          error: cut(reason),
          at: now,
        });
        return { ok: false, why, reason, step };
      }
      const refusal: Refusal = {
        step: {
          ...base,
          kind: "note",
          verb: "skipped",
          state: "skipped",
          costUsd: "0",
          error: cut(reason),
          at: now,
        },
        // Task F11.1: a Turkish title from fixed words; the reason stays in the step's error.
        title: spendTitle("meaning", why, typeof payload.cap === "string" ? payload.cap : null),
        payload: { why, job: "meaning", model: plan.model, ...payload },
      };
      return { ok: false, why, reason, step: await data.refuseCall(refusal) };
    };
    if (plan.model === null)
      return refuse("no_route", 'no model is routed for the job "meaning"', {});
    if (plan.price === null) {
      return refuse("no_price", `model_price has no price for ${plan.model} on ${dayOf(now)}`, {});
    }
    // The door writes cost 0, so it takes a model that is free and no other. A price above 0 (a paid model routed
    // to this job in Rules, say) is refused before any request.
    if (Number(plan.price.usd_in) !== 0 || Number(plan.price.usd_out) !== 0) {
      return refuse(
        "no_price",
        `the meaning model ${plan.model} has a price above 0 in model_price; this door writes cost 0, so no call was made`,
        {},
      );
    }
    const run = plan.spend.run;
    if (run?.full) {
      return refuse("cap", `run cap reached: the run "${run.name}" is full`, {
        cap: "named_run",
        run: run.name,
        cap_usd: run.capUsd,
      });
    }

    const started = clock.now();
    let answer: Embedding;
    try {
      answer = await provider.embed(input.texts);
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : String(cause);
      log(`meaning call for task ${task.id} failed: ${reason}`);
      // Our own machine: nothing was billed.
      const step = await data.writeStep({
        ...base,
        kind: "model",
        verb: "ran",
        state: "failed",
        costUsd: "0",
        ms: clock.now().getTime() - started.getTime(),
        error: cut(reason),
        at: clock.now(),
        callId: crypto.randomUUID(),
      });
      return { ok: false, why: "failed", reason, step };
    }
    const ended = clock.now();
    const step = await data.writeStep({
      ...base,
      kind: "model",
      verb: "ran",
      state: "ok",
      tokensIn: answer.tokens,
      tokensOut: 0,
      costUsd: "0",
      ms: ended.getTime() - started.getTime(),
      error: null,
      at: ended,
      callId: crypto.randomUUID(),
    });
    return { ok: true, vectors: answer.vectors, tokens: answer.tokens, step };
  }

  return { embed };
}

export type Meaning = ReturnType<typeof createMeaning>;
