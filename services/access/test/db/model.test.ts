// The money wrapper (src/model/), signed in to the database as hq_access, with a fake model.
// Nothing here reaches the network. The models are made-up names, routed and priced in this
// test's own database. events.md's three money tests are marked "events.md:".
//
// The month's cap counts every step of the month, and other test files write steps with a cost,
// run calls that sweep holds, and read the routes and prices set here. So this file runs in a
// database of its own (OWN_DATABASE in vitest.config.ts, test/db/own-database.ts): its tests run
// one after the other and own the "month" budget row, the routes and the prices, and no other
// file's steps or sweeps reach it, nor its cap of 0 another file's calls.

import { join } from "node:path";
import { liveReply } from "@hq/contracts";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { modelTry } from "../../src/cli/model-try.js";
import {
  createData,
  type Data,
  type MonthWindow,
  POOL_WAIT_MS,
  type ReleasedHold,
} from "../../src/data/index.js";
import { MONTH_LOCK } from "../../src/data/money.js";
import { anthropicProvider } from "../../src/model/anthropic.js";
import {
  type Answer,
  ASK_WORKER,
  type Ask,
  createModel,
  dayOf,
  MONTH_LOCK_WAIT_MS,
  monthOf,
  monthWindow,
} from "../../src/model/index.js";
import { TRY_WORKER, tryModel } from "../../src/model/try.js";
import { folderCards, nodePool } from "../../src/platform/node.js";
import type { Cards } from "../../src/platform/types.js";
import { EXAMPLE_ANTHROPIC_KEY } from "../../src/settings.js";
import { startBeat } from "../../src/work/beat.js";
import { newMonthRound } from "../../src/work/loop.js";
import { FakeModel, fakeCards, providerError, reply } from "../support/model.js";
import { devSettings } from "../support/platform.js";
import { answerTests } from "./answerer.js";
import { askEngineTests } from "./ask-engine.js";
import { checkerTests } from "./checker.js";
import { examTests } from "./exam.js";
import { sampleTests } from "./exam-samples.js";
import { measureTests } from "./measure.js";
import { maskTests } from "./model-mask.js";
import { namedRunTests } from "./named-run.js";
import { searchTests } from "./search.js";
import { ACCESS_URL, addPerson, asOwner, harness, OWNER_URL, unique } from "./support.js";
import { tapTurnTests } from "./tap-turn.js";

