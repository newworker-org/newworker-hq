// The batch door (contract list 4, CA4; events.md, Money rules 3, 4 and 6). One lane for the whole loop process: the
// requests of many tasks wait here for a short window, then leave as one provider batch, at the batch price.
//
// What lives where:
//   - The money: as for every call. The wrapper (./index.ts, askInBatch) checks the caps at the batch price and holds
//     the worst case in task.held_usd before a request comes here. Its model_batch row is written right after the
//     hold, before it can leave, so a runner that starts again finds it and never sends it twice.
//   - The request: only in this process's memory, masked, until it leaves. Never stored.
//   - The reply: only in this process's memory, masked, until its task reads it. After a restart it is downloaded
//     again from the provider (free, kept there 29 days), once for each batch, and kept for the batch's other
//     requests. Never stored. What is kept is bounded (BATCH_KEPT_REPLIES): the oldest batch's replies go first, and
//     are downloaded again if asked.
//   - Which Brains may send by batch: the Brains named in config/search.yaml (batch_brains), as ids, found once when
//     the lane is made (mayBatch). A lane with none sends nothing; it only looks at the batches still out and settles
//     them, so a list emptied while requests are out never leaves them unpaid or unread.
//
// A request ends once (data/batch.ts, settle): its row moves to its end and its step is written, with its call id,
// in one piece of work. succeeded: its tokens at the batch price. errored, expired, canceled: refused, cost 0 (the
// provider does not bill them). not_sent: it never left, cost 0. maybe_billed: the send's answer was lost, or the
// provider gave no result for it: it costs its hold, its worst case (rule 4).

import type { BatchEnd, BatchRow, BatchStep, Data } from "../data/index.js";
import { billedTokens, dayOf, errorText, neverConnected, refusedByProvider } from "./index.js";

export { requestHash } from "./index.js";

import { attoToUsd, batchPriceOf, costOf } from "./price.js";
import type { BatchDoor, BatchResultLine, ModelReply, ModelRequest } from "./provider.js";

/** How long requests wait for others before they leave together. */
export const BATCH_WINDOW_MS = 30_000;
/** The most requests in one batch (the provider takes 100,000; the proposal's cap). */
export const BATCH_MAX_REQUESTS = 10_000;
/** A provider batch is looked at no more often than this. */
export const BATCH_CHECK_SECONDS = 30;
/**
 * A request gathering in no live process, or sending with no answer, for this long is no longer out. Three times the
 * longest a send may take (CALL_TIMEOUT_MS, 10 minutes, in ./anthropic.ts), so a slow send is never counted lost.
 */
export const BATCH_STALE_SECONDS = 3 * 600;
/** The most replies kept in memory for tasks that have not read them yet. */
export const BATCH_KEPT_REPLIES = 20_000;
/** How often the lane looks at the batches that are out, whoever asked. */
export const BATCH_POLL_MS = 60_000;

export type BatchLaneDeps = {
  data: Pick<Data, "modelBatch" | "priceOn">;
  door: BatchDoor;
  clock: { now(): Date };
  log: (line: string) => void;
  /** 0060: the zone of a Brain's month, so a settled step's cost can raise the allowance notice (config/packages.yaml). */
  monthZone?: string;
  /** The ids of the Brains whose requests may go by batch. Left out or empty: none; the lane only settles. */
  brains?: readonly string[];
  windowMs?: number;
  maxRequests?: number;
  checkSeconds?: number;
  staleSeconds?: number;
  keptReplies?: number;
};

const failedStep = (at: Date, costUsd: string | "hold", error: string, model: string) => ({
  state: "failed" as const,
  model,
  tokensIn: null,
  tokensOut: null,
  tokensCacheRead: null,
  tokensCacheWrite: null,
  tokensCacheWrite1h: null,
  costUsd,
  ms: null,
  error: error.slice(0, 500),
  at,
});

