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
// says "slow down" is not asked by several tasks at once. Our own waits (the month's lock or a database connection
// that was not free in time: "busy") are not the provider's: they are logged as ours and do not cool the loop. The
// cool-down lives in this process only: a second `pnpm work:run` does not see it.
//
// A stop takes no new task. The tasks running have STOP_GRACE_MS to end on their own. Then each still running is
// stopped (LoopDeps.stopping): the calls on their way are cut and write their steps at their holds (they may have
// been billed, events.md "Money" rule 4), and only then is its task queued
// again with no lease and its take given back (src/work/run.ts, "stopping"). A host that kills the process after its
// own grace then finds nothing held and no attempt burned.

import { READ_AT_ONCE } from "./reader.js";
import { type LoopDeps, type RunEnd, type StartResult, tickStart } from "./run.js";

/** HQ_WORK_SLOTS: how many tasks one loop process runs at once. */
export const SLOTS = { fallback: 3, min: 1, max: 32 } as const;
/** After a run ended waiting for the model, one task at a time for this long. */
export const COOL_MS = 60_000;
/** After a stop, how long the tasks running may go on before they are stopped and given back. */
export const STOP_GRACE_MS = 30_000;

/**
 * The database connections a loop of `slots` tasks at once asks for: about two a task (its work and its beat, which
 * writes every 5 s), one more for each call a Reader has on its way beside its first (READ_AT_ONCE, thread L: each
 * takes its hold in the database), and four for the tick between them, the rounds and the rest.
 */
export function poolSizeFor(slots: number): number {
  return Math.max(10, (2 + READ_AT_ONCE - 1) * slots + 4);
}

/**
 * Null when the pool for `slots` can fit in the login's `total` room (src/data/index.ts, connectionRoom); else why the
 * loop cannot start. Behind a pooler the room is the server's, not the pooler's: this check cannot know it.
 */
export function slotsDoNotFit(slots: number, total: number): string | null {
  const need = poolSizeFor(slots);
  if (need <= total) return null;
  return `HQ_WORK_SLOTS=${slots} needs ${need} database connections, and the database allows this login ${total}. Set HQ_WORK_SLOTS lower, or let the login hold more connections.`;
}

/** Null when the pool for `slots` fits in the connections `free` now; else a plain warning. The loop still starts. */
export function slotsTight(slots: number, free: number): string | null {
  const need = poolSizeFor(slots);
  if (need <= free) return null;
  return `Warning: HQ_WORK_SLOTS=${slots} needs up to ${need} database connections, and only ${free} are free now: the other services share this room. Tasks may wait for a connection. Set HQ_WORK_SLOTS lower if they do.`;
}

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
  /** Fired on a stop, so a loop waiting for a slot or sleeping hears it at once. */
  stop?: AbortSignal;
  say: (line: string) => void;
  idleMs: number;
  /** Tests make these short. */
  coolMs?: number;
  graceMs?: number;
  /** Real time, for the cool-down. Tests pass their own. */
  now?: () => number;
  /** Told the number of tasks running each time it changes (task G7C: the loop's "still busy" call). */
  busy?: (n: number) => void;
};

/**
 * One tick: takes the next piece of work, when one is due and `background` may have it. `stopping` fires when the grace
 * after a stop is over: what is still going stops and gives its work back.
 */
export type Tick = (background: (run: Promise<RunEnd>) => void) => Promise<StartResult>;

/** HQ's own tasks. */
export const runPool = (deps: LoopDeps, o: PoolOptions): Promise<number> =>
  poolOf((stopping) => {
    const runDeps: LoopDeps = { ...deps, stopping };
    return (background) => tickStart(runDeps, background);
  }, o);

/**
 * Runs the loop with up to `slots` tasks at once until it is stopped (or, by mode, after one tick or once idle).
 * Answers the number of ticks. A run that throws stops the loop: no new task is taken, the others end, and the
 * error is thrown, as the loop of one task at a time threw it.
 */
