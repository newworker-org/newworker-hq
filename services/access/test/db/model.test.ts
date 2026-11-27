// The money wrapper (src/model/), signed in to the database as hq_access, with a fake model.
// Nothing here reaches the network. The models are made-up names, routed and priced in this
// test's own database. events.md's three money tests are marked "events.md:".
//
// The month's cap counts every step of the month, and this is the only test file that writes
// steps with a cost, so its tests run one after the other and own the "month" budget row.

import { liveReply } from "@hq/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { modelTry } from "../../src/cli/model-try.js";
import { type Ask, createModel, monthOf } from "../../src/model/index.js";
import { TRY_WORKER, tryModel } from "../../src/model/try.js";
import type { Cards } from "../../src/platform/types.js";
import { EXAMPLE_ANTHROPIC_KEY } from "../../src/settings.js";
import { startBeat } from "../../src/work/beat.js";
import { FakeModel, fakeCards, providerError } from "../support/model.js";
import { devSettings } from "../support/platform.js";
import { ACCESS_URL, addPerson, asOwner, harness, unique } from "./support.js";

const BASE = "ornek-model-a"; // routed for "read": every price, a long tier above 1,000 tokens
const DATED = "ornek-model-dated"; // routed for "check": three prices with three dates
const NO_PRICE = "ornek-model-noprice"; // routed for "plan": no price at all
const NO_CACHE = "ornek-model-nocache"; // routed for "guess": no cache prices

let h: ReturnType<typeof harness>;
let fake: FakeModel;
let logs: string[];
let brainA: string;
let brainB: string;

async function route(job: string, model: string) {
  await asOwner(
    "insert into model_route (job, model) values ($1, $2) on conflict (job) do update set model = excluded.model",
    [job, model],
  );
}

async function price(model: string, validFrom: string, prices: Record<string, string | number>) {
  const columns = Object.keys(prices);
  await asOwner(
    `insert into model_price (model, valid_from, source, ${columns.join(", ")})
     values ($1, $2, 'https://ornek.example.com/prices', ${columns.map((_, i) => `$${i + 3}`).join(", ")})`,
    [model, validFrom, ...Object.values(prices)],
  );
}

async function monthCap(usd: string | null) {
  if (usd === null) await asOwner("delete from budget where scope = 'month'");
  else {
    await asOwner(
      "insert into budget (scope, usd) values ('month', $1) on conflict (scope) do update set usd = excluded.usd",
      [usd],
    );
  }
}

async function newBrain() {
  const slug = unique("ornek-money");
  const rows = await asOwner<{ id: string }>(
    "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id",
    [slug],
  );
  return rows[0]?.id ?? "";
}

async function newTask(options: { budget?: string; brainId?: string; worker?: string } = {}) {
  return h.data.startTask({
    brainId: options.brainId ?? brainA,
    worker: options.worker ?? "ornek-reader",
    kind: "research",
    trigger: "hand",
    askedBy: null,
    budgetUsd: options.budget ?? "1",
    dryRun: false,
  });
}

function model(cards: Cards = fakeCards({})) {
  return createModel({
    data: h.data,
    provider: fake,
    cards,
    clock: h.clock,
    log: (l) => logs.push(l),
  });
}

function ask(taskId: string, more: Partial<Ask> = {}): Ask {
  return {
    job: "read",
    task: { id: taskId, brainId: brainA, worker: "ornek-reader" },
    target: "https://ornek.example.com/haber",
    messages: [{ role: "user", content: "Örnek sayfa." }],
    maxTokens: 10,
    ...more,
  };
}

type StepRow = {
  n: number;
  brain_id: string | null;
  worker: string;
  worker_version: number | null;
  kind: string;
  verb: string;
  state: string;
  model: string | null;
  tokens_in: number | null;
  tokens_out: number | null;
  tokens_cache_read: number | null;
  tokens_cache_write: number | null;
  cost_usd: string;
  ms: number | null;
  error: string | null;
  message: unknown;
  target: string | null;
  at: Date;
};

