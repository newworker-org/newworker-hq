// The searcher: one function to search a query for a Brain inside a task, and one to queue the
// addresses to read. Two engines in an order (config/web-search.yaml, "engines"): serper first, claude
// when serper has no key, refuses for credits or quota, or failed without being billed.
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
import type { RoundRoot } from "../data/rounds.js";
import { findIdentifiers } from "../model/finders.js";
import type { Model } from "../model/index.js";
import type { Clock, FileStore } from "../platform/types.js";
import { textKey } from "../storage-keys.js";
import { checkAddress } from "./address.js";
import { claudeAsk, readClaudeReply } from "./claude.js";
import type { Engine, WebSearchConfig } from "./config-text.js";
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
  /** Where the text of a lookup is kept. Needed by every search that keeps a result list. */
  files?: FileStore;
  /** For tests only: a fetch that never reaches the network. */
  fetch?: typeof fetch;
};

export type SearchTask = {
  id: string;
  brainId: string | null;
  worker: string;
  /** The task's round, found once by the loop and passed down to the money code. */
  round?: RoundRoot | null;
};

export type SearchInput = {
  task: SearchTask;
  query: string;
  options?: SearchOptions;
  /** Searches with this engine alone, not the ordered list of the config. For the compare command. */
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
      /** Says which engines did not answer and why, when the one that answered was not the first. */
      note: string | null;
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
        | "held_back"
        | "no_route"
        | "no_price";
      reason: string;
      stepN: number | null;
      /** For "cap": which cap refused (the wrapper's payload.cap: worker, run, named_run, round, month). */
      cap?: string;
      /** For "held_back": its Brain holds level 3 text back (brain.hold_level3), so the search may wait. */
      level3?: true;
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
    reason: "known" | "duplicate" | "never_host" | "credentials" | "invalid" | "dry_run";
  }[];
  /** The addresses skipped as "known", with the record the Brain has for each and the task that queued it. */
  knownRecords: { url: string; recordId: string; foundBy: string | null }[];
};

