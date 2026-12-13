// What the frame reads off the feed and the queues: who works now, what waits and since when, and a team's square.
// The deck that once showed these as tabs above the bottom strip left with İşler (A5): the strip's İŞLER zone opens
// that window now, and a stuck job's "Tekrar dene" stands on its left strip card.

import type { queueWait } from "@hq/contracts";
import type { z } from "zod";
import { NeedsMark } from "../waiting/Item.js";
import { age } from "../waiting/words.js";
import type { LiveStep } from "./liveFeed.js";
import { hhmm } from "./stepLine.js";
import type { StripTeam } from "./teams.js";
import { isWaitNote, RUNNING_MS } from "./wait.js";

export { RUNNING_MS };
/** "14:30": the hour of a step, in the browser's own time. */
export const hour = hhmm;

/** What a team's square means, said on hover. */
export const TEAM_STATE_WORD: Record<StripTeam["state"], string> = {
  person: "Sizi bekliyor",
  working: "Çalışıyor",
  paused: "Duraklatıldı",
  idle: "Boşta",
};

/** A team's square, one meaning each: yellow while it works or waits for you (alive), hollow when idle. */
export function TeamMark({ team }: { team: Pick<StripTeam, "state"> }) {
  return (
    <span title={TEAM_STATE_WORD[team.state]} className="flex flex-none">
      {team.state === "idle" || team.state === "paused" ? (
        // A filled grey square, never a hollow one: a hollow square reads as a box to tick.
        <i aria-hidden="true" data-idle="" className="block size-square flex-none bg-grey-4" />
      ) : (
        <NeedsMark />
      )}
    </span>
  );
}

export type QueueWait = z.infer<typeof queueWait>;

/** One worker's wait: what is queued or waits for its money, and since when (the older of the two). */
export type Waiting = { worker: string; n: number; since: string | null };

/** The queues that hold something for their turn or their money, the longest wait first. */
export function waitingNow(queues: readonly QueueWait[]): Waiting[] {
  const older = (a: string | null, b: string | null) =>
    a === null ? b : b === null ? a : a < b ? a : b;
  return queues
    .map((q) => ({
      worker: q.worker,
      n: q.queued + q.money,
      since: older(q.queued_since, q.money_since),
    }))
    .filter((w) => w.n > 0)
    .sort((a, b) => (a.since ?? "~").localeCompare(b.since ?? "~"));
}

/** The system's wait in one line: how many wait and the oldest of them ("14 · en eski 2 dk"). */
export function queuedSum(queues: readonly QueueWait[]): { n: number; oldest: string | null } {
  const list = waitingNow(queues);
  return { n: list.reduce((sum, w) => sum + w.n, 0), oldest: list[0]?.since ?? null };
}

/** The newest step of each task that took a step within RUNNING_MS. `steps` is newest first. */
export function workingNow(steps: readonly LiveStep[], now: number): LiveStep[] {
  const seen = new Set<string>();
  const rows: LiveStep[] = [];
  for (const step of steps) {
    if (
      isWaitNote(step) ||
      now - new Date(step.at).getTime() >= RUNNING_MS ||
      seen.has(step.task_id)
    )
      continue;
    seen.add(step.task_id);
    rows.push(step);
  }
  return rows;
}