export async function poolOf(
  ticksOf: (stopping: AbortSignal) => Tick,
  o: PoolOptions,
): Promise<number> {
  if (!Number.isInteger(o.slots) || o.slots < SLOTS.min || o.slots > SLOTS.max) {
    throw new Error(`the loop runs ${SLOTS.min} to ${SLOTS.max} tasks at once, not ${o.slots}`);
  }
  const now = o.now ?? (() => Date.now());
  const coolMs = o.coolMs ?? COOL_MS;
  const graceMs = o.graceMs ?? STOP_GRACE_MS;
  // Fired when the grace after a stop is over: every run still going stops and gives its task back.
  const stopping = new AbortController();
  const tick = ticksOf(stopping.signal);
  const running = new Set<Promise<void>>();
  let coolUntil = Number.NEGATIVE_INFINITY;
  let failure: { cause: unknown } | null = null;
  let ticks = 0;
  let saidCap: string | null = null;
  // One waiter at a time, woken when a run ends or the loop is stopped. A single callback, not a reaction hung on
  // the running runs for each wait, so a long task with many idle waits beside it keeps nothing (review L1, finding 6).
  let wake: (() => void) | null = null;
  const wakeUp = () => {
    const w = wake;
    wake = null;
    w?.();
  };
  o.stop?.addEventListener("abort", wakeUp);
  /** Until a run ends or the loop is stopped, or `ms` when given. */
  const nap = (ms: number | null) =>
    new Promise<void>((r) => {
      if (o.stop?.aborted || o.stopped()) return r();
      const t = ms === null ? undefined : setTimeout(wakeUp, ms);
      wake = () => {
        clearTimeout(t);
        r();
      };
    });

  const limit = () => (now() < coolUntil ? 1 : o.slots);
  const ended = (end: RunEnd) => {
    o.say(`task ${end.task}: ${end.state}: ${end.why}`.slice(0, 300));
    if (end.state === "lost") return;
    if (end.ownWait !== undefined) {
      o.say(`Our own wait (${end.ownWait}), not the model's: the loop goes on as it was.`);
      return;
    }
    if (end.modelWait !== undefined) {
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
    o.busy?.(running.size);
    void p.finally(() => {
      running.delete(p);
      o.busy?.(running.size);
      wakeUp();
    });
  };

  try {
    while (!o.stopped() && !o.stop?.aborted && failure === null) {
      if (running.size >= limit()) {
        await nap(null);
        continue;
      }
      const done: StartResult = await tick(background);
      ticks += 1;
      // The open run's cap keeps tasks waiting: said once, and again when it changes.
      const capped = done.kind === "idle" ? (done.why ?? null) : null;
      if (capped !== null && capped !== saidCap) o.say(capped);
      saidCap = capped;
      if (o.mode === "once") break;
      if (done.kind !== "idle") continue;
      if (o.mode === "until-idle" && running.size === 0) break;
      // Nothing due: wait, or less when a running task ends (it may have started follow-ups).
      await nap(o.mode === "until-idle" ? null : o.idleMs);
    }
  } finally {
    o.stop?.removeEventListener("abort", wakeUp);
    // Nothing new is taken. After a stop the runs going have the grace to end; then they are stopped and given back.
    // A failure or the end of "once" or "until-idle" lets them go on to their end, as before.
    const all = Promise.allSettled([...running]);
    if ((o.stopped() || o.stop?.aborted) && running.size > 0) {
      let t: ReturnType<typeof setTimeout> | undefined;
      const over = await Promise.race([
        all.then(() => false),
        new Promise<boolean>((r) => {
          t = setTimeout(() => r(true), graceMs);
        }),
      ]);
      clearTimeout(t);
      if (over) {
        o.say(
          `Stopping: ${running.size} task(s) still running after ${graceMs / 1000} s are given back.`,
        );
        stopping.abort();
      }
    }
    await all;
  }
  if (failure !== null) throw (failure as { cause: unknown }).cause;
  return ticks;
}
