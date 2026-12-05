// The searcher: one function to search a query for a Brain inside a task, and one to queue the
// addresses to read. Two engines behind one switch (config/web-search.yaml): "claude" and "serper".
//
// Search is a priced tool in the access service (events.md, "A step"; worker.md): each search is
// one "found" step with its price in cost_usd and the query as its target, inside the four caps,
// and its result list is kept as a record of kind web, origin lookup. Nothing here calls a
// provider: Claude's tool goes through the money wrapper (src/model/), and so does serper's one
// request (callPriced), with the same caps, hold and step.
//
// Text from the web is data, never instructions (CLAUDE.md rule 7): a result is stored and listed,
// never executed or followed.

import type { Data } from "../data/index.js";
import type { Model } from "../model/index.js";
import type { Clock, FileStore } from "../platform/types.js";
import { textKey } from "../storage-keys.js";
import { checkAddress } from "./address.js";
import { claudeAsk, readClaudeReply } from "./claude.js";
import type { Engine, WebSearchConfig } from "./config.js";
import { SerperError, serperSearch, withoutKey } from "./serper.js";
import { resultLine, type SearchOptions, type SearchResult } from "./types.js";

export type { SearchResult } from "./types.js";

export type SearcherDeps = {
  data: Data;
  model: Model;
  config: WebSearchConfig;
  /** The serper key (HQ_SERPER_KEY), or null. With null the engine "serper" says "no key". */
  serperKey: string | null;
  clock: Clock;
  log: (line: string) => void;
  /** Where the text of a lookup is kept. Without one the record keeps its results in meta only. */
  files?: FileStore;
  /** For tests only: a fetch that never reaches the network. */
  fetch?: typeof fetch;
};

export type SearchTask = { id: string; brainId: string | null; worker: string };

export type SearchInput = {
  task: SearchTask;
  query: string;
  options?: SearchOptions;
  /** Searches with this engine, not the switch's. For the compare command. */
  engine?: Engine;
  /** Keep the result list as a lookup record. Needs the task's Brain. True when left out. */
  keep?: boolean;
};

export type SearchAnswer =
  | {
      ok: true;
      engine: Engine;
      results: SearchResult[];
      /** The lookup record kept, or null when keep was off. */
      recordId: string | null;
      costUsd: string;
      stepN: number;
    }
  | {
      ok: false;
      engine: Engine;
      why:
        | "no_key"
        | "cap"
        | "failed"
        | "busy"
        | "task_not_running"
        | "not_counted"
        | "no_route"
        | "no_price";
      reason: string;
      stepN: number | null;
    };

/** A query is cut to this many characters in a step and a record's title (a step cuts at 500). */
const QUERY_MAX = 400;

const encoder = new TextEncoder();

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The text of a lookup record: one line a result (rank, title, address, date, snippet). */
export function lookupText(results: SearchResult[]): string {
  return results.map(resultLine).join("\n");
}

export type QueueAnswer = {
  queued: { url: string; recordId: string; taskId: string }[];
  skipped: {
    url: string;
    reason: "known" | "duplicate" | "never_host" | "credentials" | "invalid";
  }[];
};

