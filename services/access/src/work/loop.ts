// The round before step 1 of the worker loop (docs/contracts/worker.md, "The loop"): it gives
// the record service's follow-up tasks their money and queues them (task A2,
// src/data/follow-ups.ts). The loop itself is src/work/run.ts, which runs this round first in
// every tick. Nothing calls a tick on the live site's timer yet.

import type { Data, FundRound } from "../data/index.js";
import { findOwner, HEAD_CHARS, TAIL_CHARS } from "../load/owner.js";
import { MONTH_LOCK_WAIT_MS, monthWindow } from "../model/index.js";
import type { Clock } from "../platform/types.js";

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
