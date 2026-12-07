// Why a model call failed, and whether that can pass (task R2; run 6, finding 2).
//
// A call that failed for a reason that can pass (the provider is down or overloaded, a rate limit, a lost
// connection, a timeout, no key or a key refused, our own month lock busy, the level 3 hold) is not the end of
// the work: the task waits, with a wait note, and the loop takes it again. A call that failed for a reason that
// cannot pass (the provider refused the request itself, a reply that is never in the form) ends the task failed,
// with that reason, so it shows in Sorunlar and its file is counted as a problem.
//
// The reason is a code of REASON_CODES (packages/contracts). The contract has no code for a rate limit or a
// provider that is down: both are "model_down" here, the nearest one (listed under "Contract needs" in the PR).

import type { ReasonCode } from "@hq/contracts";
import type { Answer } from "../model/index.js";

export type CallFailure = {
  /** True: asking again later can work. False: the same request fails again. */
  passing: boolean;
  code: ReasonCode;
  /** Plain English for a person, with no Brain words: it goes into a step's error. */
  words: string;
};

/** A reply that was not in the one form twice, cut at its cap or empty: asking again gives the same. */
export const BAD_REPLY: CallFailure = {
  passing: false,
  code: "bad_reply",
  words: "the model's reply could not be read",
};

const TIMEOUT = /time(d)?[ -]?out|abort/i;

/** The failure of a call that did not answer, as the money wrapper told it. */
export function failureOf(answer: Exclude<Answer, { ok: true }>): CallFailure {
  switch (answer.why) {
    case "failed": {
      const status = "status" in answer ? (answer.status ?? null) : null;
      if (status === null) {
        return TIMEOUT.test(answer.reason)
          ? { passing: true, code: "timeout", words: "the model did not answer in time" }
          : { passing: true, code: "model_down", words: "the model could not be reached" };
      }
      if (status === 408) {
        return { passing: true, code: "timeout", words: "the model did not answer in time" };
      }
      if (status === 429) {
        return {
          passing: true,
          code: "model_down",
          words: "the provider's rate limit was reached",
        };
      }
      if (status === 401 || status === 403) {
        return { passing: true, code: "model_down", words: "the provider did not take the key" };
      }
      if (status >= 500) {
        return { passing: true, code: "model_down", words: "the provider is down or overloaded" };
      }
      return {
        passing: false,
        code: "provider_refused",
        words: "the provider refused the request",
      };
    }
    case "not_counted":
      return {
        passing: true,
        code: "model_down",
        words: "the provider could not count the request",
      };
    case "busy":
      return { passing: true, code: "model_down", words: "the month's lock was busy" };
    case "held_back":
      // The Brain's switch can go off. A call with more personal values than it can mask stays so.
      return "level3" in answer && answer.level3
        ? { passing: true, code: "held_back", words: "the Brain holds level 3 text back" }
        : {
            passing: false,
            code: "held_back",
            words: "the request holds too many personal values",
          };
    case "cap":
      return { passing: true, code: "cap", words: "a money cap was reached" };
    case "no_route":
    case "no_price":
      return { passing: false, code: "other", words: "the model has no route or no price" };
    case "task_not_running":
      return { passing: false, code: "other", words: "the task is not running" };
  }
}

/** How long a task waits for the model before the loop takes it again: 1, 2, 4 ... minutes, at most an hour. */
export function modelWaitSeconds(waitsBefore: number): number {
  return Math.min(3600, 60 * 2 ** Math.min(Math.max(waitsBefore, 0), 6));
}

/** The target of the loop's wait note for a task whose calls failed: counted for the next wait's length. */
export const MODEL_WAIT_TARGET = "model:wait";

/** The fixed text of that note (events.md, "A step": no Brain words). */
export const MODEL_WAIT_WORDS = "waiting: the model did not answer; the task is taken again later";
