// The web search of a customer's run: Parallel's search, one HTTPS request for one or a few ways to say the same thing. It
// goes through the money wrapper (callPriced), like serper (../search/serper.ts), whose rules hold here too: sent once, and
// the key stands in one header and nowhere else.

import { withoutKey } from "../search/serper.js";
import type { SearchConfig } from "./config.js";

/** An error of the service. It has a type only when the service itself refused, and then it bills nothing. */
export class ParallelError extends Error {
  override name = "ParallelError";
  constructor(
    message: string,
    readonly status: number | null = null,
    readonly errorType: string | null = null,
  ) {
    super(message);
  }
}

/** What a search found. Its words show what a page is about. They are no proof: the page itself has to be opened. */
export type Found = { address: string; title: string | null; day: string | null; words: string[] };

/** How many sites one request may name: https://docs.parallel.ai/resources/source-policy, read on 2026-12-25. */
const SITES_MOST = 200;

const text = (v: unknown): string | null =>
  typeof v === "string" && v.trim() !== "" ? v.trim() : null;

export async function parallelSearch(input: {
  config: SearchConfig;
  key: string;
  queries: string[];
  /** Only on these sites, with all that stands below each. Left out: the whole web. */
  sites?: readonly string[];
  fetch?: typeof fetch;
}): Promise<Found[]> {
  const { config, key, sites } = input;
  if (sites?.length === 0) throw new Error("there is no site to search on");
  if (sites && sites.length > SITES_MOST)
    throw new Error(`the list has ${sites.length} sites, and one search takes ${SITES_MOST}`);
  let response: Response;
  try {
    response = await (input.fetch ?? fetch)(config.url, {
      method: "POST",
      headers: { "x-api-key": key, "content-type": "application/json" },
      body: JSON.stringify({
        search_queries: input.queries,
        mode: config.mode,
        max_chars_total: config.chars,
        advanced_settings: {
          ...{ location: config.country, max_results: config.results },
          ...(sites ? { source_policy: { include_domains: sites } } : {}),
        },
      }),
      signal: AbortSignal.timeout(config.timeoutMs),
      redirect: "error",
    });
  } catch (cause) {
    const why = cause instanceof Error ? cause.name : "Error";
    throw new ParallelError(`the request to the search service failed (${why})`);
  }
  let body: { message?: unknown; error?: { message?: unknown }; results?: unknown } | null = null;
  try {
    body = JSON.parse(await response.text());
  } catch {
    // A gateway's page, or a body that broke off.
  }
  const { status } = response;
  if (!response.ok) {
    const own = text(body?.error?.message) ?? text(body?.message);
    // Its own words with a 4xx, no money left (402) or too many requests (429): a refusal, and nothing is billed.
    const refused = status === 402 || status === 429 || (own !== null && status < 500);
    throw new ParallelError(
      withoutKey(
        `the search service answered ${status}${own ? `: ${own.slice(0, 200)}` : ""}`,
        key,
      ),
      status,
      refused ? "search_refused" : null,
    );
  }
  if (!Array.isArray(body?.results))
    throw new ParallelError("the search service answered with something we can't read");
  return body.results.flatMap((r: Record<string, unknown> | null) => {
    const address = text(r?.url);
    if (address === null || !/^https?:\/\//.test(address) || !URL.canParse(address)) return [];
    const words = Array.isArray(r?.excerpts) ? r.excerpts.flatMap((w) => text(w) ?? []) : [];
    return [{ address, title: text(r?.title), day: text(r?.publish_date), words }];
  });
}
