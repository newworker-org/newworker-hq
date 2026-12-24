// The real model provider: the Claude API through the official Anthropic TypeScript SDK.
// Only the money wrapper (./index.ts) is handed one, made by ./try.ts or a later loop in
// src/model/. The SDK sends its requests with fetch, so this runs on Node and on a Cloudflare
// Worker alike. The key comes from the settings (ANTHROPIC_API_KEY, see src/settings.ts).
//
// What is set here on purpose, so the environment cannot change it:
//   - The address. ANTHROPIC_BASE_URL could send every call, with the key, elsewhere.
//   - No log from the SDK. ANTHROPIC_LOG=debug would print requests and replies.
//   - Only the headers the SDK itself makes, and the betas the code chose (BETAS).
//     ANTHROPIC_CUSTOM_HEADERS could add others, such as a beta that changes what a call costs,
//     and could change the SDK's own: the API version, or the key. So every request is rebuilt
//     on its way out (ownHeaders): the key and the API version are set here, an anthropic-beta
//     keeps only the values in BETAS, a few plain headers of the SDK pass, and every other one
//     is taken off. A header a later feature needs (anthropic-workspace-id, say) is added to
//     ownHeaders on purpose, with a test.
//   - One attempt per call. The SDK would try a call again after a timeout, and a call the
//     provider was still working on can be billed twice. The wrapper writes one step per call.
// Errors come out with the key taken out of their text and no "cause" kept. They keep their
// status and the type in the provider's own error body, when the body was the provider's.

import Anthropic from "@anthropic-ai/sdk";
import type { BatchResultLine, ModelProvider, ModelRequest } from "./provider.js";

export const ANTHROPIC_ADDRESS = "https://api.anthropic.com";

/**
 * How long one call may take. The longest answer the wrapper asks for is 16,000 tokens without
 * streaming (MAX_TOKENS_LIMIT in ./index.ts). At 30 tokens a second, slower than any routed
 * model writes, that is about 9 minutes, so a call gets 10. A Worker woken by a queue message
 * may run 15 minutes (docs/decisions/0004-cloudflare-facts.md).
 */
export const CALL_TIMEOUT_MS = 10 * 60 * 1000;
/** Counting is quick and costs nothing: a short wait, and the SDK may try it again twice. */
export const COUNT_TIMEOUT_MS = 30_000;

/** A key is printable ASCII with no space: anything else could break a header or a log. */
export const KEY_SHAPE = /^[!-~]+$/;

/**
 * The API version, as SDK 1.11.0 sends it. Set on every request here, so the environment cannot
 * change it. test/model-door.test.ts fails when the SDK sends another one: an SDK update then
 * changes this line on purpose.
 */
export const ANTHROPIC_VERSION = "2026-10-21";

/**
 * The betas the code chooses to send, in the anthropic-beta header of every request. None yet.
 * A beta can change what a call does or costs, so one is added here on purpose, with its price
 * checked, and never by the environment.
 */
export const BETAS: readonly string[] = [];

/** Plain headers of the SDK that pass as they are. They change neither where nor what is billed. */
const PLAIN_HEADER = /^(accept|content-type|content-length|user-agent|x-stainless-[a-z0-9-]+)$/i;

/**
 * The headers a request leaves with. The key and the API version are set here, whatever the
 * request held. anthropic-beta keeps only the values in "betas". The plain headers pass. Every
 * other header is taken off.
 */
export function ownHeaders(given: Headers, key: string, betas: readonly string[]): Headers {
  const headers = new Headers();
  for (const [name, value] of given) {
    if (PLAIN_HEADER.test(name)) headers.set(name, value);
  }
  headers.set("authorization", `Bearer ${key}`);
  headers.set("anthropic-version", ANTHROPIC_VERSION);
  const asked = (given.get("anthropic-beta") ?? "").split(",").map((b) => b.trim());
  const kept = betas.filter((b) => asked.includes(b));
  if (kept.length > 0) headers.set("anthropic-beta", kept.join(","));
  return headers;
}

