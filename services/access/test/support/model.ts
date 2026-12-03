// A fake model provider for tests. It never reaches the network. It keeps every request it was
// sent, answers with the usage the test sets, and can move the test's clock as if it took time.

import type { ModelReply, ModelUsage } from "../../src/model/provider.js";
import type { ModelProvider, ModelRequest, WorkerCard } from "../../src/platform/types.js";
import { ANSWER_SYSTEM } from "../../src/work/cited-answer.js";
import type { TestClock } from "./platform.js";

export type FakeUsage = Partial<ModelUsage>;

/**
 * Whether a request is the Answerer's answer call: its system text is ANSWER_SYSTEM, alone or with the lines a
 * switch adds after it (answerSystem() in cited-answer.ts). With every switch off it is exactly ANSWER_SYSTEM.
 */
export function isAnswerSystem(system: unknown): boolean {
  return system === ANSWER_SYSTEM || String(system ?? "").startsWith(`${ANSWER_SYSTEM}\n`);
}

export class FakeModel implements ModelProvider {
  /** Every request sent with create(): one per provider request. */
  readonly sent: ModelRequest[] = [];
  /** Every request counted. */
  readonly counted: ModelRequest[] = [];
  /** What countTokens answers, or an error it throws. */
  count: number | Error = 20;
  /** The usage of the next replies. */
  usage: FakeUsage = { input_tokens: 20, output_tokens: 10 };
  /** When set, create() throws this instead of answering. */
  fail: Error | null = null;
  /** How long a call takes, on the test clock. */
  takesMs = 0;
  /** How long a call takes in real time, so calls sent together are on their way together. */
  waitsMs = 0;
  /** The model the reply names. Null: the model that was asked. */
  answersAs: string | null = null;
  /** Run while a call is on its way, after it was sent and before it answers. */
  during: (() => Promise<void>) | null = null;
  /** When set, the reply as it comes back, in place of the one made from "usage". */
  answer: unknown = null;
  /** When set, the text of each reply, made from the request (one worker, several kinds of call). */
  script: ((request: ModelRequest) => string) | null = null;

  /** When set and it returns a reply, that reply is sent in place of the usual one (cut replies). */
  intercept: ((request: ModelRequest) => ModelReply | null) | null = null;

  constructor(private readonly clock?: TestClock) {}

  async countTokens(request: ModelRequest): Promise<number> {
    this.counted.push(request);
    if (this.count instanceof Error) throw this.count;
    return this.count;
  }

  async create(request: ModelRequest): Promise<ModelReply> {
    this.sent.push(request);
    if (this.waitsMs > 0) await new Promise((done) => setTimeout(done, this.waitsMs));
    if (this.during) await this.during();
    this.clock?.move(this.takesMs);
    if (this.fail) throw this.fail;
    const forced = this.intercept?.(request) ?? null;
    if (forced) return forced;
    if (this.script) return reply(request.model, this.usage, this.script(request));
    if (this.answer !== null) return this.answer as ModelReply;
    return reply(this.answersAs ?? request.model, this.usage);
  }
}

export function reply(model: string, usage: FakeUsage, text = "Merhaba, nasılsın, dostum?") {
  const full: ModelUsage = {
    cache_creation: null,
    cache_creation_input_tokens: null,
    cache_read_input_tokens: null,
    inference_geo: null,
    input_tokens: 0,
    output_tokens: 0,
    output_tokens_details: null,
    server_tool_use: null,
    service_tier: "standard",
    speed: null,
    ...usage,
  };
  return {
    id: "msg_ornek",
    type: "message",
    role: "assistant",
    model,
    content: [{ type: "text", text, citations: null }],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: full,
  } as unknown as ModelReply;
}

/**
 * An error as ./anthropic.ts throws one for an answer with a status. "errorType" is the type in
 * the provider's own error body; null for a body that was not the provider's (a gateway's page).
 */
export function providerError(
  status: number,
  message = "Overloaded",
  errorType: string | null = "overloaded_error",
): Error {
  const error = new Error(message) as Error & { status: number; errorType: string | null };
  error.name = "OverloadedError";
  error.status = status;
  error.errorType = errorType;
  return error;
}

/** Cards the test writes, by worker. */
export function fakeCards(cards: Record<string, Partial<WorkerCard>>) {
  return {
    get: async (worker: string): Promise<WorkerCard | null> => {
      const card = cards[worker];
      if (!card) return null;
      return { worker, version: 1, budgetUsd: null, keepMessages: false, ...card };
    },
  };
}

/**
 * A reply the model's thinking used up: one thinking block, no text, stop_reason "max_tokens",
 * and output tokens equal to the cap (the defect found in E7b and E7c).
 */
export function cutReply(model: string, outputTokens: number) {
  const done = reply(model, { input_tokens: 20, output_tokens: outputTokens });
  return {
    ...done,
    content: [{ type: "thinking", thinking: "Örnek düşünce, bitmedi.", signature: "ornek" }],
    stop_reason: "max_tokens",
  } as unknown as ModelReply;
}

/** One search result of an answer request (a passage), as the fake reads it. */
export type SearchResult = { source: string; title: string; content: { text: string }[] };

/**
 * Makes the fake answer the Answerer's answer call (isAnswerSystem) with text
 * blocks and citations built from the search results the request held. `make` gets the results and the
 * question and answers pieces: the sentence and the result (and block range) it cites; a piece with no
 * `result` has no citation. Other calls (the sort) go on to `script`.
 */
export function answerWithCitations(
  fake: FakeModel,
  make: (
    results: SearchResult[],
    question: string,
  ) => { text: string; result?: number; from?: number; to?: number }[],
): void {
  fake.intercept = (req) => {
    if (!isAnswerSystem(req.system)) return null;
    const content = (req.messages[0]?.content ?? []) as {
      type: string;
      text?: string;
      source?: string;
      title?: string;
      content?: { text: string }[];
    }[];
    const results = content.filter((b) => b.type === "search_result") as unknown as SearchResult[];
    const question = (content.at(-1)?.text ?? "").replace(/^Question: /, "");
    const pieces = make(results, question).map((p) => {
      const r = p.result === undefined ? undefined : results[p.result];
      const from = p.from ?? 0;
      const to = p.to ?? from + 1;
      return {
        type: "text",
        text: p.text,
        citations: r
          ? [
              {
                type: "search_result_location",
                search_result_index: p.result,
                source: r.source,
                title: r.title,
                start_block_index: from,
                end_block_index: to,
                cited_text: r.content
                  .slice(from, to)
                  .map((c) => c.text)
                  .join(" "),
              },
            ]
          : null,
      };
    });
    return { ...reply(req.model, fake.usage, ""), content: pieces } as unknown as ModelReply;
  };
}
