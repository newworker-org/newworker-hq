// Task E7a: a money cap on a whole run (src/data/runs.ts, src/model/index.ts, src/work/run.ts),
// with the fake model. Nothing here reaches the network. Made-up names only.
//
// A run counts every call in the database while it is open, and the month's cap is owned by
// model.test.ts: so, like loop.ts, this is not a test file of its own. model.test.ts calls
// namedRunTests(), and these run one after the other with its other tests. Each test closes any
// run it opened, so no later test runs inside one.

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { engineAsk } from "../../src/cli/engine-ask.js";
import { engineCheck } from "../../src/cli/engine-check.js";
import { engineExam } from "../../src/cli/engine-exam.js";
import { engineMeasure } from "../../src/cli/engine-measure.js";
import { engineRead } from "../../src/cli/engine-read.js";
import { engineRun } from "../../src/cli/engine-run.js";
import { createData, type Data } from "../../src/data/index.js";
import { MONTH_LOCK } from "../../src/data/money.js";
import { type Ask, createModel } from "../../src/model/index.js";
import { nodePool } from "../../src/platform/node.js";
import type { DbPool } from "../../src/platform/types.js";
import { type Handler, stopIfNotTaken, tick } from "../../src/work/run.js";
import { FakeModel, fakeCards } from "../support/model.js";
import { TestClock } from "../support/platform.js";
import { ACCESS_URL, asOwner, OWNER_URL, unique } from "./support.js";

const RUN_MODEL = "ornek-model-run";
const JOB = "meet";

