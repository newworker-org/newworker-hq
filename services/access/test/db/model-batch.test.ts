// CA4: the batch door (src/model/batch.ts, src/data/batch.ts, model_batch in 0048), signed in as hq_access, with a
// fake provider and a fake batch door. Nothing here reaches the network, and no call is paid.
//
// It writes priced steps and owns a route and a price of its own, so it runs in a database of its own
// (OWN_DATABASE in vitest.config.ts), like model.test.ts.

import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createData, type Data } from "../../src/data/index.js";
import { BATCH_HOLD_LASTS } from "../../src/data/money.js";
import { type BatchLane, createBatchLane } from "../../src/model/batch.js";
import { type Answer, type Ask, createModel, type Queued } from "../../src/model/index.js";
import type {
  BatchDoor,
  BatchResultLine,
  ModelReply,
  ModelRequest,
} from "../../src/model/provider.js";
import { nodePool } from "../../src/platform/node.js";
import { FakeModel, fakeCards, providerError, reply } from "../support/model.js";
import { TestClock } from "../support/platform.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

const MODEL = "ornek-model-batch";
const NO_BATCH = "ornek-model-batch-none";
const JOB = "meet" as const;
const WORKER = "ornek-batch-reader";
const IBAN = "TR140000000123456789012345";

type Result = BatchResultLine["result"];

/** A batch door that keeps what it was sent and answers as the test says. Never the network. */
class FakeDoor implements BatchDoor {
  readonly made: { id: string; requests: { custom_id: string; params: ModelRequest }[] }[] = [];
  ended = false;
  fail: Error | null = null;
  /** The result of each request, by its custom id; a request with none succeeds with `text`. */
  results_: Map<string, Result | null> = new Map();
  usage = { input_tokens: 1000, output_tokens: 100 };
  text = (request: ModelRequest) => `Okundu: ${JSON.stringify(request.messages)}`;
  downloads = 0;
  /** A download that fails, as the network may. */
  failResults: Error | null = null;
  /** Holds a send until the test lets it go: a slow send. */
  slow: Promise<void> | null = null;

  async create(requests: { custom_id: string; params: ModelRequest }[]) {
    if (this.fail) throw this.fail;
    if (this.slow) await this.slow;
    const id = `msgbatch_ornek${this.made.length + 1}`;
    this.made.push({ id, requests });
    return { id };
  }
  async get(id: string) {
    return { id, ended: this.ended };
  }
  async results(id: string): Promise<BatchResultLine[]> {
    this.downloads += 1;
    if (this.failResults) throw this.failResults;
    const sent = this.made.find((m) => m.id === id);
    return (sent?.requests ?? []).flatMap((r) => {
      const given = this.results_.get(r.custom_id);
      if (given === null) return []; // no line at all
      const result: Result = given ?? {
        type: "succeeded",
        message: reply(r.params.model, this.usage, this.text(r.params)) as ModelReply,
      };
      return [{ custom_id: r.custom_id, result }];
    });
  }
}

let pool: ReturnType<typeof nodePool>;
let data: Data;
let fake: FakeModel;
let door: FakeDoor;
let lane: BatchLane;
let logs: string[];
let brain: string;
const clock = new TestClock();

const owner = <R extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  values: unknown[] = [],
) => asOwner<R>(sql, values, true);

const newTask = (budget = "5") =>
  data.startTask({
    brainId: brain,
    worker: WORKER,
    kind: "research",
    trigger: "hand",
    askedBy: null,
    budgetUsd: budget,
    dryRun: false,
  });

const model = (withLane = true) =>
  createModel({
    data,
    provider: fake,
    cards: fakeCards({ [WORKER]: {} }),
    clock,
    log: (l) => logs.push(l),
    ...(withLane ? { lane } : {}),
  });

const askOf = (taskId: string, content: string, target = "record:x batch 1/1"): Ask => ({
  job: JOB,
  task: { id: taskId, brainId: brain, worker: WORKER },
  target,
  messages: [{ role: "user", content }],
  maxTokens: 100,
  level: 2,
});

const stepsOf = (taskId: string) =>
  owner<{ state: string; cost_usd: string; call_id: string | null; error: string | null }>(
    "select state, cost_usd::text, call_id::text, error from run_step where task_id = $1 order by n",
    [taskId],
  );
const taskMoney = async (taskId: string) =>
  (
    await owner<{ held_usd: string; spent_usd: string }>(
      "select held_usd::text, spent_usd::text from task where id = $1",
      [taskId],
    )
  )[0];
