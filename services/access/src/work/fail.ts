// Why a model call failed, and whether that can pass (task R2; run 6, finding 2).
//
// A call is sorted by what its error MEANS, not only by its status. One question decides: is anything about this
// file (this request) wrong?
//   - No: the provider is down or overloaded, a rate limit or the provider's spend limit, no credit left, a key that
//     was refused, a model name the provider does not know or a setting of ours in config/ it refuses, a lost
//     connection, a timeout (also a body that did not arrive in time), our own month lock busy, the level 3 hold.
//     Asking again later can work: the task waits, with a wait note, and the loop takes it again, at most once an
//     hour, for as long as it takes. The reason is the nearest existing code ("model_down", "timeout", "held_back",
//     "cap").
//   - Yes: the request's own content was refused (too large after our own splitting, not valid, unprocessable), or
//     the reply is never in the form after the tries the card allows, or the model refused it. The same request
//     fails again: the task ends failed with that reason, so it shows in Sorunlar and its file is a problem.
//   - Not known: an error with no status that is not a lost connection or a timeout (a fault in our own code, say,
//     also one in our own fetch wrapper under a connection error), or a status the provider's documents do not
//     list. It is tried at most UNKNOWN_TRIES times, with the same back-off, and then the task ends failed with
//     "other" and the error's class name.
//
// The rows of FAILURE_TABLE follow the provider's documented error shapes: the Anthropic SDK's error classes
// (the SDK that src/model/anthropic.ts loads, version 1.11.0: src/core/error.ts and the error codes in
// src/resources/shared.ts) and the API's errors page (platform.claude.com/docs/en/api/errors, read 7 Dec 2026).
// test/fail.test.ts has a row each.
//
// The reason is a code of REASON_CODES (packages/contracts). The contract has no code for a rate limit or a
// provider that is down: both are "model_down" here, the nearest one (listed under "Contract needs" in the PR).

import type { ReasonCode } from "@hq/contracts";
import type { Answer, Fault } from "../model/index.js";

export type CallFailure = {
  /** True: asking again later can work (the task waits). False: the same request fails again. */
  passing: boolean;
  code: ReasonCode;
  /** Plain English for a person, with no Brain words: it goes into a step's error. */
  words: string;
  /**
   * Not known whether it can pass: the most tries before the task ends failed with "other". Left out: a reason
   * that can pass waits for as long as it takes.
   */
  tries?: number;
  /** For an error that is not known: its class name, for the end note. */
  name?: string;
  /**
   * Review L1, finding 5: the wait is our own (the month's lock, the task's row or a database connection was not free
   * in time), not the provider's. It does not slow the loop of several tasks (src/work/pool.ts).
   */
  ours?: true;
};

/** A reply that was not in the one form twice, cut at its cap, empty or refused: asking again gives the same. */
export const BAD_REPLY: CallFailure = {
  passing: false,
  code: "bad_reply",
  words: "the model's reply could not be read",
};

/** How many times a call whose error is not known is tried before its task ends failed. */
export const UNKNOWN_TRIES = 5;

const wait = (code: ReasonCode, words: string): CallFailure => ({ passing: true, code, words });
const lasting = (words: string): CallFailure => ({
  passing: false,
  code: "provider_refused",
  words,
});
const unknown = (f: Fault): CallFailure => ({
  passing: true,
  code: "other",
  words: `an error that is not known (${f.name})`,
  tries: UNKNOWN_TRIES,
  name: f.name,
});

/** The SDK's class for a client timeout, and the abort that ends a fetch. */
const TIMEOUT_NAMES = new Set(["APIConnectionTimeoutError", "AbortError", "TimeoutError"]);
const TIMEOUT_WORDS = /\btime(d)?[ -]?out\b/i;
/** The name of a fault in our own fetch wrapper (OwnFetchError in src/model/anthropic.ts). */
const OWN_FETCH = /\bOwnFetchError\b/;
/** A connection lost or refused on its way (Node's and undici's codes), or fetch's own failure. */
const NETWORK =
  /\b(ECONNRESET|ECONNREFUSED|ECONNABORTED|ETIMEDOUT|EPIPE|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ENETDOWN|UND_ERR_[A-Z_]+)\b|fetch failed|socket hang up|other side closed|terminated/i;
