// The round before step 1 of the worker loop (docs/contracts/worker.md, "The loop"): it gives
// the record service's follow-up tasks their money and queues them (task A2,
// src/data/follow-ups.ts). The loop itself is src/work/run.ts, which runs this round first in
// every tick. Nothing calls a tick on the live site's timer yet.

import { UPLOAD_ABORT_DAYS } from "@hq/contracts";
import type { Data, FundRound } from "../data/index.js";
import { findOwner, HEAD_CHARS, TAIL_CHARS } from "../load/owner.js";
import { MONTH_LOCK_WAIT_MS, monthWindow } from "../model/index.js";
import type { Clock, FileStore } from "../platform/types.js";

/**
 * One round before step 1: waiting follow-up tasks get their card's budget, inside the month's
 * cap, and become "queued". Safe to run again at any time, also from two loops at once.
 */
export async function queueFollowUps(deps: {
  data: Pick<Data, "fundFollowUps">;
  clock: Clock;
  log: (line: string) => void;
  lockWaitMs?: number;
  /** At most this many tasks in one round (default: the round's own limit). */
  limit?: number;
}): Promise<FundRound> {
  const round = await deps.data.fundFollowUps({
    month: monthWindow(deps.clock.now()),
    lockWaitMs: deps.lockWaitMs ?? MONTH_LOCK_WAIT_MS,
    ...(deps.limit === undefined ? {} : { limit: deps.limit }),
  });
  if (round.kind === "busy") {
    deps.log("follow-up tasks: the month's lock was busy; the next round tries again");
    return round;
  }
  for (const f of round.funded) {
    deps.log(`follow-up task ${f.task} of ${f.worker} queued with ${f.budgetUsd} dollars`);
  }
  if (round.waiting.length > 0) {
    deps.log(`follow-up tasks: ${round.waiting.length} wait, the month has no room for them yet`);
  }
  return round;
}

const ownerLast = new WeakMap<object, number>();
/** At most this often, and this many records for each Brain in one round. */
export const OWNER_EVERY_MS = 30_000;
export const OWNER_BATCH = 200;

/**
 * Task O1: a round of the loop that finds whose paper a new or changed file is (load/owner.ts), so a Brain stays current
 * with no hand command. A record is taken when it has passages and its stored answer is missing or made for another file
 * (sha256). Code only, no model, no money. A failure is logged and never stops the tick.
 */
export async function ownerRound(deps: {
  data: Pick<Data, "brainsForDrift" | "recordsForOwner" | "writeOwners">;
  clock: Clock;
  log: (line: string) => void;
}): Promise<number> {
  if (typeof deps.data.recordsForOwner !== "function") return 0;
  const now = deps.clock.now().getTime();
  if (now - (ownerLast.get(deps.data) ?? Number.NEGATIVE_INFINITY) < OWNER_EVERY_MS) return 0;
  ownerLast.set(deps.data, now);
  let done = 0;
  try {
    for (const b of await deps.data.brainsForDrift()) {
      const rows = await deps.data.recordsForOwner(b.id, {
        after: null,
        limit: OWNER_BATCH,
        again: false,
        head: HEAD_CHARS + 200,
        tail: TAIL_CHARS,
      });
      if (rows.length === 0) continue;
      done += await deps.data.writeOwners(
        b.id,
        rows.map((r) => ({
          id: r.id,
          owner: findOwner({ title: r.title, first: r.first, last: r.last }, r.sha256),
        })),
      );
    }
    if (done > 0) deps.log(`owner: ${done} records read for whose paper they are`);
  } catch (cause) {
    deps.log(
      `owner round failed, the next one tries again: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
  }
  return done;
}

const tallyLast = new WeakMap<object, number>();
/** The count deltas of a Brain are looked at this often. */
export const TALLY_EVERY_MS = 60_000;

/**
 * Upkeep of the counts (data.md, "Compaction schedule"): for each Brain, when more than 1,000 deltas wait,
 * fold them. Reads one bounded count; folds with the form that takes the Brain named, never another.
 * A failure is logged and never stops the tick.
 */
export async function tallyRound(deps: {
  data: Pick<Data, "brainsForDrift" | "tallyBacklog" | "tallyCompact">;
  clock: Clock;
  log: (line: string) => void;
}): Promise<number> {
  const now = deps.clock.now().getTime();
  if (now - (tallyLast.get(deps.data) ?? Number.NEGATIVE_INFINITY) < TALLY_EVERY_MS) return 0;
  tallyLast.set(deps.data, now);
  let folded = 0;
  try {
    for (const b of await deps.data.brainsForDrift()) {
      if (await deps.data.tallyBacklog(b.id)) folded += await deps.data.tallyCompact(b.id);
    }
    if (folded > 0) deps.log(`counts: ${folded} delta rows folded`);
  } catch (cause) {
    deps.log(
      `counts round failed, the next one tries again: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
  }
  return folded;
}

/** One fold for the Brain of a task that has just ended. Never throws. */
export async function compactAfterTask(deps: {
  data: Pick<Data, "tallyCompact">;
  log: (line: string) => void;
  brainId: string | null;
}): Promise<void> {
  if (deps.brainId === null) return;
  try {
    await deps.data.tallyCompact(deps.brainId);
  } catch (cause) {
    deps.log(
      `counts fold after a task failed: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
  }
}

const abortLast = new WeakMap<object, number>();
export const ABORT_EVERY_MS = 10 * 60_000;
export const ABORT_BATCH = 100;

/**
 * An upload still sending after UPLOAD_ABORT_DAYS is aborted, as R2 drops its parts then: its parts are
 * thrown away and it ends `aborted`. At most 100 a Brain in a round. A failure is logged and never stops the tick.
 */
export async function abortRound(deps: {
  data: Pick<Data, "brainsForDrift" | "staleUploads" | "abortUpload">;
  files?: FileStore | undefined;
  clock: Clock;
  log: (line: string) => void;
}): Promise<number> {
  if (!deps.files) return 0;
  const now = deps.clock.now().getTime();
  if (now - (abortLast.get(deps.data) ?? Number.NEGATIVE_INFINITY) < ABORT_EVERY_MS) return 0;
  abortLast.set(deps.data, now);
  let done = 0;
  try {
    for (const b of await deps.data.brainsForDrift()) {
      for (const u of await deps.data.staleUploads(b.id, UPLOAD_ABORT_DAYS, ABORT_BATCH)) {
        try {
          if (u.storage_key !== null && u.r2_upload_id !== null) {
            await deps.files.abortParts(u.storage_key, u.r2_upload_id);
          }
          await deps.data.abortUpload(b.id, u.id);
          done += 1;
        } catch (cause) {
          deps.log(
            `abort of upload ${u.id} failed, the next round tries again: ${cause instanceof Error ? cause.message : String(cause)}`,
          );
        }
      }
    }
    if (done > 0) deps.log(`uploads: ${done} left sending for ${UPLOAD_ABORT_DAYS} days, aborted`);
  } catch (cause) {
    deps.log(
      `abort round failed, the next one tries again: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
  }
  return done;
}