const rowsOf = (taskId: string) =>
  owner<{ id: string; state: string; hold_usd: string; told_at: Date | null }>(
    "select id::text, state, hold_usd::text, told_at from model_batch where task_id = $1 order by created_at, id",
    [taskId],
  );
const queued = (a: Answer | Queued): a is Queued => "queued" in a;

beforeAll(async () => {
  pool = nodePool(ACCESS_URL, () => {});
  data = createData(pool);
  brain = (
    await owner<{ id: string }>(
      "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id",
      [unique("ornek-batch")],
    )
  )[0]?.id as string;
  await owner(
    "insert into model_route (job, model) values ($1, $2) on conflict (job) do update set model = excluded.model",
    [JOB, MODEL],
  );
  // $1 in, $10 out per million tokens; the batch door at half of that.
  await owner(
    `insert into model_price (model, valid_from, source, usd_in, usd_out, batch_percent)
     values ($1, '2026-11-01', 'https://ornek.example.com/prices', 1, 10, 50),
            ($2, '2026-11-01', 'https://ornek.example.com/prices', 1, 10, null)`,
    [MODEL, NO_BATCH],
  );
  await owner(
    "insert into budget (scope, usd) values ('month', '1000') on conflict (scope) do update set usd = excluded.usd",
  );
});
afterAll(async () => {
  await lane?.stop();
  await pool.end();
});
beforeEach(async () => {
  await lane?.stop();
  fake = new FakeModel(clock);
  door = new FakeDoor();
  logs = [];
  // A long window: the tests send by flush(), never by the timer.
  lane = createBatchLane({
    data,
    door,
    clock,
    log: (l) => logs.push(l),
    brains: [brain],
    windowMs: 3_600_000,
    checkSeconds: 0,
  });
});

/** Another loop process: its own lane (sending for no Brain unless told) and its own wrapper. */
const other = (brains: string[] = [], staleSeconds?: number) => {
  const otherLane = createBatchLane({
    data,
    door,
    clock,
    log: (l) => logs.push(l),
    brains,
    windowMs: 3_600_000,
    checkSeconds: 0,
    ...(staleSeconds === undefined ? {} : { staleSeconds }),
  });
  const otherModel = (d: Data = data) =>
    createModel({
      data: d,
      provider: fake,
      cards: fakeCards({ [WORKER]: {} }),
      clock,
      log: (l) => logs.push(l),
      lane: otherLane,
    });
  return { lane: otherLane, model: otherModel };
};

