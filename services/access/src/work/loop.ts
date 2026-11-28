// The worker loop (docs/contracts/worker.md, "The loop"). Built so far: the part before step 1,
// which gives the record service's follow-up tasks their money and queues them (task A2,
// src/data/follow-ups.ts). Taking a queued task and running its card (steps 1 to 7) is not
// built yet, and nothing calls this round on a timer yet.

import type { Data, FundRound } from "../data/index.js";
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
