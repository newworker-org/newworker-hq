// The one web search of "Bu mu?" (task R3.1), priced like every search: a "found" step of a task with its price,
// inside the caps (src/model/, callPriced). There is no Brain yet, so it is a task of the house (no brain_id) of the
// worker "kimlik", started and ended around the search. Only serper is asked: the other engine is a model, and this
// step calls none. Its results are not kept: nothing of the web is written before the person confirms one company.

import type { Data } from "../data/index.js";
import { createModel } from "../model/index.js";
import type { Cards, Clock, ModelProvider } from "../platform/types.js";
import type { WebSearchConfig } from "../search/config-text.js";
import { SerperError, serperSearch } from "../search/serper.js";
import type { SearchResult } from "../search/types.js";

/** The worker a "Bu mu?" search is written under. */
export const IDENTITY_WORKER = "kimlik";

const noModel: ModelProvider = {
  countTokens: async () => {
    throw new Error("Bu mu? calls no model");
  },
  create: async () => {
    throw new Error("Bu mu? calls no model");
  },
};

export type IdentitySearchDeps = {
  data: Data;
  web: WebSearchConfig;
  serperKey: string;
  /** What one start may spend, in dollars (config/identity.yaml search_cap_usd). */
  capUsd: string;
  clock: Clock;
  log: (line: string) => void;
  /** No search while the budget table has no total (HQ_TOTAL_NEEDED: readTotalNeeded in ../settings.ts). */
  totalNeeded?: boolean;
  fetch?: typeof fetch;
};

/** One search for the person who asked: the results and what it cost, or null when it failed or was refused. */
export function identitySearch(deps: IdentitySearchDeps, personId: string) {
  const cards: Cards = {
    get: async (w) =>
      w === IDENTITY_WORKER
        ? { worker: w, version: 1, budgetUsd: deps.capUsd, keepMessages: false }
        : null,
  };
  const model = createModel({
    data: deps.data,
    provider: noModel,
    cards,
    clock: deps.clock,
    log: deps.log,
    ...(deps.totalNeeded ? { totalNeeded: true } : {}),
  });
  return async (query: string): Promise<{ results: SearchResult[]; usd: number } | null> => {
    const taskId = await deps.data.startTask({
      brainId: null,
      worker: IDENTITY_WORKER,
      kind: "research",
      trigger: "hand",
      askedBy: personId,
      budgetUsd: deps.capUsd,
      dryRun: true,
    });
    let ok = false;
    try {
      const answer = await model.callPriced({
        task: { id: taskId, brainId: null, worker: IDENTITY_WORKER },
        target: query.slice(0, 400),
        usd: deps.web.serper.usdPerSearch,
        verb: "found",
        what: "A search on serper",
        send: () =>
          serperSearch({
            config: deps.web,
            key: deps.serperKey,
            query,
            country: deps.web.country,
            lang: deps.web.lang,
            ...(deps.fetch ? { fetch: deps.fetch } : {}),
          }),
      });
      if (!answer.ok) {
        deps.log(`Bu mu? search not made (${answer.why})`);
        return null;
      }
      ok = true;
      return { results: answer.result, usd: Number(answer.costUsd) };
    } catch (cause) {
      deps.log(
        `Bu mu? search failed: ${cause instanceof SerperError ? cause.message : cause instanceof Error ? cause.name : "error"}`,
      );
      return null;
    } finally {
      await deps.data.endTask(taskId, ok ? "done" : "failed", null).catch(() => {});
    }
  };
}
