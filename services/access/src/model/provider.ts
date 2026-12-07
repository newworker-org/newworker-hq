// The shape of a model provider, as the money wrapper (./index.ts) uses it. The real one is
// ./anthropic.ts. Tests hand in a fake. Nothing outside src/model/ names the provider's SDK.

import type Anthropic from "@anthropic-ai/sdk";

/** One request to the model provider, as the Messages API takes it, without streaming. */
export type ModelRequest = Anthropic.MessageCreateParamsNonStreaming;

/** A reply, its usage and one content block, as the provider gives them. */
export type ModelReply = Anthropic.Message;
export type ModelUsage = Anthropic.Usage;
export type ModelMessage = Anthropic.MessageParam;
export type ModelTool = Anthropic.Tool;
/** A tool that runs at the provider: the web search tool (src/search/claude.ts). */
export type ModelServerTool = Anthropic.WebSearchTool20260318 | Anthropic.WebSearchTool20250305;

export interface ModelProvider {
  /** The input tokens of a request, counted by the provider. Costs nothing and writes no step. */
  countTokens(request: ModelRequest): Promise<number>;
  /**
   * One call, sent once: no retry inside. A refusal or a fault of the provider is thrown, and
   * its text never holds the key. `signal` cuts the call (the loop is stopping); the wrapper does not wait for it.
   */
  create(request: ModelRequest, signal?: AbortSignal): Promise<ModelReply>;
}
