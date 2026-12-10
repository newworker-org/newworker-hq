// Review L1, findings 2, 5 and 6: the loop of several tasks at once (src/work/pool.ts), with no database. tickStart is
// replaced, so each test decides what a tick takes and how its run ends. The database side of the stop (the task
// queued again, its lease and take given back, its holds settled) is in test/db/loop.ts.

import { afterEach, describe, expect, it, vi } from "vitest";
import { failureOf } from "../src/work/fail.js";
import type { LoopDeps, RunEnd, StartResult } from "../src/work/run.js";

type Background = (run: Promise<RunEnd>, task: string) => void;
const ticks: { next: (deps: LoopDeps, background: Background) => Promise<StartResult> } = {
  next: async () => ({ kind: "idle" }),
};
vi.mock("../src/work/run.js", () => ({
  tickStart: (deps: LoopDeps, background: Background) => ticks.next(deps, background),
}));
const { poolSizeFor, runPool, slotsDoNotFit, slotsTight } = await import("../src/work/pool.js");

const deps = {} as LoopDeps;
const end = (task: string, more: Partial<Exclude<RunEnd, { state: "lost" }>> = {}): RunEnd => ({
  state: "done",
  why: "Örnek.",
  task,
  followUps: [],
  ...more,
});
const later = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

afterEach(() => {
  ticks.next = async () => ({ kind: "idle" });
});

describe("the loop's own waits (review L1, finding 5)", () => {
  it("a busy answer is our own wait, not the provider's", () => {
    const f = failureOf({ ok: false, why: "busy", reason: "Örnek", step: null });
    expect(f).toMatchObject({ passing: true, code: "model_down", ours: true });
    expect(f.words).toContain("our own database");
    const rate = failureOf({
      ok: false,
      why: "failed",
      reason: "Örnek",
      status: 429,
    } as Parameters<typeof failureOf>[0]);
    expect(rate.ours).toBeUndefined();
  });

  it("an own wait is logged as ours and leaves the loop at its slots; the model's wait cools it", async () => {
    // Three tasks: the first ends on an own wait, then two more must still run side by side.
    const run = async (first: Partial<Exclude<RunEnd, { state: "lost" }>>) => {
      let n = 0;
      let onWay = 0;
      let most = 0;
      ticks.next = async (_d, background) => {
        if (n >= 3) return { kind: "idle" };
        n += 1;
        const id = `t${n}`;
        background(
          (async () => {
            if (id === "t1") return end(id, first);
            onWay += 1;
            most = Math.max(most, onWay);
            await later(5);
            await later(60);
            onWay -= 1;
            return end(id);
          })(),
          id,
        );
        // The second and third are taken only once the first has ended.
        if (id === "t1") await later(20);
        return { kind: "started", task: id };
      };
      const lines: string[] = [];
      await runPool(deps, {
        slots: 3,
        mode: "until-idle",
        stopped: () => false,
        say: (l) => lines.push(l),
        idleMs: 5,
      });
      return { lines, most };
    };
    const own = await run({ ownWait: "our own database was busy" });
    expect(own.lines.some((l) => l.startsWith("Our own wait (our own database was busy)"))).toBe(
      true,
    );
    expect(own.lines.some((l) => l.includes("The model asks to wait"))).toBe(false);
    expect(own.most).toBe(2);
    const model = await run({ modelWait: "timeout" });
    expect(model.lines.some((l) => l.includes("The model asks to wait (timeout)"))).toBe(true);
    expect(model.most).toBe(1);
  });

  it("sizes the database pool at five connections a task and refuses more tasks than the database allows", () => {
    expect(poolSizeFor(1)).toBe(10);
    // Thread L: five a task (two, and three more calls of a Reader on their way), and four.
    expect(poolSizeFor(3)).toBe(19);
    expect(poolSizeFor(8)).toBe(44);
    // Thread M: up to 32 tasks at once.
    expect(poolSizeFor(32)).toBe(164);
    expect(slotsDoNotFit(8, 44)).toBeNull();
    expect(slotsDoNotFit(8, 43)).toMatch(
      /HQ_WORK_SLOTS=8 needs 44 database connections.*allows this login 43/,
    );
    // Second look at L1, finding 2: what other clients hold now only warns.
    expect(slotsTight(8, 44)).toBeNull();
    expect(slotsTight(8, 12)).toMatch(
      /needs up to 44 .*only 12 are free now: the other services share/,
    );
  });
});