const stepsOf = (taskId: string) =>
  asOwner<StepRow>(
    `select n, brain_id, worker, worker_version, kind, verb, state, model, tokens_in, tokens_out,
            tokens_cache_read, tokens_cache_write, cost_usd::text, ms, error, message, target, at
       from run_step where task_id = $1 order by n`,
    [taskId],
  );

const taskRow = async (taskId: string) =>
  (
    await asOwner<{ state: string; spent_usd: string; handover: string | null }>(
      "select state, spent_usd::text, handover from task where id = $1",
      [taskId],
    )
  )[0];

const queueOf = (taskId: string) =>
  asOwner<{
    kind: string;
    brain_id: string | null;
    title: string;
    payload: Record<string, unknown>;
    worker: string;
    state: string;
  }>("select kind, brain_id, title, payload, worker, state from queue_item where task_id = $1", [
    taskId,
  ]);

beforeAll(async () => {
  const email = `${unique()}@example.com`;
  h = harness(devSettings(email));
  await addPerson(h.data, { email });
  brainA = await newBrain();
  brainB = await newBrain();
  await route("read", BASE);
  await route("check", DATED);
  await route("plan", NO_PRICE);
  await route("guess", NO_CACHE);
  await price(BASE, "2026-11-01", {
    usd_in: 2,
    usd_out: 10,
    usd_cache_read: 0.2,
    usd_cache_write: 2.5,
    usd_cache_write_1h: 4,
    long_from_tokens: 1000,
    usd_in_long: 4,
    usd_out_long: 20,
    usd_cache_read_long: 0.4,
    usd_cache_write_long: 5,
    usd_cache_write_1h_long: 8,
  });
  await price(DATED, "2026-11-01", { usd_in: 1, usd_out: 1 });
  await price(DATED, "2026-11-20", { usd_in: 3, usd_out: 3 });
  await price(DATED, "2026-12-01", { usd_in: 100, usd_out: 100 });
  await price(NO_CACHE, "2026-11-01", { usd_in: 1, usd_out: 1 });
  await monthCap("1000");
});
afterAll(() => h.end());

beforeEach(() => {
  fake = new FakeModel(h.clock);
  logs = [];
  h.clock.move(0);
});

