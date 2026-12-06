// One rule for "working" and "waiting" (A3). Working is a step younger than RUNNING_MS that is not a wait
// note. A wait note is the loop's own line that a task waits and why; it never counts as working.
// The reason is the newest wait note of the last 10 minutes, unless a model answered since.

import { useEffect, useMemo, useState } from "react";
import { type LiveStep, useLiveState } from "./liveFeed.js";

/** A step younger than this means a runner is on it now. */
export const RUNNING_MS = 15_000;
export const WAIT_REASONS = ["model_down", "cap", "no_room"] as const;
export type WaitReason = (typeof WAIT_REASONS)[number];
/** How long a wait note still names the reason. */
export const WAIT_FRESH_MS = 10 * 60_000;

/** The most steps one pass reads: the feed keeps 200, so this is never the limit in use. */
const LOOK = 500;

export type Wait = { running: boolean; reason: WaitReason | "offline" | null };

/** A step the loop wrote to say a task waits. Only these three reasons count. */
export function isWaitNote(step: LiveStep): boolean {
  return (
    step.kind === "note" &&
    step.verb === "skipped" &&
    step.state === "skipped" &&
    (WAIT_REASONS as readonly string[]).includes(step.reason ?? "")
  );
}

/** Whether a step still counts at `now`: younger than `ms`. */
const young = (step: LiveStep, now: number, ms: number) => now - new Date(step.at).getTime() < ms;

/**
 * Working and the reason, from the steps (newest first). `failed` is why the last ask failed, or null:
 * a lost feed is the reason "offline" and nothing blinks. One pass, stopping at the first step that is
 * too old to say anything.
 */
export function waitOf(steps: readonly LiveStep[], now: number, failed: unknown = null): Wait {
  if (failed !== null && failed !== undefined) return { running: false, reason: "offline" };
  let running = false;
  let reason: WaitReason | null = null;
  let decided = false;
  for (let i = 0; i < steps.length && i < LOOK; i++) {
    const step = steps[i] as LiveStep;
    if (!young(step, now, WAIT_FRESH_MS)) break;
    if (isWaitNote(step)) {
      if (!decided) {
        reason = step.reason as WaitReason;
        decided = true;
      }
      continue;
    }
    if (!running && young(step, now, RUNNING_MS)) running = true;
    if (step.kind === "model" && step.state === "ok") decided = true;
    if (decided && !young(step, now, RUNNING_MS)) break;
    if (running && decided) break;
  }
  return { running, reason };
}

/** Whether a Brain is working: a step of that Brain, younger than RUNNING_MS, that is not a wait note. */
export function brainWorking(steps: readonly LiveStep[], slug: string, now: number): boolean {
  for (const step of steps) {
    if (!young(step, now, RUNNING_MS)) break;
    if (step.brain_slug === slug && !isWaitNote(step)) return true;
  }
  return false;
}

/**
 * The feed's answer for the whole frame, or for one Brain. `now` ticks only when something fresh would
 * age out, so a quiet page does not render by the second.
 */
export function useWait(slug?: string): Wait {
  const { steps, failed } = useLiveState();
  const [now, setNow] = useState(() => Date.now());
  const mine = useMemo(
    () => (slug === undefined ? steps : steps?.filter((s) => s.brain_slug === slug)),
    [steps, slug],
  );
  const newest = mine?.[0] ? new Date(mine[0].at).getTime() : null;
  useEffect(() => {
    // A new step arrives on a stale clock: take the real time once. A fresh clock does not loop.
    if (Date.now() - now > 1000) setNow(Date.now());
    if (newest === null) return;
    const left = [RUNNING_MS, WAIT_FRESH_MS]
      .map((ms) => newest + ms - Date.now())
      .filter((n) => n > 0)
      .sort((a, b) => a - b)[0];
    if (left === undefined) return;
    const timer = setTimeout(() => setNow(Date.now()), left + 50);
    return () => clearTimeout(timer);
  }, [newest, now]);
  return useMemo(() => waitOf(mine ?? [], now, failed), [mine, now, failed]);
}