export function createBatchLane(deps: BatchLaneDeps) {
  const { data, door, clock, log } = deps;
  const windowMs = deps.windowMs ?? BATCH_WINDOW_MS;
  const most = deps.maxRequests ?? BATCH_MAX_REQUESTS;
  const checkSeconds = deps.checkSeconds ?? BATCH_CHECK_SECONDS;
  const staleSeconds = deps.staleSeconds ?? BATCH_STALE_SECONDS;
  const keptMost = deps.keptReplies ?? BATCH_KEPT_REPLIES;
  const brains = new Set(deps.brains ?? []);
  /** Requests held and waiting to leave: call id to the masked request. */
  const pending = new Map<string, { request: ModelRequest; model: string }>();
  /** Requests on their way to the provider in this process: still this process's until the send is answered. */
  const inFlight = new Set<string>();
  /** Replies of ended batches not yet read, by provider batch: call id to the masked reply. Oldest batch first. */
  const replies = new Map<string, Map<string, ModelReply>>();
  /** The download of a batch's results going on, so tasks asking at once download it once. */
  const loading = new Map<string, Promise<void>>();
  let kept = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let poller: ReturnType<typeof setInterval> | null = null;
  const going = new Set<Promise<unknown>>();
  const track = <T>(p: Promise<T>): Promise<T> => {
    going.add(p);
    void p.finally(() => going.delete(p)).catch(() => {});
    return p;
  };

  /** One request's end: its row and its step, once. The step costs the row's hold when `costUsd` is "hold". */
  const end = (row: Pick<BatchRow, "id">, to: BatchEnd, step: BatchStep) =>
    data.modelBatch.settle(row.id, to, { ...step, monthZone: deps.monthZone ?? "UTC" });

  const schedule = () => {
    if (timer !== null || pending.size === 0) return;
    timer = setTimeout(() => void track(flush()), windowMs);
    timer.unref?.();
  };

  /** A request held: it leaves with the next batch. */
  function add(callId: string, request: ModelRequest, model: string) {
    pending.set(callId, { request, model });
    if (pending.size >= most) {
      void track(flush());
      return;
    }
    schedule();
  }

  /** Sends every request waiting as one batch (at most `most`; the rest wait for the next). */
  async function flush(): Promise<void> {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    const taken = [...pending.entries()].slice(0, most);
    for (const [id] of taken) pending.delete(id);
    schedule();
    if (taken.length === 0) return;
    const key = crypto.randomUUID();
    for (const [id] of taken) inFlight.add(id);
    try {
      await send(taken, key);
    } finally {
      for (const [id] of taken) inFlight.delete(id);
    }
  }

  /** One send: the rows move to sending, the batch is made, the rows move to open. */
  async function send(taken: [string, { request: ModelRequest; model: string }][], key: string) {
    const ids = await data.modelBatch.markSending(
      taken.map(([id]) => id),
      key,
    );
    if (ids.length === 0) return;
    const byId = new Map(taken);
    let made: { id: string };
    try {
      made = await door.create(
        ids.map((id) => ({
          custom_id: id,
          params: (byId.get(id) as { request: ModelRequest }).request,
        })),
      );
    } catch (cause) {
      // Refused by the provider itself, or never sent: nothing was billed. Otherwise the batch may exist.
      const refused = refusedByProvider(cause) || neverConnected(cause);
      log(`a batch of ${ids.length} requests was not made: ${errorText(cause)}`);
      for (const id of ids) {
        const model = byId.get(id)?.model ?? "";
        await end(
          { id },
          refused ? "not_sent" : "maybe_billed",
          failedStep(
            clock.now(),
            refused ? "0" : "hold",
            refused
              ? `the batch was refused: ${errorText(cause)}`
              : `the batch's answer was lost; it may have been billed, so it costs its worst case: ${errorText(cause)}`,
            model,
          ),
        ).catch((e: unknown) => log(`request ${id} could not be settled: ${errorText(e)}`));
      }
      return;
    }
    log(`a batch of ${ids.length} requests was sent: ${made.id}`);
    // If this write is lost, the rows stay "sending" and the sweep of stale requests costs them at their holds. The
    // batch id is in this log line, so its replies can still be found at the provider.
    let opened = -1;
    try {
      opened = await data.modelBatch.markOpen(key, made.id);
    } catch (cause) {
      log(
        `ALARM: batch ${made.id} was sent but its rows could not be marked open: ${errorText(cause)}`,
      );
      return;
    }
    if (opened !== ids.length) {
      log(
        `ALARM: batch ${made.id} was sent with ${ids.length} requests but ${opened} rows were marked open; ` +
          "the others were settled meanwhile and their replies will not be read",
      );
    }
  }

  /** Keeps the succeeded replies of a batch's lines for their tasks, within the bound: the oldest batches go first. */
  function keep(batchId: string, lines: BatchResultLine[], only?: Set<string>) {
    const mine = replies.get(batchId) ?? new Map<string, ModelReply>();
    kept -= mine.size;
    replies.delete(batchId);
    for (const line of lines) {
      if (line.result.type !== "succeeded") continue;
      if (only && !only.has(line.custom_id)) continue;
      mine.set(line.custom_id, line.result.message);
    }
    if (mine.size === 0) return;
    for (const [id, old] of replies) {
      if (kept + mine.size <= keptMost) break;
      replies.delete(id);
      kept -= old.size;
    }
    replies.set(batchId, mine);
    kept += mine.size;
  }

  /** A batch's results, downloaded once however many tasks ask at once. */
  function download(batchId: string): Promise<void> {
    let got = loading.get(batchId);
    if (got === undefined) {
      got = door
        .results(batchId)
        .then((lines) => keep(batchId, lines))
        .finally(() => loading.delete(batchId));
      loading.set(batchId, got);
    }
    return got;
  }

  /** The step of a request that succeeded: its tokens at the batch price of the day it was made. */
  async function succeededStep(row: BatchRow, reply: ModelReply): Promise<BatchStep> {
    const at = clock.now();
    const usage = reply.usage;
    const tokens = billedTokens(usage);
    const day = dayOf(row.created_at);
    const flags: string[] = [];
    let price = await data.priceOn(reply.model, day);
    if (price === null) {
      price = await data.priceOn(row.model, day);
      flags.push(`${reply.model} answered and has no price on ${day}; priced as ${row.model}`);
    }
    const batch = price === null ? null : batchPriceOf(price);
    let costUsd = row.hold_usd;
    if (batch === null) {
      flags.push(`no batch price on ${day}: costs its worst case`);
    } else {
      const cost = costOf(batch, tokens, { guess: true });
      costUsd = attoToUsd(cost.atto);
      if (cost.guessed.length > 0) flags.push(`priced without ${cost.guessed.join(", ")}`);
    }
    return {
      state: "ok",
      model: reply.model,
      tokensIn: usage.input_tokens,
      tokensOut: usage.output_tokens,
      tokensCacheRead: usage.cache_read_input_tokens,
      ...(usage.cache_creation_input_tokens == null && usage.cache_creation == null
        ? { tokensCacheWrite: null, tokensCacheWrite1h: null }
        : { tokensCacheWrite: tokens.cacheWrite5m, tokensCacheWrite1h: tokens.cacheWrite1h }),
      costUsd,
      // sent_at is the database's clock and `at` is ours. When ours is behind, 0: a negative time means nothing, and
      // one of more than 24.8 days does not fit the column, so the reply was lost.
      ms: row.sent_at ? Math.max(0, at.getTime() - row.sent_at.getTime()) : null,
      error: flags.length === 0 ? null : flags.join("; ").slice(0, 500),
      at,
    };
  }

  /** Settles every open request of an ended provider batch, from its result lines. */
  async function settleBatch(providerBatchId: string, lines: BatchResultLine[]) {
    const byId = new Map(lines.map((l) => [l.custom_id, l]));
    const rows = await data.modelBatch.openOf(providerBatchId);
    keep(providerBatchId, lines, new Set(rows.map((r) => r.id)));
    for (const row of rows) {
      const line = byId.get(row.id);
      const now = clock.now();
      if (!line) {
        await end(
          row,
          "maybe_billed",
          failedStep(
            now,
            "hold",
            "the batch ended with no result for this request; it may have been billed",
            row.model,
          ),
        );
        continue;
      }
      const result = line.result;
      if (result.type === "succeeded") {
        await end(row, "succeeded", await succeededStep(row, result.message));
        continue;
      }
      // Errored, expired and canceled requests are not billed (the provider's batch page): refused, cost 0.
      const words =
        result.type === "errored"
          ? `the batch door refused it: ${result.error.error.type}: ${result.error.error.message}`
          : result.type === "expired"
            ? "the batch door timed out: the request expired before it was read"
            : "the batch was canceled before the request was read";
      await end(row, result.type, failedStep(now, "0", words, row.model));
    }
  }

  /**
   * Looks at the batches that are out: those due a look are asked at the provider, and an ended one is settled.
   * Requests that cannot be out any more are settled too: gathering in no live process (not sent, cost 0), or
   * sending with no answer (may have been billed, cost the hold).
   */
  async function poll(): Promise<void> {
    const stale = await data.modelBatch.staleRequests(staleSeconds, [
      ...pending.keys(),
      ...inFlight,
    ]);
    for (const row of stale) {
      const lost = row.state === "sending";
      await end(
        row,
        lost ? "maybe_billed" : "not_sent",
        failedStep(
          clock.now(),
          lost ? "hold" : "0",
          lost
            ? "the batch's answer was lost; it may have been billed, so it costs its worst case"
            : "not sent: the process that held it stopped",
          row.model,
        ),
      );
    }
    for (const id of await data.modelBatch.dueBatches(checkSeconds)) {
      try {
        const got = await door.get(id);
        if (!got.ended) continue;
        await settleBatch(id, await door.results(id));
      } catch (cause) {
        log(`batch ${id} could not be read: ${errorText(cause)}`);
      }
    }
  }

  /**
   * The masked reply of a request that succeeded, read once: from memory, or downloaded again. Null when it cannot be
   * read now (the download failed, or the reply was not in it): the task waits and asks again later. Never throws.
   */
  async function replyOf(
    row: Pick<BatchRow, "id" | "provider_batch_id">,
  ): Promise<ModelReply | null> {
    const batchId = row.provider_batch_id;
    if (batchId === null) return null;
    if (replies.get(batchId)?.has(row.id) !== true) {
      try {
        await download(batchId);
      } catch (cause) {
        log(`the results of batch ${batchId} could not be read: ${errorText(cause)}`);
        return null;
      }
    }
    const mine = replies.get(batchId);
    const reply = mine?.get(row.id);
    if (mine === undefined || reply === undefined) return null;
    mine.delete(row.id);
    kept -= 1;
    if (mine.size === 0) replies.delete(batchId);
    return reply;
  }

  /** Whether this Brain's requests may go by batch. */
  const mayBatch = (brainId: string) => brains.has(brainId);

  /** Looks at the batches every `everyMs`, whoever asked, so a stopped task's requests are settled too. */
  function start(everyMs = BATCH_POLL_MS) {
    if (poller !== null) return;
    poller = setInterval(() => {
      void track(poll()).catch((cause: unknown) =>
        log(`the batch lane's look failed: ${errorText(cause)}`),
      );
    }, everyMs);
    poller.unref?.();
  }

  /**
   * The process stops: requests still waiting leave now, so nothing held stays unsent, and the look stops. What is
   * on its way is waited for.
   */
  async function stop(): Promise<void> {
    if (poller !== null) clearInterval(poller);
    poller = null;
    while (pending.size > 0) await track(flush());
    while (going.size > 0) await Promise.allSettled([...going]);
  }

  return {
    add,
    flush,
    poll,
    replyOf,
    mayBatch,
    /** Whether any Brain may send by batch: false, the lane only settles what is out. */
    sends: brains.size > 0,
    start,
    stop,
    /** The requests this process still has waiting to leave (tests). */
    waiting: () => pending.size,
    /** The replies kept in memory, not yet read (tests). */
    kept: () => kept,
  };
}

export type BatchLane = ReturnType<typeof createBatchLane>;