describe("a call that is made", () => {
  it("writes exactly one step, with the tokens as given and the cost worked out by hand", async () => {
    const taskId = await newTask();
    fake.usage = { input_tokens: 100, output_tokens: 50 };
    fake.takesMs = 1234;
    const before = h.clock.now();
    const answer = await model().ask(ask(taskId));
    expect(answer.ok).toBe(true);
    expect(fake.sent).toHaveLength(1);
    expect(fake.sent[0]?.model).toBe(BASE);
    expect(fake.sent[0]?.max_tokens).toBe(10);
    const steps = await stepsOf(taskId);
    expect(steps).toHaveLength(1);
    // 100 x 2 + 50 x 10 = 700 dollars per million tokens.
    expect(steps[0]).toMatchObject({
      n: 1,
      brain_id: brainA,
      worker: "ornek-reader",
      worker_version: null,
      kind: "model",
      verb: "asked",
      state: "ok",
      model: BASE,
      tokens_in: 100,
      tokens_out: 50,
      tokens_cache_read: null,
      tokens_cache_write: null,
      cost_usd: "0.0007",
      ms: 1234,
      error: null,
      message: null,
      target: "https://ornek.example.com/haber",
    });
    expect(steps[0]?.at.getTime()).toBe(before.getTime() + 1234);
    expect(answer.ok && answer.costUsd).toBe("0.0007");
    expect((await taskRow(taskId))?.spent_usd).toBe("0.0007");
  });

  it("cache reads and both cache writes, each at its own price; one more token is the long tier", async () => {
    const taskId = await newTask();
    fake.usage = {
      input_tokens: 100,
      output_tokens: 50,
      cache_read_input_tokens: 200,
      cache_creation_input_tokens: 700,
      cache_creation: { ephemeral_5m_input_tokens: 300, ephemeral_1h_input_tokens: 400 },
    };
    await model().ask(ask(taskId));
    // 100 x 2 + 50 x 10 + 200 x 0.2 + 300 x 2.5 + 400 x 4 = 3,090 per million. 1,000 tokens.
    fake.usage = { ...fake.usage, input_tokens: 101 };
    await model().ask(ask(taskId));
    // 101 x 4 + 50 x 20 + 200 x 0.4 + 300 x 5 + 400 x 8 = 6,184 per million. 1,001 tokens.
    const steps = await stepsOf(taskId);
    expect(steps.map((s) => [s.cost_usd, s.tokens_cache_read, s.tokens_cache_write])).toEqual([
      ["0.00309", 200, 700],
      ["0.006184", 200, 700],
    ]);
  });

  it("the price is the row valid on the day of the call", async () => {
    fake.usage = { input_tokens: 1000, output_tokens: 1000 };
    const at = async (iso: string) => {
      const clock = h.clock as unknown as { at: number };
      clock.at = new Date(iso).getTime();
      const taskId = await newTask();
      const answer = await model().ask(ask(taskId, { job: "check" }));
      return answer.ok ? answer.costUsd : answer.why;
    };
    try {
      expect(await at("2026-11-10T12:00:00Z")).toBe("0.002"); // 1,000 x 1 + 1,000 x 1
      expect(await at("2026-11-20T00:00:00Z")).toBe("0.006"); // valid from that day on
      expect(await at("2026-11-27T09:00:00Z")).toBe("0.006"); // the row of 12-01 is not yet
      expect(await at("2026-12-01T00:00:00Z")).toBe("0.2");
      expect(await at("2026-10-31T23:59:59Z")).toBe("no_price"); // before any row
    } finally {
      (h.clock as unknown as { at: number }).at = new Date("2026-11-27T09:00:00.000Z").getTime();
    }
  });

  it("events.md: every provider reply has exactly one run_step with a cost above zero", async () => {
    const taskId = await newTask();
    fake.usage = { input_tokens: 1, output_tokens: 1 };
    for (let i = 0; i < 4; i += 1) await model().ask(ask(taskId));
    const steps = await stepsOf(taskId);
    expect(fake.sent).toHaveLength(4);
    expect(steps).toHaveLength(4);
    expect(steps.every((s) => s.state === "ok" && Number(s.cost_usd) > 0)).toBe(true);
    expect(steps.map((s) => s.n)).toEqual([1, 2, 3, 4]);
  });

  it("calls at the same moment in one task get numbers one after the other", async () => {
    const taskId = await newTask();
    await Promise.all([1, 2, 3, 4, 5].map(() => model().ask(ask(taskId))));
    expect((await stepsOf(taskId)).map((s) => s.n)).toEqual([1, 2, 3, 4, 5]);
  });

  it("keeps the request and the reply only when the worker's card says keep_messages", async () => {
    const kept = await newTask();
    await model(fakeCards({ "ornek-reader": { keepMessages: true } })).ask(ask(kept));
    const message = (await stepsOf(kept))[0]?.message as { request: unknown; reply: unknown };
    expect(message.request).toMatchObject({ model: BASE, messages: [{ content: "Örnek sayfa." }] });
    expect(message.reply).toMatchObject({ usage: { input_tokens: 20 } });
    expect((await stepsOf(kept))[0]?.worker_version).toBe(1);
    const plain = await newTask();
    await model(fakeCards({ "ornek-reader": {} })).ask(ask(plain));
    expect((await stepsOf(plain))[0]?.message).toBeNull();
  });

  it("when counting fails, every byte counts as a token, and the call still goes", async () => {
    const taskId = await newTask();
    fake.count = new Error("count down");
    const answer = await model().ask(ask(taskId));
    expect(answer.ok).toBe(true);
    expect(logs.some((l) => /counting tokens failed .*one per byte/.test(l))).toBe(true);
  });

  it("the step shows on Live with its cost and its Brain", async () => {
    const taskId = await newTask();
    fake.usage = { input_tokens: 100, output_tokens: 50 };
    const answer = await model().ask(ask(taskId));
    if (!answer.ok) throw new Error("the call was refused");
    const reply = await h.call(`/api/live?after=${answer.step.seq - 1}`);
    const step = liveReply.parse(reply.json).steps.find((s) => s.seq === answer.step.seq);
    expect(step).toMatchObject({ cost_usd: 0.0007, model: BASE, verb: "asked", brain_id: brainA });
  });
});

