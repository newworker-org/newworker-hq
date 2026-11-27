// The real model provider: the Claude API through the official Anthropic TypeScript SDK.
// Only the money wrapper (./index.ts) is handed one, made by ./try.ts or a later loop in
// src/model/. The SDK sends its requests with fetch, so this runs on Node and on a Cloudflare
// Worker alike. The key comes from the settings (ANTHROPIC_API_KEY, see src/settings.ts).
//
// What is set here on purpose, so the environment cannot change it:
//   - The address. ANTHROPIC_BASE_URL could send every call, with the key, elsewhere.
//   - No log from the SDK. ANTHROPIC_LOG=debug would print requests and replies.
//   - Only the headers the SDK itself makes. ANTHROPIC_CUSTOM_HEADERS could add others, such as
//     a beta that changes what a call costs. Every other header is taken off before it is sent.
//   - One attempt per call. The SDK would try a call again after a timeout, and a call the
//     provider was still working on can be billed twice. The wrapper writes one step per call.
// Errors come out with the key taken out of their text and no "cause" kept.

import Anthropic from "@anthropic-ai/sdk";
import type { ModelProvider, ModelRequest } from "./provider.js";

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

/** The headers the SDK itself sends. Any other is taken off. */
const OWN_HEADER =
  /^(accept|anthropic-version|authorization|content-type|content-length|user-agent|x-stainless-[a-z-]+)$/i;

export type AnthropicOptions = {
  apiKey: string;
  callTimeoutMs?: number;
  /** For tests only: a fetch that never reaches the network. */
  fetch?: typeof fetch;
};

/** A provider error as the wrapper sees it: a name, a status when there is one, and words. */
export class ProviderError extends Error {
  constructor(
    name: string,
    message: string,
    readonly status: number | null,
  ) {
    super(message);
    this.name = name;
  }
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
  return new ProviderError(
    withoutKey(name, key),
    withoutKey(message, key),
    typeof status === "number" ? status : null,
  );
}

const quiet = { error: () => {}, warn: () => {}, info: () => {}, debug: () => {} };

export function anthropicProvider(options: AnthropicOptions): ModelProvider {
  const key = options.apiKey;
  if (!KEY_SHAPE.test(key)) {
    throw new Error("The Claude API key holds a space or a sign that is not printable ASCII.");
  }
  const send = options.fetch ?? fetch;
  const ownHeadersOnly: typeof fetch = (input, init) => {
    const request = new Request(input, init);
    const headers = new Headers();
    for (const [name, value] of request.headers) {
      if (OWN_HEADER.test(name)) headers.set(name, value);
    }
    return send(new Request(request, { headers }));
  };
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
        const counted = await client.messages.countTokens({
          model: request.model,
          messages: request.messages,
          ...(request.system === undefined ? {} : { system: request.system }),
          ...(request.tools === undefined ? {} : { tools: request.tools }),
        });
        return counted.input_tokens;
      } catch (cause) {
        throw clean(cause, key);
      }
    },
    async create(request: ModelRequest) {
      try {
        return await client.messages.create(request, {
          maxRetries: 0,
          timeout: options.callTimeoutMs ?? CALL_TIMEOUT_MS,
        });
      } catch (cause) {
        throw clean(cause, key);
      }
    },
  };
}
