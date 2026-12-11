// The engine "serper": Google results from serper.dev, one HTTPS request a query.
// The key is read from HQ_SERPER_KEY by the caller and handed in here. It goes in one header and
// nowhere else: never in a log line, an error or a step (withoutKey takes it out of any text).

import type { WebSearchConfig } from "./config-text.js";
import type { SearchResult } from "./types.js";

/** An error of the engine. It has a status and a type only when serper itself answered with an error. */
export class SerperError extends Error {
  override name = "SerperError";
  constructor(
    message: string,
    readonly status: number | null,
    readonly errorType: string | null,
  ) {
    super(message);
  }
}

/** The text with the key taken out, also in its JSON-escaped form. */
export function withoutKey(text: string, key: string): string {
  let out = text;
  for (const form of [key, JSON.stringify(key).slice(1, -1), encodeURIComponent(key)]) {
    if (form) out = out.split(form).join("[key]");
  }
  return out;
}

type Organic = {
  title?: unknown;
  link?: unknown;
  snippet?: unknown;
  date?: unknown;
  position?: unknown;
};

const text = (v: unknown): string | null =>
  typeof v === "string" && v.trim() !== "" ? v.trim() : null;

/** One request. Sent once: no retry here, and none by the wrapper. */
export async function serperSearch(input: {
  config: WebSearchConfig;
  key: string;
  query: string;
  country: string;
  lang: string;
  fetch?: typeof fetch;
}): Promise<SearchResult[]> {
  const { config, key } = input;
  const send = input.fetch ?? fetch;
  let response: Response;
  try {
    response = await send(config.serper.url, {
      method: "POST",
      headers: { "x-api-key": key, "content-type": "application/json" },
      body: JSON.stringify({
        q: input.query,
        gl: input.country,
        hl: input.lang,
        num: config.results,
      }),
      signal: AbortSignal.timeout(config.serper.timeoutMs),
      redirect: "error",
    });
  } catch (cause) {
    const why = cause instanceof Error ? cause.name : "Error";
    // No status and no type: the request may have been billed (the wrapper prices it whole).
    throw new SerperError(withoutKey(`the request to serper failed (${why})`, key), null, null);
  }
  const body = await response.text().catch(() => "");
  if (!response.ok) {
    let own: string | null = null;
    try {
      const parsed = JSON.parse(body) as { message?: unknown };
      own = text(parsed.message);
    } catch {
      // not serper's own body: a gateway's page
    }
    // A 4xx with serper's own JSON body is a refusal: nothing was billed. So is a 402 (out of
    // credits) or a 429 (too many requests), whatever the body: serper bills neither.
    const refused =
      response.status === 402 ||
      response.status === 429 ||
      (own !== null && response.status >= 400 && response.status < 500);
    throw new SerperError(
      withoutKey(`serper answered ${response.status}${own ? `: ${own.slice(0, 200)}` : ""}`, key),
      response.status,
      refused ? "serper_refused" : null,
    );
  }
  let parsed: { organic?: unknown };
  try {
    parsed = JSON.parse(body) as { organic?: unknown };
  } catch {
    throw new SerperError("serper answered with text that is not JSON", null, null);
  }
  const organic: Organic[] = Array.isArray(parsed.organic) ? (parsed.organic as Organic[]) : [];
  const results: SearchResult[] = [];
  for (const o of organic) {
    const url = text(o.link);
    if (url === null) continue;
    results.push({
      rank: results.length + 1,
      title: text(o.title) ?? url,
      url,
      snippet: text(o.snippet),
      pageDate: text(o.date),
    });
    if (results.length >= config.results) break;
  }
  return results;
}