describe("a call that fails", () => {
  it("writes a failed step with a cost of 0 and the error, and does not stop the task", async () => {
    const taskId = await newTask();
    fake.fail = providerError(529);
    fake.takesMs = 50;
    const answer = await model().ask(ask(taskId));
    expect(answer).toMatchObject({ ok: false, why: "failed" });
    expect(fake.sent).toHaveLength(1);
    const steps = await stepsOf(taskId);
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({
      kind: "model",
      verb: "asked",
      state: "failed",
      cost_usd: "0",
      ms: 50,
      model: BASE,
      tokens_in: null,
    });
    expect(steps[0]?.error).toMatch(/^529 OverloadedError/);
    expect((await taskRow(taskId))?.state).toBe("running");
    expect(await queueOf(taskId)).toEqual([]);
  });
});

/** The rules for a refused call, the same for every reason. */
async function expectRefused(taskId: string, why: string, reason: RegExp) {
  expect(fake.sent).toEqual([]); // events.md: a call over a cap writes no provider request
  const steps = await stepsOf(taskId);
  expect(steps).toHaveLength(1);
  expect(steps[0]).toMatchObject({
    kind: "note",
    verb: "skipped",
    state: "skipped",
    cost_usd: "0",
  });
  expect(steps[0]?.error).toMatch(reason);
  expect(steps[0]?.message).toBeNull();
  const task = await taskRow(taskId);
  expect(task?.state).toBe("stopped");
  const items = await queueOf(taskId);
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({
    kind: "spend",
    brain_id: brainA,
    worker: "ornek-reader",
    state: "open",
  });
  expect(items[0]?.payload).toMatchObject({ why });
  return { step: steps[0], item: items[0] };
}