export function namedRunTests() {
  describe("a money cap on a whole run (E7a)", () => {
    let pool: ReturnType<typeof nodePool>;
    let data: Data;
    let fake: FakeModel;
    let logs: string[];
    const clock = new TestClock();
    let brainA: string;
    let brainB: string;

    async function newBrain() {
      const rows = await asOwner<{ id: string }>(
        "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id",
        [unique("ornek-run")],
      );
      return rows[0]?.id ?? "";
    }

    async function newTask(options: { brainId?: string; worker?: string; budget?: string } = {}) {
      return data.startTask({
        brainId: options.brainId ?? brainA,
        worker: options.worker ?? "ornek-run-reader",
        kind: "research",
        trigger: "hand",
        askedBy: null,
        budgetUsd: options.budget ?? "5",
        dryRun: false,
      });
    }

    const model = (d: Data = data) =>
      createModel({
        data: d,
        provider: fake,
        cards: fakeCards({}),
        clock,
        log: (l) => logs.push(l),
      });

    const ask = (taskId: string, brainId = brainA, worker = "ornek-run-reader"): Ask => ({
      job: JOB,
      task: { id: taskId, brainId, worker },
      target: "ornek:run",
      messages: [{ role: "user", content: "Örnek." }],
      maxTokens: 1,
    });

    const auditOf = (action: string) =>
      asOwner<{ object: string }>(
        "select object from audit where action = $1 and id > (select max(id) from audit where action = 'run.opened')",
        [action],
      );

    async function monthCap(usd: string) {
      await asOwner(
        "insert into budget (scope, usd) values ('month', $1) on conflict (scope) do update set usd = excluded.usd",
        [usd],
      );
    }

    /**
     * Opens a run whose cap is "room" dollars above what other tests' calls hold now (holds
     * that no sweep may take yet), so a test's numbers are its own.
     */
    async function open(room: string, name = unique("ornek").replace(/[^a-z0-9-]/g, "")) {
      await data.releaseDeadHolds();
      const probe = await data.startRun({ name, capUsd: "1", personId: null, lockWaitMs: 5_000 });
      if (probe.kind !== "opened") throw new Error(`no run: ${JSON.stringify(probe)}`);
      const base = probe.run.heldUsd;
      await data.stopRun({ personId: null, lockWaitMs: 5_000 });
      const cap = await asOwner<{ usd: string }>(
        "select trim_scale($1::numeric + $2::numeric)::text as usd",
        [base, room],
      );
      const opened = await data.startRun({
        name,
        capUsd: cap[0]?.usd ?? room,
        personId: null,
        lockWaitMs: 5_000,
      });
      if (opened.kind !== "opened") throw new Error(`no run: ${JSON.stringify(opened)}`);
      return { name, base, cap: cap[0]?.usd ?? room };
    }

    /**
     * A data module whose work waits 300 ms after it read the money spent and held (spendOf),
     * before it goes on: so two calls read the money at the same moment unless a lock keeps the
     * second out. A pool of its own, so no other test's connection is slowed.
     */
    function slowData() {
      const own = nodePool(ACCESS_URL, () => {});
      const slow: DbPool = {
        connect: async () => {
          const client = await own.connect();
          return {
            query: (async (sql: string, values?: unknown[]) => {
              const result = await client.query(sql, values);
              if (sql.includes("greatest(t.spent_usd")) {
                await new Promise((r) => setTimeout(r, 300));
              }
              return result;
            }) as typeof client.query,
            release: (destroy?: boolean) => client.release(destroy),
          };
        },
      };
      return { racing: createData(slow), end: () => own.end() };
    }

    /** Marks the open run full, as a refusal by its cap does. */
    const markFull = (name: string) =>
      asOwner("insert into audit (action, object, detail) values ('run.full', $1, '{}')", [
        `run:${name}`,
      ]);

    beforeAll(async () => {
      pool = nodePool(ACCESS_URL, () => {});
      data = createData(pool);
      brainA = await newBrain();
      brainB = await newBrain();
      await asOwner(
        "insert into model_route (job, model) values ($1, $2) on conflict (job) do update set model = excluded.model",
        [JOB, RUN_MODEL],
      );
      // 10,000 dollars per million tokens: one cent a token, so the sums read by eye.
      await asOwner(
        `insert into model_price (model, valid_from, source, usd_in, usd_out, usd_cache_read, usd_cache_write, usd_cache_write_1h)
         values ($1, '2026-11-01', 'https://ornek.example.com/prices', 10000, 10000, 0.1, 1.25, 2)`,
        [RUN_MODEL],
      );
      await monthCap("1000");
    });
    afterAll(() => pool.end());
    beforeEach(() => {
      fake = new FakeModel(clock);
      // Worst case: 10 counted + 10 percent = 11 in, and 1 out: 12 cents. A reply costs 6 cents.
      fake.count = 10;
      fake.usage = { input_tokens: 5, output_tokens: 1 };
      logs = [];
    });
    afterEach(async () => {
      await data.stopRun({ personId: null, lockWaitMs: 5_000 });
      await monthCap("1000");
    });

    it("a call outside an open run is not counted; one inside is, whatever its Brain", async () => {
      const before = await newTask();
      expect((await model().ask(ask(before))).ok).toBe(true);
      const { name } = await open("5");
      expect((await data.openRun())?.spentUsd).toBe("0");
      const inB = await newTask({ brainId: brainB, worker: "ornek-run-other" });
      expect((await model().ask(ask(inB, brainB, "ornek-run-other"))).ok).toBe(true);
      expect((await model().ask(ask(await newTask()))).ok).toBe(true);
      const run = await data.runReport(name);
      expect(run).toMatchObject({ name, open: true, spentUsd: "0.12", warned: false, full: false });
    });

    it("says so exactly once when it passes 80 percent, as a step and a line the command prints", async () => {
      const { name, base } = await open("0.3");
      // The sums below are this test's own only when no other call holds money now.
      expect(base).toBe("0");
      // Spent before each call, plus its worst case of 0.12: 0.12, 0.18, 0.24 (80 percent), 0.30.
      const tasks = await Promise.all([1, 2, 3, 4].map(() => newTask()));
      for (const t of tasks) expect((await model().ask(ask(t))).ok).toBe(true);
      expect(await auditOf("run.warned")).toEqual([{ object: `run:${name}` }]);
      const flagged = await asOwner<{ task_id: string; error: string }>(
        "select task_id, error from run_step where verb = 'flagged' and task_id = any($1::uuid[])",
        [tasks],
      );
      expect(flagged).toHaveLength(1);
      expect(flagged[0]?.task_id).toBe(tasks[2]);
      expect(flagged[0]?.error).toMatch(
        new RegExp(`^the run "${name}" passed 80 percent of its cap`),
      );
      expect(logs.filter((l) => /passed 80 percent/.test(l))).toHaveLength(1);
      expect((await data.runReport(name))?.warned).toBe(true);
      expect(fake.sent).toHaveLength(4);
    });

    it("refuses at 100 percent before any request is sent, and every call after that too", async () => {
      const { name } = await open("0.18");
      expect((await model().ask(ask(await newTask()))).ok).toBe(true); // 0.06 spent
      // 0.06 + 0.12 = 0.18: fits. Then 0.12 + 0.12 = 0.24 does not: counted, not sent.
      expect((await model().ask(ask(await newTask()))).ok).toBe(true);
      const over = await newTask();
      const refused = await model().ask(ask(over));
      expect(refused).toMatchObject({ ok: false, why: "cap" });
      expect(refused.ok ? "" : refused.reason).toMatch(
        /^run cap reached: the run ".*" has a cap of/,
      );
      expect(fake.sent).toHaveLength(2);
      expect(await auditOf("run.full")).toEqual([{ object: `run:${name}` }]);
      const item = await asOwner<{ payload: Record<string, unknown> }>(
        "select payload from queue_item where task_id = $1 and kind = 'spend'",
        [over],
      );
      expect(item[0]?.payload).toMatchObject({ cap: "named_run", run: name });
      expect(
        (await asOwner<{ state: string }>("select state from task where id = $1", [over]))[0]
          ?.state,
      ).toBe("stopped");

      // Full now: a call that would fit the 0.06 left is refused too, before it is even counted.
      fake = new FakeModel(clock);
      fake.count = 0;
      const after = await model().ask({ ...ask(await newTask()), maxTokens: 1 });
      expect(after).toMatchObject({ ok: false, why: "cap" });
      expect(after.ok ? "" : after.reason).toMatch(/^run cap reached: the run ".*" is full/);
      expect(fake.counted).toHaveLength(0);
      expect(fake.sent).toHaveLength(0);
      expect(await data.runReport(name)).toMatchObject({ spentUsd: "0.12", full: true });
    });

    it("two calls racing for the last dollars, in two tasks: one passes, one is refused", async () => {
      await open("0.12"); // room for one worst case
      // Each piece of work waits a while after it read the money spent and held, before it holds
      // its own worst case. Only the month's lock keeps the second from reading in that while.
      const { racing, end } = slowData();
      try {
        const [a, b] = await Promise.all([newTask(), newTask()]);
        const answers = await Promise.all([model(racing).ask(ask(a)), model(racing).ask(ask(b))]);
        expect(answers.filter((x) => x.ok)).toHaveLength(1);
        const no = answers.find((x) => !x.ok);
        expect(no).toMatchObject({ ok: false, why: "cap" });
        expect(no?.ok ? "" : no?.reason).toMatch(/^run cap reached/);
        expect(fake.sent).toHaveLength(1);
      } finally {
        await end();
      }
    });

    it("a closed run counts nothing more, and its cap no longer acts", async () => {
      const { name } = await open("0.12");
      expect((await model().ask(ask(await newTask()))).ok).toBe(true);
      const closed = await data.stopRun({ personId: null, lockWaitMs: 5_000 });
      expect(closed).toMatchObject({ kind: "closed", run: { open: false, spentUsd: "0.06" } });
      // Two more calls would pass the closed run's cap: they go, and the run does not see them.
      expect((await model().ask(ask(await newTask()))).ok).toBe(true);
      expect((await model().ask(ask(await newTask()))).ok).toBe(true);
      expect(await data.runReport(name)).toMatchObject({
        open: false,
        spentUsd: "0.06",
        heldUsd: "0",
      });
      expect(await data.openRun()).toBeNull();
    });

    it("the month's cap still acts inside a run", async () => {
      await open("100");
      const month = await asOwner<{ usd: string }>(
        `select (coalesce(sum(cost_usd), 0) + 0.05)::text as usd from run_step
          where at >= date_trunc('month', $1::timestamptz) and at < date_trunc('month', $1::timestamptz) + interval '1 month'`,
        [clock.now()],
      );
      await monthCap(month[0]?.usd ?? "0"); // room for 5 cents: less than one worst case
      const answer = await model().ask(ask(await newTask()));
      expect(answer).toMatchObject({ ok: false, why: "cap" });
      expect(answer.ok ? "" : answer.reason).toMatch(
        /^the month's cap(, less every Brain's Ask reserve,)? of .* would be passed/,
      );
      expect(fake.sent).toHaveLength(0);
      expect((await data.openRun())?.full).toBe(false);
    });

    it("the money of a call on its way counts: its hold is in the run while it is sent", async () => {
      const { name, base } = await open("5");
      let seen = "";
      fake.during = async () => {
        seen = (await data.runReport(name))?.heldUsd ?? "";
      };
      expect((await model().ask(ask(await newTask()))).ok).toBe(true);
      expect(Number(seen) - Number(base)).toBeCloseTo(0.12, 12);
      expect(await data.runReport(name)).toMatchObject({ spentUsd: "0.06", heldUsd: base });
    });

    it("a call on its way holds room the next call cannot take", async () => {
      await open("0.18");
      let second: unknown = null;
      fake.during = async () => {
        fake.during = null;
        second = await model().ask(ask(await newTask()));
      };
      expect((await model().ask(ask(await newTask()))).ok).toBe(true);
      expect(second).toMatchObject({ ok: false, why: "cap" });
      expect(fake.sent).toHaveLength(1);
    });

    it("the 80 percent line is written once also when two calls pass 80 percent at the same moment", async () => {
      const { name, base } = await open("1");
      expect(base).toBe("0");
      // 0.72 spent: each call's worst case of 0.12 takes the run to 84 percent, and both fit.
      const before = await newTask();
      await asOwner(
        `insert into run_step (task_id, n, brain_id, worker, kind, verb, cost_usd)
         values ($1, 1, $2, 'ornek-run-reader', 'model', 'asked', 0.72)`,
        [before, brainA],
      );
      const { racing, end } = slowData();
      try {
        const [a, b] = await Promise.all([newTask(), newTask()]);
        const answers = await Promise.all([model(racing).ask(ask(a)), model(racing).ask(ask(b))]);
        expect(answers.map((x) => x.ok)).toEqual([true, true]);
        expect(await auditOf("run.warned")).toEqual([{ object: `run:${name}` }]);
        const flagged = await asOwner(
          "select 1 from run_step where verb = 'flagged' and task_id = any($1::uuid[])",
          [[a, b]],
        );
        expect(flagged).toHaveLength(1);
      } finally {
        await end();
      }
    });

    it("holds kept for billed calls with no step before the run opened are left out; ones kept during it count", async () => {
      const kept = async () => {
        const id = await newTask();
        await asOwner("update task set state = 'failed', held_usd = 0.5 where id = $1", [id]);
        await asOwner(
          "insert into audit (action, object, detail) values ('task.unrecorded', $1, $2::jsonb)",
          [`task:${id}`, JSON.stringify({ held_usd: "0.5", kept_usd: "0.5" })],
        );
        return id;
      };
      const tasks: string[] = [];
      try {
        const { name, base } = await open("5");
        tasks.push(await kept()); // kept while this run is open: money of this run
        const during = (await data.runReport(name))?.heldUsd ?? "";
        expect(Number(during) - Number(base)).toBeCloseTo(0.5, 12);
        await data.stopRun({ personId: null, lockWaitMs: 5_000 });
        // The next run opens after that hold was kept: it is money spent before it.
        const next = await open("5");
        expect(next.base).toBe(base);
        expect((await data.openRun())?.heldUsd).toBe(base);
      } finally {
        for (const id of tasks) await asOwner("update task set held_usd = 0 where id = $1", [id]);
      }
    });

    it("start and stop wait for the month's lock, so a run never opens or closes inside a reservation", async () => {
      const other = new pg.Client({ connectionString: OWNER_URL });
      await other.connect();
      try {
        await other.query("begin");
        await other.query("select pg_advisory_xact_lock($1)", [MONTH_LOCK]);
        const name = unique("ornek").replace(/[^a-z0-9-]/g, "");
        const started = await data.startRun({ name, capUsd: "1", personId: null, lockWaitMs: 300 });
        expect(started).toMatchObject({ kind: "refused", why: expect.stringMatching(/in use/) });
        expect(await data.openRun()).toBeNull();
        await other.query("commit");
        expect(
          (await data.startRun({ name, capUsd: "1", personId: null, lockWaitMs: 300 })).kind,
        ).toBe("opened");
        await other.query("begin");
        await other.query("select pg_advisory_xact_lock($1)", [MONTH_LOCK]);
        const stopped = await data.stopRun({ personId: null, lockWaitMs: 300 });
        expect(stopped).toMatchObject({ kind: "refused", why: expect.stringMatching(/in use/) });
        expect((await data.openRun())?.name).toBe(name);
        await other.query("commit");
      } finally {
        await other.end();
      }
    });

    describe("the commands that queue a task and run it", () => {
      const env = { ACCESS_DATABASE_URL: ACCESS_URL, HQ_MODEL_KEY: "sk-ant-ornek-test-key" };
      const RECORD = "00000000-0000-4000-8000-00000000e7a0";
      const queuedSince = (since: Date) =>
        asOwner<{ worker: string }>(
          `select worker from task where worker in ('reader', 'checker', 'answerer')
             and created_at >= $1`,
          [since],
        );

      it("engine:read, engine:check and engine:ask queue nothing while the run is full", async () => {
        const { name } = await open("5");
        await markFull(name);
        const since = new Date(Date.now() - 1_000);
        const runs: [string, () => Promise<number>, string[]][] = [];
        for (const [label, run] of [
          [
            "read",
            (s: (l: string) => void) => engineRead(env, [RECORD], s, { provider: () => fake }),
          ],
          [
            "check",
            (s: (l: string) => void) =>
              engineCheck(env, [RECORD, "--brain", "ornek-none"], s, () => fake),
          ],
          ["ask", (s: (l: string) => void) => engineAsk(env, ["Örnek soru?"], s, () => fake)],
        ] as const) {
          const said: string[] = [];
          runs.push([label, () => run((l) => said.push(l)), said]);
        }
        for (const [label, run, said] of runs) {
          expect([label, await run()]).toEqual([label, 1]);
          expect(said[0]).toMatch(/^run cap reached/);
          expect(said).toContain("Nothing was queued.");
        }
        expect(await queuedSince(since)).toEqual([]);
        expect(fake.counted).toHaveLength(0);
        expect(fake.sent).toHaveLength(0);
      });

      it("a task queued just before the run filled is stopped, not left queued to run later", async () => {
        const worker = unique("ornek-runner");
        await asOwner(
          "insert into worker_card (worker, n, card, status) values ($1, 1, $2::jsonb, 'current')",
          [worker, JSON.stringify({ worker, job: JOB, budget: { usd: "1", seconds: 10 } })],
        );
        const rows = await asOwner<{ id: string }>(
          `insert into task (brain_id, worker, kind, trigger, budget_usd, state)
           values ($1, $2, 'research', 'hand', 1, 'queued') returning id`,
          [brainA, worker],
        );
        const id = rows[0]?.id ?? "";
        const { name } = await open("5");
        await markFull(name);
        const loop = {
          data,
          provider: fake,
          clock,
          log: (l: string) => logs.push(l),
          handlers: { [worker]: (async () => ({ handover: "never" })) as Handler },
        };
        const done = await tick(loop, id);
        await stopIfNotTaken(data, id, done);
        const row = await asOwner<{ state: string; handover: string; attempts: number }>(
          "select state, handover, attempts from task where id = $1",
          [id],
        );
        expect(row[0]).toMatchObject({ state: "stopped", attempts: 0 });
        expect(row[0]?.handover).toMatch(/^run cap reached/);
      });
    });

    describe("the worker loop", () => {
      async function newWorker(card: Record<string, unknown>) {
        const name = unique("ornek-runner");
        await asOwner(
          "insert into worker_card (worker, n, card, status) values ($1, 1, $2::jsonb, 'current')",
          [
            name,
            JSON.stringify({
              worker: name,
              budget: { usd: "1", seconds: 10 },
              starts_on: ["hand"],
              keep_messages: false,
              ...card,
            }),
          ],
        );
        return name;
      }
      async function queued(worker: string) {
        const rows = await asOwner<{ id: string }>(
          `insert into task (brain_id, worker, kind, trigger, budget_usd, state)
           values ($1, $2, 'research', 'hand', 1, 'queued') returning id`,
          [brainA, worker],
        );
        return rows[0]?.id ?? "";
      }
      const taskOf = async (id: string) =>
        (
          await asOwner<{ state: string; attempts: number; handover: string | null }>(
            "select state, attempts, handover from task where id = $1",
            [id],
          )
        )[0];
      const twice: Handler = async (_t, _c, tools) => {
        for (let i = 0; i < 2; i++) {
          await tools.ask({ messages: [{ role: "user", content: "Örnek." }], maxTokens: 1 });
        }
        return { handover: "Örnek: asked twice." };
      };
      const noModel: Handler = async (_t, _c, tools) => {
        await tools.step({ verb: "merged", kind: "action" });
        return { handover: "Örnek: no model." };
      };
      const loop = (handlers: Record<string, Handler>) => ({
        data,
        provider: fake,
        clock,
        log: (l: string) => logs.push(l),
        handlers,
        settleMs: 2_000,
        stepRetryMs: [0, 0],
      });

      it("stops taking tasks of workers that call a model once the cap refused a call; nothing is lost", async () => {
        const asker = await newWorker({ job: JOB });
        const plain = await newWorker({});
        await open("0.17"); // the second call of the first task does not fit: 0.06 + 0.12
        const first = await queued(asker);
        const second = await queued(asker);
        const free = await queued(plain);

        const ran = await tick(loop({ [asker]: twice }), first);
        expect(ran).toMatchObject({ kind: "ran", state: "stopped" });
        expect((await taskOf(first))?.handover).toMatch(/^Stopped: run cap reached/);
        expect(fake.sent).toHaveLength(1);

        // The next task of a worker that calls a model is not taken, and not touched.
        const idle = await tick(loop({ [asker]: twice, [plain]: noModel }), second);
        expect(idle).toMatchObject({ kind: "idle" });
        expect(idle.kind === "idle" ? idle.why : "").toMatch(
          /^run cap reached: the run ".*" has \$/,
        );
        expect(await taskOf(second)).toMatchObject({ state: "queued", attempts: 0 });
        expect(fake.sent).toHaveLength(1);
        // A worker that calls no model still runs.
        expect(await tick(loop({ [asker]: twice, [plain]: noModel }), free)).toMatchObject({
          kind: "ran",
          state: "done",
        });

        // When the run is stopped, the task that waited runs, and nothing of the first is gone.
        await data.stopRun({ personId: null, lockWaitMs: 5_000 });
        expect(await tick(loop({ [asker]: twice }), second)).toMatchObject({ state: "done" });
        expect(fake.sent).toHaveLength(3);
        const kept = await asOwner<{ n: number }>("select n from run_step where task_id = $1", [
          first,
        ]);
        expect(kept.length).toBeGreaterThanOrEqual(3); // asked, skipped, stopped
      });

      it("with no run open, a tick is idle as before, with no reason", async () => {
        const asker = await newWorker({ job: JOB });
        expect(await tick(loop({ [asker]: twice }))).toEqual({ kind: "idle" });
      });
    });

    describe("pnpm engine:run", () => {
      const env = { ACCESS_DATABASE_URL: ACCESS_URL };
      const runsFile = () => {
        const dir = mkdtempSync(join(tmpdir(), "ornek-runs-"));
        const file = join(dir, "runs.yaml");
        writeFileSync(file, "runs:\n  ornek-proof: 0.3\n");
        return file;
      };

      it("start, show, stop: spent, held, cap and percent, and one run at a time", async () => {
        const file = runsFile();
        const said: string[] = [];
        const say = (l: string) => said.push(l);
        await data.releaseDeadHolds();
        expect(await engineRun(env, ["start", "ornek-proof"], say, { runsFile: file })).toBe(0);
        expect(said).toContain("The run is open.");
        expect(said).toContain("  cap:     $0.3");
        const run = await data.openRun();
        const held = run?.heldUsd ?? "";
        expect((await model().ask(ask(await newTask()))).ok).toBe(true);

        said.length = 0;
        expect(await engineRun(env, ["start", "ornek-proof"], say, { runsFile: file })).toBe(1);
        expect(said[0]).toMatch(/^Nothing changed: the run "ornek-proof" is open/);

        said.length = 0;
        expect(await engineRun(env, ["show"], say, { runsFile: file })).toBe(0);
        expect(said[0]).toMatch(/^Run "ornek-proof": open since /);
        expect(said).toContain(
          "  spent:   $0.06  (the cost of every model step written while it was open)",
        );
        expect(said).toContain(`  held:    $${held}  (calls on their way, at their worst case)`);
        if (held === "0")
          expect(said).toContain("  percent: 20.0  ($0.06 spent or held, of the cap)");

        said.length = 0;
        expect(await engineRun(env, ["stop"], say, { runsFile: file })).toBe(0);
        expect(said[0]).toBe("The run is closed. Nothing more counts against it.");
        said.length = 0;
        expect(await engineRun(env, ["stop"], say, { runsFile: file })).toBe(1);
        expect(said[0]).toBe("Nothing changed: no run is open.");
      });

      it("a name with no cap in config/runs.yaml opens nothing", async () => {
        const said: string[] = [];
        const status = await engineRun(env, ["start", "ornek-none"], (l) => said.push(l), {
          runsFile: runsFile(),
        });
        expect(status).toBe(2);
        expect(said[0]).toMatch(/config\/runs.yaml has no cap for "ornek-none"/);
        expect(await data.openRun()).toBeNull();
      });

      it("the repository's config/runs.yaml has the proof run's cap", async () => {
        const { readRunCaps } = await import("../../src/cli/engine-run.js");
        expect(readRunCaps().proof).toBe("20");
      });
    });

    describe("a run stops at its limit, never after it (N1)", () => {
      const env = { ACCESS_DATABASE_URL: ACCESS_URL, HQ_MODEL_KEY: "sk-ant-ornek-test-key" };
      const runsFile = () => {
        const file = join(mkdtempSync(join(tmpdir(), "ornek-runs-")), "runs.yaml");
        writeFileSync(file, "runs:\n  ornek-proof: 20\n");
        return file;
      };

      it("--cap takes a lower line, shows it, and refuses a higher one with a plain reason", async () => {
        const file = runsFile();
        const said: string[] = [];
        const say = (l: string) => said.push(l);
        await data.releaseDeadHolds();
        const high = await engineRun(env, ["start", "ornek-proof", "--cap", "20.5"], say, {
          runsFile: file,
        });
        expect(high).toBe(2);
        expect(said.join(" ")).toMatch(/higher than the \$20 line .* never a higher one/);
        expect(await data.openRun()).toBeNull();
        for (const bad of ["0", "-1", "abc", "4.1234567"]) {
          const run = engineRun(env, ["start", "ornek-proof", "--cap", bad], say, {
            runsFile: file,
          });
          expect([bad, await run]).toEqual([bad, 2]);
          expect(await data.openRun()).toBeNull();
        }
        said.length = 0;
        expect(
          await engineRun(env, ["start", "ornek-proof", "--cap", "4.85"], say, { runsFile: file }),
        ).toBe(0);
        expect(said).toContain("  cap:     $4.85");
        expect((await data.openRun())?.capUsd).toBe("4.85");
        said.length = 0;
        expect(await engineRun(env, ["show"], say, { runsFile: file })).toBe(0);
        expect(said).toContain("  cap:     $4.85");
      });

      it("a run at its line makes no further call: five asks, room for two", async () => {
        await open("0.18"); // each call holds 0.12 and costs 0.06: two fit, the third does not
        const answers = [];
        for (let i = 0; i < 5; i++) answers.push(await model().ask(ask(await newTask())));
        expect(answers.map((a) => a.ok)).toEqual([true, true, false, false, false]);
        expect(fake.sent).toHaveLength(2);
        expect(fake.counted.length).toBeLessThanOrEqual(3);
      });

      it("engine:read, check, ask, exam run and the measures refuse to start with no run open", async () => {
        await data.stopRun({ personId: null, lockWaitMs: 5_000 });
        const RECORD = "00000000-0000-4000-8000-00000000e7a1";
        const questions = join(mkdtempSync(join(tmpdir(), "ornek-exam-")), "q.yaml");
        writeFileSync(questions, "questions: []\n");
        const since = new Date(Date.now() - 1_000);
        const commands: [string, (s: (l: string) => void) => Promise<number>][] = [
          ["read", (s) => engineRead(env, [RECORD], s, { provider: () => fake })],
          ["check", (s) => engineCheck(env, [RECORD, "--brain", "ornek-none"], s, () => fake)],
          ["ask", (s) => engineAsk(env, ["Örnek soru?"], s, () => fake)],
          ["exam", (s) => engineExam(env, ["run", "--brain", "ornek-none"], s, () => fake, {})],
          [
            "found",
            (s) =>
              engineMeasure(
                env,
                ["found", "--brain", "ornek-none", "--questions", questions],
                s,
                () => fake,
              ),
          ],
          [
            "grid",
            (s) =>
              engineMeasure(
                env,
                ["grid", "--brain", "ornek-none", "--questions", questions],
                s,
                () => fake,
              ),
          ],
          [
            "time",
            (s) =>
              engineMeasure(
                env,
                ["time", "--brain", "ornek-none", "--questions", questions, "--count", "1"],
                s,
                () => fake,
              ),
          ],
        ];
        for (const [label, run] of commands) {
          const said: string[] = [];
          expect([label, await run((l) => said.push(l))]).toEqual([label, 1]);
          expect(said.join(" ")).toMatch(/No run is open/);
          expect(said).toContain("Nothing was queued.");
        }
        const queued = await asOwner<{ worker: string }>(
          "select worker from task where worker in ('reader', 'checker', 'answerer', 'measurer') and created_at >= $1",
          [since],
        );
        expect(queued).toEqual([]);
        expect(fake.sent).toHaveLength(0);
      });

      it("with --no-run the command goes on as before (it gets past the run rule)", async () => {
        const said: string[] = [];
        const code = await engineAsk(
          env,
          ["Örnek soru?", "--brain", "ornek-none", "--no-run"],
          (l) => said.push(l),
          () => fake,
        );
        expect(code).toBe(1);
        expect(said.join(" ")).toMatch(/There is no Brain "ornek-none"/);
        expect(said.join(" ")).not.toMatch(/No run is open/);
      });

      it("engine:ask at a full run stops, says so and exits non-zero", async () => {
        const { name } = await open("5");
        await asOwner("insert into audit (action, object, detail) values ('run.full', $1, '{}')", [
          `run:${name}`,
        ]);
        const said: string[] = [];
        expect(
          await engineAsk(
            env,
            ["Örnek soru?"],
            (l) => said.push(l),
            () => fake,
          ),
        ).toBe(1);
        expect(said[0]).toMatch(/^run cap reached/);
        expect(fake.sent).toHaveLength(0);
      });
    });
  });
}
