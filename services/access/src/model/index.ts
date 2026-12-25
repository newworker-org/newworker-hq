// The money wrapper: the one door for every model call (docs/contracts/events.md, "Money").
//
// Before a call:
//   1. The task is read from the database. Its Brain and worker must be the ones the caller
//      names, and it must be running. Its budget is the one in the task row, never the caller's.
//   2. The model comes from model_route by job. No model is named in code.
//   3. The price is the model_price row valid on the day of the call (UTC). No price: no call.
//   4. A first check with no request sent: max_tokens at the cheaper output price, and no input
//      at all. When even that passes a cap, the call is refused here and nothing is sent.
//   5. The worst case: the input tokens, counted by the provider, plus 10 percent, at the dearest
//      input price the call may pay, plus max_tokens at the output price. If counting fails, a
//      request of plain text takes one token per byte; one with tools, or with a file or an
//      address the provider fetches, is not sent (its size cannot be known from its bytes).
//   6. First the total, where there is one (budget "total", TotalSpend in src/data/money.ts): every
//      dollar this database ever spent, over all months, what an erase took away included. A copy
//      that needs one (HQ_TOTAL_NEEDED) and has none makes no paid call at all.
//      Then three caps: the worker's own (its card, per run), the run's (task.budget_usd) and the
//      month's (budget "month": every step of the calendar month in UTC, plus what calls on their
//      way hold, plus holds kept in the month for calls with no step). A fourth while a named
//      run is open (pnpm engine:run start <name>, src/data/runs.ts): the run's own cap, from
//      config/runs.yaml, over every call made while it is open, in every task. Over it the reason
//      starts "run cap reached", and the run is full: every later call is refused at 4, before
//      anything is sent. The first call whose hold takes the run to 80 percent of its cap or
//      more writes one step "flagged" that says so, once per run.
//      The check and the hold are one piece of work under the month's lock and the
//      task's row (reserve() in src/data/money.ts): when the money spent and held plus the worst
//      case would pass a cap, no request is sent. Otherwise the worst case is held in the task
//      until the step is written. So calls at the same moment, in one task or in many, cannot
//      together pass a cap. The wait for the month's lock and the task's row, both together,
//      ends after MONTH_LOCK_WAIT_MS: then the call is not made ("busy", and the reason names
//      the lock), with no hold and no Queue item. A step "skipped" is written when the month's
//      lock was the one, and none when it was the task's row (the step would wait for that row).
//   Each piece of work before the call is sent also waits at most POOL_WAIT_MS for a free
//   connection (src/data/index.ts). Past it the call is not made either ("busy", no step).
// A refusal at 2, 3, 4 or 6 writes one step "skipped" with the reason, stops the task and opens a
// "spend" item in the Queue, all in one piece of work. A1.1: over a cap a person can raise from that
// item (the run's, the round's: RAISABLE_CAPS), the task waits for them on it instead of stopping.
//
// After a call: exactly one step, before this returns. The tokens exactly as the provider gave
// them, the cost from the price row of the model that answered, how long it took. The step puts
// the real cost in the place of the hold. A call that failed writes a step "failed" (events.md,
// "Money", rule 4). When the provider itself answered with an error status (4xx or 5xx) and its
// own error body, it refused the request and the step costs 0. Anything else (a gateway's error
// page, a timeout after the request was sent, a lost connection, a reply cut after a 2xx) may
// have been billed: the step costs the whole hold, and says so. A reply that cannot be read (no usage, say) still writes its step,
// priced at the worst case that was held, and then the fault is thrown. A step that cannot be
// written fails the task and keeps the hold. Holds whose runner is gone are released by a sweep
// at the start of each call (releaseDeadHolds in src/data/money.ts). A step that comes after the
// sweep took its hold takes nothing back, so it never takes another call's hold (writeStep).
//
// One call is sent once. The provider does not try it again (src/model/anthropic.ts), and
// neither does this wrapper: a failed call is a "failed" step, and the caller decides whether to
// ask again. Asking again is a new call, with its own caps check and its own step.
//
// Masking (events.md, "Masking checked identifiers"): every request that carries Brain text has
// its checked identifiers (the finders of src/model/finders.ts: T.C. kimlik, IBAN, phone, e-mail,
// plate, card) replaced by `[[<kind>-<n>]]` by src/model/mask.ts, always, in every Brain, in the
// system prompt too. Both the token count and the send see only the masked request. The values
// live in the memory of this one call; the step's message holds the masked request and the reply
// as it came. The caller gets the reply with each placeholder the call sent put back to its value,
// in text and in tool input. More than 9999 values of one kind in one call: nothing is sent and
// nothing is held; one step "skipped" with the reason held_back, and the answer "held_back".
// heldBack() writes the same step for a web search whose query holds an identifier.
//
// Level 3 (events.md, "Hold back level 3"): while brain.hold_level3 is on, a call that states a
// level below 3 is sent; one that states 3 or 4, or none (4), is refused right after the task is
// found running, before routes, prices and caps: one step "skipped" (held_back), no money moves.
// The switch is read again in reserve(), under the task's row, the last piece of work before the
// request leaves: one turned on while the tokens were counted stops that send too.
//
// Each call that is sent has an id of its own (crypto.randomUUID), and its step carries it. A
// task has one step per call id, so when a step's COMMIT went through and its answer was lost,
// the next try of record() writes nothing and moves no money (events.md, "Money", rule 4).

import { ROUTING_JOBS, type RoutingJob } from "@hq/contracts";
import {
  type BatchRow,
  type Data,
  type Hold,
  type MonthWindow,
  type NewStep,
  type OpenRun,
  PoolWaitEnded,
  type Refusal,
  type ReserveView,
  type Spend,
  type Warning,
  type WrittenStep,
} from "../data/index.js";
import type { RoundRoot } from "../data/rounds.js";
import type { Cards, Clock, WorkerCard } from "../platform/types.js";
import type { BatchLane } from "./batch.js";
import { brainMonthOf } from "./brain-month.js";
import { MaskFull, maskRequest, unmaskReply } from "./mask.js";
import {
  attoToUsd,
  type BilledTokens,
  batchPriceOf,
  type CacheUse,
  costOf,
  leastWorstCase,
  MissingPrice,
  type PriceRow,
  usdToAtto,
  worstCase,
} from "./price.js";
import type {
  ModelMessage,
  ModelProvider,
  ModelReply,
  ModelRequest,
  ModelServerTool,
  ModelTool,
  ModelUsage,
} from "./provider.js";
import { spendTitle } from "./spend-title.js";

/** Above this a request must stream, which the wrapper does not do yet. */
export const MAX_TOKENS_LIMIT = 16_000;
/** Counted input tokens are raised by this share for the worst case: a count is an estimate. */
export const COUNT_MARGIN_PERCENT = 10;

/** The counted tokens with the margin, in whole numbers only (110 percent of 100 is 110, not 111). */
export const withMargin = (counted: number) =>
  counted + Math.ceil((counted * COUNT_MARGIN_PERCENT) / 100);
/** The error of a call held back because it holds too many values of one kind to mask. */
const HELD_BACK_MODEL = "held back: too many personal values in one call";
/** How long the provider keeps a batch's results (its batch page, read 2026-12-10): 29 days. */
const RESULTS_KEPT_MS = 29 * 24 * 60 * 60 * 1000;
/** The error of a call held back because its Brain holds level 3 text back. */
const HELD_BACK_LEVEL3 = "held back: this Brain holds level 3 text back";
/**
 * The level a call carries, denying by default: only a stated 1 or 2 is below 3. Anything else
 * (left out, 3, 4, or a value untyped code passed: 0, null, "3", 2.5) is 4.
 */
export function levelOf(stated: unknown): 1 | 2 | 4 {
  return stated === 1 || stated === 2 ? stated : 4;
}
/** Texts in a step (target, error) are cut to this many characters. */
const STEP_TEXT = 500;
/** How long to wait before writing a step again, after each failed try. Three tries in all. */
export const STEP_RETRY_MS = [250, 1000];
/**
 * The longest a call waits for the month's lock and then its task's row, both together
 * (src/data/money.ts). A reservation holds them for a few short statements, so a wait this long
 * means something hangs: the call is not made, and its answer says so ("busy"), the way the
 * migration runner bounds its own wait.
 */
export const MONTH_LOCK_WAIT_MS = 10_000;

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

/**
 * What the wrapper needs of the database. For HQ's own tasks that is createData (src/data/index.ts). A run of a customer's
 * team has a side of its own (src/data/customer/run-money.ts), under the same lock: there "task" is the run.
 */