describe("a call that is refused before it is made", () => {
  it("the run's cap: spent plus the worst case may reach it, not pass it", async () => {
    // Counted 100, plus 10 percent: 110 x 2 + 10 x 10 = 320 per million, so $0.00032.
    fake.count = 100;
    const fits = await newTask({ budget: "0.00032" });
    expect((await model().ask(ask(fits))).ok).toBe(true);
    fake = new FakeModel(h.clock);
    fake.count = 100;
    const over = await newTask({ budget: "0.000319" });
    const answer = await model().ask(ask(over));
    expect(answer).toMatchObject({ ok: false, why: "cap" });
    const { item } = await expectRefused(
      over,
      "cap",
      /the run's cap of \$0\.000319 would be passed/,
    );
    expect(item?.payload).toMatchObject({ cap: "run", cap_usd: "0.000319", worst_usd: "0.00032" });
  });

  it("the run's cap counts what the run spent already", async () => {
    const taskId = await newTask({ budget: "0.001" });
    fake.count = 10; // worst case 11 x 2 + 10 x 10 = 122 per million
    fake.usage = { input_tokens: 400, output_tokens: 0 }; // costs 800 per million
    expect((await model().ask(ask(taskId))).ok).toBe(true);
    // 0.0008 spent + 0.000122 = 0.000922: fits. Then 0.0016 + 0.000122 does not.
    expect((await model().ask(ask(taskId))).ok).toBe(true);
    expect(await model().ask(ask(taskId))).toMatchObject({ ok: false, why: "cap" });
    expect(fake.sent).toHaveLength(2);
    expect((await stepsOf(taskId)).map((s) => s.state)).toEqual(["ok", "ok", "skipped"]);
  });

  it("a task with no budget makes no call at all", async () => {
    const taskId = await newTask({ budget: "0" });
    expect(await model().ask(ask(taskId))).toMatchObject({ ok: false, why: "cap" });
    await expectRefused(taskId, "cap", /the run's cap of \$0 would be passed/);
  });

  it("the worker's own cap, from its card, counts only that worker's steps in the run", async () => {
    const cards = fakeCards({ "ornek-reader": { budgetUsd: "0.0005" } });
    const taskId = await newTask({ budget: "1" });
    fake.count = 10; // worst 122 per million
    fake.usage = { input_tokens: 150, output_tokens: 0 }; // 300 per million
    expect((await model(cards).ask(ask(taskId))).ok).toBe(true);
    // 0.0003 spent + 0.000122 = 0.000422 fits under 0.0005; then 0.0006 does not.
    expect((await model(cards).ask(ask(taskId))).ok).toBe(true);
    expect(await model(cards).ask(ask(taskId))).toMatchObject({ ok: false, why: "cap" });
    const items = await queueOf(taskId);
    expect(items[0]?.payload).toMatchObject({ cap: "worker", cap_usd: "0.0005" });
    expect(fake.sent).toHaveLength(2);
  });

  it("the month's cap, against every step of this calendar month", async () => {
    const [from, to] = monthOf(h.clock.now());
    const spent = await h.data.spentBetween(from, to);
    // events.md: the sum on the top bar equals the sum of run_step.cost_usd for the month. There
    // is no top bar yet; the month's cap is that sum, and here it is checked against SQL.
    const sql = await asOwner<{ usd: string }>(
      "select coalesce(sum(cost_usd), 0)::text as usd from run_step where at >= $1 and at < $2",
      [from, to],
    );
    expect(spent).toBe(sql[0]?.usd);
    expect(Number(spent)).toBeGreaterThan(0);
    // A step from last month counts for last month only.
    const old = await newTask();
    await asOwner(
      `insert into run_step (task_id, n, brain_id, worker, kind, verb, cost_usd, at)
       values ($1, 1, $2, 'ornek-reader', 'model', 'asked', 500, '2026-10-15T12:00:00Z')`,
      [old, brainA],
    );
    expect(await h.data.spentBetween(from, to)).toBe(spent);

    fake.count = 10; // worst 122 per million: $0.000122
    try {
      await monthCap(spent); // nothing more fits
      const over = await newTask();
      expect(await model().ask(ask(over))).toMatchObject({ ok: false, why: "cap" });
      const { item } = await expectRefused(over, "cap", /the month's cap of .* would be passed/);
      expect(item?.payload).toMatchObject({ cap: "month", spent_usd: spent });

      fake = new FakeModel(h.clock);
      fake.count = 10;
      // Exactly the worst case more: it fits.
      await monthCap(String(Number(spent) + 0.000122));
      expect(await h.data.spentBetween(from, to)).toBe(spent);
      expect((await model().ask(ask(await newTask()))).ok).toBe(true);
    } finally {
      await monthCap("1000");
    }
  });

  it("no cap for the month in the budget table: no call", async () => {
    try {
      await monthCap(null);
      const taskId = await newTask();
      expect(await model().ask(ask(taskId))).toMatchObject({ ok: false, why: "cap" });
      await expectRefused(taskId, "cap", /no cap for the month/);
    } finally {
      await monthCap("1000");
    }
  });

  it("a model with no price: refused, never a cost of zero", async () => {
    const taskId = await newTask();
    expect(await model().ask(ask(taskId, { job: "plan" }))).toMatchObject({
      ok: false,
      why: "no_price",
    });
    const { step } = await expectRefused(
      taskId,
      "no_price",
      /no price for ornek-model-noprice on 2026-11-27/,
    );
    expect(step?.model).toBe(NO_PRICE);
  });

  it("a request that marks a cache, for a model with no cache prices: refused before the call", async () => {
    const taskId = await newTask();
    const answer = await model().ask(
      ask(taskId, {
        job: "guess",
        system: [{ type: "text", text: "Örnek.", cache_control: { type: "ephemeral" } }],
      }),
    );
    expect(answer).toMatchObject({ ok: false, why: "no_price" });
    await expectRefused(taskId, "no_price", /usd_cache_write for ornek-model-nocache/);
  });

  it("a job with no model routed: refused", async () => {
    await asOwner("delete from model_route where job = 'meet'");
    const taskId = await newTask();
    expect(await model().ask(ask(taskId, { job: "meet" }))).toMatchObject({
      ok: false,
      why: "no_route",
    });
    await expectRefused(taskId, "no_route", /no model is routed for the job "meet"/);
  });

  it("a stopped task makes no call and writes no more steps", async () => {
    const taskId = await newTask({ budget: "0" });
    await model().ask(ask(taskId));
    const again = await model().ask(ask(taskId));
    expect(again).toEqual({
      ok: false,
      why: "task_not_running",
      reason: "the task is stopped",
      step: null,
    });
    expect(await stepsOf(taskId)).toHaveLength(1);
    expect(await queueOf(taskId)).toHaveLength(1);
    expect(fake.sent).toEqual([]);
  });
});

describe("the Brain of a step is its task's", () => {
  it("a call that names another Brain than its task's: a fault, nothing written, no call", async () => {
    const taskId = await newTask();
    await expect(
      model().ask(ask(taskId, { task: { id: taskId, brainId: brainB, worker: "ornek-reader" } })),
    ).rejects.toThrow(/not a task of this Brain and worker/);
    await expect(
      model().ask(ask(taskId, { task: { id: taskId, brainId: brainA, worker: "ornek-other" } })),
    ).rejects.toThrow(/not a task of this Brain and worker/);
    await expect(
      model().ask(ask(taskId, { task: { id: taskId, brainId: null, worker: "ornek-reader" } })),
    ).rejects.toThrow(/not a task of this Brain and worker/);
    expect(await stepsOf(taskId)).toEqual([]);
    expect(fake.sent).toEqual([]);
    expect(fake.counted).toEqual([]);
  });

  it("a step and a Queue item of Brain A's task are never Brain B's", async () => {
    const taskA = await newTask();
    const taskB = await newTask({ brainId: brainB, budget: "0" });
    await model().ask(ask(taskA));
    await model().ask(ask(taskB, { task: { id: taskB, brainId: brainB, worker: "ornek-reader" } }));
    expect((await stepsOf(taskA))[0]?.brain_id).toBe(brainA);
    expect((await stepsOf(taskB))[0]?.brain_id).toBe(brainB);
    expect((await queueOf(taskB))[0]?.brain_id).toBe(brainB);
  });

  it("a job that is not a job, and max_tokens out of range, are faults before anything", async () => {
    const taskId = await newTask();
    await expect(model().ask(ask(taskId, { job: "ornek" as never }))).rejects.toThrow(/not a job/);
    await expect(model().ask(ask(taskId, { maxTokens: 0 }))).rejects.toThrow(/max_tokens/);
    await expect(model().ask(ask(taskId, { maxTokens: 16_001 }))).rejects.toThrow(/streaming/);
    expect(await stepsOf(taskId)).toEqual([]);
    expect(fake.sent).toEqual([]);
  });
});

describe("the beat", () => {
  const beatOf = async (taskId: string) =>
    (
      await asOwner<{ state: string; target: string | null; at: Date }>(
        "select state, target, at from worker_beat where worker = 'ornek-reader' and task_id = $1",
        [taskId],
      )
    )[0];

  it("is written at once, again on every tick, follows the target, and goes when work stops", async () => {
    const taskId = await newTask();
    const beat = await startBeat({
      data: h.data,
      worker: "ornek-reader",
      taskId,
      target: "https://ornek.example.com/a",
      log: (l) => logs.push(l),
      everyMs: 40,
    });
    const first = await beatOf(taskId);
    expect(first).toMatchObject({ state: "working", target: "https://ornek.example.com/a" });
    await new Promise((resolve) => setTimeout(resolve, 150));
    const later = await beatOf(taskId);
    expect(later?.at.getTime()).toBeGreaterThan(first?.at.getTime() ?? 0);
    await beat.set({ state: "waiting", target: "https://ornek.example.com/b" });
    expect(await beatOf(taskId)).toMatchObject({
      state: "waiting",
      target: "https://ornek.example.com/b",
    });
    await beat.stop();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await beatOf(taskId)).toBeUndefined();
    expect(logs).toEqual([]);
  });
});

describe("pnpm model:try", () => {
  it("one call in a task for our own Brain, shown on Live with its cost", async () => {
    const own = await asOwner<{ id: string; slug: string }>(
      "select id, slug from brain where kind = 'own'",
    );
    fake.usage = { input_tokens: 18, output_tokens: 9 };
    const result = await tryModel({
      data: h.data,
      provider: fake,
      cards: fakeCards({}),
      clock: h.clock,
      log: (l) => logs.push(l),
    });
    expect(result.ok).toBe(true);
    expect(fake.sent).toHaveLength(1);
    expect(fake.sent[0]).toMatchObject({
      model: BASE, // the model routed for "read" in this database
      max_tokens: 256,
      messages: [{ role: "user", content: "Say hello in Turkish in three words." }],
      output_config: { effort: "low" },
    });
    const tasks = await asOwner<{ id: string; state: string; brain_id: string; kind: string }>(
      "select id, state, brain_id, kind from task where worker = $1 order by created_at desc limit 1",
      [TRY_WORKER],
    );
    expect(tasks[0]).toMatchObject({ state: "done", brain_id: own[0]?.id, kind: "test" });
    const steps = await stepsOf(tasks[0]?.id ?? "");
    expect(steps).toHaveLength(1);
    // 18 x 2 + 9 x 10 = 126 per million.
    expect(steps[0]).toMatchObject({ state: "ok", cost_usd: "0.000126", brain_id: own[0]?.id });
    const beats = await asOwner("select 1 from worker_beat where task_id = $1", [tasks[0]?.id]);
    expect(beats).toEqual([]);
    const live = liveReply.parse((await h.call("/api/live")).json);
    expect(live.steps.find((s) => s.task_id === tasks[0]?.id)).toMatchObject({
      brain_slug: own[0]?.slug,
      cost_usd: 0.000126,
    });
    expect(result.lines.join("\n")).toMatch(/cost: \$0\.000126/);
  });

  it("without a key, or with the fake one from .env.example: a plain message, no call", async () => {
    const said: string[] = [];
    let made = 0;
    const factory = () => {
      made += 1;
      return fake;
    };
    for (const env of [
      {},
      { ANTHROPIC_API_KEY: "" },
      { ANTHROPIC_API_KEY: EXAMPLE_ANTHROPIC_KEY },
    ]) {
      const status = await modelTry(
        { ...env, ACCESS_DATABASE_URL: ACCESS_URL },
        (l) => said.push(l),
        factory,
      );
      expect(status).toBe(2);
    }
    expect(made).toBe(0);
    expect(fake.sent).toEqual([]);
    expect(said.every((l) => /No call was made/.test(l))).toBe(true);
  });

  it("with a key, through the command itself, with the fake model in place of the real one", async () => {
    const said: string[] = [];
    const keys: string[] = [];
    const status = await modelTry(
      { ANTHROPIC_API_KEY: "ornek-key", ACCESS_DATABASE_URL: ACCESS_URL },
      (l) => said.push(l),
      (key) => {
        keys.push(key);
        return fake;
      },
    );
    expect(status).toBe(0);
    expect(keys).toEqual(["ornek-key"]);
    expect(fake.sent).toHaveLength(1);
    expect(said.join("\n")).toMatch(/answered: Merhaba/);
  });
});