describe("the stop (review L1, finding 2)", () => {
  it("wakes a full loop at once, gives the runs their grace, then fires the stop to the runs still going", async () => {
    let n = 0;
    const seen: AbortSignal[] = [];
    ticks.next = async (d, background) => {
      n += 1;
      const id = `t${n}`;
      const signal = d.stopping as AbortSignal;
      seen.push(signal);
      // t1 ends inside the grace; t2 and t3 end only when the stop reaches them.
      background(
        id === "t1"
          ? later(50).then(() => end(id))
          : new Promise<RunEnd>((r) =>
              signal.addEventListener("abort", () => r(end(id, { why: "given back" }))),
            ),
        id,
      );
      return { kind: "started", task: id };
    };
    const stop = new AbortController();
    const lines: string[] = [];
    const ran = runPool(deps, {
      slots: 3,
      mode: "loop",
      stopped: () => false,
      stop: stop.signal,
      say: (l) => lines.push(l),
      idleMs: 60_000,
      graceMs: 300,
    });
    await later(20);
    expect(n).toBe(3); // full: the loop waits for a slot
    const at = performance.now();
    stop.abort();
    await ran;
    const took = performance.now() - at;
    expect(n).toBe(3); // t1 ended inside the grace, and no new task was taken for its slot
    expect(took).toBeGreaterThanOrEqual(250);
    expect(took).toBeLessThan(2_000);
    expect(seen.every((s) => s.aborted)).toBe(true);
    expect(
      lines.some((l) => l.includes("2 task(s) still running after 0.3 s are given back")),
    ).toBe(true);
    expect(lines.filter((l) => l.endsWith("given back")).length).toBe(2);
  });

  it("fires nothing when the runs end inside the grace", async () => {
    let signal: AbortSignal | undefined;
    let taken = false;
    ticks.next = async (d, background) => {
      if (taken) return { kind: "idle" };
      taken = true;
      signal = d.stopping;
      background(
        later(50).then(() => end("t1")),
        "t1",
      );
      return { kind: "started", task: "t1" };
    };
    const stop = new AbortController();
    const ran = runPool(deps, {
      slots: 2,
      mode: "loop",
      stopped: () => false,
      stop: stop.signal,
      say: () => {},
      idleMs: 60_000,
      graceMs: 5_000,
    });
    await later(10);
    stop.abort();
    await ran;
    expect(signal?.aborted).toBe(false);
  });
});

describe("the idle wait (review L1, finding 6)", () => {
  it("hangs nothing on a running task for each idle wait", async () => {
    // A promise that counts the reactions hung on it, and on what the pool makes from it (its kind passes on).
    let hung = 0;
    class Counted<T> extends Promise<T> {
      // biome-ignore lint/suspicious/noThenProperty: a Promise subclass that counts the reactions hung on it
      override then<A = T, B = never>(
        ok?: ((v: T) => A | PromiseLike<A>) | null,
        no?: ((e: unknown) => B | PromiseLike<B>) | null,
      ): Promise<A | B> {
        hung += 1;
        return super.then(ok, no);
      }
    }
    let release!: () => void;
    const long = new Counted<RunEnd>((r) => {
      release = () => r(end("t1"));
    });
    let taken = false;
    let idle = 0;
    ticks.next = async (_d, background) => {
      if (!taken) {
        taken = true;
        background(long, "t1");
        return { kind: "started", task: "t1" };
      }
      idle += 1;
      return { kind: "idle" };
    };
    let stop = false;
    const ran = runPool(deps, {
      slots: 3,
      mode: "loop",
      stopped: () => stop,
      say: () => {},
      idleMs: 1,
    });
    await later(30);
    const before = hung;
    const idleBefore = idle;
    await later(200);
    const added = hung - before;
    const waits = idle - idleBefore;
    stop = true;
    release();
    await ran;
    expect(waits).toBeGreaterThan(20);
    // The old wait hung a reaction on the running task (Promise.race) for each idle wait.
    expect(added).toBe(0);
  });
});

describe("the tasks running, told (task G7C)", () => {
  it("tells busy each change in the count, up and down to 0", async () => {
    let n = 0;
    ticks.next = async (_d, background) => {
      n += 1;
      if (n > 2) return { kind: "idle" };
      const id = `t${n}`;
      background(
        later(30 * n).then(() => end(id)),
        id,
      );
      return { kind: "started", task: id };
    };
    const counts: number[] = [];
    await runPool(deps, {
      slots: 3,
      mode: "until-idle",
      stopped: () => false,
      say: () => {},
      idleMs: 5,
      busy: (c) => counts.push(c),
    });
    expect(counts).toEqual([1, 2, 1, 0]);
  });
});