describe("the batch door (CA4)", () => {
  it("holds a request at the batch price, writes its row before it leaves, and sends nothing the normal way", async () => {
    const taskId = await newTask();
    fake.count = 1000;
    const first = await model().askInBatch(askOf(taskId, "Örnek sayfa."));
    expect(queued(first)).toBe(true);
    expect(fake.sent).toHaveLength(0);
    // Worst case at half price: (1,000 + 10%) x $0.5 + 100 x $5, per million = 0.00055 + 0.0005.
    expect((await taskMoney(taskId))?.held_usd).toBe("0.00105");
    const rows = await rowsOf(taskId);
    expect(rows).toMatchObject([{ state: "gathering", hold_usd: "0.00105" }]);
    expect(door.made).toHaveLength(0);
    await lane.flush();
    expect(door.made).toHaveLength(1);
    expect(door.made[0]?.requests.map((r) => r.custom_id)).toEqual([rows[0]?.id]);
    expect((await rowsOf(taskId))[0]?.state).toBe("open");
  });

  it("never sends a request again while it is out, also from a new lane after a restart", async () => {
    const taskId = await newTask();
    expect(queued(await model().askInBatch(askOf(taskId, "Örnek sayfa.")))).toBe(true);
    await lane.flush();
    // Asked again: still out.
    expect(queued(await model().askInBatch(askOf(taskId, "Örnek sayfa.")))).toBe(true);
    // A restart: a new lane and a new wrapper find the row.
    // The restarted lane sends for no Brain: what is out is still found.
    const again = createBatchLane({ data, door, clock, log: () => {}, checkSeconds: 0 });
    const asked = await createModel({
      data,
      provider: fake,
      cards: fakeCards({ [WORKER]: {} }),
      clock,
      log: () => {},
      lane: again,
    }).askInBatch(askOf(taskId, "Örnek sayfa."));
    expect(queued(asked)).toBe(true);
    await again.flush();
    await again.stop();
    expect(door.made).toHaveLength(1);
    expect(door.made[0]?.requests).toHaveLength(1);
    expect(await rowsOf(taskId)).toHaveLength(1);
    expect(fake.counted).toHaveLength(1);
  });

  it("many tasks share one batch", async () => {
    const tasks = await Promise.all([newTask(), newTask(), newTask()]);
    for (const t of tasks)
      expect(queued(await model().askInBatch(askOf(t, `Örnek ${t}`)))).toBe(true);
    await lane.flush();
    expect(door.made).toHaveLength(1);
    expect(door.made[0]?.requests).toHaveLength(3);
  });

  it("a request that succeeded costs its tokens at the batch price, once, and its reply has its values put back", async () => {
    const taskId = await newTask();
    const text = `Örnek Ali, IBAN ${IBAN}.`;
    expect(queued(await model().askInBatch(askOf(taskId, text)))).toBe(true);
    await lane.flush();
    expect(JSON.stringify(door.made[0]?.requests)).not.toContain(IBAN);
    door.ended = true;
    const answer = await model().askInBatch(askOf(taskId, text));
    if (queued(answer) || !answer.ok) throw new Error(`not answered: ${JSON.stringify(answer)}`);
    // 1,000 x $0.5 + 100 x $5 per million.
    expect(answer.costUsd).toBe("0.001");
    const t = answer.message.content[0];
    expect(t?.type === "text" && t.text).toContain(IBAN);
    const steps = await stepsOf(taskId);
    expect(steps).toMatchObject([{ state: "ok", cost_usd: "0.001" }]);
    expect(steps[0]?.call_id).toBe((await rowsOf(taskId))[0]?.id);
    expect(await taskMoney(taskId)).toEqual({ held_usd: "0", spent_usd: "0.001" });
    // Handed once, then told: the task has nothing waiting at the door, and a reply it could not use is not handed
    // again on every take. Asked again, it is a new request.
    expect((await rowsOf(taskId))[0]?.told_at).not.toBeNull();
    expect(await data.modelBatch.anyFor(taskId)).toBe(false);
    const twice = await model().askInBatch(askOf(taskId, text));
    expect(queued(twice)).toBe(true);
    expect(await rowsOf(taskId)).toHaveLength(2);
    expect(await stepsOf(taskId)).toHaveLength(1);
    expect(door.made).toHaveLength(1);
    // A second look at the ended batch settles nothing twice.
    await lane.poll();
    expect(await stepsOf(taskId)).toHaveLength(1);
  });

  for (const kind of ["errored", "expired", "canceled"] as const) {
    it(`a request that ${kind} counts as refused: cost 0, its hold goes, told once, then sent again`, async () => {
      const taskId = await newTask();
      expect(queued(await model().askInBatch(askOf(taskId, "Örnek.")))).toBe(true);
      await lane.flush();
      const id = (await rowsOf(taskId))[0]?.id as string;
      door.results_.set(
        id,
        kind === "errored"
          ? {
              type: "errored",
              error: {
                type: "error",
                error: { type: "overloaded_error", message: "Overloaded" },
                request_id: null,
              },
            }
          : { type: kind },
      );
      door.ended = true;
      const answer = await model().askInBatch(askOf(taskId, "Örnek."));
      if (queued(answer) || answer.ok) throw new Error("not a failure");
      expect(answer.why).toBe("failed");
      expect(answer.why === "failed" && answer.unbilled).toBe(true);
      expect(await stepsOf(taskId)).toMatchObject([{ state: "failed", cost_usd: "0" }]);
      expect(await taskMoney(taskId)).toEqual({ held_usd: "0", spent_usd: "0" });
      expect((await rowsOf(taskId))[0]).toMatchObject({ state: kind });
      // The next ask is a new call, with its own hold and row.
      expect(queued(await model().askInBatch(askOf(taskId, "Örnek.")))).toBe(true);
      expect(await rowsOf(taskId)).toHaveLength(2);
    });
  }

  it("a request with no result when its batch ended may have been billed: it costs its hold", async () => {
    const taskId = await newTask();
    expect(queued(await model().askInBatch(askOf(taskId, "Örnek.")))).toBe(true);
    await lane.flush();
    const row = (await rowsOf(taskId))[0];
    door.results_.set(row?.id as string, null);
    door.ended = true;
    await lane.poll();
    expect(await stepsOf(taskId)).toMatchObject([{ state: "failed", cost_usd: row?.hold_usd }]);
    expect((await rowsOf(taskId))[0]?.state).toBe("maybe_billed");
    expect((await taskMoney(taskId))?.spent_usd).toBe(row?.hold_usd);
  });

  it("a batch the provider refused is not sent: cost 0; one whose answer was lost may have been billed", async () => {
    const refusedTask = await newTask();
    expect(queued(await model().askInBatch(askOf(refusedTask, "Örnek.")))).toBe(true);
    door.fail = providerError(400, "invalid", "invalid_request_error");
    await lane.flush();
    expect((await rowsOf(refusedTask))[0]?.state).toBe("not_sent");
    expect(await taskMoney(refusedTask)).toEqual({ held_usd: "0", spent_usd: "0" });

    const lostTask = await newTask();
    expect(queued(await model().askInBatch(askOf(lostTask, "Örnek.")))).toBe(true);
    const hold = (await rowsOf(lostTask))[0]?.hold_usd;
    door.fail = new Error("socket hang up");
    await lane.flush();
    expect((await rowsOf(lostTask))[0]?.state).toBe("maybe_billed");
    expect(await taskMoney(lostTask)).toEqual({ held_usd: "0", spent_usd: hold });
  });

  it("a request gathering in a process that stopped was never sent: cost 0; one sending with no answer may have been billed", async () => {
    const gone = await newTask();
    const sending = await newTask();
    for (const t of [gone, sending]) {
      await owner(
        `insert into model_batch (id, task_id, target, model, hold_usd, swept_up_to, request_sha256, state, batch_key,
                                  created_at, sending_at)
         values ($1, $2, 't', $3, 0.5, 0, repeat('a', 64), $4, $5, now() - interval '1 hour',
                 case when $4 = 'sending' then now() - interval '1 hour' end)`,
        [
          randomUUID(),
          t,
          MODEL,
          t === gone ? "gathering" : "sending",
          t === gone ? null : randomUUID(),
        ],
      );
      await owner("update task set held_usd = 0.5 where id = $1", [t]);
    }
    await lane.poll();
    expect((await rowsOf(gone))[0]?.state).toBe("not_sent");
    expect(await taskMoney(gone)).toEqual({ held_usd: "0", spent_usd: "0" });
    expect((await rowsOf(sending))[0]?.state).toBe("maybe_billed");
    expect(await taskMoney(sending)).toEqual({ held_usd: "0", spent_usd: "0.5" });
  });

  it("the sweep leaves the holds of a task with a request out alone, up to 24 hours", async () => {
    const taskId = await newTask();
    expect(queued(await model().askInBatch(askOf(taskId, "Örnek.")))).toBe(true);
    await lane.flush();
    const held = (await taskMoney(taskId))?.held_usd;
    // The runner is gone: the task waits (queued, no lease) and was made long ago, with no step since.
    await owner(
      "update task set state = 'queued', lease_until = null, created_at = now() - interval '2 hours' where id = $1",
      [taskId],
    );
    await data.releaseDeadHolds();
    expect((await taskMoney(taskId))?.held_usd).toBe(held);
    // Out for longer than the batch door's day: the sweep takes it.
    expect(BATCH_HOLD_LASTS).toBe("24 hours");
    await owner("update model_batch set sent_at = now() - interval '25 hours' where task_id = $1", [
      taskId,
    ]);
    const released = await data.releaseDeadHolds();
    expect(released.map((r) => r.task)).toContain(taskId);
    expect((await taskMoney(taskId))?.held_usd).toBe("0");
    // When its batch ends after all, its step is written and takes no other hold.
    door.ended = true;
    await lane.poll();
    expect(await stepsOf(taskId)).toMatchObject([{ state: "ok", cost_usd: "0.001" }]);
    expect(await taskMoney(taskId)).toEqual({ held_usd: "0", spent_usd: "0.001" });
  });

  it("a request built again differently cannot take the reply: told, and sent again", async () => {
    const taskId = await newTask();
    expect(queued(await model().askInBatch(askOf(taskId, "Örnek bir.")))).toBe(true);
    await lane.flush();
    door.ended = true;
    const answer = await model().askInBatch(askOf(taskId, "Örnek iki."));
    expect(!queued(answer) && !answer.ok).toBe(true);
    expect((await rowsOf(taskId))[0]?.told_at).not.toBeNull();
    expect(queued(await model().askInBatch(askOf(taskId, "Örnek iki.")))).toBe(true);
  });

  it("with no lane, or a model with no batch price, it is a normal call", async () => {
    const plain = await newTask();
    const a = await model(false).askInBatch(askOf(plain, "Örnek."));
    expect(!queued(a) && a.ok).toBe(true);
    expect(fake.sent).toHaveLength(1);

    await owner("update model_route set model = $1 where job = $2", [NO_BATCH, JOB]);
    try {
      const priced = await newTask();
      const b = await model().askInBatch(askOf(priced, "Örnek."));
      expect(!queued(b) && b.ok).toBe(true);
      expect(fake.sent).toHaveLength(2);
      expect(await rowsOf(priced)).toHaveLength(0);
    } finally {
      await owner("update model_route set model = $1 where job = $2", [MODEL, JOB]);
    }
  });

  it("a lane that sends for no Brain still settles what is out, and never sends it again the normal way", async () => {
    const taskId = await newTask();
    expect(queued(await model().askInBatch(askOf(taskId, "Örnek sayfa.")))).toBe(true);
    await lane.flush();
    // The Brain leaves the list; the loop starts again with a lane that only looks.
    const off = other();
    expect(off.lane.sends).toBe(false);
    expect(queued(await off.model().askInBatch(askOf(taskId, "Örnek sayfa.")))).toBe(true);
    expect(
      queued((await off.model().fromBatch(askOf(taskId, "Örnek sayfa."))) as Answer | Queued),
    ).toBe(true);
    expect(fake.sent).toHaveLength(0);
    // The batch ends: the lane that only looks settles it, and the task gets its reply.
    door.ended = true;
    await off.lane.poll();
    expect(await stepsOf(taskId)).toMatchObject([{ state: "ok", cost_usd: "0.001" }]);
    const answer = await off.model().askInBatch(askOf(taskId, "Örnek sayfa."));
    expect(!queued(answer) && answer.ok).toBe(true);
    expect(fake.sent).toHaveLength(0);
    // A new target of that Brain goes the normal way.
    const plain = await off.model().askInBatch(askOf(taskId, "Örnek iki.", "record:x batch 2/2"));
    expect(!queued(plain) && plain.ok).toBe(true);
    expect(fake.sent).toHaveLength(1);
    expect(door.made).toHaveLength(1);
    await off.lane.stop();
  });

  it("a slow send is not counted lost; a send whose rows were settled meanwhile says so", async () => {
    const taskId = await newTask();
    expect(queued(await model().askInBatch(askOf(taskId, "Örnek.")))).toBe(true);
    let go = () => {};
    door.slow = new Promise<void>((r) => {
      go = r;
    });
    const sending = lane.flush();
    // Waited for, and no fixed time: on a busy machine the send takes longer than any number written here.
    await expect.poll(async () => (await rowsOf(taskId))[0]?.state).toBe("sending");
    // This process's own look, with any stale limit, leaves its send alone.
    const quick = createBatchLane({ data, door, clock, log: () => {}, staleSeconds: 0 });
    await lane.poll();
    expect((await rowsOf(taskId))[0]?.state).toBe("sending");
    // The stale limit is well above the longest send.
    const { BATCH_STALE_SECONDS } = await import("../../src/model/batch.js");
    expect(BATCH_STALE_SECONDS).toBe(1800);
    // Another process, told to count it lost at once, settles it; the send's answer then finds no row to open.
    await quick.poll();
    expect((await rowsOf(taskId))[0]?.state).toBe("maybe_billed");
    go();
    await sending;
    expect(
      logs.some((l) => l.startsWith("ALARM: batch msgbatch_ornek1 was sent with 1 requests but 0")),
    ).toBe(true);
  });

  it("two runners of one task send its request once: the database refuses the second row", async () => {
    const taskId = await newTask();
    const row = {
      taskId,
      target: "t",
      model: MODEL,
      workerVersion: null,
      hold: { usd: "0.1", sweptUpTo: "0" },
      requestSha256: "a".repeat(64),
    };
    expect(await data.modelBatch.addRequest({ ...row, id: randomUUID() })).toBe(true);
    expect(await data.modelBatch.addRequest({ ...row, id: randomUUID() })).toBe(false);

    // A second runner that did not see the first one's row (its look came first) is refused by the index: it waits,
    // and its hold goes at 0.
    const both = await newTask();
    const first = await model().askInBatch(askOf(both, "Örnek."));
    expect(queued(first)).toBe(true);
    const blind: Data = {
      ...data,
      modelBatch: { ...data.modelBatch, latestOf: async () => null },
    };
    const second = other([brain]);
    const late = await second.model(blind).askInBatch(askOf(both, "Örnek."));
    expect(queued(late)).toBe(true);
    expect(await rowsOf(both)).toHaveLength(1);
    expect(await stepsOf(both)).toMatchObject([{ state: "skipped", cost_usd: "0" }]);
    expect((await taskMoney(both))?.held_usd).toBe((await rowsOf(both))[0]?.hold_usd);
    await lane.flush();
    await second.lane.flush();
    expect(door.made.flatMap((m) => m.requests)).toHaveLength(1);
    await second.lane.stop();
  });

  it("a reply that cannot be downloaded now leaves the task waiting, not failed; a batch is downloaded once", async () => {
    const tasks = [await newTask(), await newTask()];
    for (const t of tasks) expect(queued(await model().askInBatch(askOf(t, "Örnek.")))).toBe(true);
    await lane.flush();
    door.ended = true;
    await lane.poll();
    // A restart: the replies are not in memory, and the provider does not answer.
    const again = other([brain]);
    door.failResults = new Error("socket hang up");
    const waiting = await again.model().askInBatch(askOf(tasks[0] as string, "Örnek."));
    expect(queued(waiting)).toBe(true);
    expect((await rowsOf(tasks[0] as string))[0]).toMatchObject({
      state: "succeeded",
      told_at: null,
    });
    expect(logs.some((l) => l.includes("could not be read"))).toBe(true);
    // The provider answers again: one download serves both tasks, and nothing is kept once both read.
    door.failResults = null;
    const before = door.downloads;
    for (const t of tasks) {
      const got = await again.model().askInBatch(askOf(t, "Örnek."));
      expect(!queued(got) && got.ok).toBe(true);
    }
    expect(door.downloads - before).toBe(1);
    expect(again.lane.kept()).toBe(0);
    expect(fake.sent).toHaveLength(0);
    await again.lane.stop();
  });

  it("an ended request is not told to a task that stopped, nor to another take of it", async () => {
    const taskId = await newTask();
    expect(queued(await model().askInBatch(askOf(taskId, "Örnek.")))).toBe(true);
    await lane.flush();
    door.ended = true;
    await lane.poll();
    const attempts = (
      await owner<{ attempts: number }>("select attempts from task where id = $1", [taskId])
    )[0]?.attempts as number;
    const asked = askOf(taskId, "Örnek.");
    const stale = await model().askInBatch({
      ...asked,
      task: { ...asked.task, attempts: attempts + 1 },
    });
    expect(!queued(stale) && !stale.ok && stale.why).toBe("task_not_running");
    await owner("update task set state = 'queued', lease_until = null where id = $1", [taskId]);
    const stopped = await model().askInBatch(asked);
    expect(!queued(stopped) && !stopped.ok && stopped.why).toBe("task_not_running");
    expect((await rowsOf(taskId))[0]?.told_at).toBeNull();
  });

  it("a reply that came back while its Brain holds level 3 back waits untold, and is read when the switch is lifted", async () => {
    const taskId = await newTask();
    const asked = { ...askOf(taskId, "Örnek."), level: 3 as const };
    expect(queued(await model().askInBatch(asked))).toBe(true);
    await lane.flush();
    door.ended = true;
    await lane.poll();
    await owner("update brain set hold_level3 = true where id = $1", [brain]);
    try {
      expect(queued(await model().askInBatch(asked))).toBe(true);
      expect((await rowsOf(taskId))[0]).toMatchObject({ state: "succeeded", told_at: null });
    } finally {
      await owner("update brain set hold_level3 = false where id = $1", [brain]);
    }
    const answer = await model().askInBatch(asked);
    expect(!queued(answer) && answer.ok).toBe(true);
    expect(await rowsOf(taskId)).toHaveLength(1);
    expect(door.made).toHaveLength(1);
    expect(fake.sent).toHaveLength(0);
    expect(await stepsOf(taskId)).toMatchObject([{ state: "ok", cost_usd: "0.001" }]);
  });

  it("a request over a cap is not held or sent", async () => {
    const taskId = await newTask("0.0001");
    const answer = await model().askInBatch(askOf(taskId, "Örnek."));
    expect(!queued(answer) && !answer.ok && answer.why).toBe("cap");
    expect(await rowsOf(taskId)).toHaveLength(0);
    await lane.flush();
    expect(door.made).toHaveLength(0);
  });
});