export type ModelData = Pick<
  Data,
  "moneyPlan" | "priceOn" | "reserve" | "writeStep" | "writeNote" | "refuseCall" | "markUnrecorded"
> & { modelBatch?: Data["modelBatch"] };

export type Ask = {
  /** Which route the model comes from. Left out by a customer's run, whose order names its models. */
  job?: RoutingJob;
  task: {
    id: string;
    brainId: string | null;
    worker: string;
    round?: RoundRoot | null;
    /** The take of the runner that asks (task.attempts). The batch door's answer goes only to that take. */
    attempts?: number;
  };
  /** What the call works on: an address, a file name, a thing. Never content. */
  target?: string | null;
  system?: ModelRequest["system"];
  messages: ModelMessage[];
  /** Tools the worker's code runs. */
  tools?: ModelTool[];
  /**
   * Tools that run at the provider: the web search tool (src/search/claude.ts). Every one needs
   * its "max_uses": the worst case holds that many searches, each at the price per search the
   * wrapper was built with (ModelDeps.toolPrices), plus the tokens their results may add. A
   * caller names no price.
   */
  serverTools?: ModelServerTool[];
  /** The verb of the call's step. "asked" when left out ("found" for a search). */
  verb?: string;
  /** What the call is named in a refused call's Queue item: "A search on claude". "A model call" when left out. */
  what?: string;
  maxTokens: number;
  effort?: Effort;
  /**
   * The highest level of the Brain text this call carries. Left out, 4: while the Brain holds
   * level 3 back, a call that states no level, or 3 or 4, is not sent (events.md, "Hold back level 3").
   */
  level?: 1 | 2 | 3 | 4;
  /** What of the answer stays in the step, with its personal values put back. Left out: what the worker's card says. */
  keep?: (reply: ModelReply) => unknown;
};

/**
 * A call that is not a model call and has a price: one HTTPS request to a search engine
 * (src/search/serper.ts). It goes through the same caps, hold and step as a model call
 * (callPriced). "send" is made once and never again; an error it throws is a refusal by the
 * provider, billing nothing, only when it has a 4xx or 5xx "status" and an "errorType"
 * (refusedByProvider); any other failure may have been billed and costs the whole price.
 */
export type PricedAsk<T> = {
  task: { id: string; brainId: string | null; worker: string; round?: RoundRoot | null };
  target: string;
  /** What the call costs, in dollars: held before it is sent and written in its step. */
  usd: string;
  verb: string;
  /** What the call is named in a refused call's Queue item: "A search on serper". */
  what: string;
  send: () => Promise<T>;
  /** What of the answer stays in the step. Left out: nothing. */
  keep?: (result: T) => unknown;
};

/** The answer to a priced call: the result, or a refusal as for a model call. */
export type PricedAnswer<T> =
  | { ok: true; result: T; costUsd: string; step: WrittenStep }
  | Exclude<Answer, { ok: true }>;

export type Refused = "cap" | "no_route" | "no_price";

export type Answer =
  | { ok: true; message: ModelReply; costUsd: string; step: WrittenStep }
  // "cap": which cap refused it (payload.cap: worker, run, named_run, round, month), when known.
  | { ok: false; why: Refused; reason: string; step: WrittenStep; cap?: string }
  // "unbilled": a failed call the provider refused itself, so nothing was billed (the step costs 0).
  | {
      ok: false;
      why: "failed" | "not_counted";
      reason: string;
      step: WrittenStep;
      unbilled?: boolean;
      /** A failed call: the status the provider answered, or null when none came (a timeout, a lost connection). */
      status?: number | null;
      /** Task R2: a failed call, the error as src/work/fail.ts sorts it (what it means, not only its status). */
      fault?: Fault;
    }
  // "held_back": the call holds more personal values of one kind than a call can mask, or (level3) its Brain
  // holds level 3 text back (brain.hold_level3). Nothing was sent or held.
  | { ok: false; why: "held_back"; reason: string; step: WrittenStep; level3?: true }
  // Busy writes its skipped step when it can, and none when the task's row or the pool was busy.
  | { ok: false; why: "busy"; reason: string; step: WrittenStep | null }
  | { ok: false; why: "task_not_running"; reason: string; step: null };

export type ModelDeps = {
  data: ModelData;
  provider: ModelProvider;
  cards: Cards;
  clock: Clock;
  log: (line: string) => void;
  /** The waits between tries to write a step. Tests pass [0, 0]. */
  stepRetryMs?: number[];
  /** How long a call waits for the month's lock. MONTH_LOCK_WAIT_MS unless a test says less. */
  monthLockWaitMs?: number;
  /**
   * The price of the tools that run at the provider, read from config/web-search.yaml by the
   * code that builds the wrapper, never named by a caller of ask: dollars a search, and the
   * input tokens one search's results may add to the call (they are billed as input).
   */
  toolPrices?: { web_search: { usdPerSearch: string; resultTokensMax: number } };
  /**
   * Second look at L1, finding 1: fired when the loop process stops (src/work/pool.ts, after its grace). A call on
   * its way is cut at once and settled as any failure with no status: it may have been billed, so its step costs its
   * hold (events.md, "Money", rule 4). A reply that comes after the cut is not read and writes nothing. A call not
   * yet sent when it fires is not sent: its step costs 0. Left out: nothing cuts a call.
   */
  signal?: AbortSignal;
  /**
   * The time zone a Brain's month turns in (config/packages.yaml, month_time_zone, read by the
   * Node code that builds the wrapper: readMonthZone in ./month-zone.ts). Left out: UTC.
   */
  monthZone?: string;
  /**
   * S2.1. The teams by their first step: worker -> team key (config/teams.yaml). A job is a team's when its first
   * task's worker is the team's first step; its calls count against the package's per-team allowance. Left out: no
   * team cap.
   */
  teamFirsts?: Readonly<Record<string, string>>;
  /**
   * This copy of HQ needs a total (budget row "total"): without one no paid call is made. Set for the test copy
   * (HQ_TOTAL_NEEDED, src/settings.ts). Left out: a total holds when there is one.
   */
  totalNeeded?: boolean;
  /**
   * The batch door (CA4; ./batch.ts): one lane for the whole loop process, shared by every task. Left out: askInBatch
   * asks the normal way.
   */
  lane?: BatchLane;
};

/**
 * A call that went to the batch door and is out (CA4): its hold is in, its row says where it is. The task asks again
 * later with the same request, and gets its answer when the batch has ended.
 */
export type Queued = { queued: true; callId: string };

/** The error of a call the loop's stop cut after it was sent. No status: the wrapper costs it at its hold. */
export class CallCut extends Error {
  constructor() {
    super("the loop stopped and cut the call after it was sent");
    this.name = "CallCut";
  }
}

/** `sent`, or a CallCut as soon as `signal` fires. Whatever `sent` does after that is not read. */
function orCut<T>(sent: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (signal === undefined) return sent;
  sent.catch(() => {}); // a provider that fails after the cut is not an unhandled rejection
  return new Promise<T>((done, fail) => {
    const onCut = () => fail(new CallCut());
    if (signal.aborted) return onCut();
    signal.addEventListener("abort", onCut, { once: true });
    sent.then(
      (v) => {
        signal.removeEventListener("abort", onCut);
        done(v);
      },
      (e: unknown) => {
        signal.removeEventListener("abort", onCut);
        fail(e);
      },
    );
  });
}

/** The calendar month of a moment, in UTC: [first moment, first moment of the next]. */
export function monthOf(at: Date): [Date, Date] {
  const y = at.getUTCFullYear();
  const m = at.getUTCMonth();
  return [new Date(Date.UTC(y, m, 1)), new Date(Date.UTC(y, m + 1, 1))];
}

/**
 * The month as the caps see it: the steps of its calendar month, plus what calls on their way
 * hold now, whenever the task was made, plus the holds kept in it for billed calls with no step
 * (src/data/money.ts).
 */
export function monthWindow(at: Date): MonthWindow {
  const [from, to] = monthOf(at);
  return { from, to };
}

export { brainMonthOf } from "./brain-month.js";

/** The worker that answers Ask (src/work/ask-runner.ts). Its calls may use the Brain's Ask reserve. */
import { ASK_WORKER } from "../data/money.js";

export { ASK_WORKER };

/** What Ask says when the Brain's month and its reserve are both used up (ruling P41). */
export const ASK_RESERVE_WORDS = "Bu ay soru hakkı doldu";