/**
 * A 400 that is about the account, not the request: the spend limit the organisation set (the API answers 400
 * for it, errors page), credit or billing. The SDK says not to match its words; the API gives no code for this one,
 * so the words are the only way (the lead's ruling, R2 review).
 */
const ACCOUNT_WORDS =
  /credit|billing|balance|spend(ing)? limit|usage limit|payment|plans? ?& ?billing/i;
/**
 * A 400 about a parameter our config sets (config/models.yaml and the cards): the model, max_tokens, thinking and
 * its budget, temperature, top_p, top_k, effort. The API names the parameter first in its message ("max_tokens:
 * ..."), so only a message that starts with one counts (third review R2, finding 5): a 400 about the request's
 * content may mention "model" or "thinking" anywhere. And two fixed phrases: a parameter the API does not take, and
 * one that is set only with thinking on.
 */
const CONFIG_PARAMETER =
  /^`?(model|max_tokens|thinking(\.budget_tokens)?|temperature|top_[pk]|output_config(\.effort)?)`?\s*:/i;
const CONFIG_PHRASES =
  /extra inputs are not permitted|may only be set .* when thinking is enabled/i;
const configWords = (message: string) => {
  const inner = innerMessage(message);
  return CONFIG_PARAMETER.test(inner) || CONFIG_PHRASES.test(inner);
};

/**
 * The provider's own words in an SDK error's message: the SDK writes "400 " and then the error body as JSON
 * ({"type":"error","error":{"message":"..."}}), or "400 " and the words.
 */
export function innerMessage(message: string): string {
  const text = message.replace(/^\d{3}\s+/, "").trim();
  if (text.startsWith("{")) {
    try {
      const body = JSON.parse(text) as { error?: { message?: unknown }; message?: unknown };
      const words = body.error?.message ?? body.message;
      if (typeof words === "string") return words.trim();
    } catch {
      // Not JSON after all: the words as they are.
    }
  }
  return text;
}
/** A 400 about the length of the input: the request's own, even when it names max_tokens. */
const LENGTH_WORDS = /prompt is too long|input length|context (limit|window)/i;
/**
 * error.details.error_code values (resources/shared.ts) about the organisation, its spend, its keys or its
 * encryption, never the request: with any status, nothing about the file is wrong.
 */
const ACCOUNT_CODES = new Set([
  "contract_spend_limit_reached",
  "enforced_spend_limit_reached",
  "linked_organization_billing_unavailable",
  "linked_organization_spend_limit_reached",
  "ramp_limit_exceeded",
  "cmek_context_unavailable",
  "cmek_key_unreachable",
  "organization_on_hold",
  "organization_type_not_supported",
  "parent_organization_required",
  "cmek_key_disabled",
  "cmek_key_network_blocked",
  "claude_code_key_creator_not_member",
  "claude_code_version_too_old",
]);

/** One row of the table: when it applies, and what the failure is. The first row that applies wins. */
export type FailureRow = {
  when: string;
  applies: (f: Fault) => boolean;
  failure: (f: Fault) => CallFailure;
};

const is = (status: number) => (f: Fault) => f.status === status;

