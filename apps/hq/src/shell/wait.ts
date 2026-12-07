// One rule for "working" and "waiting" (A3). Working is a step younger than RUNNING_MS that is not a wait
// note. A wait note is the loop's own line that a task waits and why; it never counts as working.
// The reason is the newest wait note of the last 10 minutes, unless a model answered since.

import { useEffect, useMemo, useState } from "react";
import { type LiveStep, useLiveState } from "./liveFeed.js";

/** A step younger than this means a runner is on it now. */
export const RUNNING_MS = 15_000;
export const WAIT_REASONS = ["model_down", "cap", "no_room", "held_back"] as const;
export type WaitReason = (typeof WAIT_REASONS)[number];
/** How long a wait note still names the reason. */
export const WAIT_FRESH_MS = 10 * 60_000;

/** The most steps one pass reads: the feed keeps 200, so this is never the limit in use. */
const LOOK = 500;

/** `until` is the first moment (ms) the answer can change by itself, or null when only a new step can. */
export type Wait = {
  running: boolean;
  reason: WaitReason | "offline" | null;
  until: number | null;
};

/**
 * The loop's own note that a task waits while its Brain holds level 3 back (H1c): its fixed `error` text, written by
 * services/access/src/work/loop.ts (WAIT_WORDS.held_back). A call or a search held back writes another text
 * ("held back: …", "… was held back: …"), whatever its target. Both sides pin this text in a test.
 */
export const HELD_WAIT_NOTE = "waiting: this Brain holds level 3 text back";

/**
 * A step the loop wrote to say a task waits. Only these reasons count. "held_back" counts only with the loop's own
 * text (HELD_WAIT_NOTE): a call or a search held back has the same reason and is not a wait.
 */
export function isWaitNote(step: LiveStep): boolean {
  return (
    step.kind === "note" &&
    step.verb === "skipped" &&
    step.state === "skipped" &&
    (WAIT_REASONS as readonly string[]).includes(step.reason ?? "") &&
    (step.reason !== "held_back" || step.error === HELD_WAIT_NOTE)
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
  if (failed !== null && failed !== undefined)
    return { running: false, reason: "offline", until: null };
  let running = false;
  let reason: WaitReason | null = null;
  let workedAt = 0;
  let noteAt = 0;
  let decided = false;
  for (let i = 0; i < steps.length && i < LOOK; i++) {
    const step = steps[i] as LiveStep;
    if (!young(step, now, WAIT_FRESH_MS)) break;
    if (isWaitNote(step)) {
      if (!decided) {
        reason = step.reason as WaitReason;
        noteAt = new Date(step.at).getTime();
        decided = true;
      }
      continue;
    }
    if (young(step, now, RUNNING_MS)) {
      running = true;
      workedAt = Math.max(workedAt, new Date(step.at).getTime());
    }
    if (step.kind === "model" && step.state === "ok") decided = true;
    if (decided && !young(step, now, RUNNING_MS)) break;
    if (running && decided) break;
  }
  // The answer changes when the newest working step ages out, or when the reason's note does.
  const ends = [
    running ? workedAt + RUNNING_MS : null,
    reason ? noteAt + WAIT_FRESH_MS : null,
  ].filter((n): n is number => n !== null);
  return { running, reason, until: ends.length ? Math.min(...ends) : null };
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
 * The feed's answer for the whole frame, or for one Brain. `slug` picks the steps that decide working;
 * `reasonSlug` (default the same) picks the Brain whose note names the reason. One timer, armed for the
 * first moment the answer can change, so a quiet page does not render by the second.
 */
export function useWait(slug?: string, reasonSlug: string | undefined = slug): Wait {
  const { steps, failed } = useLiveState();
  const [now, setNow] = useState(() => Date.now());
  const answer = useMemo(() => {
    const of = (s: string | undefined) =>
      s === undefined ? steps : steps?.filter((x) => x.brain_slug === s);
    const working = waitOf(of(slug) ?? [], now, failed);
    if (reasonSlug === slug) return working;
    const named = waitOf(of(reasonSlug) ?? [], now, failed);
    const ends = [working.until, named.until].filter((n): n is number => n !== null);
    return {
      running: working.running,
      reason: failed ? "offline" : named.reason,
      until: ends.length ? Math.min(...ends) : null,
    } satisfies Wait;
  }, [steps, slug, reasonSlug, now, failed]);
  const until = answer.until;
  useEffect(() => {
    // A new step arrives on a stale clock: take the real time once. A fresh clock does not loop.
    if (Date.now() - now > 1000) setNow(Date.now());
    if (until === null) return;
    const left = until - Date.now();
    if (left <= 0) {
      setNow(Date.now());
      return;
    }
    const timer = setTimeout(() => setNow(Date.now()), left + 50);
    return () => clearTimeout(timer);
  }, [until, now]);
  return answer;
}

/**
 * One Brain's wait for its own screens (the Ekle panel, a drop's review). Working is this Brain's. The loop
 * writes one wait note for the whole company (the model is down, the cap is full) on whichever Brain's task
 * is oldest, so those two reasons are read from the whole feed; a Brain's own note comes first, and the lack
 * of room is only ever named by the Brain that has none.
 */
export function useBrainWait(slug: string): Wait {
  const here = useWait(slug);
  const all = useWait();
  const shared = all.reason === "no_room" ? null : all.reason;
  const reason = here.reason ?? shared;
  const ends = [here.until, all.until].filter((n): n is number => n !== null);
  return {
    running: here.running,
    reason,
    until: ends.length ? Math.min(...ends) : null,
  };
}