/** The day of a moment, in UTC, as YYYY-MM-DD. */
export const dayOf = (at: Date) => at.toISOString().slice(0, 10);

/** Which cache writes a request marks, anywhere in it. */
export function cacheUse(request: unknown): CacheUse {
  const use: CacheUse = { m5: false, h1: false };
  const visit = (value: unknown) => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    if (value === null || typeof value !== "object") return;
    for (const [key, inner] of Object.entries(value)) {
      if (key === "cache_control" && inner && typeof inner === "object") {
        if ((inner as { ttl?: unknown }).ttl === "1h") use.h1 = true;
        else use.m5 = true;
      } else {
        visit(inner);
      }
    }
  };
  visit(request);
  return use;
}

/** One token per byte of what is sent: more than a model's tokenizer ever makes of text. */
export function byteEstimate(request: ModelRequest): number {
  const sent = JSON.stringify({
    system: request.system,
    messages: request.messages,
    tools: request.tools,
  });
  return new TextEncoder().encode(sent).length;
}

/** The kinds of "source" whose tokens all travel in the request itself. */
const SOURCE_IN_REQUEST = new Set(["base64", "text", "content"]);

/**
 * Whether one token per byte is a safe size for this request. Not when it has tools (each tool
 * adds a system prompt of the provider's own) or a source the provider fetches or keeps (an
 * address, a file id): those tokens are not in the bytes we send.
 */
export function byteEstimateHolds(request: ModelRequest): boolean {
  if (request.tools !== undefined && request.tools.length > 0) return false;
  let holds = true;
  const visit = (value: unknown) => {
    if (!holds) return;
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    if (value === null || typeof value !== "object") return;
    for (const [key, inner] of Object.entries(value)) {
      if (key === "source" && inner && typeof inner === "object") {
        const type = (inner as { type?: unknown }).type;
        if (typeof type !== "string" || !SOURCE_IN_REQUEST.has(type)) holds = false;
      }
      visit(inner);
    }
  };
  visit({ system: request.system, messages: request.messages });
  return holds;
}

/** The tokens of a reply, split the way they are priced. */
export function billedTokens(usage: ModelUsage): BilledTokens {
  const written = usage.cache_creation_input_tokens ?? 0;
  const m5 = usage.cache_creation?.ephemeral_5m_input_tokens ?? 0;
  const h1 = usage.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  // Writes the provider did not split by time are priced as 1-hour writes, the dearer kind.
  const unsplit = Math.max(0, written - m5 - h1);
  return {
    input: usage.input_tokens,
    output: usage.output_tokens,
    cacheRead: usage.cache_read_input_tokens ?? 0,
    cacheWrite5m: m5,
    cacheWrite1h: h1 + unsplit,
  };
}

const cut = (text: string | null | undefined) =>
  text === null || text === undefined ? null : text.slice(0, STEP_TEXT);

/** A provider error in a few words, for the step. Never the request. */
export function errorText(cause: unknown): string {
  if (cause instanceof Error) {
    const status = (cause as { status?: unknown }).status;
    const head = typeof status === "number" ? `${status} ${cause.name}` : cause.name;
    return `${head}: ${cause.message}`;
  }
  return String(cause);
}

/**
 * Whether the provider refused a call: it answered itself, with an error status (4xx or 5xx)
 * and its own error body (ProviderError.errorType in ./anthropic.ts), so it billed nothing. An
 * error page from a gateway in between is not a refusal: the call may have reached the model.
 * Any other failure may have been billed (events.md, "Money", rule 4).
 */
export function refusedByProvider(cause: unknown): boolean {
  const { status, errorType } = (cause ?? {}) as { status?: unknown; errorType?: unknown };
  return (
    typeof status === "number" &&
    status >= 400 &&
    status <= 599 &&
    typeof errorType === "string" &&
    errorType.length > 0
  );
}

/**
 * Codes of a connection that never opened: the name did not resolve, or the host refused or could not be reached
 * (Node's and undici's codes). No request left this process, so nothing was billed. Node's codes count only from
 * the connect phase (third review R2, finding 1): on an open socket Linux can also report EHOSTUNREACH or
 * ENETUNREACH ("read EHOSTUNREACH"), after the request was sent.
 */
const CONNECT_CODES = ["ECONNREFUSED", "ENETUNREACH", "EHOSTUNREACH"] as const;
const LOOKUP_CODES = ["ENOTFOUND", "EAI_AGAIN"] as const;
/** undici's own code, raised only while it connects. */
const CONNECT_TIMEOUT = "UND_ERR_CONNECT_TIMEOUT";
const NEVER_CONNECTED = new RegExp(
  `\\bconnect (${CONNECT_CODES.join("|")})\\b|\\bgetaddrinfo (${LOOKUP_CODES.join("|")})\\b|\\(${CONNECT_TIMEOUT}\\)`,
);

/** Whether one error of a cause chain is a Node or undici code from before the connection opened. */
function connectPhase(at: unknown): boolean {
  const { code, syscall } = at as { code?: unknown; syscall?: unknown };
  if (code === CONNECT_TIMEOUT) return true;
  if (typeof code !== "string") return false;
  if (syscall === "connect") return (CONNECT_CODES as readonly string[]).includes(code);
  if (syscall === "getaddrinfo") return (LOOKUP_CODES as readonly string[]).includes(code);
  return false;
}

/**
 * Second review R2, finding 5: whether a call failed before its connection opened, so the provider never saw it and
 * billed nothing (events.md, "Money", rule 4: "may have been billed" is a request that may have reached the
 * provider). Only an error with no status: by the causes under it (ProviderError.under in ./anthropic.ts,
 * "Error: connect ECONNREFUSED ... (ECONNREFUSED)"), or an error in its cause chain whose syscall is connect or
 * getaddrinfo. A lost connection (ECONNRESET, "read EHOSTUNREACH"), a timeout or a Worker's "Network connection
 * lost." may have reached the provider and stay billed at the worst case.
 */
export function neverConnected(cause: unknown): boolean {
  if (statusOf(cause) !== null) return false;
  const under = (cause as { under?: unknown } | null)?.under;
  if (typeof under === "string" && NEVER_CONNECTED.test(under)) return true;
  let at: unknown = cause;
  for (let depth = 0; depth < 4 && at !== null && at !== undefined; depth += 1) {
    if (connectPhase(at)) return true;
    at = (at as { cause?: unknown }).cause;
  }
  return false;
}