export const FAILURE_TABLE: readonly FailureRow[] = [
  // No status: no answer came from the provider.
  {
    // Third review R2, finding 3: a fault in our own fetch wrapper (OwnFetchError in src/model/anthropic.ts),
    // which the SDK wraps in APIConnectionError. It is ours, not the network's: not known.
    when: "no status, a fault in our own fetch wrapper",
    applies: (f) => f.status === null && (OWN_FETCH.test(f.name) || OWN_FETCH.test(f.under ?? "")),
    failure: unknown,
  },
  {
    when: "no status, a client timeout or an abort",
    applies: (f) =>
      f.status === null &&
      (TIMEOUT_NAMES.has(f.name) ||
        TIMEOUT_WORDS.test(f.message) ||
        TIMEOUT_WORDS.test(f.under ?? "")),
    failure: () => wait("timeout", "the model did not answer in time"),
  },
  {
    // The SDK raises APIConnectionError when its fetch failed. Our own fetch wrapper names its faults (the row
    // above); what else lies under it differs by runtime: "fetch failed" on Node, "Network connection lost." or
    // "internal error" on a Cloudflare Worker (second review R2, finding 2). So the class alone decides.
    when: "no status, the connection was lost or refused",
    applies: (f) =>
      f.status === null &&
      (f.name === "APIConnectionError" || NETWORK.test(f.message) || NETWORK.test(f.under ?? "")),
    failure: () => wait("model_down", "the model could not be reached"),
  },
  {
    when: "no status, anything else (a fault in our own code, say)",
    applies: (f) => f.status === null,
    failure: unknown,
  },
  // The provider answered with a status.
  {
    when: "408 request_timeout",
    applies: is(408),
    failure: () => wait("timeout", "the model did not answer in time"),
  },
  {
    when: "429 rate_limit_error: a rate limit, a ramp limit or a spend limit (enforced_spend_limit_reached ...)",
    applies: is(429),
    failure: () => wait("model_down", "the provider's rate or spend limit was reached"),
  },
  {
    when: "401 authentication_error: the key",
    applies: is(401),
    failure: () => wait("model_down", "the provider did not take the key"),
  },
  {
    when: "402 billing_error: billing or payment",
    applies: is(402),
    failure: () => wait("model_down", "the provider's account cannot be billed"),
  },
  {
    when: "403 permission_error: the key may not use it",
    applies: is(403),
    failure: () => wait("model_down", "the key may not use the model"),
  },
  {
    when: "404 not_found_error: a model name the provider does not know",
    applies: is(404),
    failure: () =>
      wait("model_down", "the provider does not know the model; see config/models.yaml"),
  },
  {
    when: "about the account: billing_error, an organisation's or spend code, or a 400 that speaks of credit or a limit",
    applies: (f) =>
      f.type === "billing_error" ||
      (f.code !== null && ACCOUNT_CODES.has(f.code)) ||
      (f.status === 400 && ACCOUNT_WORDS.test(f.message)),
    failure: () => wait("model_down", "the provider's account has no credit or reached a limit"),
  },
  {
    // Second review R2, finding 3: the body did not arrive in time (a slow line), nothing about the request.
    when: "400 request_body_timeout: the body did not arrive in time",
    applies: (f) => f.code === "request_body_timeout",
    failure: () => wait("timeout", "the request did not reach the provider in time"),
  },
  {
    when: "413 request_too_large: too large after our own splitting",
    applies: is(413),
    failure: () => lasting("the request is too large for the provider"),
  },
  {
    // Second review R2, finding 4: a 400 about a setting of ours in config/ (max_tokens over the model's limit, a
    // parameter the routed model does not take: thinking, temperature ...), not about the file. A config fix, like
    // the 404 for a model name: it waits. A 400 about the length of the input stays the request's own.
    when: "400 invalid_request_error about a setting in config/ (max_tokens, thinking, temperature ...)",
    applies: (f) => f.status === 400 && configWords(f.message) && !LENGTH_WORDS.test(f.message),
    failure: () =>
      wait("model_down", "the provider refused a setting of ours; see config/models.yaml"),
  },
  {
    when: "400 invalid_request_error: the request's own content",
    applies: is(400),
    failure: () => lasting("the provider refused the request"),
  },
  {
    when: "422 unprocessable",
    applies: is(422),
    failure: () => lasting("the provider could not process the request"),
  },
  {
    when: "504, or timeout_error with any status",
    applies: (f) => f.status === 504 || f.type === "timeout_error",
    failure: () => wait("timeout", "the model did not answer in time"),
  },
  {
    // 501 Not Implemented never passes: it is not known (tried UNKNOWN_TRIES times), never a wait for ever.
    when: "500 to 599 but 501: api_error, 503, 529 overloaded_error",
    applies: (f) => f.status !== null && f.status >= 500 && f.status <= 599 && f.status !== 501,
    failure: () => wait("model_down", "the provider is down or overloaded"),
  },
  {
    when: "499 client closed: we gave up waiting",
    applies: is(499),
    failure: () => wait("timeout", "the model did not answer in time"),
  },
  {
    when: "any other status (409, 412, 431 ...)",
    applies: () => true,
    failure: unknown,
  },
];

