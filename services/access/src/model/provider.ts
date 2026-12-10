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

/** One line of a batch's results, as the provider gives it (custom_id and its result). */
export type BatchResultLine = Anthropic.Messages.MessageBatchIndividualResponse;

/**
 * The provider's batch door (CA4; events.md, Money rule 6). Each method is one request, sent once: no retry inside.
 * Errors are thrown as for create, without the key.
 */
export interface BatchDoor {
  /** Sends the requests as one batch. Each custom_id is the call's id. Returns the provider's batch id. */
  create(requests: { custom_id: string; params: ModelRequest }[]): Promise<{ id: string }>;
  /** Where the batch stands: "ended" when every request has its result. */
  get(id: string): Promise<{ id: string; ended: boolean }>;
  /** Every result line of an ended batch, in any order. Downloading costs nothing. */
  results(id: string): Promise<BatchResultLine[]>;
}

export interface ModelProvider {
  /** The input tokens of a request, counted by the provider. Costs nothing and writes no step. */
  countTokens(request: ModelRequest): Promise<number>;
  /**
   * One call, sent once: no retry inside. A refusal or a fault of the provider is thrown, and
   * its text never holds the key. `signal` cuts the call (the loop is stopping); the wrapper does not wait for it.
   */
  create(request: ModelRequest, signal?: AbortSignal): Promise<ModelReply>;
  /** The batch door. Left out: this provider has none, and every call goes the normal way. */
  batches?: BatchDoor;
}