/** The status a provider error carries (ProviderError.status in ./anthropic.ts), or null. */
export function statusOf(cause: unknown): number | null {
  const status = (cause as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : null;
}

/**
 * Task R2: a failed call's error, as much as src/work/fail.ts needs to sort it: the status, the type and the code
 * of the provider's own body, the error's class name, its words, and what lay under it. Never the request.
 */
export type Fault = {
  status: number | null;
  /** error.type of the provider's body ("overloaded_error"), or null when the body was not the provider's. */
  type: string | null;
  /** error.details.error_code of the provider's body ("enforced_spend_limit_reached"), or null. */
  code: string | null;
  /** The error's class name: "RateLimitError", "APIConnectionError", "TypeError" ... */
  name: string;
  message: string;
  /** For an error with no status: the causes under it (ProviderError.under in ./anthropic.ts), or null. */
  under: string | null;
};

const textOr = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null;

/** The fault of an error a provider threw: a ProviderError, or any other error (a fault in our own code). */
export function faultOf(cause: unknown): Fault {
  const c = (cause ?? {}) as {
    errorType?: unknown;
    type?: unknown;
    errorCode?: unknown;
    under?: unknown;
  };
  return {
    status: statusOf(cause),
    type: textOr(c.errorType) ?? textOr(c.type),
    code: textOr(c.errorCode),
    name: cause instanceof Error ? cause.name : typeof cause,
    message: cause instanceof Error ? cause.message : String(cause),
    under: textOr(c.under),
  };
}

const usd = (atto: bigint) => `$${attoToUsd(atto)}`;
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

type Cap = {
  cap: string;
  name: string;
  limit: bigint;
  spent: bigint;
  run?: OpenRun;
  /** A research round's name ("research:<task id>"): its refusals are one Queue item for the round. */
  round?: string;
  /** S2.1. The team's key, for the team's cap: its refusals are one Queue item for the team in the Brain. */
  team?: string;
};

/** A cap that would be passed. "runFull": the open run's cap, which is full from now on. */
type Over = {
  why: "cap";
  reason: string;
  payload: Record<string, string | number | boolean | null>;
  runFull?: { run: string; capUsd: string };
};

/** The open run says so once its money spent and held reaches this share of its cap. */
export const RUN_WARN_PERCENT = 80;

export function createModel(deps: ModelDeps) {
  const { data, provider, cards, clock, log } = deps;
  const retryMs = deps.stepRetryMs ?? STEP_RETRY_MS;
  const lockWaitMs = deps.monthLockWaitMs ?? MONTH_LOCK_WAIT_MS;

  /**
   * Writes the step of a call that was sent, and takes its hold back. Tried three times. If it
   * still cannot be written, the task is failed with a handover that says what was billed, so it
   * is not run again as if nothing happened, and the hold stays in its held_usd. What was
   * billed is in the log before the first try, so it is kept even if the database is down.
   */
  async function recordStep(step: NewStep, hold: Hold, billed: string): Promise<WrittenStep> {
    let last: unknown;
    for (let attempt = 0; attempt <= retryMs.length; attempt++) {
      try {
        return await data.writeStep(step, hold);
      } catch (cause) {
        last = cause;
        log(
          `the step of a model call for task ${step.taskId} was not written: ${errorText(cause)}`,
        );
        const ms = retryMs[attempt];
        if (ms !== undefined) await wait(ms);
      }
    }
    const handover =
      `A model call was sent and its step could not be written (${billed}). ` +
      `Its worst case of $${hold.usd} stays counted in held_usd. Check the bill before running this again.`;
    try {
      const there = await data.markUnrecorded(
        step.taskId,
        handover.slice(0, 1000),
        hold,
        step.callId ?? undefined,
      );
      if (there) {
        log(
          `the step of a model call for task ${step.taskId} was written after all: step ${there.n}`,
        );
        return there;
      }
    } catch (cause) {
      log(`task ${step.taskId} could not be marked failed either: ${errorText(cause)}`);
    }
    throw last;
  }

  /**
   * One call. Work before the call is sent gives up when no connection to the database is free
   * in time (PoolWaitEnded): then nothing was sent or held, and the answer is "busy", with no
   * step. Work after the call was sent waits for its connection as long as it takes.
   */
  async function ask(input: Ask): Promise<Answer> {
    return (await guarded(input.task.id, () => askOnce(input))) as Answer;
  }

  /** A priced call that is not a model call: the same caps, hold and step. */
  async function callPriced<T>(input: PricedAsk<T>): Promise<PricedAnswer<T>> {
    const asked: Ask = {
      job: "read",
      task: input.task,
      target: input.target,
      messages: [],
      maxTokens: 1,
      verb: input.verb,
      what: input.what,
    };
    return (await guarded(input.task.id, () =>
      askOnce(asked, input as PricedAsk<unknown>),
    )) as PricedAnswer<T>;
  }

  /**
   * One call through the batch door (CA4), for a task that may wait: the same caps, mask, count and hold as ask, at
   * the batch price. The first ask of a target sends it and answers Queued. Each later ask of the same target finds
   * its row (model_batch): still out, Queued again (and the lane looks at the provider); ended, its answer, as ask
   * would give it. So a task taken again never sends a request a second time while one is out. A failed end is told
   * once; the next ask of the target sends it again, as a new call. With no lane, no target, a Brain the lane does not
   * send for (config/search.yaml, batch_brains), or a model with no batch price, it is ask, once nothing is out.
   */
  async function askInBatch(input: Ask): Promise<Answer | Queued> {
    const lane = deps.lane;
    const target = cut(input.target ?? null);
    if (lane === undefined || target === null || target === "") return ask(input);
    const waiting = await fromBatch(input);
    if (waiting !== null) return waiting;
    if (input.task.brainId === null || !lane.mayBatch(input.task.brainId)) return ask(input);
    return (await guarded(input.task.id, () => askOnce(input, undefined, lane))) as Answer | Queued;
  }

  /**
   * What the batch door has for this target, sending nothing: Queued while its request is out (the lane looks at the
   * provider first), the answer of an ended request not yet told, or null when there is none. A caller that would send
   * the normal way asks this first, so a request is never sent again while it is out, even when the lane no longer
   * sends for this Brain.
   */
  async function fromBatch(input: Ask): Promise<Answer | Queued | null> {
    const lane = deps.lane;
    const target = cut(input.target ?? null);
    if (lane === undefined || target === null || target === "") return null;
    const latest = () => batches().latestOf(input.task.id, target);
    let row = await latest();
    if (row !== null && OUT.has(row.state)) {
      await lane
        .poll()
        .catch((cause: unknown) => log(`the batch lane's look failed: ${errorText(cause)}`));
      row = await latest();
    }
    if (row === null) return null;
    if (OUT.has(row.state)) return { queued: true, callId: row.id };
    if (row.told_at !== null) return null;
    return endedAnswer(input, row);
  }

  /**
   * The answer of an ended request, or null when it was told already (another runner told it first). Queued when its
   * reply cannot be read now: the task asks again later. Nothing is told to a task that no longer runs for this take,
   * and a Brain that holds level 3 back now gets its held-back answer, not the reply.
   */
  async function endedAnswer(input: Ask, row: BatchRow): Promise<Answer | Queued | null> {
    const gate = await batches().gateOf(row.task_id);
    if (gate === null) throw new Error(`there is no task ${row.task_id}`);
    if (gate.state !== "running") {
      return {
        ok: false,
        why: "task_not_running",
        reason: `the task is ${gate.state}`,
        step: null,
      };
    }
    if (input.task.attempts !== undefined && gate.attempts !== input.task.attempts) {
      return {
        ok: false,
        why: "task_not_running",
        reason: "the task is no longer this runner's",
        step: null,
      };
    }
    const written = await batches().stepOfRequest(row);
    if (written === null) throw new Error(`request ${row.id} ended with no step`);
    // The Brain holds level 3 back now: a reply that came back is kept at the provider, untold, and the task waits.
    // When the switch is lifted, the task reads it, so nothing is sent and paid again.
    if (row.state === "succeeded" && gate.hold_level3 && levelOf(input.level) >= 3) {
      log(`batch request for task ${row.task_id} waits: ${HELD_BACK_LEVEL3}`);
      return { queued: true, callId: row.id };
    }
    const failed = async (words: string, billed: boolean): Promise<Answer | null> => {
      if (!(await batches().markTold(row.id))) return null;
      log(`batch request for task ${row.task_id} ended ${row.state}: ${words}`);
      return {
        ok: false,
        why: "failed",
        reason: words,
        step: written.step,
        unbilled: !billed,
        status: null,
        fault: {
          status: null,
          type: null,
          code: null,
          name: "BatchEnd",
          message: words,
          under: null,
        },
      };
    };
    if (row.state !== "succeeded") {
      const words =
        row.state === "expired"
          ? "the batch door timed out: the request expired before it was read"
          : row.state === "maybe_billed"
            ? "the batch's answer was lost; it may have been billed"
            : row.state === "not_sent"
              ? "the request was not sent"
              : `the batch door ended it ${row.state}`;
      return failed(words, row.state === "maybe_billed");
    }
    // The same request, masked again: the same text gives the same placeholders, so the reply can be put back. A
    // request that changed while it was out (the source, the round's questions) cannot take this reply.
    let back: Map<string, string>;
    try {
      const masked = maskRequest(requestOf(input, row.model));
      if ((await requestHash(masked.request)) !== row.request_sha256) {
        return failed("the request changed while it was out; it is asked again", true);
      }
      back = masked.back;
    } catch (cause) {
      if (!(cause instanceof MaskFull)) throw cause;
      return failed(HELD_BACK_MODEL, true);
    }
    const reply = deps.lane ? await deps.lane.replyOf(row) : null;
    if (reply === null) {
      // The provider keeps results 29 days: past that, the reply is gone for good and the task is told so.
      const ended = row.ended_at ?? row.created_at;
      if (clock.now().getTime() - ended.getTime() > RESULTS_KEPT_MS) {
        return failed(
          "the batch's result for this request is no longer kept by the provider",
          true,
        );
      }
      return { queued: true, callId: row.id };
    }
    // A reply is handed to its task once and marked told: a reply the task cannot use (not the form it wants) is not
    // handed again on every take, each followed by a paid second try.
    if (!(await batches().markTold(row.id))) return null;
    return {
      ok: true,
      message: unmaskReply(reply, back),
      costUsd: written.costUsd,
      step: written.step,
    };
  }

  // Every ask and priced call of this wrapper until it has ended, its step written (ended()).
  const going = new Set<Promise<unknown>>();

  async function guarded(taskId: string, run: () => Promise<unknown>): Promise<unknown> {
    const p = run();
    going.add(p);
    try {
      return await p;
    } catch (cause) {
      if (!(cause instanceof PoolWaitEnded)) throw cause;
      const reason = `${cause.message}; no call was made`;
      log(`model call for task ${taskId} not made: ${reason}`);
      return { ok: false, why: "busy", reason, step: null };
    } finally {
      going.delete(p);
    }
  }

  /** When every call of this wrapper that was going has ended: its step written, or its task marked unrecorded. */
  async function ended(): Promise<void> {
    while (going.size > 0) await Promise.allSettled([...going]);
  }

  /** The rows of the batch door. Only HQ's own side has them, and only it is given a lane. */
  function batches(): Data["modelBatch"] {
    if (data.modelBatch === undefined)
      throw new Error("this side of the wrapper has no batch door");
    return data.modelBatch;
  }

  async function askOnce(
    input: Ask,
    priced?: PricedAsk<unknown>,
    lane?: BatchLane,
  ): Promise<Answer | PricedAnswer<unknown> | Queued> {
    if (input.job !== undefined && !(ROUTING_JOBS as readonly string[]).includes(input.job)) {
      throw new Error(`"${input.job}" is not a job (events.md, "Routing")`);
    }
    if (!Number.isInteger(input.maxTokens) || input.maxTokens < 1) {
      throw new Error("max_tokens must be a whole number above 0");
    }
    if (input.maxTokens > MAX_TOKENS_LIMIT) {
      throw new Error(`max_tokens above ${MAX_TOKENS_LIMIT} needs streaming, which is not built`);
    }
    const card: WorkerCard | null = await cards.get(input.task.worker);
    const now = clock.now();
    const day = dayOf(now);
    const month = monthWindow(now);
    const brainMonth = brainMonthOf(now, deps.monthZone ?? "UTC");
    const known = {
      ...(input.task.round === undefined ? {} : { round: input.task.round }),
      brainMonth,
      caps: {
        ...(deps.teamFirsts ? { teamFirsts: deps.teamFirsts } : {}),
        ask: input.task.worker === ASK_WORKER,
      },
    };
    const plan = await data.moneyPlan({
      taskId: input.task.id,
      job: input.job ?? "",
      day,
      month,
      ...known,
    });
    // 0060 (contract list 7, line 14): a step of a Brain with a package in force carries the zone of its month, so its
    // cost may raise an allowance item. A Brain with none has no allowance to pass: its steps skip the check.
    const record = (step: NewStep, hold: Hold, billed: string) =>
      recordStep(
        plan.spend.brain === null ? step : { ...step, monthZone: deps.monthZone ?? "UTC" },
        hold,
        billed,
      );
    const task = plan.task;
    if (!task) throw new Error(`there is no task ${input.task.id}`);
    // The Brain and the worker are the task's. A caller that names others is a fault: no step.
    if (task.brain_id !== input.task.brainId || task.worker !== input.task.worker) {
      throw new Error(`task ${task.id} is not a task of this Brain and worker`);
    }
    const notRunning = (state: string): Answer => ({
      ok: false,
      why: "task_not_running",
      reason: `the task is ${state}`,
      step: null,
    });
    if (task.state !== "running") return notRunning(task.state);
    const level = levelOf(input.level);
    const taskOfCall = task;
    /** The answer of a call its Brain holds back: one step "skipped" (held_back), nothing sent or held. */
    async function heldLevel3(): Promise<Answer> {
      const reason = HELD_BACK_LEVEL3;
      log(`model call for task ${taskOfCall.id} held back: ${reason}`);
      const step = await writeHeldBack(input.task, input.target ?? null, reason);
      return { ok: false, why: "held_back", reason, step, level3: true };
    }

    // The switch of the Brain, read with the task in this call's own piece of work. A call that
    // states no level is level 4. Nothing is counted, held or sent; no Queue item; the task goes on.
    if (plan.holdLevel3 && level >= 3) return heldLevel3();

    const base: Omit<NewStep, "state" | "verb" | "kind" | "error" | "costUsd" | "at"> = {
      taskId: task.id,
      worker: task.worker,
      workerVersion: card?.version ?? null,
      target: cut(input.target ?? null),
      model: plan.model,
      tokensIn: null,
      tokensOut: null,
      tokensCacheRead: null,
      tokensCacheWrite: null,
      tokensCacheWrite1h: null,
      ms: null,
      message: null,
    };

    function refusal(
      why: Refused,
      reason: string,
      payload: Record<string, string | number | boolean | null>,
    ): Refusal {
      return {
        step: {
          ...base,
          kind: "note",
          verb: "skipped",
          state: "skipped",
          costUsd: "0",
          error: cut(reason),
          at: now,
        },
        // Task F11.1: a Turkish title from fixed words; the reason stays in the step's error.
        title: spendTitle(
          priced === undefined ? "model" : "search",
          why,
          typeof payload.cap === "string" ? payload.cap : null,
        ),
        payload: {
          why,
          job: priced === undefined ? (input.job ?? null) : "search",
          model: priced === undefined ? plan.model : null,
          ...payload,
        },
      };
    }
    const refusalOf = (over: Over): Refusal => ({
      ...refusal(over.why, over.reason, over.payload),
      ...(over.runFull ? { runFull: over.runFull } : {}),
    });
    const refused = (why: Refused, reason: string, step: WrittenStep, cap?: unknown): Answer => {
      log(`model call refused for task ${step.brain_id ?? "-"}/${base.taskId}: ${reason}`);
      return { ok: false, why, reason, step, ...(typeof cap === "string" ? { cap } : {}) };
    };
    async function refuse(
      why: Refused,
      reason: string,
      payload: Record<string, string | number | boolean | null>,
    ): Promise<Answer> {
      return refused(
        why,
        reason,
        await data.refuseCall(refusal(why, reason, payload)),
        payload.cap,
      );
    }

    // A priced call that is not a model call has no route and no model price: its own price is held.
    if (priced === undefined && plan.model === null) {
      return refuse("no_route", `no model is routed for the job "${input.job ?? ""}"`, {});
    }
    const routed: PriceRow | null = plan.price;
    if (priced === undefined && routed === null) {
      return refuse("no_price", `model_price has no price for ${plan.model} on ${day}`, {});
    }
    const serverTools = input.serverTools ?? [];
    // CA4: the batch door, when the caller asked for it and the model has a batch price on this day; else the normal
    // way. Its caps, its hold and its step are at the batch price. No server tools by batch.
    const byBatch =
      lane !== undefined && priced === undefined && routed !== null && serverTools.length === 0
        ? batchPriceOf(routed)
        : null;
    const price: PriceRow | null = byBatch ?? routed;
    let searches = 0;
    for (const tool of serverTools) {
      const uses = (tool as { max_uses?: unknown }).max_uses;
      if (tool.name !== "web_search")
        throw new Error(`the server tool "${tool.name}" is not priced`);
      if (typeof uses !== "number" || !Number.isInteger(uses) || uses < 1) {
        throw new Error("a server tool needs max_uses, a whole number above 0");
      }
      searches += uses;
    }
    const toolPrice = deps.toolPrices?.web_search;
    if (searches > 0 && toolPrice === undefined) {
      throw new Error("the wrapper has no price per search (ModelDeps.toolPrices)");
    }
    const perSearch = toolPrice === undefined ? 0n : usdToAtto(toolPrice.usdPerSearch, "up");
    /** The input tokens the results of every search may add. */
    const resultTokens = searches * (toolPrice?.resultTokensMax ?? 0);
    /** What the searches cost at most: every search the call may make, paid on top of the tokens. */
    const searchWorst = BigInt(searches) * perSearch;

    /**
     * The caps in their one order (S2.1), with what is spent and held against each, all read in one piece of work
     * (spendOf; under the month's lock in reserve): the copy's total, the card's, the task's, the open named run's,
     * the round's, the team's, the Brain's month, the house month. The first one a call would pass refuses it. An Over
     * in place of the list: a cap that must be there is not, so no call is made.
     */
    const capsOf = (spend: Spend): Cap[] | Over => {
      const missing = (cap: string, reason: string): Over => ({
        why: "cap",
        reason,
        payload: { cap },
      });
      if (spend.monthCapUsd === null) {
        return missing("month", "the budget table has no cap for the month");
      }
      if (spend.total === null && deps.totalNeeded === true) {
        return missing("total", "the budget table has no total, and this copy needs one");
      }
      const caps: Cap[] = [];
      // First, because nobody raises it from a card: a task it stops must say so, and not wait on a smaller cap.
      if (spend.total !== null) {
        caps.push({
          cap: "total",
          name: "the total",
          limit: usdToAtto(spend.total.capUsd, "down"),
          spent: usdToAtto(spend.total.spentUsd, "up"),
        });
      }
      // What a customer's product may spend in a month, over all its runs.
      if (spend.product !== undefined) {
        caps.push({
          cap: "product",
          name: "the product's month",
          limit: usdToAtto(spend.product.capUsd, "down"),
          spent: usdToAtto(spend.product.spentUsd, "up"),
        });
      }
      // The worker's cap is per run, and a task is one worker's run: both count the task's money.
      // The root of a round has no card cap of its own: its money is the round's, and the round's
      // cap is the root's budget (task.budget_usd, set from the depth), so a fixed figure on the
      // card can never sit below the depth's cap.
      const isRoot = spend.round !== null && spend.round.taskId === task.id;
      if (card?.budgetUsd != null && !isRoot) {
        caps.push({
          cap: "worker",
          name: "the worker's own cap",
          limit: usdToAtto(card.budgetUsd, "down"),
          spent: usdToAtto(spend.task, "up"),
        });
      }
      // The root's budget is the round's cap and the round counts the root's money too, so for the
      // root the round's cap is the one named, never a second, equal "run" cap.
      if (!isRoot) {
        caps.push({
          cap: "run",
          name: "the run's cap",
          limit: usdToAtto(task.budget_usd, "down"),
          spent: usdToAtto(spend.task, "up"),
        });
      }
      // The open named run: every call while it is open counts, in every task (src/data/runs.ts).
      if (spend.run !== null) {
        caps.push({
          cap: "named_run",
          name: `the run "${spend.run.name}"`,
          limit: usdToAtto(spend.run.capUsd, "down"),
          spent: usdToAtto(spend.run.spentUsd, "up") + usdToAtto(spend.run.heldUsd, "up"),
          run: spend.run,
        });
      }
      // A research round: every task below its root counts against the root's cap, whichever
      // worker or Brain-step it is (src/data/rounds.ts). Checked here, under the month's lock.
      if (spend.round !== null) {
        const name = `research:${spend.round.taskId}`;
        caps.push({
          cap: "round",
          name: `the round "${name}"`,
          limit: usdToAtto(spend.round.capUsd, "down"),
          spent: usdToAtto(spend.round.spentUsd, "up"),
          round: name,
        });
      }
      // The team's month in its Brain (S2.1): the package's per-team allowance, for every job of the team.
      if (spend.team !== null) {
        caps.push({
          cap: "team",
          name: `the team "${spend.team.key}"'s month`,
          limit: usdToAtto(spend.team.capUsd, "down"),
          spent: usdToAtto(spend.team.spentUsd, "up"),
          team: spend.team.key,
        });
      }
      // The Brain's month (S3-12): its package's allowance and this month's lifts. Ask may spend all
      // of it; every other worker stops short of Ask's reserve, so Ask still answers when the rest
      // waits (ruling P21). When Ask too reaches the end, it stops and says so (ruling P41).
      if (spend.brain !== null) {
        const isAsk = task.worker === ASK_WORKER;
        const whole =
          usdToAtto(spend.brain.monthUsd, "down") + usdToAtto(spend.brain.liftUsd, "down");
        const reserve = usdToAtto(spend.brain.askReserveUsd, "up");
        caps.push(
          isAsk
            ? {
                cap: "ask_reserve",
                name: `${ASK_RESERVE_WORDS}: the Brain's month with Ask's reserve`,
                limit: whole,
                spent: usdToAtto(spend.brain.spentUsd, "up"),
              }
            : {
                cap: "brain_month",
                name: "the Brain's month, less Ask's reserve,",
                limit: whole > reserve ? whole - reserve : 0n,
                spent: usdToAtto(spend.brain.spentUsd, "up"),
              },
        );
      }
      // The house month (S2.1): every worker stops short of what is left of every Brain's Ask reserve, so each Brain's
      // Ask still answers; Ask's own call counts only the other Brains' (its own is its to spend). It never waits: no one
      // lifts it from a card.
      const house = usdToAtto(spend.monthCapUsd, "down");
      const houseReserve = usdToAtto(spend.houseReserveUsd, "up");
      caps.push(
        houseReserve === 0n
          ? {
              cap: "month",
              name: "the month's cap",
              limit: house,
              spent: usdToAtto(spend.month, "up"),
            }
          : {
              cap: "month",
              name:
                task.worker === ASK_WORKER
                  ? "the month's cap, less the other Brains' Ask reserves,"
                  : "the month's cap, less every Brain's Ask reserve,",
              limit: house > houseReserve ? house - houseReserve : 0n,
              spent: usdToAtto(spend.month, "up"),
            },
      );
      return caps;
    };
    const overCap = (caps: Cap[] | Over, more: bigint, words: string): Over | null => {
      if (!Array.isArray(caps)) return caps;
      for (const c of caps) {
        if (c.run !== undefined) {
          const over = runOver(c, c.run, more, words);
          if (over) return over;
          continue;
        }
        if (c.spent + more > c.limit) {
          return {
            why: "cap" as const,
            reason: `${c.name} of ${usd(c.limit)} would be passed: ${usd(c.spent)} spent or held, ${words} ${usd(more)} more`,
            payload: {
              cap: c.cap,
              cap_usd: attoToUsd(c.limit),
              spent_usd: attoToUsd(c.spent),
              worst_usd: attoToUsd(more),
              ...(c.round === undefined ? {} : { round: c.round }),
              ...(c.team === undefined ? {} : { team: c.team }),
              // S2.2: the Brain's month a Brain limit was reached in (its first day): the new month lifts it.
              ...(c.cap === "brain_month" || c.cap === "team"
                ? { month: brainMonth.firstDay }
                : {}),
            },
          };
        }
      }
      return null;
    };
    /** The open run's cap. "run cap reached" when it is full, or this call would pass it. */
    function runOver(c: Cap, run: OpenRun, more: bigint, words: string): Over | null {
      const payload = {
        cap: c.cap,
        run: run.name,
        cap_usd: run.capUsd,
        spent_usd: attoToUsd(c.spent),
        worst_usd: attoToUsd(more),
      };
      const said = (text: string): Over => ({
        why: "cap",
        reason: `run cap reached: ${text}`,
        payload,
      });
      if (run.full) {
        return said(
          `${c.name} is full: its cap of ${usd(c.limit)} refused a call, and ${usd(c.spent)} is spent or held`,
        );
      }
      if (c.spent + more <= c.limit) return null;
      return {
        ...said(
          `${c.name} has a cap of ${usd(c.limit)}: ${usd(c.spent)} spent or held, ${words} ${usd(more)} more`,
        ),
        runFull: { run: run.name, capUsd: run.capUsd },
      };
    }
    /** The open run's one line at 80 percent, when this call's hold takes it there first. */
    function warning(view: ReserveView, more: bigint): Warning | null {
      const run = view.run;
      if (run === null || run.warned || run.full) return null;
      const cap = usdToAtto(run.capUsd, "down");
      const total = usdToAtto(run.spentUsd, "up") + usdToAtto(run.heldUsd, "up") + more;
      if (total * 100n < cap * BigInt(RUN_WARN_PERCENT)) return null;
      const text =
        `the run "${run.name}" passed ${RUN_WARN_PERCENT} percent of its cap of ${usd(cap)}: ` +
        `${usd(total)} spent or held, with this call's worst case of ${usd(more)}`;
      return {
        warn: {
          run: run.name,
          detail: { cap_usd: attoToUsd(cap), spent_usd: attoToUsd(total), task: base.taskId },
          step: {
            ...base,
            kind: "note",
            verb: "flagged",
            state: "ok",
            costUsd: "0",
            error: cut(text),
            at: now,
          },
        },
      };
    }

    // Before anything is sent, even the count: with no input at all, would it pass a cap?
    const least =
      priced !== undefined || price === null
        ? usdToAtto(priced?.usd ?? "0", "down")
        : leastWorstCase(price, input.maxTokens) + searchWorst;
    const early = overCap(capsOf(plan.spend), least, "at least");
    if (early) {
      return refused(
        "cap",
        early.reason,
        await data.refuseCall(refusalOf(early)),
        early.payload.cap,
      );
    }

    let back: Map<string, string>;
    let request: ModelRequest;
    try {
      const masked = maskRequest(requestOf(input, plan.model ?? ""));
      request = masked.request;
      back = masked.back;
    } catch (cause) {
      if (!(cause instanceof MaskFull)) throw cause;
      const reason = HELD_BACK_MODEL;
      log(`model call for task ${task.id} held back: ${reason}`);
      const step = await writeHeldBack(input.task, input.target ?? null, reason);
      return { ok: false, why: "held_back", reason, step };
    }

    // From here the request has been sent once, to be counted. Counting costs nothing, but the
    // provider has seen the request. A call refused below, at the worst case, was counted first:
    // that is the price of knowing its size.
    let counted = 0;
    try {
      if (priced === undefined) counted = await provider.countTokens(request);
    } catch (cause) {
      if (!byteEstimateHolds(request)) {
        const reason = `counting tokens failed and the request has tools or a source the provider fetches, so its size is not known: ${errorText(cause)}`;
        log(`model call for task ${task.id} not made: ${reason}`);
        // Not a matter of money: the task keeps running and no Queue item opens. The caller
        // may ask again when counting works.
        const step = await data.writeNote({
          ...base,
          kind: "note",
          verb: "skipped",
          state: "skipped",
          costUsd: "0",
          error: cut(reason),
          at: now,
        });
        return { ok: false, why: "not_counted", reason, step };
      }
      counted = byteEstimate(request);
      log(`counting tokens failed (${errorText(cause)}); took one per byte: ${counted}`);
    }
    let worst: bigint;
    try {
      worst =
        priced !== undefined || price === null
          ? usdToAtto(priced?.usd ?? "0", "up")
          : worstCase(price, {
              // Search results are input tokens, and a search may read the prompt again: twice
              // the count, and every search's results on top, at the dearest input price.
              inputTokens:
                searches > 0 ? 2 * withMargin(counted) + resultTokens : withMargin(counted),
              maxTokens: input.maxTokens,
              cache: cacheUse(request),
            }).atto + searchWorst;
    } catch (cause) {
      if (!(cause instanceof MissingPrice)) throw cause;
      return refuse("no_price", `${cause.message} (valid from ${price?.valid_from})`, {});
    }
    const held = attoToUsd(worst);

    // The caps again, under the locks, with every hold in: and the worst case held if it fits.
    let capReason = "";
    let capName: unknown;
    const reserved = await data.reserve(
      { taskId: task.id, month, worstUsd: held, lockWaitMs, ...known },
      (view: ReserveView) => {
        if (view.state !== "running") return "not_running";
        // The switch again, under the task's row: one turned on while the tokens were counted
        // stops this send. Nothing is held, so nothing is given back.
        if (view.holdLevel3 && level >= 3) return "held_back";
        const over = overCap(capsOf(view), worst, "up to");
        if (over === null) return warning(view, worst);
        capReason = over.reason;
        capName = over.payload.cap;
        return refusalOf(over);
      },
    );
    if (reserved.kind === "not_running") return notRunning(reserved.state);
    if (reserved.kind === "held_back") return heldLevel3();
    if (reserved.kind === "refused") {
      return refused("cap", capReason, reserved.written, capName);
    }
    if (reserved.kind === "busy") {
      const what = reserved.lock === "task" ? "the task" : "the month's money";
      const reason = `${what} was in use by other work for more than ${lockWaitMs / 1000} seconds; no call was made`;
      log(`model call for task ${task.id} not made: ${reason}`);
      // Not a matter of money: nothing is held, the task keeps running and no Queue item
      // opens. The caller may ask again. The skipped step needs the task's row: when that was
      // the lock that ran out, none is written, so the answer comes within the wait.
      if (reserved.lock === "task") return { ok: false, why: "busy", reason, step: null };
      let step: WrittenStep | null = null;
      try {
        step = await data.writeNote({
          ...base,
          kind: "note",
          verb: "skipped",
          state: "skipped",
          costUsd: "0",
          error: cut(reason),
          at: now,
        });
      } catch (cause) {
        if (!(cause instanceof PoolWaitEnded)) throw cause;
      }
      return { ok: false, why: "busy", reason, step };
    }

    if (reserved.warned !== null) log(`model call for task ${task.id}: ${reserved.warned}`);
    // What this call holds, for its step to take back (unless the sweep took it already).
    const hold: Hold = {
      usd: held,
      sweptUpTo: reserved.sweptUpTo,
      ...(reserved.id === undefined ? {} : { id: reserved.id }),
    };
    // This call's id. Its step carries it, so a step written again after a lost answer to its
    // COMMIT is skipped, not written twice (writeStep).
    const callId = crypto.randomUUID();
    // For the two functions below, which TypeScript reads before the checks above.
    const taskId: string = task.id;
    const routedPrice = price as PriceRow;
    const started = clock.now();
    // The loop stopped while this call was made ready: it is not sent, and its hold goes at 0.
    if (deps.signal?.aborted) return notSent();
    if (priced !== undefined) return pricedCall(priced);
    if (byBatch !== null && lane !== undefined) return toBatch(lane);
    let reply: ModelReply;
    try {
      reply = await orCut(provider.create(request, deps.signal), deps.signal);
    } catch (cause) {
      return failedCall(cause);
    }
    // From here the call was billed. Whatever throws before its step is tried still ends in a
    // step that settles the hold at its worst case, or in markUnrecorded (inside record()).
    let tried = false;
    try {
      return await billed(reply, () => {
        tried = true;
      });
    } catch (cause) {
      if (tried) throw cause; // record() wrote the step, or marked the task failed
      const ended = clock.now();
      const why = `the reply could not be read (${errorText(cause)}); priced at its worst case`;
      log(`model call for task ${task.id}: ${why} of $${held}`);
      await record(
        {
          ...base,
          callId,
          kind: "model",
          verb: input.verb ?? "asked",
          state: "ok",
          costUsd: held,
          ms: ended.getTime() - started.getTime(),
          error: cut(why),
          message: null,
          at: ended,
        },
        hold,
        `a reply that could not be read, priced at its worst case of $${held}`,
      );
      throw cause;
    }

    /**
     * CA4: the request is held; its row is written before it can leave, then the lane sends it with others. If the
     * row cannot be written, nothing is sent and its hold goes at 0.
     */
    async function toBatch(door: BatchLane): Promise<Answer | Queued> {
      let added: boolean;
      try {
        added = await batches().addRequest({
          id: callId,
          taskId,
          target: cut(input.target ?? null) ?? "",
          model: plan.model ?? "",
          workerVersion: card?.version ?? null,
          hold,
          requestSha256: await requestHash(request),
        });
      } catch (cause) {
        const reason = `not sent: its batch row could not be written (${errorText(cause)})`;
        log(`model call for task ${taskId} ${reason}`);
        const step = await record(
          {
            ...base,
            callId,
            kind: "model",
            verb: input.verb ?? "asked",
            state: "skipped",
            costUsd: "0",
            ms: 0,
            error: cut(reason),
            message: null,
            at: clock.now(),
          },
          hold,
          `nothing: ${reason}`,
        );
        return { ok: false, why: "failed", reason, step, unbilled: true, status: null };
      }
      if (!added) {
        // Another runner has this target's request out (model_batch_one_out): this one is not sent, its hold goes at 0,
        // and the task waits for the one that is out.
        const target = cut(input.target ?? null) ?? "";
        const reason = "not sent: another runner has this request out at the batch door";
        log(`model call for task ${taskId} ${reason}`);
        await record(
          {
            ...base,
            callId,
            kind: "model",
            verb: input.verb ?? "asked",
            state: "skipped",
            costUsd: "0",
            ms: 0,
            error: cut(reason),
            message: null,
            at: clock.now(),
          },
          hold,
          `nothing: ${reason}`,
        );
        const out = await batches().latestOf(taskId, target);
        return { queued: true, callId: out?.id ?? callId };
      }
      door.add(callId, request, plan.model ?? "");
      log(`model call for task ${taskId} held for the batch door: $${held}`);
      return { queued: true, callId };
    }

    /** A call the loop's stop reached before it was sent: one step at 0, and its hold goes. */
    async function notSent(): Promise<Answer> {
      const reason = "not sent: the loop is stopping";
      log(`model call for task ${taskId} ${reason}`);
      const step = await record(
        {
          ...base,
          callId,
          kind: priced === undefined ? "model" : "tool",
          verb: priced?.verb ?? input.verb ?? "asked",
          state: "skipped",
          costUsd: "0",
          ...(priced === undefined ? {} : { model: null }),
          ms: 0,
          error: reason,
          message: null,
          at: clock.now(),
        },
        hold,
        `nothing: ${reason}`,
      );
      return { ok: false, why: "failed", reason, step, unbilled: true, status: null };
    }

    /** A priced call that is not a model call: sent once, one step of its price. */
    async function pricedCall(call: PricedAsk<unknown>): Promise<PricedAnswer<unknown>> {
      let result: unknown;
      try {
        result = await orCut(call.send(), deps.signal);
      } catch (cause) {
        const ended = clock.now();
        // Refused, or never sent: the provider billed nothing. Otherwise it may have, and the step costs the hold.
        const refused = refusedByProvider(cause) || neverConnected(cause);
        const reason = refused
          ? errorText(cause)
          : `it may have been billed, so it costs its price: ${errorText(cause)}`;
        if (!refused) {
          log(`priced call for task ${taskId} failed and may have been billed: $${held}`);
        }
        const step = await record(
          {
            ...base,
            callId,
            kind: "tool",
            verb: call.verb,
            state: "failed",
            costUsd: refused ? "0" : held,
            model: null,
            ms: ended.getTime() - started.getTime(),
            error: cut(reason),
            message: null,
            at: ended,
          },
          hold,
          `${refused ? "it was refused" : "it failed and may have been billed"}: ${reason}`.slice(
            0,
            300,
          ),
        );
        return { ok: false, why: "failed", reason, step, unbilled: refused };
      }
      const ended = clock.now();
      log(`priced call for task ${taskId} cost $${held}`);
      const step = await record(
        {
          ...base,
          callId,
          kind: "tool",
          verb: call.verb,
          state: "ok",
          model: null,
          costUsd: held,
          ms: ended.getTime() - started.getTime(),
          error: null,
          message: call.keep?.(result) ?? null,
          at: ended,
        },
        hold,
        `$${held}`,
      );
      return { ok: true, result, costUsd: held, step };
    }

    async function failedCall(cause: unknown): Promise<Answer> {
      const ended = clock.now();
      // Refused, or never sent (the connection never opened): the provider billed nothing. Otherwise it may have,
      // and the step costs the hold.
      const refused = refusedByProvider(cause) || neverConnected(cause);
      const reason = refused
        ? errorText(cause)
        : `it may have been billed, so it costs its worst case: ${errorText(cause)}`;
      if (!refused) log(`model call for task ${taskId} failed and may have been billed: $${held}`);
      const step = await record(
        {
          ...base,
          callId,
          kind: "model",
          verb: input.verb ?? "asked",
          state: "failed",
          costUsd: refused ? "0" : held,
          ms: ended.getTime() - started.getTime(),
          error: cut(reason),
          message: card?.keepMessages ? { request, error: reason } : null,
          at: ended,
        },
        hold,
        (refused
          ? `it was refused, so nothing should be billed: ${reason}`
          : `it failed and may have been billed, up to its worst case of $${held}: ${reason}`
        ).slice(0, 300),
      );
      return {
        ok: false,
        why: "failed",
        reason,
        step,
        unbilled: refused,
        status: statusOf(cause),
        fault: faultOf(cause),
      };
    }

    /** A call that answered: its tokens, its cost and its step. "trying" is said just before. */
    async function billed(reply: ModelReply, trying: () => void): Promise<Answer> {
      const ended = clock.now();
      const usage = reply.usage;
      const tokens = billedTokens(usage);
      const said = `${reply.model}: ${tokens.input} in, ${tokens.output} out, ${tokens.cacheRead} cache read, ${tokens.cacheWrite5m + tokens.cacheWrite1h} cache write`;
      log(`model call for task ${taskId} billed (${said})`);

      // The price of the model that answered. One with no price is priced as the routed model,
      // and the step says so.
      const flags: string[] = [];
      let priceUsed = routedPrice;
      if (reply.model !== plan.model) {
        let own: PriceRow | null = null;
        try {
          own = await data.priceOn(reply.model, day);
        } catch (cause) {
          log(`the price of ${reply.model} could not be read: ${errorText(cause)}`);
        }
        if (own) priceUsed = own;
        else
          flags.push(`${reply.model} answered and has no price on ${day}; priced as ${plan.model}`);
      }
      const cost = costOf(priceUsed, tokens, { guess: true });
      // Each search the provider ran is paid on top of the tokens. The provider's own count is
      // the bill (a search that failed is not in it); a reply that names none is counted by its
      // search blocks, so a search is never taken as free.
      const reported = usage.server_tool_use?.web_search_requests;
      const ran =
        typeof reported === "number"
          ? reported
          : reply.content.filter((b) => b.type === "server_tool_use" && b.name === "web_search")
              .length;
      if (ran > searches) flags.push(`${ran} searches were billed, ${searches} were allowed`);
      cost.atto += BigInt(ran) * perSearch;
      if (cost.guessed.length > 0) {
        flags.push(
          `priced without ${cost.guessed.join(", ")} of ${priceUsed.model} from ${priceUsed.valid_from}`,
        );
      }
      const flag = flags.length === 0 ? null : flags.join("; ");
      if (flag) log(`model call for task ${taskId}: ${flag}`);
      const costUsd = attoToUsd(cost.atto);
      log(`model call for task ${taskId} cost $${costUsd}`);
      // A copy: what the step keeps of the request and the reply as they went is never changed.
      const message = unmaskReply(reply, back);
      trying();
      const step = await record(
        {
          ...base,
          callId,
          kind: "model",
          verb: input.verb ?? "asked",
          state: "ok",
          model: reply.model,
          tokensIn: usage.input_tokens,
          tokensOut: usage.output_tokens,
          tokensCacheRead: usage.cache_read_input_tokens,
          // Split by how long they last, as they are priced. Empty when the reply says nothing
          // of cache writes at all.
          ...(usage.cache_creation_input_tokens == null && usage.cache_creation == null
            ? { tokensCacheWrite: null, tokensCacheWrite1h: null }
            : { tokensCacheWrite: tokens.cacheWrite5m, tokensCacheWrite1h: tokens.cacheWrite1h }),
          costUsd,
          ms: ended.getTime() - started.getTime(),
          error: cut(flag),
          message: input.keep
            ? input.keep(message)
            : card?.keepMessages
              ? { request, reply }
              : null,
          at: ended,
        },
        hold,
        `${said}, $${costUsd}`,
      );
      return { ok: true, message, costUsd, step };
    }
  }

  /** One step "skipped", reason held_back, cost 0, no message: a call or a search that was not sent. */
  async function writeHeldBack(
    task: { id: string; brainId: string | null; worker: string },
    target: string | null,
    error: string,
  ): Promise<WrittenStep> {
    const card = await cards.get(task.worker);
    return data.writeStep({
      taskId: task.id,
      worker: task.worker,
      workerVersion: card?.version ?? null,
      kind: "note",
      verb: "skipped",
      state: "skipped",
      target: cut(target),
      model: null,
      tokensIn: null,
      tokensOut: null,
      tokensCacheRead: null,
      tokensCacheWrite: null,
      tokensCacheWrite1h: null,
      costUsd: "0",
      ms: null,
      error: cut(error),
      message: null,
      reason: "held_back",
      at: clock.now(),
    });
  }

  /**
   * A call that holds a checked identifier and is not sent (a web search, src/search/index.ts).
   * Writes the step and returns it. `target` is never the text that held the value.
   */
  function heldBack(input: {
    task: { id: string; brainId: string | null; worker: string };
    target: string;
    what: string;
  }): Promise<WrittenStep> {
    return writeHeldBack(
      input.task,
      input.target,
      `${input.what} was held back: it holds a personal identifier`,
    );
  }

  return { ask, askInBatch, fromBatch, callPriced, heldBack, ended };
}

/**
 * The hash of a masked request, as its batch row keeps it: a request built again must be the same to take its reply.
 * Web Crypto, so this file still runs on a Worker.
 */
export async function requestHash(request: ModelRequest): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(request));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The states of a batch request still out (model_batch, 0048). */
const OUT = new Set(["gathering", "sending", "open"]);

/** The request of an ask, before masking. The batch door builds it again to put a reply's placeholders back. */
function requestOf(input: Ask, model: string): ModelRequest {
  return {
    model,
    max_tokens: input.maxTokens,
    messages: input.messages,
    ...(input.system === undefined ? {} : { system: input.system }),
    ...(input.tools === undefined && input.serverTools === undefined
      ? {}
      : { tools: [...(input.tools ?? []), ...(input.serverTools ?? [])] }),
    ...(input.effort === undefined ? {} : { output_config: { effort: input.effort } }),
  };
}

export type Model = ReturnType<typeof createModel>;