/** The failure of one error, by the first row of FAILURE_TABLE that applies. */
export function failureOfFault(fault: Fault): CallFailure {
  for (const row of FAILURE_TABLE) {
    if (row.applies(fault)) return row.failure(fault);
  }
  return unknown(fault);
}

/** The failure of a call that did not answer, as the money wrapper told it. */
export function failureOf(answer: Exclude<Answer, { ok: true }>): CallFailure {
  switch (answer.why) {
    case "failed": {
      if ("fault" in answer && answer.fault) return failureOfFault(answer.fault);
      // An answer from before faults were kept: its status only.
      const status = "status" in answer ? (answer.status ?? null) : null;
      return failureOfFault({
        status,
        type: null,
        code: null,
        name: "Error",
        message: answer.reason,
        under: null,
      });
    }
    case "not_counted":
      return wait("model_down", "the provider could not count the request");
    case "busy":
      return {
        ...wait(
          "model_down",
          "our own database was busy (the month's lock, the task's row or a free connection)",
        ),
        ours: true,
      };
    case "held_back":
      // The Brain's switch can go off. A call with more personal values than it can mask stays so.
      return "level3" in answer && answer.level3
        ? wait("held_back", "the Brain holds level 3 text back")
        : {
            passing: false,
            code: "held_back",
            words: "the request holds too many personal values",
          };
    case "cap":
      return wait("cap", "a money cap was reached");
    case "no_route":
    case "no_price":
      return { passing: false, code: "other", words: "the model has no route or no price" };
    case "task_not_running":
      return { passing: false, code: "other", words: "the task is not running" };
  }
}

/** The longest base wait, so that a wait with its spread is never under an hour once it has grown: 3600 / 0.8. */
const LONGEST_BASE_SECONDS = 4500;
/** The spread of every wait: plus or minus this share, so tasks that failed together do not wake together. */
export const WAIT_SPREAD = 0.2;

/**
 * How long a task waits for the model before the loop takes it again: 1, 2, 4 ... minutes, each with a random spread
 * of plus or minus 20 percent, in milliseconds' steps. Once grown, the wait is 60 to 90 minutes: at most once an
 * hour. "random" is a number in [0, 1).
 */
export function modelWaitSeconds(waitsBefore: number, random: () => number = Math.random): number {
  const n = Math.min(Math.max(Math.floor(waitsBefore), 0), 7);
  const base = Math.min(LONGEST_BASE_SECONDS, 60 * 2 ** n);
  const spread = 1 - WAIT_SPREAD + 2 * WAIT_SPREAD * Math.min(Math.max(random(), 0), 0.999_999);
  return Math.round(base * spread * 1000) / 1000;
}

/** The target of the loop's wait note for a task whose calls failed for a reason that can pass. */
export const MODEL_WAIT_TARGET = "model:wait";
/** The target of the loop's note for a task whose call failed with an error that is not known: counted to its tries. */
export const MODEL_RETRY_TARGET = "model:retry";

/** The fixed text of that note (events.md, "A step": no Brain words). */
export const MODEL_WAIT_WORDS = "waiting: the model did not answer; the task is taken again later";
