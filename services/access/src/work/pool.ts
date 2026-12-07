// Task L1: one loop process runs several tasks at once, so a drop's first facts land sooner.
//
// The first real run (7 Dec 2026, 44 Örnek files) waited 141 s from a kept file to its first fact: one loop took one task
// at a time, and every task waited for the ones before it. Here the loop keeps up to `slots` tasks running. Each is
// taken by its own tick (src/work/run.ts): its own lease (for update skip locked, so no task is taken twice), its own
// card, its own money wrapper, and its model calls one after another, as before. Nothing about money changes: every
// call takes its hold under the month's lock before it is sent (src/data/money.ts), so two tasks at once can never pass
// a cap together, as two loops at once never could.
//
// What slows it: when a run ends waiting for the model (a rate limit, the provider down or overloaded, a timeout), the
// loop takes one task at a time again, as it did before, until COOL_MS after the last such wait. So a provider that
// says "slow down" is not asked by several tasks at once.
//
// A stop takes no new task. The tasks running go on to their end, as the one running task did before, and each ends
// with its lease given back (endRun, endLater).

import { type LoopDeps, type RunEnd, type StartResult, tickStart } from "./run.js";

/** HQ_WORK_SLOTS: how many tasks one loop process runs at once. */
export const SLOTS = { fallback: 3, min: 1, max: 8 } as const;
/** After a run ended waiting for the model, one task at a time for this long. */
export const COOL_MS = 60_000;

/** The number of tasks at once from the environment, or why the value cannot be used. */
export function readSlots(env: NodeJS.ProcessEnv): { slots: number } | { why: string } {
  const raw = env.HQ_WORK_SLOTS?.trim() ?? "";
  if (raw === "") return { slots: SLOTS.fallback };
  const n = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
  if (!Number.isInteger(n) || n < SLOTS.min || n > SLOTS.max) {
    return {
      why: `HQ_WORK_SLOTS must be a whole number from ${SLOTS.min} to ${SLOTS.max}; it is "${raw.slice(0, 20)}".`,
    };
  }
  return { slots: n };
}

export type PoolOptions = {
  slots: number;
  /** "once": one tick, and its task to the end. "until-idle": until nothing is due and nothing runs. */
  mode: "loop" | "once" | "until-idle";
  stopped: () => boolean;
  say: (line: string) => void;
  idleMs: number;
  /** Tests make these short. */
  coolMs?: number;
  /** Real time, for the cool-down. Tests pass their own. */
  now?: () => number;
};

/**
 * Runs the loop with up to `slots` tasks at once until it is stopped (or, by mode, after one tick or once idle).
 * Answers the number of ticks. A run that throws stops the loop: no new task is taken, the others end, and the
 * error is thrown, as the loop of one task at a time threw it.
 */
export async function runPool(deps: LoopDeps, o: PoolOptions): Promise<number> {
  if (!Number.isInteger(o.slots) || o.slots < SLOTS.min || o.slots > SLOTS.max) {
    throw new Error(`the loop runs ${SLOTS.min} to ${SLOTS.max} tasks at once, not ${o.slots}`);
  }
  const now = o.now ?? (() => Date.now());
  const coolMs = o.coolMs ?? COOL_MS;
  const running = new Set<Promise<void>>();
  let coolUntil = Number.NEGATIVE_INFINITY;
  let failure: { cause: unknown } | null = null;
  let ticks = 0;
  let saidCap: string | null = null;

  const limit = () => (now() < coolUntil ? 1 : o.slots);
  const ended = (end: RunEnd) => {
    o.say(`task ${end.task}: ${end.state}: ${end.why}`.slice(0, 300));
    if (end.state !== "lost" && end.modelWait !== undefined) {
      if (now() >= coolUntil && o.slots > 1) {
        o.say(
          `The model asks to wait (${end.modelWait}): one task at a time for ${Math.round(coolMs / 1000)} s.`,
        );
      }
      coolUntil = now() + coolMs;
    }
  };
  const background = (run: Promise<RunEnd>) => {
    const p: Promise<void> = run.then(ended, (cause: unknown) => {
      failure ??= { cause };
    });
    running.add(p);
    void p.finally(() => running.delete(p));
  };
  const sleep = (ms: number) =>
    new Promise<void>((r) => {
      const t = setTimeout(r, ms);
      // Woken early when a run ends: a slot is free again.
      void Promise.race(running).then(() => {
        clearTimeout(t);
        r();
      });
    });

  try {
    while (!o.stopped() && failure === null) {
      if (running.size >= limit()) {
        await Promise.race(running);
        continue;
      }
      const done: StartResult = await tickStart(deps, background);
      ticks += 1;
      // The open run's cap keeps tasks waiting: said once, and again when it changes.
      const capped = done.kind === "idle" ? (done.why ?? null) : null;
      if (capped !== null && capped !== saidCap) o.say(capped);
      saidCap = capped;
      if (o.mode === "once") break;
      if (done.kind !== "idle") continue;
      if (o.mode === "until-idle" && running.size === 0) break;
      // Nothing due: wait, or less when a running task ends (it may have started follow-ups).
      if (running.size > 0 && o.mode === "until-idle") await Promise.race(running);
      else await sleep(o.idleMs);
    }
  } finally {
    // A stop, a failure or the end of "once": the tasks running go on to their end, and nothing new is taken.
    await Promise.allSettled([...running]);
  }
  if (failure !== null) throw (failure as { cause: unknown }).cause;
  return ticks;
}
