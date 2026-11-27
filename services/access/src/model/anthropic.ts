// The real model provider: the Claude API through the official Anthropic TypeScript SDK.
// Only the money wrapper (./index.ts) is handed one. The SDK sends its requests with fetch, so
// this runs on Node and on a Cloudflare Worker alike. The key comes from the settings
// (ANTHROPIC_API_KEY, see src/settings.ts), never from the repository.

import Anthropic from "@anthropic-ai/sdk";
import type { ModelProvider } from "../platform/types.js";

export type AnthropicOptions = {
  apiKey: string;
  /** How long one attempt may take. The SDK's own default would be ten minutes. */
  timeoutMs?: number;
  /** The SDK tries again on 408, 409, 429, 5xx and a lost connection, waiting between tries. */
  maxRetries?: number;
  /** For tests only: a fetch that never reaches the network. */
  fetch?: typeof fetch;
};

export function anthropicProvider(options: AnthropicOptions): ModelProvider {
  const client = new Anthropic({
    apiKey: options.apiKey,
    // Said out loud, so ANTHROPIC_BASE_URL in the environment cannot send calls elsewhere.
    baseURL: "https://api.anthropic.com",
    timeout: options.timeoutMs ?? 120_000,
    maxRetries: options.maxRetries ?? 2,
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });
  return {
    async countTokens(request) {
      const counted = await client.messages.countTokens({
        model: request.model,
        messages: request.messages,
        ...(request.system === undefined ? {} : { system: request.system }),
        ...(request.tools === undefined ? {} : { tools: request.tools }),
      });
      return counted.input_tokens;
    },
    create: (request) => client.messages.create(request),
  };
}