/**
 * Third review R2, finding 3: a fault while our own fetch wrapper builds the request. The SDK wraps whatever its
 * fetch throws in APIConnectionError, so without its own name a bug of ours would read as a lost connection and
 * wait for ever. src/work/fail.ts sorts an error with this name under it as not known.
 */
export class OwnFetchError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause), { cause });
    this.name = "OwnFetchError";
  }
}

/**
 * The fetch the SDK is given: the request with our own headers only (ownHeaders), sent by `send`. A throw while
 * the request is built is ours, not the network's: it comes out as an OwnFetchError.
 *
 * `send` gets the caller's own signal, never the one of a Request made here. A Request made from another follows
 * that one's signal only while it is in memory. Once Node had cleaned it up, the time limit and the stop no longer
 * reached the call: it ran on, and was billed (CI, 23 Dec 2026).
 */
export function ownFetch(send: typeof fetch, key: string, betas: readonly string[]): typeof fetch {
  return (input, init) => {
    let headers: Headers;
    try {
      headers = ownHeaders(new Request(input, init).headers, key, betas);
    } catch (cause) {
      return Promise.reject(new OwnFetchError(cause));
    }
    return send(input, { ...init, headers });
  };
}

export type AnthropicOptions = {
  apiKey: string;
  callTimeoutMs?: number;
  /** For tests only: a fetch that never reaches the network. */
  fetch?: typeof fetch;
  /** For tests only: betas in place of BETAS. */
  betas?: readonly string[];
};

/**
 * A provider error as the wrapper sees it: a name, a status when there is one, words, and the
 * type in the provider's own error body ("overloaded_error", say). That type is null when the
 * body was not the provider's own: a gateway's error page, or no answer at all.
 */
export class ProviderError extends Error {
  constructor(
    name: string,
    message: string,
    readonly status: number | null,
    readonly errorType: string | null = null,
    /** error.details.error_code of the provider's own body ("enforced_spend_limit_reached", say), or null. */
    readonly errorCode: string | null = null,
    /**
     * Task R2: for an error with no status, what lies under it, in a few words ("TypeError: fetch failed
     * (ECONNRESET)"), so a lost connection is told from a fault in our own code (src/work/fail.ts). Null: nothing.
     */
    readonly under: string | null = null,
  ) {
    super(message);
    this.name = name;
  }
}

/** error.details.error_code of the provider's own body, as the SDK keeps it (APIError.errorCode), or null. */
export function providerErrorCode(cause: unknown): string | null {
  const kept = (cause as { errorCode?: unknown } | null)?.errorCode;
  if (typeof kept === "string" && kept.length > 0) return kept;
  const body = (cause as { error?: unknown } | null)?.error;
  const code = (body as { error?: { details?: { error_code?: unknown } } } | null)?.error?.details
    ?.error_code;
  return typeof code === "string" && code.length > 0 ? code : null;
}

/** The causes under an error, up to three deep, as "Name: message (CODE)" joined by " < ". Null: none. */
export function underOf(cause: unknown): string | null {
  const parts: string[] = [];
  let at = (cause as { cause?: unknown } | null)?.cause;
  for (let depth = 0; depth < 3 && at !== undefined && at !== null; depth += 1) {
    const name = at instanceof Error ? at.name : typeof at;
    const message = at instanceof Error ? at.message : String(at);
    const code = (at as { code?: unknown }).code;
    parts.push(`${name}: ${message}${typeof code === "string" ? ` (${code})` : ""}`.slice(0, 200));
    at = (at as { cause?: unknown }).cause;
  }
  return parts.length === 0 ? null : parts.join(" < ");
}

/**
 * The type of the provider's own error body, {"type":"error","error":{"type":"…"}}, which the
 * SDK keeps parsed in an API error's "error". Null for any other body: an HTML page or plain
 * text from a gateway or an edge server in between.
 */
export function providerErrorType(cause: unknown): string | null {
  const body = (cause as { error?: unknown } | null)?.error;
  if (body === null || typeof body !== "object") return null;
  if ((body as { type?: unknown }).type !== "error") return null;
  const inner = (body as { error?: unknown }).error;
  if (inner === null || typeof inner !== "object") return null;
  const type = (inner as { type?: unknown }).type;
  return typeof type === "string" && type.length > 0 ? type : null;
}