const REPO = join(import.meta.dirname, "..", "..", "..", "..");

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
  tokens_cache_write_1h: number | null;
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
            tokens_cache_read, tokens_cache_write, tokens_cache_write_1h, cost_usd::text, ms,
            error, message, target, at
       from run_step where task_id = $1 order by n`,
    [taskId],
  );

const taskRow = async (taskId: string) =>
  (
    await asOwner<{ state: string; spent_usd: string; held_usd: string; handover: string | null }>(
      "select state, spent_usd::text, held_usd::text, handover from task where id = $1",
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
      tokens_cache_write_1h: null,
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
    // The 5-minute writes in tokens_cache_write, the 1-hour ones in tokens_cache_write_1h.
    expect(
      steps.map((s) => [
        s.cost_usd,
        s.tokens_cache_read,
        s.tokens_cache_write,
        s.tokens_cache_write_1h,
      ]),
    ).toEqual([
      ["0.00309", 200, 300, 400],
      ["0.006184", 200, 300, 400],
    ]);
  });

  it("cache writes the provider did not split by time are stored as 1-hour ones, the dearer kind", async () => {
    const taskId = await newTask();
    const usages = [
      { cache_creation_input_tokens: 700, cache_creation: null }, // not split at all
      {
        cache_creation_input_tokens: 700, // split in part: 300 + 100, and 300 not said
        cache_creation: { ephemeral_5m_input_tokens: 300, ephemeral_1h_input_tokens: 100 },
      },
      { cache_creation_input_tokens: 0 }, // none written
    ];
    for (const usage of usages) {
      fake.usage = { input_tokens: 10, output_tokens: 10, ...usage };
      expect((await model().ask(ask(taskId))).ok).toBe(true);
    }
    const steps = await stepsOf(taskId);
    expect(steps.map((s) => [s.tokens_cache_write, s.tokens_cache_write_1h])).toEqual([
      [0, 700],
      [300, 400],
      [0, 0],
    ]);
    // 10 x 2 + 10 x 10 = 120 per million, plus 700 x 4, then 300 x 2.5 + 400 x 4, then nothing.
    expect(steps.map((s) => s.cost_usd)).toEqual(["0.00292", "0.00247", "0.00012"]);
  });

  it("Live sends both kinds of cache write", async () => {
    const taskId = await newTask();
    fake.usage = {
      input_tokens: 100,
      output_tokens: 50,
      cache_creation_input_tokens: 700,
      cache_creation: { ephemeral_5m_input_tokens: 300, ephemeral_1h_input_tokens: 400 },
    };
    const answer = await model().ask(ask(taskId));
    if (!answer.ok) throw new Error("the call was refused");
    const reply = await h.call(`/api/live?after=${answer.step.seq - 1}`);
    const raw = (reply.json as { steps: { seq: number }[] }).steps.find(
      (s) => s.seq === answer.step.seq,
    );
    expect(raw).toMatchObject({ tokens_cache_write: 300, tokens_cache_write_1h: 400 });
    expect(liveReply.parse(reply.json).steps.length).toBeGreaterThan(0);
    // A step with no cache at all sends both as empty, never leaves one out.
    const plain = await newTask();
    fake.usage = { input_tokens: 1, output_tokens: 1 };
    const second = await model().ask(ask(plain));
    if (!second.ok) throw new Error("the call was refused");
    const again = await h.call(`/api/live?after=${second.step.seq - 1}`);
    const row = (again.json as { steps: Record<string, unknown>[] }).steps.find(
      (s) => s.seq === second.step.seq,
    );
    expect(row).toHaveProperty("tokens_cache_write_1h", null);
    expect(row).toHaveProperty("tokens_cache_write", null);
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

describe("money held apart from money spent", () => {
  it("while a call is on its way its worst case is in held_usd, and spent_usd is spent only", async () => {
    fake.count = 100; // worst 110 x 2 + 10 x 10 = 320 per million
    fake.usage = { input_tokens: 100, output_tokens: 10 }; // 300 per million
    const taskId = await newTask();
    let during: Awaited<ReturnType<typeof taskRow>>;
    fake.during = async () => {
      during = await taskRow(taskId);
    };
    expect((await model().ask(ask(taskId))).ok).toBe(true);
    expect(during).toMatchObject({ spent_usd: "0", held_usd: "0.00032" });
    expect(await taskRow(taskId)).toMatchObject({ spent_usd: "0.0003", held_usd: "0" });
  });

  it("the run's cap counts spent plus held", async () => {
    const taskId = await newTask({ budget: "0.001" });
    await asOwner("update task set held_usd = 0.0009 where id = $1", [taskId]);
    fake.count = 10; // worst 0.000122: 0.0009 held + 0.000122 passes 0.001
    try {
      expect(await model().ask(ask(taskId))).toMatchObject({ ok: false, why: "cap" });
      await expectRefused(
        taskId,
        "cap",
        /the run's cap of \$0\.001 would be passed: \$0\.0009 spent or held/,
      );
    } finally {
      await asOwner("update task set held_usd = 0 where id = $1", [taskId]);
    }
  });

  it("the month counts the hold of every task, also of one made long before this month", async () => {
    const [from, to] = monthOf(h.clock.now());
    const old = await newTask();
    try {
      // A task that waited a long time, made long before this month, with a call on its way.
      await asOwner(
        "update task set created_at = '2025-01-15T00:00:00Z', held_usd = 50 where id = $1",
        [old],
      );
      const spent = await h.data.spentBetween(from, to);
      const held = await asOwner<{ usd: string }>(
        "select coalesce(sum(held_usd), 0)::text as usd from task",
      );
      // Room for 0.0001 more, and the call's worst case is 0.000122: refused, because of the $50.
      const cap = await asOwner<{ usd: string }>(
        "select ($1::numeric + $2::numeric + 0.0001)::text as usd",
        [spent, held[0]?.usd ?? "0"],
      );
      await monthCap(cap[0]?.usd ?? "0");
      fake.count = 10;
      const over = await newTask();
      const answer = await model().ask(ask(over));
      expect(answer).toMatchObject({ ok: false, why: "cap" });
      const { item } = await expectRefused(over, "cap", /the month's cap/);
      expect(Number(item?.payload.spent_usd)).toBeGreaterThanOrEqual(50);
    } finally {
      await asOwner("update task set held_usd = 0 where id = $1", [old]);
      await monthCap("1000");
    }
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
    // The hold is taken back: a call the provider refused with a status is not billed.
    expect(await taskRow(taskId)).toMatchObject({
      state: "running",
      spent_usd: "0",
      held_usd: "0",
    });
    expect(await queueOf(taskId)).toEqual([]);
  });
});

// events.md, "Money", rule 4: only an error status with no reply costs 0. Through the real
// provider, with a fetch that never leaves this process.
describe("a call that may have been billed", () => {
  const JSON_TYPE = { "content-type": "application/json" };

  /**
   * The real provider. Counting answers 100 tokens; "messages" answers the call itself. It gets the signal the
   * fetch was given, not the Request's own: that one goes quiet once the Request is cleaned up from memory.
   */
  function realModel(
    messages: (request: Request, signal: AbortSignal | null | undefined) => Promise<Response>,
    callTimeoutMs?: number,
  ) {
    const provider = anthropicProvider({
      apiKey: "ornek-key-123",
      ...(callTimeoutMs === undefined ? {} : { callTimeoutMs }),
      fetch: async (input, init) => {
        const request = new Request(input, init);
        if (request.url.endsWith("/count_tokens")) {
          return new Response(JSON.stringify({ input_tokens: 100 }), {
            status: 200,
            headers: JSON_TYPE,
          });
        }
        return messages(request, init?.signal);
      },
    });
    return createModel({
      data: h.data,
      provider,
      cards: fakeCards({}),
      clock: h.clock,
      log: (l) => logs.push(l),
    });
  }

  /** One failed step at the whole hold (110 x 2 + 10 x 10 per million), moved into spent_usd. */
  async function expectWholeHold(taskId: string, answer: Answer, error: RegExp) {
    expect(answer).toMatchObject({ ok: false, why: "failed" });
    if (answer.ok) return;
    expect(answer.reason).toMatch(/may have been billed/);
    const steps = await stepsOf(taskId);
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({
      kind: "model",
      verb: "asked",
      state: "failed",
      cost_usd: "0.00032",
      model: BASE,
      tokens_in: null,
    });
    expect(steps[0]?.error).toMatch(error);
    expect(steps[0]?.error).toMatch(/may have been billed/);
    expect(await taskRow(taskId)).toMatchObject({
      state: "running",
      spent_usd: "0.00032",
      held_usd: "0",
    });
    expect(await queueOf(taskId)).toEqual([]);
  }

  it("a timeout after the request was sent costs the whole hold", async () => {
    const taskId = await newTask();
    const answer = await realModel(
      (_request, signal) =>
        new Promise<Response>((_, fail) => {
          signal?.addEventListener("abort", () =>
            fail(new DOMException("The operation was aborted.", "AbortError")),
          );
        }),
      100,
    ).ask(ask(taskId));
    await expectWholeHold(taskId, answer, /APIConnectionTimeoutError: /);
  });

  it("a lost connection costs the whole hold", async () => {
    const taskId = await newTask();
    const answer = await realModel(async () => {
      throw new TypeError("fetch failed");
    }).ask(ask(taskId));
    await expectWholeHold(taskId, answer, /APIConnectionError: /);
  });

  it("second review R2, 5: a connection refused before it opened costs nothing, and the hold goes", async () => {
    const taskId = await newTask();
    const answer = await realModel(async () => {
      throw Object.assign(new TypeError("fetch failed"), {
        cause: Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:443"), {
          code: "ECONNREFUSED",
          syscall: "connect",
        }),
      });
    }).ask(ask(taskId));
    expect(answer).toMatchObject({ ok: false, why: "failed", unbilled: true });
    const steps = await stepsOf(taskId);
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ state: "failed", cost_usd: "0" });
    expect(steps[0]?.error).toMatch(/APIConnectionError: /);
    expect(steps[0]?.error).not.toMatch(/may have been billed/);
    expect(await taskRow(taskId)).toMatchObject({
      state: "running",
      spent_usd: "0",
      held_usd: "0",
    });
  });

  it("a reply cut after the provider said 200 costs the whole hold", async () => {
    const taskId = await newTask();
    const full = JSON.stringify(reply(BASE, { input_tokens: 100, output_tokens: 10 }));
    const answer = await realModel(async () => {
      const body = new ReadableStream<Uint8Array>({
        start(stream) {
          stream.enqueue(new TextEncoder().encode(full.slice(0, 60)));
          setTimeout(() => stream.error(new TypeError("terminated")), 10);
        },
      });
      return new Response(body, { status: 200, headers: JSON_TYPE });
    }).ask(ask(taskId));
    await expectWholeHold(taskId, answer, /terminated/);
  });

  // Not the provider's own error body: a gateway in between gave up, and the call may have
  // reached the model (events.md, "Money", rule 4, "Refused").
  for (const [status, body, type] of [
    [502, "<html><body>502 Bad Gateway</body></html>", "text/html"],
    [504, "<html><body>504 Gateway Time-out</body></html>", "text/html"],
    [524, "error code: 524", "text/plain"],
  ] as const) {
    it(`an error page from a gateway (${status}, ${type}) costs the whole hold`, async () => {
      const taskId = await newTask();
      const answer = await realModel(
        async () => new Response(body, { status, headers: { "content-type": type } }),
      ).ask(ask(taskId));
      await expectWholeHold(taskId, answer, new RegExp(`${status} `));
    });
  }

  it("an error status with the provider's own error body (529) costs 0, and the hold goes", async () => {
    const taskId = await newTask();
    const answer = await realModel(
      async () =>
        new Response(
          JSON.stringify({
            type: "error",
            error: { type: "overloaded_error", message: "Overloaded" },
          }),
          { status: 529, headers: JSON_TYPE },
        ),
    ).ask(ask(taskId));
    expect(answer).toMatchObject({ ok: false, why: "failed" });
    const steps = await stepsOf(taskId);
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ state: "failed", cost_usd: "0" });
    expect(steps[0]?.error).toMatch(/^529 /);
    expect(steps[0]?.error).not.toMatch(/may have been billed/);
    expect(await taskRow(taskId)).toMatchObject({
      state: "running",
      spent_usd: "0",
      held_usd: "0",
    });
  });
});

describe("counting fails", () => {
  const image = {
    role: "user" as const,
    content: [
      {
        type: "image" as const,
        source: { type: "url" as const, url: "https://ornek.example.com/a.png" },
      },
      { type: "text" as const, text: "Özetle." },
    ],
  };
  const pdf = {
    role: "user" as const,
    content: [
      {
        type: "document" as const,
        source: { type: "url" as const, url: "https://ornek.example.com/100-sayfa.pdf" },
      },
    ],
  };
  const tool = { name: "ornek_ara", input_schema: { type: "object" as const } };

  it.each([
    ["an image by its address", { messages: [image] }],
    ["a PDF by its address", { messages: [pdf] }],
    ["tools", { tools: [tool] }],
  ])("with %s: its size is not known, so no call; the task keeps running", async (_, more) => {
    fake.count = new Error("count down");
    const taskId = await newTask();
    const answer = await model().ask(ask(taskId, more));
    expect(answer).toMatchObject({ ok: false, why: "not_counted" });
    expect(fake.sent).toEqual([]);
    const steps = await stepsOf(taskId);
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ kind: "note", state: "skipped", cost_usd: "0" });
    expect(steps[0]?.error).toMatch(/counting tokens failed/);
    expect(await taskRow(taskId)).toMatchObject({ state: "running", spent_usd: "0" });
    expect(await queueOf(taskId)).toEqual([]);
  });

  it("with an image sent in the request itself: one token per byte holds, and the call goes", async () => {
    fake.count = new Error("count down");
    const taskId = await newTask();
    const inline = {
      role: "user" as const,
      content: [
        {
          type: "image" as const,
          source: { type: "base64" as const, media_type: "image/png" as const, data: "iVBORw0K" },
        },
      ],
    };
    expect((await model().ask(ask(taskId, { messages: [inline] }))).ok).toBe(true);
  });
});

describe("the reply names another model than the one routed", () => {
  it("with a price: the step is priced at the model that answered", async () => {
    fake.answersAs = DATED; // 3 and 3 on 2026-11-27; the routed model is 2 and 10
    fake.usage = { input_tokens: 1000, output_tokens: 1000 };
    const taskId = await newTask();
    const answer = await model().ask(ask(taskId));
    expect(answer).toMatchObject({ ok: true, costUsd: "0.006" });
    expect((await stepsOf(taskId))[0]).toMatchObject({
      model: DATED,
      cost_usd: "0.006",
      error: null,
    });
  });

  it("with no price: priced as the routed model, and the step says so", async () => {
    fake.answersAs = "ornek-model-unpriced";
    fake.usage = { input_tokens: 1000, output_tokens: 1000 };
    const taskId = await newTask();
    const answer = await model().ask(ask(taskId));
    // 1,000 x 2 + 1,000 x 10 = 12,000 per million.
    expect(answer).toMatchObject({ ok: true, costUsd: "0.012" });
    const step = (await stepsOf(taskId))[0];
    expect(step).toMatchObject({ model: "ornek-model-unpriced", cost_usd: "0.012" });
    expect(step?.error).toMatch(
      /ornek-model-unpriced answered and has no price on 2026-11-27; priced as ornek-model-a/,
    );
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
  const items = await queueOf(taskId);
  expect(items).toHaveLength(1);
  // A1.1: over a cap a person raises from the card (the run's, the round's), the task waits for them on it; over
  // any other cap it stops with the reason cap; any other refusal stops it with no reason.
  const cap = (items[0]?.payload as { cap?: string } | undefined)?.cap;
  const raisable = why === "cap" && (cap === "run" || cap === "round");
  const [row] = await asOwner<{ state: string; stop_reason: string | null; waits_on_it: boolean }>(
    `select t.state, t.stop_reason,
            coalesce(t.wait_item = (select q.id from queue_item q where q.task_id = t.id and q.kind = 'spend'), false)
              as waits_on_it
       from task t where t.id = $1`,
    [taskId],
  );
  expect(row).toEqual(
    raisable
      ? { state: "person", stop_reason: null, waits_on_it: true }
      : { state: "stopped", stop_reason: why === "cap" ? "cap" : null, waits_on_it: false },
  );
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

  it("a task with no budget makes no call at all, and its tokens are not even counted", async () => {
    const taskId = await newTask({ budget: "0" });
    expect(await model().ask(ask(taskId))).toMatchObject({ ok: false, why: "cap" });
    await expectRefused(taskId, "cap", /the run's cap of \$0 would be passed/);
    expect(fake.counted).toEqual([]);
  });

  it("over a cap at max_tokens alone: refused before counting, so nothing is sent at all", async () => {
    // max_tokens 10 at $10 a million output tokens is $0.0001, with no input at all.
    const taskId = await newTask({ budget: "0.000099" });
    const answer = await model().ask(ask(taskId));
    expect(answer).toMatchObject({ ok: false, why: "cap" });
    const { item } = await expectRefused(taskId, "cap", /at least \$0\.0001 more/);
    expect(item?.payload).toMatchObject({ cap: "run", worst_usd: "0.0001" });
    expect(fake.counted).toEqual([]);
  });

  it("under the cap at max_tokens alone, over it with the counted input: counted, not sent", async () => {
    // The worst case is $0.00032 (see above), the first check $0.0001. A count was sent: that
    // is the price of knowing the request's size, and it costs nothing.
    fake.count = 100;
    const taskId = await newTask({ budget: "0.0002" });
    expect(await model().ask(ask(taskId))).toMatchObject({ ok: false, why: "cap" });
    await expectRefused(taskId, "cap", /up to \$0\.00032 more/);
    expect(fake.counted).toHaveLength(1);
  });

  it("five calls at once in one task whose cap fits one worst case: one is sent", async () => {
    fake.count = 100; // worst 110 x 2 + 10 x 10 = 320 per million
    fake.usage = { input_tokens: 100, output_tokens: 10 }; // 300 per million
    fake.waitsMs = 300; // a call takes time, so the five are on their way together
    const taskId = await newTask({ budget: "0.00032" });
    const answers = await Promise.all([1, 2, 3, 4, 5].map(() => model().ask(ask(taskId))));
    expect(fake.sent).toHaveLength(1);
    expect(answers.filter((a) => a.ok)).toHaveLength(1);
    // Each of the others is refused at the cap, or finds the task waiting by a refusal before it:
    // which, depends on when each one read the task.
    const whys = answers.flatMap((a) => (a.ok ? [] : [a.why]));
    expect(whys.every((why) => why === "cap" || why === "task_not_running")).toBe(true);
    const caps = whys.filter((why) => why === "cap").length;
    expect(caps).toBeGreaterThanOrEqual(1);
    const steps = await stepsOf(taskId);
    expect(steps.filter((s) => s.state === "ok")).toHaveLength(1);
    expect(steps.filter((s) => s.state === "skipped")).toHaveLength(caps);
    // A1.1: the run's cap is one a person raises, so the task waits for them.
    expect((await taskRow(taskId))?.state).toBe("person");
    // The hold is gone: spent_usd is the real cost, and nothing is held.
    expect(await taskRow(taskId)).toMatchObject({ spent_usd: "0.0003", held_usd: "0" });
  });

  it("five calls at once in five tasks, with room in the month for one worst case: one is sent", async () => {
    const [from, to] = monthOf(h.clock.now());
    const spent = await h.data.spentBetween(from, to);
    const cap = await asOwner<{ usd: string }>("select ($1::numeric + 0.00032)::text as usd", [
      spent,
    ]);
    fake.count = 100;
    fake.usage = { input_tokens: 100, output_tokens: 10 };
    fake.waitsMs = 300;
    try {
      await monthCap(cap[0]?.usd ?? "0");
      const tasks = await Promise.all([1, 2, 3, 4, 5].map(() => newTask()));
      const answers = await Promise.all(tasks.map((t) => model().ask(ask(t))));
      expect(fake.sent).toHaveLength(1);
      expect(answers.filter((a) => a.ok)).toHaveLength(1);
      const refused = answers.filter((a) => !a.ok);
      expect(refused.map((a) => (a.ok ? "" : a.why))).toEqual(["cap", "cap", "cap", "cap"]);
      expect(refused.every((a) => !a.ok && /the month's cap/.test(a.reason))).toBe(true);
      // What the month spent stays under its cap.
      expect(Number(await h.data.spentBetween(from, to))).toBeLessThanOrEqual(Number(cap[0]?.usd));
    } finally {
      await monthCap("1000");
    }
  });

  it("the worker's own cap, from its card, counts the run's money", async () => {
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
      const exact = await asOwner<{ usd: string }>("select ($1::numeric + 0.000122)::text as usd", [
        spent,
      ]);
      await monthCap(exact[0]?.usd ?? "0");
      expect(await h.data.spentBetween(from, to)).toBe(spent);
      const fits = await model().ask(ask(await newTask()));
      expect(fits.ok ? "ok" : fits.reason).toBe("ok");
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

  it("a task that waits for a person (A1.1, its cap) makes no call and writes no more steps", async () => {
    const taskId = await newTask({ budget: "0" });
    await model().ask(ask(taskId));
    const again = await model().ask(ask(taskId));
    expect(again).toEqual({
      ok: false,
      why: "task_not_running",
      reason: "the task is person",
      step: null,
    });
    expect(await stepsOf(taskId)).toHaveLength(1);
    expect(await queueOf(taskId)).toHaveLength(1);
    expect(fake.sent).toEqual([]);
  });
});

describe("the Brain's month: its package, Ask's reserve and the lifts (S3-12)", () => {
  // Calls of 150 input tokens, 0 out: $0.0003 each; fake.count = 10 holds a worst case of $0.000122.
  async function packaged(monthUsd: string, reserveUsd: string) {
    const brain = await newBrain();
    await asOwner(
      `insert into package (brain_id, month_usd, ask_reserve_usd, storage_bytes, starts_on)
       values ($1, $2, $3, 1000000000, '2026-01-01')`,
      [brain, monthUsd, reserveUsd],
      true,
    );
    return brain;
  }
  function inBrain(brain: string, worker: string, taskId: string): Ask {
    return ask(taskId, { task: { id: taskId, brainId: brain, worker } });
  }
  function zoned() {
    return createModel({
      data: h.data,
      provider: fake,
      cards: fakeCards({}),
      clock: h.clock,
      log: (l) => logs.push(l),
      monthZone: "Europe/Istanbul",
    });
  }

  it("other work stops short of Ask's reserve; Ask goes on, then stops and says so", async () => {
    const brain = await packaged("0.0005", "0.0002"); // other work: $0.0003; Ask: $0.0005
    fake.count = 10;
    fake.usage = { input_tokens: 150, output_tokens: 0 };
    const work = await newTask({ brainId: brain });
    expect((await zoned().ask(inBrain(brain, "ornek-reader", work))).ok).toBe(true); // spent 0.0003
    const more = await newTask({ brainId: brain });
    const waits = await zoned().ask(inBrain(brain, "ornek-reader", more));
    expect(waits).toMatchObject({ ok: false, why: "cap", cap: "brain_month" });
    expect((await queueOf(more))[0]?.payload).toMatchObject({
      cap: "brain_month",
      cap_usd: "0.0003",
      spent_usd: "0.0003",
    });

    const askTask = await newTask({ brainId: brain, worker: ASK_WORKER });
    const asked = await zoned().ask(inBrain(brain, ASK_WORKER, askTask)); // 0.0003 + 0.000122 fits 0.0005
    expect(asked.ok ? "ok" : asked.reason).toBe("ok"); // spent 0.0006
    const full = await newTask({ brainId: brain, worker: ASK_WORKER });
    const said = await zoned().ask(inBrain(brain, ASK_WORKER, full));
    expect(said).toMatchObject({ ok: false, why: "cap", cap: "ask_reserve" });
    expect(said.ok ? "" : said.reason).toMatch(/^Bu ay soru hakkı doldu/);
    expect(fake.sent).toHaveLength(2);
  });

  it("two calls at once at the edge of the Brain's month: one passes, one is refused", async () => {
    const brain = await packaged("0.000244", "0"); // room for two worst cases, not three
    fake.count = 10;
    fake.usage = { input_tokens: 61, output_tokens: 0 }; // $0.000122, the worst case exactly
    const first = await newTask({ brainId: brain });
    expect((await zoned().ask(inBrain(brain, "ornek-reader", first))).ok).toBe(true);
    fake.waitsMs = 300;
    const [a, b] = await Promise.all(
      [1, 2].map(async () => {
        const t = await newTask({ brainId: brain });
        return zoned().ask(inBrain(brain, "ornek-reader", t));
      }),
    );
    expect([a, b].filter((x) => x?.ok)).toHaveLength(1);
    expect(
      [a, b].filter((x) => x && !x.ok && x.why === "cap" && x.cap === "brain_month"),
    ).toHaveLength(1);
  });

  it("a founder's lift for this month gives the room back; a lift for another month does not", async () => {
    const brain = await packaged("0.0003", "0");
    const founder = await addPerson(h.data, { role: "founder" });
    fake.count = 10;
    fake.usage = { input_tokens: 150, output_tokens: 0 };
    expect(
      (await zoned().ask(inBrain(brain, "ornek-reader", await newTask({ brainId: brain })))).ok,
    ).toBe(true);
    const lift = (month: string) =>
      asOwner(
        `insert into package_lift (brain_id, month, amount_usd, reason, created_by)
         values ($1, $2, 0.001, 'Örnek: büyük bir dosya geldi', $3)`,
        [brain, month, founder.id],
        true,
      );
    await lift("2026-10-01");
    const refused = await zoned().ask(
      inBrain(brain, "ornek-reader", await newTask({ brainId: brain })),
    );
    expect(refused).toMatchObject({ ok: false, cap: "brain_month" });
    await lift("2026-11-01"); // the clock is 27 November
    const lifted = await zoned().ask(
      inBrain(brain, "ornek-reader", await newTask({ brainId: brain })),
    );
    expect(lifted.ok ? "ok" : lifted.reason).toBe("ok");
  });

  it("the month turns at midnight in Istanbul: a step at 22:00 UTC on 31 October is November's", async () => {
    const brain = await packaged("0.0005", "0");
    const old = await newTask({ brainId: brain });
    // 21:30 UTC on 31 October is 00:30 on 1 November in Istanbul: this month for the Brain.
    await asOwner(
      `insert into run_step (task_id, n, brain_id, worker, kind, verb, cost_usd, at)
       values ($1, 1, $2, 'ornek-reader', 'model', 'asked', 0.0004, '2026-10-31T21:30:00Z')`,
      [old, brain],
    );
    // 20:30 UTC the same evening is still October in Istanbul: not counted.
    await asOwner(
      `insert into run_step (task_id, n, brain_id, worker, kind, verb, cost_usd, at)
       values ($1, 2, $2, 'ornek-reader', 'model', 'asked', 5, '2026-10-31T20:30:00Z')`,
      [old, brain],
    );
    fake.count = 10;
    const over = await newTask({ brainId: brain });
    const refused = await zoned().ask(inBrain(brain, "ornek-reader", over));
    expect(refused).toMatchObject({ ok: false, cap: "brain_month" }); // 0.0004 + 0.000122 > 0.0005
    expect((await queueOf(over))[0]?.payload).toMatchObject({ spent_usd: "0.0004" });
  });

  it("a lift a founder gives at 22:00 UTC on 30 November is December's, the month the wrapper reads then", async () => {
    const brain = await packaged("1", "0");
    const founder = await addPerson(h.data, { role: "founder" });
    const late = new Date("2026-11-30T22:00:00Z"); // 01:00 on 1 December in Istanbul
    const lift = await h.data.addLift(
      brain,
      founder.id,
      { amount_usd: 1, reason: "Örnek: ay sonu" },
      late,
      "Europe/Istanbul",
    );
    expect(lift.month).toBe("2026-12-01");
    expect((await h.data.packageNow(brain, late, "Europe/Istanbul")).month).toBe("2026-12-01");
    expect((await h.data.packageNow(brain, late)).month).toBe("2026-11-01"); // no zone: UTC
  });

  it("a new package that starts later this month leaves the old one in force until then", async () => {
    const brain = await newBrain();
    // The old package closes on the new one's start (setPackage); the clock is 27 November.
    await asOwner(
      `insert into package (brain_id, month_usd, ask_reserve_usd, storage_bytes, starts_on, ends_on)
       values ($1, 0.0003, 0, 1000000000, '2026-01-01', '2026-11-28')`,
      [brain],
      true,
    );
    await asOwner(
      `insert into package (brain_id, month_usd, ask_reserve_usd, storage_bytes, starts_on)
       values ($1, 1000, 0, 1000000000, '2026-11-28')`,
      [brain],
      true,
    );
    fake.count = 10;
    fake.usage = { input_tokens: 150, output_tokens: 0 };
    expect(
      (await zoned().ask(inBrain(brain, "ornek-reader", await newTask({ brainId: brain })))).ok,
    ).toBe(true);
    const refused = await zoned().ask(
      inBrain(brain, "ornek-reader", await newTask({ brainId: brain })),
    );
    expect(refused).toMatchObject({ ok: false, cap: "brain_month" });
    h.clock.move(2 * 24 * 3600 * 1000); // 29 November: the new package is in force
    try {
      const next = await zoned().ask(
        inBrain(brain, "ornek-reader", await newTask({ brainId: brain })),
      );
      expect(next.ok ? "ok" : next.reason).toBe("ok");
    } finally {
      h.clock.move(-2 * 24 * 3600 * 1000); // the tests after this one read 27 November
    }
  });

  it("a Brain with no package has no month of its own: only the house month", async () => {
    const brain = await newBrain();
    fake.count = 10;
    const answer = await zoned().ask(
      inBrain(brain, "ornek-reader", await newTask({ brainId: brain })),
    );
    expect(answer.ok ? "ok" : answer.reason).toBe("ok");
  });
});

describe("caps in order: the Brain's limits wait, the house month stops (S2.1)", () => {
  async function packaged(monthUsd: string, reserveUsd: string, perTeamUsd: string | null = null) {
    const brain = await newBrain();
    await asOwner(
      `insert into package (brain_id, month_usd, ask_reserve_usd, per_team_usd, storage_bytes, starts_on)
       values ($1, $2, $3, $4, 1000000000, '2026-01-01')`,
      [brain, monthUsd, reserveUsd, perTeamUsd],
      true,
    );
    return brain;
  }
  function inBrain(brain: string, worker: string, taskId: string): Ask {
    return ask(taskId, { task: { id: taskId, brainId: brain, worker } });
  }
  function zoned(teamFirsts?: Record<string, string>) {
    return createModel({
      data: h.data,
      provider: fake,
      cards: fakeCards({}),
      clock: h.clock,
      log: (l) => logs.push(l),
      monthZone: "Europe/Istanbul",
      ...(teamFirsts ? { teamFirsts } : {}),
    });
  }
  async function waitOf(taskId: string) {
    const rows = await asOwner<{
      state: string;
      wait_reason: string | null;
      wait_item: string | null;
    }>("select state, wait_reason, wait_item::text from task where id = $1", [taskId]);
    return rows[0];
  }
  /** Takes a Brain out of the house reserves for the tests after this one. */
  async function retire(brain: string) {
    await asOwner("update brain set life = 'archived' where id = $1", [brain]);
  }

  it("two calls at 99% of a Brain's month: one passes, one waits for a person; Ask still answers", async () => {
    // Other work has 0.000444 - 0.0002 = 0.000244: room for one worst case of 0.000122 after the first call's
    // 0.000120 (49%), not two; the second leaves it at 99%.
    const brain = await packaged("0.000444", "0.0002");
    fake.count = 10;
    fake.usage = { input_tokens: 60, output_tokens: 0 }; // $0.00012
    const first = await newTask({ brainId: brain });
    expect((await zoned().ask(inBrain(brain, "ornek-reader", first))).ok).toBe(true);
    fake.usage = { input_tokens: 61, output_tokens: 0 }; // $0.000122, the worst case exactly
    fake.waitsMs = 300;
    const tasks = [await newTask({ brainId: brain }), await newTask({ brainId: brain })];
    const answers = await Promise.all(
      tasks.map((t) => zoned().ask(inBrain(brain, "ornek-reader", t))),
    );
    fake.waitsMs = 0;
    expect(answers.filter((a) => a.ok)).toHaveLength(1);
    const refused = answers.findIndex((a) => !a.ok);
    expect(answers[refused]).toMatchObject({ ok: false, why: "cap", cap: "brain_month" });
    expect(await waitOf(tasks[refused] ?? "")).toMatchObject({
      state: "person",
      wait_reason: "cap",
    });

    // Ask may spend the reserve the rest stopped short of.
    fake.usage = { input_tokens: 1, output_tokens: 0 };
    const askTask = await newTask({ brainId: brain, worker: ASK_WORKER });
    const asked = await zoned().ask(inBrain(brain, ASK_WORKER, askTask));
    expect(asked.ok ? "ok" : asked.reason).toBe("ok");
    await retire(brain);
  });

  it("every task stopped at a Brain's month waits on one card; the Answerer never waits", async () => {
    const brain = await packaged("0.0001", "0");
    fake.count = 10;
    const a = await newTask({ brainId: brain });
    const b = await newTask({ brainId: brain });
    expect(await zoned().ask(inBrain(brain, "ornek-reader", a))).toMatchObject({
      cap: "brain_month",
    });
    expect(await zoned().ask(inBrain(brain, "ornek-reader", b))).toMatchObject({
      cap: "brain_month",
    });
    const [wa, wb] = [await waitOf(a), await waitOf(b)];
    expect(wa).toMatchObject({ state: "person", wait_reason: "cap" });
    expect(wb?.wait_item).toBe(wa?.wait_item);
    const asker = await newTask({ brainId: brain, worker: ASK_WORKER });
    expect(await zoned().ask(inBrain(brain, ASK_WORKER, asker))).toMatchObject({
      cap: "ask_reserve",
    });
    expect((await waitOf(asker))?.state).toBe("stopped");
    await retire(brain);
  });

  it("a team's month in its Brain: every job of the team counts, the job waits, other teams go on", async () => {
    const brain = await packaged("1", "0", "0.0003");
    fake.count = 10;
    fake.usage = { input_tokens: 150, output_tokens: 0 }; // $0.0003
    const teams = { "ornek-reader": "ornek-takim" };
    const one = await newTask({ brainId: brain });
    expect((await zoned(teams).ask(inBrain(brain, "ornek-reader", one))).ok).toBe(true);
    const two = await newTask({ brainId: brain });
    const waits = await zoned(teams).ask(inBrain(brain, "ornek-reader", two));
    expect(waits).toMatchObject({ ok: false, why: "cap", cap: "team" });
    expect((await queueOf(two))[0]?.payload).toMatchObject({ cap: "team", team: "ornek-takim" });
    expect(await waitOf(two)).toMatchObject({ state: "person", wait_reason: "cap" });
    // A third job of the team waits on the same card.
    const three = await newTask({ brainId: brain });
    expect(await zoned(teams).ask(inBrain(brain, "ornek-reader", three))).toMatchObject({
      cap: "team",
    });
    expect((await waitOf(three))?.wait_item).toBe((await waitOf(two))?.wait_item);
    // A job of no team, in the same Brain, is not held by the team's month.
    const other = await newTask({ brainId: brain, worker: "ornek-other" });
    const went = await zoned(teams).ask(inBrain(brain, "ornek-other", other));
    expect(went.ok ? "ok" : went.reason).toBe("ok");
    await retire(brain);
  });

  it("one Brain's Ask never spends another Brain's reserve of the house month", async () => {
    const a = await packaged("1", "0.0001");
    const b = await packaged("1", "0.0004");
    const window = monthWindow(h.clock.now());
    const spent = await asOwner<{ usd: string }>(
      `select (select coalesce(sum(cost_usd), 0) from run_step where at >= $1 and at < $2)
            + (select coalesce(sum(cost_usd), 0) from spend_kept where at >= $1 and at < $2)
            + (select coalesce(sum(held_usd), 0) from task) as usd`,
      [window.from, window.to],
    );
    // 0.0005 left in the house month: 0.0004 of it is B's Ask reserve, so A's Ask has 0.0001, less than one call.
    await monthCap(String(Number(spent[0]?.usd ?? 0) + 0.0005));
    try {
      fake.count = 10;
      fake.usage = { input_tokens: 61, output_tokens: 0 };
      const askA = await newTask({ brainId: a, worker: ASK_WORKER });
      const refused = await zoned().ask(inBrain(a, ASK_WORKER, askA));
      expect(refused).toMatchObject({ ok: false, why: "cap", cap: "month" });
      expect(refused.ok ? "" : refused.reason).toMatch(/less the other Brains' Ask reserves/);
      const askB = await newTask({ brainId: b, worker: ASK_WORKER });
      const asked = await zoned().ask(inBrain(b, ASK_WORKER, askB));
      expect(asked.ok ? "ok" : asked.reason).toBe("ok");
    } finally {
      await monthCap("1000");
      await retire(a);
      await retire(b);
    }
  });

  it("the house month: other work stops short of every Brain's Ask reserve and does not wait; Ask goes on", async () => {
    const brain = await packaged("1", "0.0004");
    const window = monthWindow(h.clock.now());
    const spent = await asOwner<{ usd: string }>(
      `select (select coalesce(sum(cost_usd), 0) from run_step where at >= $1 and at < $2)
            + (select coalesce(sum(cost_usd), 0) from spend_kept where at >= $1 and at < $2)
            + (select coalesce(sum(held_usd), 0) from task) as usd`,
      [window.from, window.to],
    );
    // The house month leaves 0.0005 to spend; 0.0004 of it is this Brain's Ask reserve.
    await monthCap(String(Number(spent[0]?.usd ?? 0) + 0.0005));
    try {
      fake.count = 10;
      fake.usage = { input_tokens: 61, output_tokens: 0 };
      const work = await newTask({ brainId: brain });
      const stopped = await zoned().ask(inBrain(brain, "ornek-reader", work));
      expect(stopped).toMatchObject({ ok: false, why: "cap", cap: "month" });
      expect(stopped.ok ? "" : stopped.reason).toMatch(/less every Brain's Ask reserve/);
      expect((await waitOf(work))?.state).toBe("stopped");
      const asker = await newTask({ brainId: brain, worker: ASK_WORKER });
      const asked = await zoned().ask(inBrain(brain, ASK_WORKER, asker));
      expect(asked.ok ? "ok" : asked.reason).toBe("ok");
    } finally {
      await monthCap("1000");
      await retire(brain);
    }
  });
});

describe("a lift, a new package or a new month puts the waiting steps back (S2.2)", () => {
  const ZONE = "Europe/Istanbul";
  /** A Brain with a 1 USD month, all of it spent this month: its work waits at 100%. */
  async function full() {
    const brain = await newBrain();
    await asOwner(
      `insert into package (brain_id, month_usd, ask_reserve_usd, storage_bytes, starts_on)
       values ($1, 1, 0, 1000000000, '2026-01-01')`,
      [brain],
      true,
    );
    const old = await newTask({ brainId: brain });
    await asOwner(
      `insert into run_step (task_id, n, brain_id, worker, kind, verb, cost_usd, at)
       values ($1, 1, $2, 'ornek-reader', 'model', 'asked', 1, $3)`,
      [old, brain, h.clock.now()],
    );
    return brain;
  }
  function zoned() {
    return createModel({
      data: h.data,
      provider: fake,
      cards: fakeCards({}),
      clock: h.clock,
      log: (l) => logs.push(l),
      monthZone: ZONE,
    });
  }
  async function waiter(brain: string, budget = "1") {
    const t = await newTask({ brainId: brain, budget });
    fake.count = 10;
    await zoned().ask(ask(t, { task: { id: t, brainId: brain, worker: "ornek-reader" } }));
    return t;
  }
  async function stateOf(taskId: string) {
    const rows = await asOwner<{ state: string; wait_reason: string | null }>(
      "select state, wait_reason from task where id = $1",
      [taskId],
    );
    return rows[0];
  }
  async function retire(brain: string) {
    await asOwner("update brain set life = 'archived' where id = $1", [brain]);
  }

  it("a 1 USD Brain waits at 100%; a lift for this month puts it back, with one log line; a run's own cap still waits", async () => {
    const brain = await full();
    const waits = await waiter(brain);
    expect(await stateOf(waits)).toEqual({ state: "person", wait_reason: "cap" });
    const own = await waiter(brain, "0"); // its own cap: a person raises it with a number
    expect((await queueOf(own))[0]?.payload).toMatchObject({ cap: "run" });
    const founder = await addPerson(h.data, { role: "founder" });
    await h.data.addLift(
      brain,
      founder.id,
      { amount_usd: 1, reason: "Örnek: büyük dosya" },
      h.clock.now(),
      ZONE,
    );
    expect(await stateOf(waits)).toEqual({ state: "queued", wait_reason: null });
    expect(await stateOf(own)).toEqual({ state: "person", wait_reason: "cap" });
    const lines = await asOwner<{ verb: string; error: string }>(
      "select verb, error from run_step where task_id = $1 order by n",
      [waits],
    );
    expect(lines.at(-1)).toEqual({
      verb: "cap_lifted",
      error: "Went on: the Brain's limit for this month was lifted.",
    });
    const card = await asOwner<{ state: string; decision: string; decided_by: string | null }>(
      "select state, decision, decided_by::text from queue_item where task_id = $1 and kind = 'spend'",
      [waits],
    );
    expect(card[0]).toEqual({ state: "done", decision: "lifted", decided_by: null });
    // The Geçmiş: the lift's own line (0057's trigger) and the step's line; no decision line.
    const history = await asOwner<{ kind: string; act: string }>(
      "select kind, act from history_line where brain_id = $1 and kind in ('lift', 'decision', 'step') and act in ('package_lift', 'lifted', 'cap_lifted') order by kind",
      [brain],
      true,
    );
    expect(history).toEqual([
      { kind: "lift", act: "package_lift" },
      { kind: "step", act: "cap_lifted" },
    ]);
    // The room is there now: the step's next call goes.
    await asOwner("update task set state = 'running' where id = $1", [waits]);
    const next = await zoned().ask(
      ask(waits, { task: { id: waits, brainId: brain, worker: "ornek-reader" } }),
    );
    expect(next.ok ? "ok" : next.reason).toBe("ok");
    await retire(brain);
  });

  it("a new package puts the waiting steps back", async () => {
    const brain = await full();
    const waits = await waiter(brain);
    const founder = await addPerson(h.data, { role: "founder" });
    const done = await h.data.setPackage(brain, founder.id, {
      month_usd: 5,
      per_team_usd: null,
      ask_reserve_usd: 0,
      storage_bytes: 1_000_000_000,
      seats: null,
      teams: null,
      rounds: null,
      starts_on: "2026-11-27",
      paper: null,
    });
    expect(done).toHaveProperty("id");
    expect(await stateOf(waits)).toEqual({ state: "queued", wait_reason: null });
    await retire(brain);
  });

  it("a lift leaves a team's month waiting; a new package puts it back", async () => {
    const brain = await newBrain();
    await asOwner(
      `insert into package (brain_id, month_usd, ask_reserve_usd, per_team_usd, storage_bytes, starts_on)
       values ($1, 1, 0, 0.0003, 1000000000, '2026-01-01')`,
      [brain],
      true,
    );
    const teamed = createModel({
      data: h.data,
      provider: fake,
      cards: fakeCards({}),
      clock: h.clock,
      log: (l) => logs.push(l),
      monthZone: ZONE,
      teamFirsts: { "ornek-reader": "ornek-takim" },
    });
    fake.count = 10;
    fake.usage = { input_tokens: 150, output_tokens: 0 }; // $0.0003: the team's month, all of it
    const one = await newTask({ brainId: brain });
    await teamed.ask(ask(one, { task: { id: one, brainId: brain, worker: "ornek-reader" } }));
    const waits = await newTask({ brainId: brain });
    await teamed.ask(ask(waits, { task: { id: waits, brainId: brain, worker: "ornek-reader" } }));
    expect((await queueOf(waits))[0]?.payload).toMatchObject({ cap: "team" });
    const founder = await addPerson(h.data, { role: "founder" });
    await h.data.addLift(
      brain,
      founder.id,
      { amount_usd: 1, reason: "Örnek" },
      h.clock.now(),
      ZONE,
    );
    expect(await stateOf(waits)).toEqual({ state: "person", wait_reason: "cap" });
    await h.data.setPackage(brain, founder.id, {
      month_usd: 1,
      per_team_usd: 1,
      ask_reserve_usd: 0,
      storage_bytes: 1_000_000_000,
      seats: null,
      teams: null,
      rounds: null,
      starts_on: "2026-11-27",
      paper: null,
    });
    expect(await stateOf(waits)).toEqual({ state: "queued", wait_reason: null });
    await retire(brain);
  });

  it("a new month at midnight in Istanbul puts them back, not before (a fixed clock)", async () => {
    const brain = await full();
    const waits = await waiter(brain);
    const round = () =>
      newMonthRound({ data: h.data, clock: h.clock, log: (l) => logs.push(l), monthZone: ZONE });
    expect(await round()).toBe(0); // 27 November: the same month
    expect(await stateOf(waits)).toEqual({ state: "person", wait_reason: "cap" });
    const now = h.clock.now().getTime();
    // 30 November, 20:59 UTC: 23:59 in Istanbul, still November.
    const before = new Date("2026-11-30T20:59:00Z").getTime() - now;
    h.clock.move(before);
    try {
      expect(await round()).toBe(0);
      expect(await stateOf(waits)).toEqual({ state: "person", wait_reason: "cap" });
    } finally {
      h.clock.move(-before);
    }
    // 30 November, 21:30 UTC: 00:30 on 1 December in Istanbul.
    const turn = new Date("2026-11-30T21:30:00Z").getTime() - now;
    h.clock.move(turn);
    try {
      expect(await round()).toBeGreaterThanOrEqual(1);
      expect(await stateOf(waits)).toEqual({ state: "queued", wait_reason: null });
      const last = await asOwner<{ error: string }>(
        "select error from run_step where task_id = $1 order by n desc limit 1",
        [waits],
      );
      expect(last[0]?.error).toBe("Went on: a new month began.");
    } finally {
      h.clock.move(-turn);
    }
    await retire(brain);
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
    // A tick every 40 ms: wait for the row to be written again, not for a fixed 150 ms. On a loaded runner no tick
    // had finished its write in 150 ms (CI, 11 Dec: the same millisecond twice). The ceiling is wide on purpose; it
    // only matters when the beat is not written again at all, which is what this line proves.
    let later = first;
    for (
      let waited = 0;
      waited < 15_000 && (later?.at.getTime() ?? 0) <= (first?.at.getTime() ?? 0);
      waited += 25
    ) {
      await new Promise((resolve) => setTimeout(resolve, 25));
      later = await beatOf(taskId);
    }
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
  }, 30_000);

  it("writes nothing after it stopped, also when told a new state then", async () => {
    const taskId = await newTask();
    const beat = await startBeat({
      data: h.data,
      worker: "ornek-reader",
      taskId,
      target: null,
      log: (l) => logs.push(l),
      everyMs: 1_000_000,
    });
    await beat.stop();
    await beat.set({ state: "waiting", target: "https://ornek.example.com/late" });
    expect(await beatOf(taskId)).toBeUndefined();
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
      cards: folderCards(join(REPO, "workers")),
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
    // Ask for the steps after this task's own step, so other test files writing steps at the
    // same moment cannot push it out of the latest 50.
    const ownSeq = await asOwner<{ seq: string }>(
      "select seq::text from run_step where task_id = $1",
      [tasks[0]?.id],
    );
    const live = liveReply.parse(
      (await h.call(`/api/live?after=${BigInt(ownSeq[0]?.seq ?? "1") - 1n}`)).json,
    );
    expect(live.steps.find((s) => s.task_id === tasks[0]?.id)).toMatchObject({
      brain_slug: own[0]?.slug,
      cost_usd: 0.000126,
    });
    expect(result.lines.join("\n")).toMatch(/cost: \$0\.000126/);
  });

  it("the card in workers/ gives the step a worker_version and the call a cap of its own", async () => {
    const cards = folderCards(join(REPO, "workers"));
    expect(await cards.get(TRY_WORKER)).toEqual({
      worker: TRY_WORKER,
      version: 1,
      budgetUsd: "0.01",
      keepMessages: false,
    });
    const result = await tryModel({
      data: h.data,
      provider: fake,
      cards,
      clock: h.clock,
      log: (l) => logs.push(l),
    });
    expect(result.ok).toBe(true);
    const tasks = await asOwner<{ id: string }>(
      "select id from task where worker = $1 order by created_at desc limit 1",
      [TRY_WORKER],
    );
    expect((await stepsOf(tasks[0]?.id ?? ""))[0]?.worker_version).toBe(1);
  });

  it("the card's cap refuses a call over its budget, and nothing is sent", async () => {
    const real = await folderCards(join(REPO, "workers")).get(TRY_WORKER);
    const cards = fakeCards({ [TRY_WORKER]: { ...real, budgetUsd: "0.00001" } });
    const before = fake.sent.length;
    const result = await tryModel({
      data: h.data,
      provider: fake,
      cards,
      clock: h.clock,
      log: (l) => logs.push(l),
    });
    expect(result.ok).toBe(false);
    expect(fake.sent).toHaveLength(before);
  });

  it("without a card there is no call", async () => {
    const result = await tryModel({
      data: h.data,
      provider: fake,
      cards: fakeCards({}),
      clock: h.clock,
      log: (l) => logs.push(l),
    });
    expect(result.ok).toBe(false);
    expect(result.lines.join(" ")).toMatch(/no card/);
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

  it("a beat that cannot be taken away does not hide the answer", async () => {
    const broken = {
      ...h.data,
      endBeat: async () => {
        throw new Error("ornek: the database went away");
      },
    } as Data;
    const result = await tryModel({
      data: broken,
      provider: fake,
      cards: folderCards(join(REPO, "workers")),
      clock: h.clock,
      log: (l) => logs.push(l),
    });
    expect(result.ok).toBe(true);
    expect(logs.some((l) => /could not be taken away: .*went away/.test(l))).toBe(true);
  });
});

describe("the month's lock", () => {
  it("is waited for a short time only: a call refused with a plain reason, no hold, no Queue item", async () => {
    // Any account can take the lock's number (check-db.ts shows hq_guest doing it).
    const other = new pg.Client({ connectionString: OWNER_URL });
    await other.connect();
    try {
      await other.query("begin");
      await other.query("select pg_advisory_xact_lock($1)", [MONTH_LOCK]);
      const taskId = await newTask();
      const wrapper = createModel({
        data: h.data,
        provider: fake,
        cards: fakeCards({}),
        clock: h.clock,
        log: (l) => logs.push(l),
        monthLockWaitMs: 200,
      });
      const before = Date.now();
      const answer = await wrapper.ask(ask(taskId));
      expect(Date.now() - before).toBeLessThan(5000);
      expect(answer).toMatchObject({ ok: false, why: "busy" });
      expect(answer.ok ? "" : answer.reason).toMatch(
        /the month's money was in use by other work for more than 0\.2 seconds; no call was made/,
      );
      expect(fake.sent).toEqual([]);
      const steps = await stepsOf(taskId);
      expect(steps).toHaveLength(1);
      expect(steps[0]).toMatchObject({
        kind: "note",
        verb: "skipped",
        state: "skipped",
        cost_usd: "0",
      });
      expect(await taskRow(taskId)).toMatchObject({ state: "running", held_usd: "0" });
      expect(await queueOf(taskId)).toEqual([]);
    } finally {
      await other.query("rollback");
      await other.end();
    }
  });

  it("waits 10 seconds by default", () => {
    expect(MONTH_LOCK_WAIT_MS).toBe(10_000);
  });

  /** Holds a lock in a session of its own until "free" is called. */
  async function holder(take: (c: pg.Client) => Promise<unknown>) {
    const c = new pg.Client({ connectionString: OWNER_URL });
    await c.connect();
    await c.query("begin");
    await take(c);
    let freed = false;
    return async () => {
      if (freed) return;
      freed = true;
      await c.query("rollback");
      await c.end();
    };
  }
  const lockedRow = (taskId: string) => (c: pg.Client) =>
    c.query("select 1 from task where id = $1 for update", [taskId]);
  const lockWrapper = (ms: number, at: Map<string, number>) =>
    createModel({
      data: h.data,
      provider: fake,
      cards: fakeCards({}),
      clock: h.clock,
      log: (l) => {
        logs.push(l);
        if (/not made/.test(l)) at.set("refused", Date.now());
      },
      monthLockWaitMs: ms,
    });

  it("a task's row held too long: busy within the wait, the reason names the task, and no step waits for the row", async () => {
    const taskId = await newTask();
    const free = await holder(lockedRow(taskId));
    const later = setTimeout(() => void free(), 3000);
    try {
      const before = Date.now();
      const answer = await lockWrapper(300, new Map()).ask(ask(taskId));
      expect(Date.now() - before).toBeLessThan(1500);
      expect(answer).toMatchObject({ ok: false, why: "busy", step: null });
      expect(answer.ok ? "" : answer.reason).toMatch(
        /^the task was in use by other work for more than 0\.3 seconds; no call was made$/,
      );
      expect(fake.sent).toEqual([]);
      expect(logs.some((l) => /not made: the task was in use/.test(l))).toBe(true);
    } finally {
      clearTimeout(later);
      await free();
    }
    // The skipped step would have to wait for the row it could not have: none is written.
    expect(await stepsOf(taskId)).toEqual([]);
    expect(await taskRow(taskId)).toMatchObject({ state: "running", held_usd: "0" });
    expect(await queueOf(taskId)).toEqual([]);
  });

  it("the two waits, for the month and then the task, together end within the wait", async () => {
    const taskId = await newTask();
    const freeMonth = await holder((c) =>
      c.query("select pg_advisory_xact_lock($1)", [MONTH_LOCK]),
    );
    const freeRow = await holder(lockedRow(taskId));
    const at = new Map<string, number>();
    const started = Date.now();
    setTimeout(() => void freeMonth(), 600);
    const later = setTimeout(() => void freeRow(), 2500);
    try {
      const answer = await lockWrapper(1000, at).ask(ask(taskId));
      expect(answer).toMatchObject({ ok: false, why: "busy" });
      expect(answer.ok ? "" : answer.reason).toMatch(/^the task was in use/);
      // One wait of 1 second in all. Two waits of 1 second each would end after 1.6 seconds.
      const waited = (at.get("refused") ?? Number.POSITIVE_INFINITY) - started;
      expect(waited).toBeGreaterThanOrEqual(900);
      expect(waited).toBeLessThan(1450);
    } finally {
      clearTimeout(later);
      await freeMonth();
      await freeRow();
    }
  });
});

describe("the wait for a connection from the pool", () => {
  /** A wrapper on a pool of its own, with "max" connections and a pool wait of 200 ms. */
  function onSmallPool(max: number, stepRetryMs = [0, 0]) {
    const pool = nodePool(ACCESS_URL, () => {}, { max });
    const data = createData(pool, { poolWaitMs: 200 });
    const wrapper = createModel({
      data,
      provider: fake,
      cards: fakeCards({}),
      clock: h.clock,
      log: (l) => logs.push(l),
      stepRetryMs,
    });
    return { pool, data, wrapper };
  }

  it("is 10 seconds by default", () => {
    expect(POOL_WAIT_MS).toBe(10_000);
  });

  it("before anything is sent it has an end: busy, nothing sent, nothing held, nothing thrown", async () => {
    const taskId = await newTask();
    const { pool, wrapper } = onSmallPool(1);
    const taken = await pool.connect();
    try {
      const before = Date.now();
      const answer = await wrapper.ask(ask(taskId));
      expect(Date.now() - before).toBeLessThan(2000);
      expect(answer).toMatchObject({ ok: false, why: "busy", step: null });
      expect(answer.ok ? "" : answer.reason).toMatch(
        /^no connection to the database was free for more than 0\.2 seconds; no call was made$/,
      );
      expect(fake.sent).toEqual([]);
      expect(fake.counted).toEqual([]);
    } finally {
      taken.release();
    }
    expect(await stepsOf(taskId)).toEqual([]);
    expect(await taskRow(taskId)).toMatchObject({ state: "running", held_usd: "0" });
    // The connection the wrapper stopped waiting for went back to the pool: it is free again.
    const again = await pool.connect();
    again.release();
    await pool.end();
  });

  it("the step of a call that was sent waits for a connection: the pool full for 3 s during the call, and the step is still written", async () => {
    const taskId = await newTask();
    fake.count = 100; // worst case $0.00032
    const { pool, wrapper } = onSmallPool(2, [250, 1000]);
    const taken: { release(): void }[] = [];
    fake.during = async () => {
      // Other work takes every connection of the pool for 3 seconds.
      taken.push(await pool.connect(), await pool.connect());
      setTimeout(() => {
        for (const c of taken) c.release();
      }, 3000);
    };
    try {
      const answer = await wrapper.ask(ask(taskId));
      expect(answer).toMatchObject({ ok: true, costUsd: "0.00014" });
    } finally {
      await pool.end();
    }
    expect(await stepsOf(taskId)).toMatchObject([
      { kind: "model", state: "ok", cost_usd: "0.00014" },
    ]);
    expect(await taskRow(taskId)).toMatchObject({
      state: "running",
      spent_usd: "0.00014",
      held_usd: "0",
    });
  }, 15_000);
});

describe("a hold is never left behind", () => {
  it("a reply that cannot be read: one step settles the hold at its worst case, then the fault", async () => {
    fake.count = 100; // worst case $0.00032
    fake.answer = { ...reply(BASE, {}), usage: undefined };
    const taskId = await newTask();
    await expect(model().ask(ask(taskId))).rejects.toThrow(TypeError);
    expect(fake.sent).toHaveLength(1);
    const steps = await stepsOf(taskId);
    expect(steps).toHaveLength(1);
    // Billed, so "ok", not "failed": priced at what was held.
    expect(steps[0]).toMatchObject({
      kind: "model",
      state: "ok",
      cost_usd: "0.00032",
      model: BASE,
    });
    expect(steps[0]?.error).toMatch(
      /the reply could not be read \(TypeError: .*\); priced at its worst case/,
    );
    expect(await taskRow(taskId)).toMatchObject({ spent_usd: "0.00032", held_usd: "0" });
  });

  it("a reply that cannot be read and a step that cannot be written: failed, the hold kept", async () => {
    fake.count = 100;
    fake.answer = { ...reply(BASE, {}), usage: undefined };
    const taskId = await newTask();
    const broken = {
      ...h.data,
      writeStep: async () => {
        throw new Error("ornek: the database went away");
      },
    } as Data;
    const wrapper = createModel({
      data: broken,
      provider: fake,
      cards: fakeCards({}),
      clock: h.clock,
      log: (l) => logs.push(l),
      stepRetryMs: [0, 0],
    });
    try {
      await expect(wrapper.ask(ask(taskId))).rejects.toThrow(/went away/);
      expect(await taskRow(taskId)).toMatchObject({
        state: "failed",
        spent_usd: "0",
        held_usd: "0.00032",
      });
    } finally {
      await asOwner("update task set held_usd = 0 where id = $1", [taskId]);
    }
  });

  describe("the sweep, at the start of each call", () => {
    /** A task with a hold, made as the owner, as a runner that is gone would leave it. */
    async function holding(
      usd: string,
      how: { state?: string; lease?: string; beat?: string; old?: boolean; worker?: string },
    ) {
      const worker = how.worker ?? "ornek-sweep";
      const id = await newTask({ worker });
      await asOwner(
        `update task set held_usd = $2::numeric, state = $3,
                         lease_until = now() + $4::interval,
                         created_at = case when $5::boolean then now() - interval '1 day' else created_at end
          where id = $1`,
        [id, usd, how.state ?? "running", how.lease ?? null, how.old ?? false],
      );
      if (how.beat !== undefined) {
        await asOwner(
          "insert into worker_beat (worker, task_id, state, at) values ($1, $2, 'working', now() + $3::interval)",
          [worker, id, how.beat],
        );
      }
      return id;
    }
    const heldOf = async (id: string) => (await taskRow(id))?.held_usd;
    const released = (id: string) =>
      asOwner<{ detail: Record<string, unknown> }>(
        "select detail from audit where action = 'task.hold_released' and object = $1",
        [`task:${id}`],
      );

    it("releases the holds of runners that are gone, with an audit line, and keeps the others", async () => {
      const gone = {
        lapsed: await holding("5", { lease: "-1 minute" }),
        staleBeat: await holding("2", { beat: "-2 minutes" }),
        stoppedQuiet: await holding("1", { state: "stopped", old: true }),
      };
      const kept = {
        // A call on its way in a task that a runner started and holds (pnpm model:try).
        onItsWay: await holding("3", {}),
        beating: await holding("4", { lease: "-1 minute", beat: "-5 seconds" }),
        // Stopped a moment ago, maybe by a refusal while one of its calls is still on its way.
        stoppedJustNow: await holding("0.5", { state: "stopped" }),
        leased: await holding("0.25", { lease: "5 minutes" }),
      };
      const unrecorded = await holding("6", {});
      await h.data.markUnrecorded(unrecorded, "ornek: a step that could not be written");
      try {
        expect((await model().ask(ask(await newTask()))).ok).toBe(true);
        for (const [name, id] of Object.entries(gone)) {
          expect([name, await heldOf(id)]).toEqual([name, "0"]);
          expect((await released(id)).map((r) => r.detail)).toEqual([
            expect.objectContaining({ held_usd: expect.any(String) }),
          ]);
        }
        expect((await released(gone.lapsed))[0]?.detail).toMatchObject({
          held_usd: "5",
          state: "running",
        });
        for (const [name, id] of Object.entries(kept)) {
          expect([name, await heldOf(id)]).not.toEqual([name, "0"]);
          expect(await released(id)).toEqual([]);
        }
        // A billed call with no step keeps its hold on purpose (events.md, "A hold with no step").
        expect(await heldOf(unrecorded)).toBe("6");
        expect(await released(unrecorded)).toEqual([]);
      } finally {
        await asOwner("delete from worker_beat where worker = 'ornek-sweep'");
        await asOwner("update task set held_usd = 0 where worker = 'ornek-sweep'");
      }
    });

    it("a hold kept for a call with no step counts in its own month, not in every month after", async () => {
      // Probe P2 of the second review. Months by the database's clock, as the audit line has it.
      const at = (await asOwner<{ now: Date }>("select now() as now"))[0]?.now ?? new Date();
      const thisMonth = monthWindow(at);
      const later = monthWindow(new Date(thisMonth.to.getTime() + 40 * 86_400_000));
      const monthOfPlan = async (taskId: string, month: MonthWindow) =>
        (await h.data.moneyPlan({ taskId, job: "read", day: dayOf(month.from), month })).spend
          .month;
      const probe = await newTask({ worker: "ornek-sweep" });
      const before = {
        now: await monthOfPlan(probe, thisMonth),
        later: await monthOfPlan(probe, later),
      };
      const unrecorded = await holding("6", { old: true });
      await h.data.markUnrecorded(unrecorded, "ornek: a step that could not be written");
      try {
        const plus = async (usd: string, more: string) =>
          (
            await asOwner<{ v: string }>("select ($1::numeric + $2::numeric)::text as v", [
              usd,
              more,
            ])
          )[0]?.v;
        expect(await monthOfPlan(probe, thisMonth)).toBe(await plus(before.now, "6"));
        expect(await monthOfPlan(probe, later)).toBe(await plus(before.later, "0"));
        // Its run still counts it, for good.
        expect(await heldOf(unrecorded)).toBe("6");
      } finally {
        await asOwner("update task set held_usd = 0 where worker = 'ornek-sweep'");
      }
    });

    it("a kept hold from last month hides no other call of its task that is on its way now", async () => {
      // Probe Q2 of the round-2 review: call B is on its way, and call A of the same task lost
      // its step just before midnight, in the month before.
      const at = (await asOwner<{ now: Date }>("select now() as now"))[0]?.now ?? new Date();
      const thisMonth = monthWindow(at);
      const lastMonth = monthWindow(new Date(thisMonth.from.getTime() - 86_400_000));
      // Sums as exact decimal text with no trailing zeros, so "502.0" and "502" compare equal.
      const plus = async (usd: string, more: string) =>
        (
          await asOwner<{ v: string }>("select trim_scale($1::numeric + $2::numeric)::text as v", [
            usd,
            more,
          ])
        )[0]?.v ?? "";
      const monthOfPlan = async (taskId: string, month: MonthWindow) =>
        plus(
          (await h.data.moneyPlan({ taskId, job: "read", day: dayOf(month.from), month })).spend
            .month,
          "0",
        );
      const taskId = await newTask({ worker: "ornek-sweep", budget: "100" });
      const before = {
        now: await monthOfPlan(taskId, thisMonth),
        last: await monthOfPlan(taskId, lastMonth),
      };
      const hold = async (usd: string) => {
        const held = await h.data.reserve(
          { taskId, month: thisMonth, worstUsd: usd, lockWaitMs: 1000 },
          () => null,
        );
        if (held.kind !== "held") throw new Error("not held");
        return { usd, sweptUpTo: held.sweptUpTo };
      };
      const a = await hold("2");
      const b = await hold("0.5");
      await h.data.markUnrecorded(taskId, "ornek: A's step could not be written", a);
      await asOwner(
        "update audit set at = $2::timestamptz - interval '1 second' where action = 'task.unrecorded' and object = $1",
        [`task:${taskId}`, thisMonth.from],
      );
      try {
        expect(await heldOf(taskId)).toBe("2.5");
        // This month: B, on its way. Not A, lost last month.
        expect(await monthOfPlan(taskId, thisMonth)).toBe(await plus(before.now, "0.5"));
        // Last month: A, and B as well, since a hold on its way counts in any month.
        expect(await monthOfPlan(taskId, lastMonth)).toBe(await plus(before.last, "2.5"));
        // Then B's step is lost too, this month: each kept hold counts in its own month only.
        await h.data.markUnrecorded(taskId, "ornek: B's step could not be written", b);
        expect(await monthOfPlan(taskId, thisMonth)).toBe(await plus(before.now, "0.5"));
        expect(await monthOfPlan(taskId, lastMonth)).toBe(await plus(before.last, "2"));
      } finally {
        await asOwner("update task set held_usd = 0 where id = $1", [taskId]);
      }
    });

    // Tasks made a day ago, so the age rule alone does not keep their holds: only the guard does.
    it("a day-old task with a billed call and no step keeps its hold", async () => {
      const unrecorded = await holding("6", { old: true });
      await h.data.markUnrecorded(unrecorded, "ornek: a step that could not be written");
      try {
        expect((await model().ask(ask(await newTask()))).ok).toBe(true);
        expect(await taskRow(unrecorded)).toMatchObject({ state: "failed", held_usd: "6" });
        expect(await released(unrecorded)).toEqual([]);
      } finally {
        await asOwner("update task set held_usd = 0 where worker = 'ornek-sweep'");
      }
    });

    it("a day-old stopped task with a step just now keeps its hold; one with no step for long does not", async () => {
      // Stopped by a refusal a moment ago, while another of its calls is still on its way.
      const stoppedBusy = await holding("0.5", { state: "stopped", old: true });
      await h.data.writeStep({
        taskId: stoppedBusy,
        worker: "ornek-sweep",
        workerVersion: null,
        kind: "note",
        verb: "skipped",
        target: null,
        state: "skipped",
        model: null,
        tokensIn: null,
        tokensOut: null,
        tokensCacheRead: null,
        tokensCacheWrite: null,
        tokensCacheWrite1h: null,
        costUsd: "0",
        ms: null,
        error: "ornek: refused a moment ago",
        message: null,
        at: new Date(),
      });
      // The same, with no step in the last 15 minutes: its runner is gone.
      const stoppedQuiet = await holding("1", { state: "stopped", old: true });
      try {
        expect((await model().ask(ask(await newTask()))).ok).toBe(true);
        expect(await heldOf(stoppedBusy)).toBe("0.5");
        expect(await released(stoppedBusy)).toEqual([]);
        expect(await heldOf(stoppedQuiet)).toBe("0");
      } finally {
        await asOwner("update task set held_usd = 0 where worker = 'ornek-sweep'");
      }
    });

    it("a runner killed mid-call no longer blocks its task's next call with its own hold", async () => {
      // Probe G of the review: a cap of 1, and a stale hold of 5 left by a runner that died.
      const taskId = await holding("5", { beat: "-2 minutes", worker: "ornek-reader" });
      await asOwner("update task set budget_usd = 1 where id = $1", [taskId]);
      try {
        const answer = await model().ask(ask(taskId));
        expect(answer.ok ? "ok" : answer.reason).toBe("ok");
        expect(await heldOf(taskId)).toBe("0");
      } finally {
        await asOwner("delete from worker_beat where task_id = $1", [taskId]);
      }
    });

    it("a step that comes after the sweep released its hold takes away no other call's hold", async () => {
      // Probe P1 of the second review: the beat went stale while call A was on its way.
      const taskId = await newTask({ budget: "100" });
      await asOwner(
        "insert into worker_beat (worker, task_id, state, at) values ('ornek-reader', $1, 'working', now() - interval '2 minutes')",
        [taskId],
      );
      fake.count = 100; // worst case $0.00032
      fake.usage = { input_tokens: 100, output_tokens: 10 }; // $0.0003
      let afterSweep: string | undefined;
      let second: Awaited<ReturnType<Data["reserve"]>> | undefined;
      fake.during = async () => {
        await h.data.releaseDeadHolds();
        afterSweep = await heldOf(taskId);
        // Call B of the same task now holds its own worst case.
        second = await h.data.reserve(
          { taskId, month: monthWindow(h.clock.now()), worstUsd: "0.00032", lockWaitMs: 1000 },
          () => null,
        );
      };
      try {
        expect((await model().ask(ask(taskId))).ok).toBe(true);
        expect(afterSweep).toBe("0");
        expect(second?.kind).toBe("held");
        // A's step put its cost in and took nothing away: B is still on its way.
        expect(await taskRow(taskId)).toMatchObject({ spent_usd: "0.0003", held_usd: "0.00032" });
        // B's step takes away B's own hold.
        if (second?.kind !== "held") throw new Error("B was not held");
        await h.data.writeStep(
          {
            taskId,
            worker: "ornek-reader",
            workerVersion: null,
            kind: "model",
            verb: "asked",
            target: null,
            state: "ok",
            model: BASE,
            tokensIn: 100,
            tokensOut: 10,
            tokensCacheRead: null,
            tokensCacheWrite: null,
            tokensCacheWrite1h: null,
            costUsd: "0.0003",
            ms: 1,
            error: null,
            message: null,
            at: h.clock.now(),
          },
          { usd: "0.00032", sweptUpTo: second.sweptUpTo },
        );
        expect(await taskRow(taskId)).toMatchObject({ spent_usd: "0.0006", held_usd: "0" });
      } finally {
        await asOwner("delete from worker_beat where task_id = $1", [taskId]);
        await asOwner("update task set held_usd = 0 where id = $1", [taskId]);
      }
    });

    it("the sweep releasing another task's hold mid-call does not keep this call's hold", async () => {
      const taskId = await newTask({ budget: "100" });
      fake.count = 100; // worst case $0.00032
      fake.usage = { input_tokens: 100, output_tokens: 10 }; // $0.0003
      let other = "";
      let released: ReleasedHold[] = [];
      fake.during = async () => {
        // While this call is on its way: another task, whose runner is gone (no beat for two
        // minutes), and the sweep that releases its hold.
        other = await holding("2", { beat: "-2 minutes" });
        released = await h.data.releaseDeadHolds();
      };
      try {
        expect((await model().ask(ask(taskId))).ok).toBe(true);
        expect(released.map((r) => r.task)).toContain(other);
        expect(await heldOf(other)).toBe("0");
        // Only the other task's hold was released: this call's step takes its own back.
        expect(await taskRow(taskId)).toMatchObject({ spent_usd: "0.0003", held_usd: "0" });
      } finally {
        await asOwner("delete from worker_beat where worker = 'ornek-sweep'");
        await asOwner("update task set held_usd = 0 where id = $1", [taskId]);
      }
    });

    it("a hold the sweep released is put back when the billed call's step cannot be written", async () => {
      const taskId = await newTask({ budget: "100" });
      await asOwner(
        "insert into worker_beat (worker, task_id, state, at) values ('ornek-reader', $1, 'working', now() - interval '2 minutes')",
        [taskId],
      );
      fake.count = 100; // worst case $0.00032
      fake.during = async () => {
        await h.data.releaseDeadHolds();
      };
      const broken = {
        ...h.data,
        writeStep: async () => {
          throw new Error("ornek: the database went away");
        },
      } as Data;
      const wrapper = createModel({
        data: broken,
        provider: fake,
        cards: fakeCards({}),
        clock: h.clock,
        log: (l) => logs.push(l),
        stepRetryMs: [0, 0],
      });
      try {
        await expect(wrapper.ask(ask(taskId))).rejects.toThrow(/went away/);
        expect(await taskRow(taskId)).toMatchObject({ state: "failed", held_usd: "0.00032" });
      } finally {
        await asOwner("delete from worker_beat where task_id = $1", [taskId]);
        await asOwner("update task set held_usd = 0 where id = $1", [taskId]);
      }
    });
  });
});

// Last in the file: these leave a hold in a failed task, which the month's cap then counts.
describe("a billed reply whose step cannot be written", () => {
  it("is tried three times, logged first, and the task is failed with what was billed", async () => {
    const taskId = await newTask();
    fake.count = 100; // worst case $0.00032
    fake.usage = { input_tokens: 100, output_tokens: 10 };
    let tries = 0;
    const broken = {
      ...h.data,
      writeStep: async () => {
        tries += 1;
        throw new Error("ornek: the database went away");
      },
    } as Data;
    const wrapper = createModel({
      data: broken,
      provider: fake,
      cards: fakeCards({}),
      clock: h.clock,
      log: (l) => logs.push(l),
      stepRetryMs: [0, 0],
    });
    await expect(wrapper.ask(ask(taskId))).rejects.toThrow(/went away/);
    expect(fake.sent).toHaveLength(1);
    expect(tries).toBe(3);
    // What was billed is in the log before the step was tried.
    const billed = logs.findIndex((l) => /billed \(ornek-model-a: 100 in, 10 out/.test(l));
    const failed = logs.findIndex((l) => /was not written/.test(l));
    expect(billed).toBeGreaterThanOrEqual(0);
    expect(billed).toBeLessThan(failed);
    expect(logs.some((l) => /cost \$0\.0003$/.test(l))).toBe(true);
    // The task is not taken up again blindly: it is failed, says why, and its hold stays.
    const task = await taskRow(taskId);
    expect(task).toMatchObject({ state: "failed", spent_usd: "0", held_usd: "0.00032" });
    expect(task?.handover).toMatch(/step could not be written \(.*100 in, 10 out.*\$0\.0003\)/);
    expect(await stepsOf(taskId)).toEqual([]);
  });

  it("a write that fails once and then works: one step, nothing marked", async () => {
    const taskId = await newTask();
    let tries = 0;
    const flaky = {
      ...h.data,
      writeStep: (...args: Parameters<Data["writeStep"]>) => {
        tries += 1;
        if (tries === 1) return Promise.reject(new Error("ornek: a blip"));
        return h.data.writeStep(...args);
      },
    } as Data;
    const wrapper = createModel({
      data: flaky,
      provider: fake,
      cards: fakeCards({}),
      clock: h.clock,
      log: (l) => logs.push(l),
      stepRetryMs: [0, 0],
    });
    expect((await wrapper.ask(ask(taskId))).ok).toBe(true);
    expect(await stepsOf(taskId)).toHaveLength(1);
    expect((await taskRow(taskId))?.state).toBe("running");
  });

  it("a write whose COMMIT went through but whose answer was lost: the retry writes nothing and moves no other call's hold", async () => {
    const taskId = await newTask();
    // Call B of the same task is on its way, holding its worst case, while A answers.
    fake.during = async () => {
      await asOwner("update task set held_usd = held_usd + 0.01022 where id = $1", [taskId]);
    };
    let tries = 0;
    const lost = {
      ...h.data,
      writeStep: async (...args: Parameters<Data["writeStep"]>) => {
        tries += 1;
        const written = await h.data.writeStep(...args);
        if (tries === 1) throw new Error("ornek: the connection was reset after COMMIT");
        return written;
      },
    } as Data;
    const wrapper = createModel({
      data: lost,
      provider: fake,
      cards: fakeCards({}),
      clock: h.clock,
      log: (l) => logs.push(l),
      stepRetryMs: [0, 0],
    });
    const answer = await wrapper.ask(ask(taskId));
    expect(tries).toBe(2);
    expect(answer).toMatchObject({ ok: true, costUsd: "0.00014" });
    // One step, at one call's cost. B's hold is still there, whole.
    const steps = await asOwner<{
      n: number;
      seq: string;
      call_id: string | null;
      cost_usd: string;
    }>("select n, seq::text, call_id::text, cost_usd::text from run_step where task_id = $1", [
      taskId,
    ]);
    expect(steps).toHaveLength(1);
    expect(steps[0]?.call_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-/);
    expect(await taskRow(taskId)).toMatchObject({
      state: "running",
      spent_usd: "0.00014",
      held_usd: "0.01022",
    });
    // The retry answers with the step that was written.
    expect(answer.step).toMatchObject({ n: steps[0]?.n, seq: Number(steps[0]?.seq) });
    await asOwner("update task set held_usd = 0 where id = $1", [taskId]);
  });

  for (const swept of [false, true]) {
    it(`a step that was written, whose answer was lost, and the next tries fail: no markUnrecorded, nothing kept${swept ? ", also when the sweep had taken the hold" : ""}`, async () => {
      const taskId = await newTask();
      fake.count = 100; // worst case $0.00032
      if (swept) {
        // A beat two minutes old: the sweep at the start of the next call takes this call's hold.
        await asOwner(
          "insert into worker_beat (worker, task_id, state, at) values ('ornek-reader', $1, 'working', now() - interval '2 minutes')",
          [taskId],
        );
        fake.during = async () => {
          await h.data.releaseDeadHolds();
        };
      }
      let tries = 0;
      const away = {
        ...h.data,
        writeStep: async (...args: Parameters<Data["writeStep"]>) => {
          tries += 1;
          if (tries === 1) await h.data.writeStep(...args);
          throw new Error(
            tries === 1
              ? "ornek: the connection was reset after COMMIT"
              : "ornek: the database is away",
          );
        },
      } as Data;
      const wrapper = createModel({
        data: away,
        provider: fake,
        cards: fakeCards({}),
        clock: h.clock,
        log: (l) => logs.push(l),
        stepRetryMs: [0, 0],
      });
      try {
        const answer = await wrapper.ask(ask(taskId));
        expect(tries).toBe(3);
        expect(answer).toMatchObject({ ok: true, costUsd: "0.00014" });
        expect(await stepsOf(taskId)).toMatchObject([{ state: "ok", cost_usd: "0.00014" }]);
        // The step is there, so the task is not failed and no hold is kept for it.
        expect(await taskRow(taskId)).toMatchObject({
          state: "running",
          spent_usd: "0.00014",
          held_usd: "0",
        });
        const lines = await asOwner<{ action: string }>(
          "select action from audit where object = $1 order by id",
          [`task:${taskId}`],
        );
        expect(lines.map((l) => l.action)).toEqual(swept ? ["task.hold_released"] : []);
      } finally {
        await asOwner("delete from worker_beat where task_id = $1", [taskId]);
        await asOwner("update task set held_usd = 0 where id = $1", [taskId]);
      }
    });
  }

  it("each model call has an id of its own; a step that is not a model call has none", async () => {
    const taskId = await newTask();
    await model().ask(ask(taskId));
    await model().ask(ask(taskId));
    const over = await newTask({ budget: "0" });
    await model().ask(ask(over));
    const ids = await asOwner<{ kind: string; call_id: string | null }>(
      "select kind, call_id::text from run_step where task_id in ($1, $2) order by task_id = $2, n",
      [taskId, over],
    );
    expect(ids.map((s) => s.kind)).toEqual(["model", "model", "note"]);
    expect(ids[0]?.call_id).not.toBeNull();
    expect(ids[1]?.call_id).not.toBeNull();
    expect(ids[0]?.call_id).not.toBe(ids[1]?.call_id);
    expect(ids[2]?.call_id).toBeNull();
  });
});

// The other groups that write priced steps run here, after the tests above, because they share this
// file's month's cap. More such groups run in files of their own beside this one (task 3.3):
// model-loop.test.ts, model-reader.test.ts, model-sorter.test.ts, model-duzeltici.test.ts.
checkerTests();
answerTests();
askEngineTests();
tapTurnTests();
examTests();
sampleTests();
measureTests();
namedRunTests();
searchTests();
// Task H1b. It routes its own model for the "coordinate" job, so it runs after the others.
maskTests();