export function createSearcher(deps: SearcherDeps) {
  const { data, model, config, log } = deps;

  /** One engine's try: an answer, or a failure that says whether the next engine may be tried. */
  type Tried =
    | {
        ok: true;
        results: SearchResult[];
        costUsd: string;
        stepN: number;
        ranQuery: string | null;
      }
    | { ok: false; failure: Extract<SearchAnswer, { ok: false }>; next: boolean };

  async function tryEngine(
    engine: Engine,
    input: SearchInput,
    query: string,
    where: { country: string; lang: string },
  ): Promise<Tried> {
    if (engine === "claude") {
      const answer = await model.ask(claudeAsk(config, input.task, query, where));
      if (!answer.ok) {
        return {
          ok: false,
          // Nothing billed and nothing wrong with the question: the next engine may answer.
          next: answer.why === "failed" && answer.unbilled === true,
          failure: {
            ok: false,
            engine,
            why: answer.why,
            reason: answer.reason,
            stepN: answer.step?.n ?? null,
            ...("cap" in answer && answer.cap !== undefined ? { cap: answer.cap } : {}),
            ...(answer.why === "held_back" && answer.level3 ? { level3: true as const } : {}),
          },
        };
      }
      const read = readClaudeReply(answer.message, config.results);
      if (!read.ok) {
        // The step is written and priced as the provider billed it; the search gave nothing.
        return {
          ok: false,
          next: false,
          failure: { ok: false, engine, why: "failed", reason: read.reason, stepN: answer.step.n },
        };
      }
      return {
        ok: true,
        results: read.results,
        costUsd: answer.costUsd,
        stepN: answer.step.n,
        ranQuery: read.ranQuery,
      };
    }
    const key = deps.serperKey;
    if (key === null) {
      return {
        ok: false,
        next: true,
        failure: {
          ok: false,
          engine,
          why: "no_key",
          reason: "HQ_SERPER_KEY is not set: no search was made on serper",
          stepN: null,
        },
      };
    }
    const answer = await model.callPriced({
      task: input.task,
      target: query,
      usd: config.serper.usdPerSearch,
      verb: "found",
      what: "A search on serper",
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
        // Only a call serper refused itself (credits, quota, a bad request) is passed on. One that
        // may have been billed (a timeout, a cut connection) fails here, as the wrapper says.
        next: answer.why === "failed" && answer.unbilled === true,
        failure: {
          ok: false,
          engine,
          why: answer.why,
          reason: withoutKey(answer.reason, key),
          stepN: answer.step?.n ?? null,
          ...("cap" in answer && answer.cap !== undefined ? { cap: answer.cap } : {}),
          ...(answer.why === "held_back" && answer.level3 ? { level3: true as const } : {}),
        },
      };
    }
    return {
      ok: true,
      results: answer.result,
      costUsd: answer.costUsd,
      stepN: answer.step.n,
      ranQuery: null,
    };
  }

  async function search(input: SearchInput): Promise<SearchAnswer> {
    const engines = input.engine ? [input.engine] : config.engines;
    const query = input.query.trim().replace(/\s+/g, " ");
    if (query === "") throw new Error("a search needs a query");
    if (query.length > QUERY_MAX) throw new Error(`a query is at most ${QUERY_MAX} characters`);
    const keep = input.keep ?? true;
    if (keep && input.task.brainId === null) {
      throw new Error("a result list is kept in a Brain: the task has none (keep: false)");
    }
    // The text of a lookup is always kept: with nowhere to put it, nothing is searched or paid.
    if (keep && !deps.files) {
      throw new Error("a result list is kept as a text file: the searcher needs a file store");
    }
    const where = {
      country: input.options?.country ?? config.country,
      lang: input.options?.lang ?? config.lang,
    };
    if (!/^[a-z]{2}$/.test(where.country) || !/^[a-z]{2}$/.test(where.lang)) {
      throw new Error("country and lang are two small letters each");
    }

    // A query that holds a checked identifier is sent to no engine: one step, never the query.
    if (findIdentifiers(query).length > 0) {
      const step = await model.heldBack({
        task: input.task,
        target: "a web search held back",
        what: "A web search",
      });
      return {
        ok: false,
        engine: engines[0] ?? "serper",
        why: "held_back",
        reason: "A web search was held back: its query holds a personal identifier",
        stepN: step.n,
      };
    }

    // The engines in order. A fallback is kept in the record's `meta.fallback`; a `skipped` note step is written only
    // when no engine answered.
    const passed: string[] = [];
    for (const [i, engine] of engines.entries()) {
      const tried = await tryEngine(engine, input, query, where);
      if (!tried.ok) {
        const last = i === engines.length - 1;
        if (tried.next && !last) {
          passed.push(`${engine}: ${tried.failure.reason}`);
          log(`search for task ${input.task.id}: ${engine} did not answer (${tried.failure.why})`);
          continue;
        }
        const failure = tried.failure;
        const reason = [...passed, `${engine}: ${failure.reason}`].join("; ");
        // With no step of its own (no key) the failure is written as a note, as before.
        let stepN = failure.stepN;
        if (stepN === null && failure.why === "no_key") {
          stepN = await writeSkipped(input.task, query, reason);
          log(`search for task ${input.task.id} not made: ${reason}`);
        } else if (passed.length > 0) {
          await writeSkipped(input.task, query, reason);
        }
        return { ...failure, reason: passed.length > 0 ? reason : failure.reason, stepN };
      }
      const note = passed.length > 0 ? `${passed.join("; ")}, answered by ${engine}` : null;
      // An engine answered: no `skipped` step (it would read as a skip). The fallback stays in the record's meta.
      let recordId: string | null = null;
      if (keep && input.task.brainId !== null && deps.files) {
        recordId = await keepResults(
          deps.files,
          input.task.brainId,
          query,
          engine,
          where,
          tried.results,
          input.task.id,
          tried.stepN,
          tried.ranQuery,
          note,
        );
      }
      return {
        ok: true,
        engine,
        results: tried.results,
        recordId,
        costUsd: tried.costUsd,
        stepN: tried.stepN,
        note,
      };
    }
    throw new Error("the searcher has no engine to try");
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
    files: FileStore,
    brainId: string,
    query: string,
    engine: Engine,
    where: { country: string; lang: string },
    results: SearchResult[],
    taskId: string,
    stepN: number,
    ranQuery: string | null,
    fallback: string | null,
  ): Promise<string> {
    const id = crypto.randomUUID();
    const text = lookupText(results);
    const key = textKey(brainId, id, await sha256Hex(text));
    const bytes = encoder.encode(text);
    await files.put(
      key,
      new ReadableStream({
        start(controller) {
          controller.enqueue(bytes);
          controller.close();
        },
      }),
      bytes.length,
    );
    return data.keepLookup({
      id,
      brainId,
      title: query,
      textKey: key,
      meta: {
        // The engine that answered.
        engine,
        country: where.country,
        // The Claude tool is sent the country only: it takes no language.
        ...(engine === "serper" ? { lang: where.lang } : {}),
        // What the model actually searched for, which may differ from our query.
        ...(ranQuery !== null ? { ran_query: ranQuery } : {}),
        ...(fallback !== null ? { fallback } : {}),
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
   * repeated in the batch, one on the never-list and one with a user name or a password. Under a
   * round's root (rootId) each fetcher task is a child of it (src/data/search.ts, queueFetches).
   */
  async function queueAddresses(input: {
    brainId: string;
    /** The task that found them. */
    taskId: string;
    /** The research round's root task: each fetcher task is queued under it and counts in its cap. */
    rootId?: string | null;
    addresses: string[];
    /** Read into passages only: no Reader, no model money (the list reader's pages, task R1.1). */
    passagesOnly?: boolean;
  }): Promise<QueueAnswer> {
    const skipped: QueueAnswer["skipped"] = [];
    const fresh: { url: string; passagesOnly?: boolean }[] = [];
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
      fresh.push({
        url: checked.url,
        ...(input.passagesOnly === true ? { passagesOnly: true } : {}),
      });
    }
    if (fresh.length === 0) return { queued: [], skipped, knownRecords: [] };
    const done = await data.queueFetches({
      brainId: input.brainId,
      foundBy: input.taskId,
      ...(input.rootId ? { rootId: input.rootId } : {}),
      addresses: fresh,
    });
    for (const url of done.known) skipped.push({ url, reason: "known" });
    return { queued: done.queued, skipped, knownRecords: done.knownRecords };
  }

  return { search, queueAddresses };
}
export { SerperError };