/** The text with the key taken out, also in its JSON-escaped form. */
export function withoutKey(text: string, key: string): string {
  let out = text;
  for (const form of [key, JSON.stringify(key).slice(1, -1)]) {
    if (form) out = out.split(form).join("[key]");
  }
  return out;
}

function clean(cause: unknown, key: string): ProviderError {
  const status = (cause as { status?: unknown } | null)?.status;
  const name = cause instanceof Error ? cause.name : "Error";
  const message = cause instanceof Error ? cause.message : String(cause);
  const errorType = providerErrorType(cause);
  const errorCode = providerErrorCode(cause);
  const under = underOf(cause);
  return new ProviderError(
    withoutKey(name, key),
    withoutKey(message, key),
    typeof status === "number" ? status : null,
    errorType === null ? null : withoutKey(errorType, key),
    errorCode === null ? null : withoutKey(errorCode, key),
    under === null ? null : withoutKey(under, key),
  );
}

const quiet = { error: () => {}, warn: () => {}, info: () => {}, debug: () => {} };

export function anthropicProvider(options: AnthropicOptions): ModelProvider {
  const key = options.apiKey;
  if (!KEY_SHAPE.test(key)) {
    throw new Error("The Claude API key holds a space or a sign that is not printable ASCII.");
  }
  const send = options.fetch ?? fetch;
  const betas = options.betas ?? BETAS;
  const ownHeadersOnly = ownFetch(send, key, betas);
  // The betas go with each request as a request option, which the SDK puts last.
  const withBetas = betas.length === 0 ? {} : { headers: { "anthropic-beta": betas.join(",") } };
  const client = new Anthropic({
    apiKey: key,
    baseURL: ANTHROPIC_ADDRESS,
    timeout: COUNT_TIMEOUT_MS,
    maxRetries: 2,
    logLevel: "off",
    logger: quiet,
    fetch: ownHeadersOnly,
  });

  return {
    async countTokens(request: ModelRequest) {
      try {
        const counted = await client.messages.countTokens(
          {
            model: request.model,
            messages: request.messages,
            ...(request.system === undefined ? {} : { system: request.system }),
            ...(request.tools === undefined ? {} : { tools: request.tools }),
          },
          withBetas,
        );
        return counted.input_tokens;
      } catch (cause) {
        throw clean(cause, key);
      }
    },
    async create(request: ModelRequest, signal?: AbortSignal) {
      try {
        return await client.messages.create(request, {
          ...withBetas,
          ...(signal === undefined ? {} : { signal }),
          maxRetries: 0,
          timeout: options.callTimeoutMs ?? CALL_TIMEOUT_MS,
        });
      } catch (cause) {
        throw clean(cause, key);
      }
    },
    // The batch door (CA4). No retry: a create sent twice would be two batches, paid twice.
    batches: {
      async create(requests) {
        try {
          const made = await client.messages.batches.create(
            { requests },
            { ...withBetas, maxRetries: 0, timeout: options.callTimeoutMs ?? CALL_TIMEOUT_MS },
          );
          return { id: made.id };
        } catch (cause) {
          throw clean(cause, key);
        }
      },
      async get(id) {
        try {
          const got = await client.messages.batches.retrieve(id, undefined, {
            ...withBetas,
            maxRetries: 0,
          });
          return { id: got.id, ended: got.processing_status === "ended" };
        } catch (cause) {
          throw clean(cause, key);
        }
      },
      async results(id) {
        try {
          const lines: BatchResultLine[] = [];
          const stream = await client.messages.batches.results(id, undefined, {
            ...withBetas,
            maxRetries: 0,
            timeout: options.callTimeoutMs ?? CALL_TIMEOUT_MS,
          });
          for await (const line of stream) lines.push(line);
          return lines;
        } catch (cause) {
          throw clean(cause, key);
        }
      },
    },
  };
}
