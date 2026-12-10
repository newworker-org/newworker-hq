// How a handler reads a model's reply. One place, so no handler can lose a cut reply in silence.
//
// The models think before they write, and the thinking counts against max_tokens. When it uses
// the whole cap, the reply stops with stop_reason "max_tokens" and holds no text. Code that looks
// for JSON then finds none and says "not in the fixed form", which is wrong: nothing was wrong
// with the form, the reply never got written (task G1, found in E7b and E7c).
//
// A cut reply is a failed step that says so, and one more try with the cap doubled (never above
// the wrapper's limit). A second cut is a failed step too, and the caller counts its facts as left.

import { type Answer, MAX_TOKENS_LIMIT } from "../model/index.js";
import { type CallFailure, failureOf } from "./fail.js";
import type { StepInput, Tools } from "./run.js";

export type ReadReply =
  | { kind: "text"; text: string }
  /** stop_reason was "max_tokens": whatever text there is cannot be trusted to be whole. */
  | { kind: "cut"; tokens: number }
  /** The model stopped by itself and wrote no text block. */
  | { kind: "empty" };

type Message = Extract<Answer, { ok: true }>["message"];

/** The text of a reply, or why there is none. A cut wins over any text it has. */
export function readReply(message: Message): ReadReply {
  if (message.stop_reason === "max_tokens") {
    return { kind: "cut", tokens: message.usage.output_tokens };
  }
  const text = message.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  return text.trim() === "" ? { kind: "empty" } : { kind: "text", text };
}

export type Asked =
  | { ok: true; text: string }
  /**
   * The wrapper refused or failed the call, and wrote its own step. `failure` is this call's own, so a handler that
   * asks several calls at once never reads another call's failure (tools.failure() is the run's last).
   */
  | { ok: false; why: "refused"; failure: CallFailure }
  /** Cut at its cap twice (or at the limit once). A failed step was written for each. */
  | { ok: false; why: "cut"; tokens: number }
  | { ok: false; why: "empty" };

export const cutText = (tokens: number) => `cut at its cap: ${tokens} output tokens`;

/** A whole reply (its content blocks, citations included), or why there is none. */
export type AskedMessage = { ok: true; message: Message } | Exclude<Asked, { ok: true }>;

/**
 * One call and its whole reply. On a cut: a failed step, then one more call with the cap
 * doubled, up to MAX_TOKENS_LIMIT. A cap already at the limit has no room to grow: no second call.
 */
export async function askForMessage(
  tools: Pick<Tools, "ask" | "step">,
  input: Parameters<Tools["ask"]>[0],
  step: Pick<StepInput, "target">,
): Promise<AskedMessage> {
  let maxTokens = input.maxTokens;
  for (let attempt = 1; ; attempt += 1) {
    const answer = await tools.ask({ ...input, maxTokens });
    if (!answer.ok) return { ok: false, why: "refused", failure: failureOf(answer) };
    const got = readReply(answer.message);
    if (got.kind === "text") return { ok: true, message: answer.message };
    if (got.kind === "empty") {
      await tools.step({
        verb: "failed",
        target: step.target,
        kind: "action",
        state: "failed",
        error: "the reply had no text",
      });
      return { ok: false, why: "empty" };
    }
    const bigger = Math.min(maxTokens * 2, MAX_TOKENS_LIMIT);
    const again = attempt === 1 && bigger > maxTokens;
    await tools.step({
      verb: "failed",
      target: step.target,
      kind: "action",
      state: "failed",
      error: `${cutText(got.tokens)}${again ? `; asking once more with a cap of ${bigger}` : ""}`,
    });
    if (!again) return { ok: false, why: "cut", tokens: got.tokens };
    maxTokens = bigger;
  }
}

/** One call and its reply's text. */
export async function askForText(
  tools: Pick<Tools, "ask" | "step">,
  input: Parameters<Tools["ask"]>[0],
  step: Pick<StepInput, "target">,
): Promise<Asked> {
  const got = await askForMessage(tools, input, step);
  if (!got.ok) return got;
  const read = readReply(got.message);
  return { ok: true, text: read.kind === "text" ? read.text : "" };
}