export function createSearcher(deps: SearcherDeps) {
  const { data, model, config, log } = deps;

  async function search(input: SearchInput): Promise<SearchAnswer> {
    const engine = input.engine ?? config.engine;
    const query = input.query.trim().replace(/\s+/g, " ");
    if (query === "") throw new Error("a search needs a query");
    if (query.length > QUERY_MAX) throw new Error(`a query is at most ${QUERY_MAX} characters`);
    const keep = input.keep ?? true;
    if (keep && input.task.brainId === null) {
      throw new Error("a result list is kept in a Brain: the task has none (keep: false)");
    }
    const where = {
      country: input.options?.country ?? config.country,
      lang: input.options?.lang ?? config.lang,
    };
    if (!/^[a-z]{2}$/.test(where.country) || !/^[a-z]{2}$/.test(where.lang)) {
      throw new Error("country and lang are two small letters each");
    }

    let results: SearchResult[];
    let costUsd: string;
    let stepN: number;
    if (engine === "claude") {
      const answer = await model.ask(claudeAsk(config, input.task, query, where));
      if (!answer.ok) {
        return {
          ok: false,
          engine,
          why: answer.why,
          reason: answer.reason,
          stepN: answer.step?.n ?? null,
        };
      }
      const read = readClaudeReply(answer.message, config.results);
      if (!read.ok) {
        // The step is written and priced as the provider billed it; the search gave nothing.
        return { ok: false, engine, why: "failed", reason: read.reason, stepN: answer.step.n };
      }
      results = read.results;
      costUsd = answer.costUsd;
      stepN = answer.step.n;
    } else {
      const key = deps.serperKey;
      if (key === null) {
        const reason =
          "the engine is serper and HQ_SERPER_KEY is not set: no search was made, and no other engine was tried";
        const written = await writeSkipped(input.task, query, reason);
        log(`search for task ${input.task.id} not made: ${reason}`);
        return { ok: false, engine, why: "no_key", reason, stepN: written };
      }
      const answer = await model.callPriced({
        task: input.task,
        target: query,
        usd: config.serper.usdPerSearch,
        verb: "found",
        send: () =>
          serperSearch({
            config,
            key,
            query,
            country: where.country,
            lang: where.lang,
            ...(deps.fetch ? { fetch: deps.fetch } : {}),
          }),
      });
      if (!answer.ok) {
        return {
          ok: false,
          engine,
          why: answer.why,
          reason: withoutKey(answer.reason, key),
          stepN: answer.step?.n ?? null,
        };
      }
      results = answer.result;
      costUsd = answer.costUsd;
      stepN = answer.step.n;
    }

    let recordId: string | null = null;
    if (keep && input.task.brainId !== null) {
      recordId = await keepResults(
        input.task.brainId,
        query,
        engine,
        where,
        results,
        input.task.id,
        stepN,
      );
    }
    return { ok: true, engine, results, recordId, costUsd, stepN };
  }

  /** A note step: the search was not made, and why. Costs nothing. */
  async function writeSkipped(
    task: SearchTask,
    query: string,
    reason: string,
  ): Promise<number | null> {
    try {
      const step = await data.writeNote({
        taskId: task.id,
        worker: task.worker,
        workerVersion: null,
        kind: "note",
        verb: "skipped",
        state: "skipped",
        target: query.slice(0, 500),
        model: null,
        tokensIn: null,
        tokensOut: null,
        tokensCacheRead: null,
        tokensCacheWrite: null,
        tokensCacheWrite1h: null,
        costUsd: "0",
        ms: null,
        error: reason.slice(0, 500),
        message: null,
        at: deps.clock.now(),
      });
      return step.n;
    } catch (cause) {
      log(
        `the note of a search not made could not be written: ${cause instanceof Error ? cause.name : "error"}`,
      );
      return null;
    }
  }

  async function keepResults(
    brainId: string,
    query: string,
    engine: Engine,
    where: { country: string; lang: string },
    results: SearchResult[],
    taskId: string,
    stepN: number,
  ): Promise<string> {
    const id = crypto.randomUUID();
    const text = lookupText(results);
    let key: string | null = null;
    if (deps.files) {
      key = textKey(brainId, id, await sha256Hex(text));
      const bytes = encoder.encode(text);
      await deps.files.put(
        key,
        new ReadableStream({
          start(controller) {
            controller.enqueue(bytes);
            controller.close();
          },
        }),
        bytes.length,
      );
    }
    return data.keepLookup({
      id,
      brainId,
      title: query,
      textKey: key,
      meta: {
        engine,
        country: where.country,
        lang: where.lang,
        task: taskId,
        step: stepN,
        // The list as data too, for the round that reads it.
        results: results.map((r) => ({
          rank: r.rank,
          title: r.title,
          url: r.url,
          date: r.pageDate,
          snippet: r.snippet,
        })),
      },
    });
  }

  /**
   * Queues addresses to read: for each one the Brain does not have as a "web" record, a placeholder
   * record and a task for the fetcher, in one transaction a batch. Skips an address the Brain has
   * (by its normal form: scheme and host in small letters, no fragment, no trailing slash), one
   * repeated in the batch, one on the never-list and one with a user name or a password.
   */
  async function queueAddresses(input: {
    brainId: string;
    /** The task that found them. */
    taskId: string;
    addresses: string[];
  }): Promise<QueueAnswer> {
    const skipped: QueueAnswer["skipped"] = [];
    const fresh: { url: string }[] = [];
    const seen = new Set<string>();
    for (const raw of input.addresses) {
      const checked = checkAddress(raw, config.neverHosts);
      if (!checked.ok) {
        skipped.push({ url: raw, reason: checked.reason });
        continue;
      }
      if (seen.has(checked.url)) {
        skipped.push({ url: raw, reason: "duplicate" });
        continue;
      }
      seen.add(checked.url);
      fresh.push({ url: checked.url });
    }
    if (fresh.length === 0) return { queued: [], skipped };
    const done = await data.queueFetches({
      brainId: input.brainId,
      foundBy: input.taskId,
      addresses: fresh,
    });
    for (const url of done.known) skipped.push({ url, reason: "known" });
    return { queued: done.queued, skipped };
  }

  return { search, queueAddresses };
}

export type Searcher = ReturnType<typeof createSearcher>;
export { SerperError };
