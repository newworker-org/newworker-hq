// Task A3A: with no model key the loop still runs the workers that call no model, and work that waits says why.
// Its own Brains and workers, made-up Örnek data. The open run and the month's room are not changed (other
// tests share this database): a wrapper of the data answers "the run is full" or "the month has no room".

import { liveReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { workRun } from "../../src/cli/work-run.js";
import { removeFile } from "../../src/data/changes.js";
import { createData, type Data } from "../../src/data/index.js";
import { work } from "../../src/data/tx.js";
import { offProvider } from "../../src/model/off.js";
import { nodePool } from "../../src/platform/node.js";
import { changeApplyHandler } from "../../src/work/change-apply.js";
import { WAIT_NOTE_MS } from "../../src/work/loop.js";
import { type Handler, type LoopDeps, tick } from "../../src/work/run.js";
import { devSettings, TestClock } from "../support/platform.js";
import { ACCESS_URL, addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;
let me = "";
const pool = nodePool(ACCESS_URL, () => {});
const data: Data = createData(pool);

beforeAll(async () => {
  h = harness(devSettings(email));
  me = (await addPerson(h.data, { email, name: "Örnek Kurucu" })).id;
  const have = await asOwner(
    "select 1 from worker_card where worker = 'change-apply' and status = 'current'",
  );
  if (have.length === 0) {
    try {
      await asOwner(
        "insert into worker_card (worker, n, card, status) values ('change-apply', 1, $1::jsonb, 'current')",
        [
          JSON.stringify({
            worker: "change-apply",
            budget: { usd: 0, tool_calls: 0, seconds: 600 },
            writes: [],
            starts_on: ["hand"],
            keep_messages: false,
          }),
        ],
      );
    } catch {
      // another test file wrote it at the same moment
    }
  }
});
afterAll(async () => {
  await h.end();
  await pool.end();
});

async function brain() {
  const slug = unique("ornek-wait");
  const r = await asOwner<{ id: string }>(
    "insert into brain (kind, slug, name, state) values ('company', $1, 'Örnek Şirket', 'target') returning id::text",
    [slug],
  );
  return { id: r[0]?.id as string, slug };
}

async function record(b: string) {
  const r = await asOwner<{ id: string }>(
    `insert into record (brain_id, kind, origin, title, sensitivity) values ($1, 'note', 'typed', 'Örnek belge', 2) returning id::text`,
    [b],
    true,
  );
  return r[0]?.id as string;
}

/** A worker whose card names a job: it calls a model. */
async function modelWorker() {
  const worker = unique("ornek-model");
  await asOwner(
    "insert into worker_card (worker, n, card, status) values ($1, 1, $2::jsonb, 'current')",
    [
      worker,
      JSON.stringify({
        worker,
        job: "score",
        budget: { usd: "0.5", seconds: 10 },
        writes: [],
        starts_on: ["hand"],
        keep_messages: false,
      }),
    ],
  );
  return worker;
}

async function queued(b: string, worker: string) {
  const r = await asOwner<{ id: string }>(
    `insert into task (brain_id, worker, kind, trigger, budget_usd, state)
     values ($1, $2, 'research', 'hand', 1, 'queued') returning id::text`,
    [b, worker],
  );
  return r[0]?.id as string;
}

const never: Handler = async () => {
  throw new Error("this worker must not run");
};

type Step = {
  n: number;
  worker: string;
  worker_version: number | null;
  kind: string;
  verb: string;
  state: string;
  reason: string | null;
  target: string | null;
  error: string | null;
  cost_usd: string;
  tokens_in: number | null;
  message: unknown;
  call_id: string | null;
  at: Date;
};
const stepsOf = (task: string) =>
  asOwner<Step>(
    `select n, worker, worker_version, kind, verb, state, reason, target, error, cost_usd::text, tokens_in, message,
            call_id::text, at from run_step where task_id = $1 order by n`,
    [task],
  );

const taskRow = async (id: string) =>
  (
    await asOwner<{ state: string; attempts: number; lease_until: Date | null }>(
      "select state, attempts, lease_until from task where id = $1",
      [id],
    )
  )[0];

async function noDrift(b: string) {
  const r = await asOwner<{ n: number }>(
    `select count(*)::int as n from (
       (select brain_id, batch_id, key, n from tally_sum where brain_id = $1
          except select brain_id, batch_id, key, n from tally_counts($1))
       union all
       (select brain_id, batch_id, key, n from tally_counts($1)
          except select brain_id, batch_id, key, n from tally_sum where brain_id = $1)) z`,
    [b],
    true,
  );
  expect(r[0]?.n, "tally_counts equals tally_sum").toBe(0);
}

function deps(worker: string, clock: TestClock, over: Partial<LoopDeps> = {}): LoopDeps {
  return {
    // A copy of its own: the loop keeps its throttle of notes on the data object.
    data: { ...data } as Data,
    provider: offProvider("model_down"),
    clock,
    log: () => {},
    handlers: { [worker]: never },
    ...over,
  };
}

const NOTE = {
  kind: "note",
  verb: "skipped",
  state: "skipped",
  worker_version: null,
  target: null,
  cost_usd: "0",
  tokens_in: null,
  message: null,
  call_id: null,
};

describe("the loop with no model key (A3A)", () => {
  it("no key: the loop starts, applies a change set, and a model task waits untouched", async () => {
    const b = await brain();
    const rec = await record(b.id);
    const worker = await modelWorker();
    const reader = await queued(b.id, worker);
    const set = await work(h.pool, (tx) => removeFile(tx, b.slug, rec, me));
    const lines: string[] = [];
    // The loop of the command starts with no key and only for the handler of its own model worker, so it takes
    // no other test's change-apply task (this database is shared).
    const code = await workRun(
      { ACCESS_DATABASE_URL: ACCESS_URL },
      ["--until-idle"],
      (l) => lines.push(l),
      { handlers: { [worker]: never } },
    );
    expect(code).toBe(0);
    expect(
      lines.some(
        (l) => l.startsWith("No model key (") && l.includes("only workers that call no model run"),
      ),
    ).toBe(true);
    // The change set is applied by the loop's own tick on this Brain's task alone, with no key.
    const mine = await asOwner<{ id: string }>(
      "select id::text from task where brain_id = $1 and worker = 'change-apply' and state = 'queued'",
      [b.id],
    );
    expect(mine).toHaveLength(1);
    const done = await tick(
      deps(worker, new TestClock(), {
        modelOff: "model_down",
        handlers: { "change-apply": changeApplyHandler(data), [worker]: never },
      }),
      mine[0]?.id,
    );
    expect(done.kind).toBe("ran");
    const state = await asOwner<{ state: string }>(
      "select state from change_set where id = $1",
      [set.change_set_id],
      true,
    );
    expect(state[0]?.state).toBe("applied");
    const removed = await asOwner<{ removed: boolean }>(
      "select removed_at is not null as removed from record where id = $1",
      [rec],
      true,
    );
    expect(removed[0]?.removed).toBe(true);
    expect(await taskRow(reader)).toMatchObject({
      state: "queued",
      attempts: 0,
      lease_until: null,
    });
    // The idle tick said why, once.
    const notes = await stepsOf(reader);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ ...NOTE, reason: "model_down" });
    await noDrift(b.id);
  }, 60_000);

  it("one note on the oldest due model task, not again within 5 minutes, again after", async () => {
    const b = await brain();
    const worker = await modelWorker();
    const first = await queued(b.id, worker);
    const second = await queued(b.id, worker);
    const clock = new TestClock();
    const d = deps(worker, clock, { modelOff: "model_down" });
    expect(await tick(d)).toEqual({ kind: "idle" });
    const written = await stepsOf(first);
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({
      ...NOTE,
      worker,
      reason: "model_down",
      error: "waiting: no model key",
    });
    expect(written[0]?.at).toEqual(clock.now());
    expect(await stepsOf(second)).toHaveLength(0);
    await tick(d);
    clock.move(WAIT_NOTE_MS - 1000);
    await tick(d);
    expect(await stepsOf(first)).toHaveLength(1);
    clock.move(2000);
    await tick(d);
    expect(await stepsOf(first)).toHaveLength(2);
    expect(await taskRow(first)).toMatchObject({ state: "queued", attempts: 0, lease_until: null });
    await noDrift(b.id);
  }, 60_000);

  it("a worker with no task gets no note", async () => {
    const worker = await modelWorker();
    const before = await asOwner<{ n: number }>(
      "select count(*)::int as n from run_step where worker = $1",
      [worker],
    );
    await tick(deps(worker, new TestClock(), { modelOff: "model_down" }));
    const after = await asOwner<{ n: number }>(
      "select count(*)::int as n from run_step where worker = $1",
      [worker],
    );
    expect(after[0]?.n).toBe(before[0]?.n);
  });

  it("with a key (no modelOff) and no cap, no note is written", async () => {
    const b = await brain();
    const worker = unique("ornek-free");
    await asOwner(
      "insert into worker_card (worker, n, card, status) values ($1, 1, $2::jsonb, 'current')",
      [
        worker,
        JSON.stringify({
          worker,
          job: "score",
          budget: { usd: "0.5", seconds: 10 },
          writes: [],
          starts_on: ["hand"],
          keep_messages: false,
        }),
      ],
    );
    const t = await queued(b.id, worker);
    const done = await tick(
      deps(worker, new TestClock(), {
        handlers: { [worker]: async () => ({ handover: "Örnek" }) },
      }),
    );
    expect(done.kind).toBe("ran");
    const notes = (await stepsOf(t)).filter((s) => s.kind === "note" && s.verb === "skipped");
    expect(notes).toHaveLength(0);
  }, 30_000);

  it("cap: a full open run writes one note with reason cap", async () => {
    const b = await brain();
    const worker = await modelWorker();
    const t = await queued(b.id, worker);
    const full = {
      ...data,
      openRun: async () => ({
        name: "ornek-run",
        openId: "ornek-open",
        capUsd: "1",
        spentUsd: "1",
        heldUsd: "0",
        warned: true,
        full: true,
      }),
    } as Data;
    const clock = new TestClock();
    const done = await tick({ ...deps(worker, clock), data: full });
    expect(done.kind).toBe("idle");
    const notes = await stepsOf(t);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({
      ...NOTE,
      reason: "cap",
      error: "waiting: the run's cap is reached",
    });
  }, 30_000);

  it("no_room: a follow-up the month has no room for gets one note with reason no_room", async () => {
    const b = await brain();
    const worker = await modelWorker();
    const t = await queued(b.id, worker);
    await asOwner("update task set state = 'waiting' where id = $1", [t]);
    const none = {
      ...data,
      fundFollowUps: async () => ({
        kind: "done" as const,
        funded: [],
        waiting: [{ task: t, why: "month" as const }],
      }),
    } as Data;
    await tick({ ...deps(worker, new TestClock()), data: none });
    const notes = await stepsOf(t);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({
      ...NOTE,
      reason: "no_room",
      error: "waiting: the month has no room",
    });
  }, 30_000);

  it("two Brains with waiting model work each get their own note, and neither sees the other's", async () => {
    const one = await brain();
    const two = await brain();
    const worker = await modelWorker();
    const t1 = await queued(one.id, worker);
    const t1b = await queued(one.id, worker);
    const t2 = await queued(two.id, worker);
    const clock = new TestClock();
    const d = deps(worker, clock, { modelOff: "model_down" });
    await tick(d);
    const n1 = (await stepsOf(t1)).filter((s) => s.kind === "note");
    const n2 = (await stepsOf(t2)).filter((s) => s.kind === "note");
    expect(n1).toHaveLength(1);
    expect(n2).toHaveLength(1);
    expect(n1[0]).toMatchObject({ ...NOTE, reason: "model_down" });
    expect(n2[0]).toMatchObject({ ...NOTE, reason: "model_down" });
    expect(await stepsOf(t1b)).toHaveLength(0);
    // Each note stands in its own Brain only.
    const brains = await asOwner<{ task_id: string; brain_id: string }>(
      "select task_id::text, brain_id::text from run_step where task_id = any($1::uuid[]) and kind = 'note'",
      [[t1, t1b, t2]],
    );
    expect(brains.find((r) => r.task_id === t1)?.brain_id).toBe(one.id);
    expect(brains.find((r) => r.task_id === t2)?.brain_id).toBe(two.id);
    // A second tick within 5 minutes writes none in either; after them, one more in each.
    await tick(d);
    expect(await stepsOf(t1)).toHaveLength(1);
    expect(await stepsOf(t2)).toHaveLength(1);
    clock.move(WAIT_NOTE_MS + 1000);
    await tick(d);
    expect(await stepsOf(t1)).toHaveLength(2);
    expect(await stepsOf(t2)).toHaveLength(2);
  }, 60_000);

  it("with the model off a no_room follow-up gets no note: the true reason is model_down", async () => {
    const b = await brain();
    const worker = await modelWorker();
    const t = await queued(b.id, worker);
    const none = {
      ...data,
      fundFollowUps: async () => ({
        kind: "done" as const,
        funded: [],
        waiting: [{ task: t, why: "month" as const }],
      }),
    } as Data;
    await tick({ ...deps(worker, new TestClock(), { modelOff: "model_down" }), data: none });
    const notes = await stepsOf(t);
    expect(notes.map((n) => n.reason)).toEqual(["model_down"]);
  }, 30_000);

  it("a note that could not be written is tried again on the next tick", async () => {
    const b = await brain();
    const worker = await modelWorker();
    const t = await queued(b.id, worker);
    let fail = true;
    const flaky = {
      ...data,
      writeStep: async (...a: Parameters<Data["writeStep"]>) => {
        if (fail) throw new Error("lock timeout");
        return data.writeStep(...a);
      },
    } as Data;
    const d = { ...deps(worker, new TestClock(), { modelOff: "model_down" }), data: flaky };
    await tick(d);
    expect(await stepsOf(t)).toHaveLength(0);
    fail = false;
    await tick(d);
    expect(await stepsOf(t)).toHaveLength(1);
  }, 30_000);

  it("GET /api/live sends the reason of a note, null on older steps", async () => {
    const b = await brain();
    const worker = await modelWorker();
    const t = await queued(b.id, worker);
    await asOwner(
      `insert into run_step (task_id, n, brain_id, worker, kind, verb, state) values ($1, 1, $2, $3, 'tool', 'fetched', 'ok')`,
      [t, b.id, worker],
    );
    await tick(deps(worker, new TestClock(), { modelOff: "model_down" }));
    const seqs = await asOwner<{ seq: string }>(
      "select min(seq)::text as seq from run_step where task_id = $1",
      [t],
    );
    const reply = await h.call(`/api/live?after=${Number(seqs[0]?.seq) - 1}`);
    expect(reply.status).toBe(200);
    const got = liveReply.parse(reply.json);
    const mine = got.steps.filter((s) => s.task_id === t);
    expect(mine.find((s) => s.kind === "note")).toMatchObject({
      reason: "model_down",
      state: "skipped",
      verb: "skipped",
    });
    expect(mine.find((s) => s.kind === "tool")?.reason ?? null).toBeNull();
  }, 30_000);
});
