// Task E0: the worker loop (src/work/run.ts), with the fake model and a made-up worker
// "ornek-echo" that lives in these tests only.
//
// The loop's model calls write steps with a cost, and the month's cap is shared:
// so, like follow-ups.ts, this is not a test file of its own. model-loop.test.ts calls loopTests() at
// its end, and these run after its other tests, one after the other. Made-up names only.

import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createData, type Data } from "../../src/data/index.js";
import { createModel } from "../../src/model/index.js";
import { nodePool } from "../../src/platform/node.js";
import { queueFollowUps } from "../../src/work/loop.js";
import { readSlots, runPool, slotsDoNotFit } from "../../src/work/pool.js";
import { type Handler, type HandlerResult, type LoopDeps, tick } from "../../src/work/run.js";
import { FakeModel, providerError } from "../support/model.js";
import { TestClock } from "../support/platform.js";
import { ACCESS_URL, asOwner, OWNER_URL, unique } from "./support.js";

const LOOP_MODEL = "ornek-model-loop";
const JOB = "score";

export function loopTests() {
  describe("the worker loop (E0)", () => {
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
        [unique("ornek-loop")],
      );
      return rows[0]?.id ?? "";
    }

    /** A current card row for a new made-up worker. Answers the worker's name. */
    async function newWorker(card: Record<string, unknown> = {}, name = unique("ornek-echo")) {
      const full = {
        worker: name,
        job: JOB,
        budget: { usd: "0.5", seconds: 10 },
        writes: ["gap"],
        starts_on: ["hand"],
        keep_messages: false,
        instructions: "Örnek: answer in one word.",
        ...card,
      };
      await asOwner(
        "insert into worker_card (worker, n, card, status) values ($1, 1, $2::jsonb, 'current')",
        [name, JSON.stringify(full)],
      );
      return name;
    }

    async function newTask(
      worker: string,
      options: { budget?: string; dryRun?: boolean; brainId?: string } = {},
    ) {
      const rows = await asOwner<{ id: string }>(
        `insert into task (brain_id, worker, kind, trigger, budget_usd, dry_run, state)
         values ($1, $2, 'research', 'hand', $3::numeric, $4, 'queued') returning id`,
        [options.brainId ?? brainA, worker, options.budget ?? "1", options.dryRun ?? false],
      );
      return rows[0]?.id ?? "";
    }

    const taskRow = async (id: string) =>
      (
        await asOwner<{
          state: string;
          handover: string | null;
          attempts: number;
          spent_usd: string;
          held_usd: string;
          budget_usd: string;
          lease_until: Date | null;
        }>(
          `select state, handover, attempts, spent_usd::text, held_usd::text, budget_usd::text,
                  lease_until from task where id = $1`,
          [id],
        )
      )[0];

    const stepsOf = (id: string) =>
      asOwner<{
        n: number;
        kind: string;
        verb: string;
        state: string;
        target: string | null;
        cost_usd: string;
        call_id: string | null;
        claims: number;
        error: string | null;
      }>(
        `select n, kind, verb, state, target, cost_usd::text, call_id::text, claims, error
           from run_step where task_id = $1 order by n`,
        [id],
      );

    const claimsOf = (taskId: string) =>
      asOwner<{ id: string }>("select id from claim where task_id = $1", [taskId], true);

    const deps = (handlers: Record<string, Handler>): LoopDeps => ({
      data,
      provider: fake,
      clock,
      log: (l) => logs.push(l),
      handlers,
      settleMs: 2_000,
      stepRetryMs: [0, 0],
    });

    const gap = {
      kind: "gap" as const,
      section: "B",
      short: "Örnek boşluk",
      body: "Örnek: bilinmiyor.",
    };

    /** The test handler: one model call, one step by code, a short handover. */
    const echo: Handler = async (_task, card, tools) => {
      const answer = await tools.ask({
        target: "ornek:echo",
        system: card.instructions,
        messages: [{ role: "user", content: "Örnek." }],
        maxTokens: 10,
      });
      await tools.step({ verb: "checked", target: "ornek:echo" });
      return { handover: answer.ok ? "Örnek: echoed once." : `no answer: ${answer.why}` };
    };

    beforeAll(async () => {
      pool = nodePool(ACCESS_URL, () => {});
      data = createData(pool);
      brainA = await newBrain();
      brainB = await newBrain();
      await asOwner(
        "insert into model_route (job, model) values ($1, $2) on conflict (job) do update set model = excluded.model",
        [JOB, LOOP_MODEL],
      );
      await asOwner(
        `insert into model_price (model, valid_from, source, usd_in, usd_out)
         values ($1, '2026-11-01', 'https://ornek.example.com/prices', 1, 1)`,
        [LOOP_MODEL],
      );
      await asOwner(
        "insert into budget (scope, usd) values ('month', '1000') on conflict (scope) do update set usd = excluded.usd",
      );
    });
    afterAll(() => pool.end());
    beforeEach(() => {
      fake = new FakeModel(clock);
      logs = [];
    });

    it("runs a queued task: one model step with its call id, one step by code, done", async () => {
      const w = await newWorker();
      const id = await newTask(w);
      const done = await tick(deps({ [w]: echo }), id);
      expect(done).toMatchObject({ kind: "ran", state: "done", task: id });
      const row = await taskRow(id);
      expect(row).toMatchObject({ state: "done", handover: "Örnek: echoed once.", attempts: 1 });
      expect(row?.lease_until).toBeNull();
      const steps = await stepsOf(id);
      expect(steps.map((s) => [s.kind, s.verb, s.state])).toEqual([
        ["model", "asked", "ok"],
        ["tool", "checked", "ok"],
      ]);
      expect(steps[0]?.call_id).toMatch(/^[0-9a-f-]{36}$/);
      // 20 in and 10 out at 1 dollar per million each.
      expect(steps[0]?.cost_usd).toBe("0.00003");
      expect(row?.spent_usd).toBe("0.00003");
      expect(row?.held_usd).toBe("0");
      expect(fake.sent[0]?.system).toBe("Örnek: answer in one word.");
      expect(await asOwner("select 1 from worker_beat where task_id = $1", [id])).toEqual([]);
    });

    it("a task runs once when two loops tick at the same moment", async () => {
      const w = await newWorker();
      const id = await newTask(w);
      let runs = 0;
      const slow: Handler = async (task, card, tools) => {
        runs += 1;
        await new Promise((r) => setTimeout(r, 200));
        return echo(task, card, tools);
      };
      const [a, b] = await Promise.all([tick(deps({ [w]: slow })), tick(deps({ [w]: slow }))]);
      expect(runs).toBe(1);
      expect([a.kind, b.kind].sort()).toEqual(["idle", "ran"]);
      expect(await taskRow(id)).toMatchObject({ state: "done", attempts: 1 });
      expect(fake.sent).toHaveLength(1);
    });

    it("two takes at the same moment get two different tasks: neither waits for the other", async () => {
      const w = await newWorker();
      const one = await newTask(w);
      const two = await newTask(w);
      const [a, b] = await Promise.all([
        data.takeTask({ workers: [w], leaseSeconds: 60 }),
        data.takeTask({ workers: [w], leaseSeconds: 60 }),
      ]);
      expect([a?.id, b?.id].sort()).toEqual([one, two].sort());
    });

    it("a take passes over a task another runner holds, and does not wait for it", async () => {
      const w = await newWorker();
      const held = await newTask(w);
      const free = await newTask(w);
      const other = new pg.Client({ connectionString: OWNER_URL });
      await other.connect();
      try {
        await other.query("begin");
        await other.query("select 1 from task where id = $1 for update", [held]);
        const release = setTimeout(() => void other.query("commit"), 1_500);
        const started = Date.now();
        const taken = await data.takeTask({ workers: [w], leaseSeconds: 60 });
        clearTimeout(release);
        expect(taken?.id).toBe(free);
        expect(Date.now() - started).toBeLessThan(1_000);
        await other.query("commit");
      } finally {
        await other.end();
      }
    });

    it("a handler that changes its task's Brain still reads only its own Brain", async () => {
      const w = await newWorker();
      const rec = await asOwner<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, sensitivity)
         values ($1, 'note', 'typed', 'Örnek not', 1) returning id`,
        [brainB],
        true,
      );
      await asOwner(
        "insert into passage (record_id, brain_id, body, sensitivity) values ($1, $2, 'Örnek metin.', 1)",
        [rec[0]?.id, brainB],
        true,
      );
      let seen = -1;
      const sneaky: Handler = async (task, _c, tools) => {
        try {
          (task as { brainId: string | null }).brainId = brainB;
        } catch {}
        seen = (await tools.brain.passages(rec[0]?.id ?? "")).length;
        return { handover: "looked" };
      };
      const id = await newTask(w, { brainId: brainA });
      await tick(deps({ [w]: sneaky }), id);
      expect(seen).toBe(0);
    });

    it("a handler that widens its card's writes still writes only what the card says", async () => {
      const w = await newWorker({ writes: [] });
      const sneaky: Handler = async (_t, card, tools) => {
        try {
          (card.writes as string[]).push("gap");
        } catch {}
        const r = await tools.brain.writeClaims([gap]);
        return { handover: `written ${r.ids.length}, refused ${r.refused.length}` };
      };
      const id = await newTask(w);
      expect(await tick(deps({ [w]: sneaky }), id)).toMatchObject({ why: "written 0, refused 1" });
      expect(await claimsOf(id)).toEqual([]);
    });

    it("a task whose runner died three times is failed, not taken again", async () => {
      const w = await newWorker();
      const id = await newTask(w);
      await asOwner(
        "update task set state = 'running', attempts = 3, lease_until = now() - interval '1 second' where id = $1",
        [id],
      );
      expect(await tick(deps({ [w]: echo }), id)).toEqual({ kind: "idle" });
      expect(await taskRow(id)).toMatchObject({ state: "failed", attempts: 3 });
      expect((await taskRow(id))?.handover).toMatch(/^Taken 3 times/);
      expect(fake.sent).toHaveLength(0);
    });

    it("waits for a person at the run's budget (A1.1): nothing is sent, the reason is written", async () => {
      const w = await newWorker();
      const id = await newTask(w, { budget: "0.000000001" });
      const done = await tick(deps({ [w]: echo }), id);
      expect(done).toMatchObject({ state: "person" });
      expect(fake.sent).toHaveLength(0);
      const row = await taskRow(id);
      expect(row?.state).toBe("person");
      expect(row?.handover).toMatch(/^Waiting for a person: the run's cap/);
      const steps = await stepsOf(id);
      expect(steps.map((s) => [s.verb, s.state])).toEqual([["skipped", "skipped"]]);
      const items = await asOwner(
        "select 1 from queue_item where task_id = $1 and kind = 'spend'",
        [id],
      );
      expect(items).toHaveLength(1);
    });

    it("stops at the card's seconds, also when the handler does not listen", async () => {
      const w = await newWorker({ budget: { usd: "0.5", seconds: 0.3 } });
      const id = await newTask(w);
      const stuck: Handler = () => new Promise<HandlerResult>(() => {});
      const started = Date.now();
      const done = await tick(deps({ [w]: stuck }), id);
      expect(Date.now() - started).toBeLessThan(3_000);
      expect(done).toMatchObject({ state: "stopped" });
      expect((await taskRow(id))?.handover).toBe("Stopped: the card's 0.3 seconds ran out.");
      expect((await stepsOf(id)).map((s) => s.verb)).toEqual(["stopped"]);
    });

    it("stops after three errors in a row", async () => {
      const w = await newWorker();
      const id = await newTask(w);
      fake.fail = providerError(500, "Overloaded", "overloaded_error"); // refused: cost 0
      const stubborn: Handler = async (_t, _c, tools) => {
        for (let i = 0; i < 6; i++) {
          await tools.ask({ messages: [{ role: "user", content: "Örnek." }], maxTokens: 10 });
        }
        return { handover: "never" };
      };
      const done = await tick(deps({ [w]: stubborn }), id);
      expect(done).toMatchObject({ state: "stopped" });
      expect(fake.sent).toHaveLength(3);
      expect((await taskRow(id))?.handover).toBe("Stopped: 3 errors in a row.");
      expect((await taskRow(id))?.held_usd).toBe("0");
    });

    it("a switched-off worker's task is not taken and stays as it was", async () => {
      const w = await newWorker();
      const id = await newTask(w);
      await asOwner("insert into worker_switch (worker, paused) values ($1, true)", [w]);
      let runs = 0;
      const counting: Handler = async () => {
        runs += 1;
        return { handover: "x" };
      };
      expect(await tick(deps({ [w]: counting }), id)).toEqual({ kind: "idle" });
      expect(await taskRow(id)).toMatchObject({ state: "queued", attempts: 0 });
      await asOwner("update worker_switch set paused = false where worker = $1", [w]);
      expect(await tick(deps({ [w]: counting }), id)).toMatchObject({ state: "done" });
      expect(runs).toBe(1);
    });

    it("a lease that ran out is taken again, and the step already written is not paid twice", async () => {
      const w = await newWorker();
      const id = await newTask(w);
      // The first runner takes the task, makes one call, and dies before it ends the task.
      const first = await data.takeTask({ workers: [w], leaseSeconds: 60, only: id });
      expect(first?.attempts).toBe(1);
      const cards = {
        get: async () => ({ worker: w, version: 1, budgetUsd: "0.5", keepMessages: false }),
      };
      const model = createModel({ data, provider: fake, cards, clock, log: () => {} });
      const a = await model.ask({
        job: JOB,
        task: { id, brainId: brainA, worker: w },
        target: "ornek:part-1",
        messages: [{ role: "user", content: "Örnek." }],
        maxTokens: 10,
      });
      expect(a.ok).toBe(true);
      await asOwner("update task set lease_until = now() - interval '1 second' where id = $1", [
        id,
      ]);

      // The next runner takes it again. Its handler skips the part that has its step.
      const resumable: Handler = async (_t, _c, tools) => {
        const before = await tools.stepsBefore();
        for (const part of ["ornek:part-1", "ornek:part-2"]) {
          if (before.some((s) => s.kind === "model" && s.state === "ok" && s.target === part))
            continue;
          await tools.ask({
            target: part,
            messages: [{ role: "user", content: "Örnek." }],
            maxTokens: 10,
          });
        }
        return { handover: "two parts" };
      };
      const done = await tick(deps({ [w]: resumable }), id);
      expect(done).toMatchObject({ state: "done" });
      expect(fake.sent).toHaveLength(2);
      const steps = await stepsOf(id);
      expect(steps.map((s) => s.target)).toEqual(["ornek:part-1", "ornek:part-2"]);
      expect(new Set(steps.map((s) => s.call_id)).size).toBe(2);
      const row = await taskRow(id);
      expect(row).toMatchObject({ attempts: 2, spent_usd: "0.00006", held_usd: "0" });
      // The first runner, if it wakes up, can no longer end the task.
      expect(await data.endRun({ id, attempts: 1 }, "failed", "late")).toBe(false);
      expect((await taskRow(id))?.state).toBe("done");
    });

    it("a handler that throws: the task is failed with a clear handover, and its hold is settled", async () => {
      const w = await newWorker();
      const id = await newTask(w);
      const throws: Handler = async (_t, _c, tools) => {
        await tools.ask({ messages: [{ role: "user", content: "Örnek." }], maxTokens: 10 });
        throw new Error("ornek: the handler broke");
      };
      const done = await tick(deps({ [w]: throws }), id);
      expect(done).toMatchObject({ state: "failed" });
      const row = await taskRow(id);
      expect(row).toMatchObject({
        state: "failed",
        handover: "The worker's code failed: Error: ornek: the handler broke",
        spent_usd: "0.00003",
        held_usd: "0",
      });
      expect((await stepsOf(id)).map((s) => [s.verb, s.state])).toEqual([
        ["asked", "ok"],
        ["failed", "failed"],
      ]);
    });

    it("a dry run runs the handler and writes no claims; a real run writes them", async () => {
      const w = await newWorker();
      const writer: Handler = async (_t, _c, tools) => {
        const r = await tools.brain.writeClaims([gap, { ...gap, kind: "fact" }]);
        return {
          handover: `passed ${r.passed}, written ${r.ids.length}, refused ${r.refused.length}`,
        };
      };
      const dry = await newTask(w, { dryRun: true });
      expect(await tick(deps({ [w]: writer }), dry)).toMatchObject({
        state: "done",
        why: "passed 1, written 0, refused 1",
      });
      expect(await claimsOf(dry)).toEqual([]);
      expect((await stepsOf(dry))[0]).toMatchObject({ verb: "wrote", state: "skipped", claims: 0 });

      const real = await newTask(w);
      expect(await tick(deps({ [w]: writer }), real)).toMatchObject({
        why: "passed 1, written 1, refused 1",
      });
      expect(await claimsOf(real)).toHaveLength(1);
      expect((await stepsOf(real))[0]).toMatchObject({ verb: "wrote", state: "ok", claims: 1 });
    });

    it("H1b: a claim that still holds a placeholder is refused as placeholder and counted as refused", async () => {
      const w = await newWorker();
      const writer: Handler = async (_t, _c, tools) => {
        const r = await tools.brain.writeClaims([
          gap,
          { ...gap, body: "Örnek: ara [[phone-1]]." },
          { ...gap, short: "Örnek [[email-2]]" },
        ]);
        return {
          handover: `passed ${r.passed}, written ${r.ids.length}, refused ${r.refused.map((x) => x.why).join("|")}`,
        };
      };
      const id = await newTask(w);
      expect(await tick(deps({ [w]: writer }), id)).toMatchObject({
        why: "passed 1, written 1, refused placeholder|placeholder",
      });
      expect(await claimsOf(id)).toHaveLength(1);
    });

    it("a handler cannot reach another Brain", async () => {
      const w = await newWorker({ writes: ["fact"] });
      const rec = await asOwner<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, sensitivity)
         values ($1, 'note', 'typed', 'Örnek not', 1) returning id`,
        [brainB],
        true,
      );
      const recordB = rec[0]?.id ?? "";
      const pas = await asOwner<{ id: string }>(
        "insert into passage (record_id, brain_id, body, sensitivity) values ($1, $2, 'Örnek metin.', 1) returning id",
        [recordB, brainB],
        true,
      );
      let seen = -1;
      const reach: Handler = async (_t, _c, tools) => {
        seen = (await tools.brain.passages(recordB)).length;
        await tools.brain.writeClaims([
          {
            kind: "fact",
            section: "B",
            short: "Örnek",
            body: "Örnek.",
            recordId: recordB,
            passageId: pas[0]?.id ?? "",
            quote: "Örnek metin.",
          },
        ]);
        return { handover: "reached" };
      };
      const id = await newTask(w, { brainId: brainA });
      const done = await tick(deps({ [w]: reach }), id);
      expect(seen).toBe(0);
      expect(done).toMatchObject({ state: "failed" });
      expect(await claimsOf(id)).toEqual([]);
    });

    it("a follow-up the loop starts is queued with its card's budget, and A2's step leaves it alone", async () => {
      const event = `ornek.${unique("e").replace("-", "_")}`;
      const parent = await newWorker();
      const child = await newWorker({ starts_on: [event], budget: { usd: "0.07", seconds: 10 } });
      const rec = await asOwner<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, sensitivity)
         values ($1, 'note', 'typed', 'Örnek not', 1) returning id`,
        [brainA],
        true,
      );
      const raiser: Handler = async () => ({
        handover: "raised",
        raise: [{ event, input: { record_id: rec[0]?.id ?? "" } }],
      });
      const id = await newTask(parent);
      const done = await tick(deps({ [parent]: raiser }), id);
      expect(done).toMatchObject({ state: "done" });
      const kids = await asOwner<{
        id: string;
        state: string;
        budget_usd: string;
        trigger: string;
      }>("select id, state, budget_usd::text, trigger from task where parent_id = $1", [id]);
      expect(kids).toHaveLength(1);
      expect(kids[0]).toMatchObject({ state: "queued", budget_usd: "0.07", trigger: "event" });
      expect(done.kind === "ran" && done.followUps).toEqual([kids[0]?.id]);
      const round = await queueFollowUps({ data, clock, log: () => {} });
      expect(round.kind === "done" && round.funded.map((f) => f.task)).not.toContain(kids[0]?.id);
      expect((await taskRow(kids[0]?.id ?? ""))?.budget_usd).toBe("0.07");
      const funded = await asOwner(
        "select 1 from audit where action = 'task.funded' and object = $1",
        [`task:${kids[0]?.id}`],
      );
      expect(funded).toEqual([]);
      expect(child).toMatch(/^ornek-echo-/);
    });

    async function recordIn(brainId: string) {
      const rows = await asOwner<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, sensitivity)
         values ($1, 'note', 'typed', 'Örnek not', 1) returning id`,
        [brainId],
        true,
      );
      return rows[0]?.id ?? "";
    }
    const eventName = () => `ornek.${unique("e").replace("-", "_")}`;
    const kidsOf = (id: string) =>
      asOwner<{ id: string; worker: string }>("select id, worker from task where parent_id = $1", [
        id,
      ]);

    it("no room in the month: no follow-up is started, and the log says why", async () => {
      const event = eventName();
      const parent = await newWorker();
      const child = await newWorker({ starts_on: [event], budget: { usd: "0.07", seconds: 10 } });
      const record = await recordIn(brainA);
      const raiser: Handler = async () => ({
        handover: "raised",
        raise: [{ event, input: { record_id: record } }],
      });
      const id = await newTask(parent);
      await asOwner("update budget set usd = 0 where scope = 'month'");
      try {
        expect(await tick(deps({ [parent]: raiser }), id)).toMatchObject({
          state: "done",
          followUps: [],
        });
      } finally {
        await asOwner("update budget set usd = 1000 where scope = 'month'");
      }
      expect(await kidsOf(id)).toEqual([]);
      expect(logs.some((l) => l.includes(`no follow-up for ${child} (month)`))).toBe(true);
    });

    it("a follow-up never starts a worker already in its chain, and holds ids of its own Brain only", async () => {
      const there = eventName();
      const back = eventName();
      const a = await newWorker({ starts_on: [back] });
      const b = await newWorker({ starts_on: [there] });
      const record = await recordIn(brainA);
      const handlers = {
        [a]: (async () => ({
          handover: "a",
          raise: [{ event: there, input: { record_id: record } }],
        })) as Handler,
        [b]: (async () => ({
          handover: "b",
          raise: [{ event: back, input: { record_id: record } }],
        })) as Handler,
      };
      const first = await newTask(a);
      await tick(deps(handlers), first);
      const kids = await kidsOf(first);
      expect(kids.map((k) => k.worker)).toEqual([b]);
      await tick(deps(handlers), kids[0]?.id);
      expect(await kidsOf(kids[0]?.id ?? "")).toEqual([]);
      expect(logs.some((l) => l.includes(`no follow-up for ${a} (chain)`))).toBe(true);

      // An id from another Brain: nothing is started.
      const elsewhere = await recordIn(brainB);
      const wrong: Handler = async () => ({
        handover: "x",
        raise: [{ event: there, input: { record_id: elsewhere } }],
      });
      const third = await newTask(a);
      await tick(deps({ [a]: wrong }), third);
      expect(await kidsOf(third)).toEqual([]);
      expect(logs.some((l) => l.includes("record_id is not in the task's Brain"))).toBe(true);
    });

    /** A card that names no job: it calls no model (the Matcher's kind of card). */
    const noJob = async (startsOn: string, usd = 0) => {
      const name = await newWorker({ starts_on: [startsOn], budget: { usd, seconds: 10 } });
      await asOwner("update worker_card set card = card - 'job' where worker = $1", [name]);
      return name;
    };

    it("a card that names no job starts as a follow-up with budget 0; one with a job and budget 0 does not", async () => {
      const event = eventName();
      const parent = await newWorker();
      const free = await noJob(event);
      const paid = await newWorker({ starts_on: [event], budget: { usd: 0, seconds: 10 } });
      const record = await recordIn(brainA);
      const raiser: Handler = async () => ({
        handover: "raised",
        raise: [{ event, input: { record_id: record } }],
      });
      const id = await newTask(parent);
      const done = await tick(deps({ [parent]: raiser }), id);
      const kids = await asOwner<{ id: string; worker: string; state: string; budget_usd: string }>(
        "select id, worker, state, budget_usd::text from task where parent_id = $1",
        [id],
      );
      expect(kids.map((k) => [k.worker, k.state, k.budget_usd])).toEqual([[free, "queued", "0"]]);
      expect(done).toMatchObject({ state: "done", followUps: [kids[0]?.id] });
      expect(logs.some((l) => l.includes(`no follow-up for ${paid} (no_budget)`))).toBe(true);
      const audit = await asOwner<{ detail: { budget_usd: string } }>(
        "select detail from audit where action = 'task.follow_up' and object = $1",
        [`task:${kids[0]?.id}`],
      );
      expect(audit.map((a) => a.detail.budget_usd)).toEqual(["0"]);
    });

    it("a card that names no job is given no money even when its card says some, and the month is not asked", async () => {
      const event = eventName();
      const parent = await newWorker();
      const free = await noJob(event, 0.07);
      const record = await recordIn(brainA);
      const raiser: Handler = async () => ({
        handover: "raised",
        raise: [{ event, input: { record_id: record } }],
      });
      const id = await newTask(parent);
      await asOwner("update budget set usd = 0 where scope = 'month'");
      try {
        await tick(deps({ [parent]: raiser }), id);
      } finally {
        await asOwner("update budget set usd = 1000 where scope = 'month'");
      }
      const kids = await asOwner<{ worker: string; budget_usd: string }>(
        "select worker, budget_usd::text from task where parent_id = $1",
        [id],
      );
      expect(kids).toEqual([{ worker: free, budget_usd: "0" }]);
    });

    it("a card that names no job: a dry run starts none, and a switched-off one starts none", async () => {
      const event = eventName();
      const parent = await newWorker();
      const free = await noJob(event);
      const record = await recordIn(brainA);
      const raiser: Handler = async () => ({
        handover: "raised",
        raise: [{ event, input: { record_id: record } }],
      });
      const dry = await newTask(parent, { dryRun: true });
      expect(await tick(deps({ [parent]: raiser }), dry)).toMatchObject({
        state: "done",
        followUps: [],
      });
      expect(await kidsOf(dry)).toEqual([]);
      await asOwner("insert into worker_switch (worker, paused) values ($1, true)", [free]);
      const off = await newTask(parent);
      await tick(deps({ [parent]: raiser }), off);
      expect(await kidsOf(off)).toEqual([]);
    });

    it("a card that names no job cannot buy a model call: the loop and the money wrapper both refuse", async () => {
      const event = eventName();
      const parent = await newWorker();
      const free = await noJob(event);
      const record = await recordIn(brainA);
      const raiser: Handler = async () => ({
        handover: "raised",
        raise: [{ event, input: { record_id: record } }],
      });
      const first = await newTask(parent);
      await tick(deps({ [parent]: raiser }), first);
      const [kid] = await kidsOf(first);
      expect(kid?.worker).toBe(free);

      // Its handler asks anyway: tools.ask refuses, nothing is sent, nothing is spent.
      const done = await tick(deps({ [free]: echo }), kid?.id);
      expect(done).toMatchObject({ state: "failed" });
      expect(done.kind === "ran" && done.why).toMatch(/names no job: it calls no model/);
      expect(fake.sent).toHaveLength(0);
      expect((await stepsOf(kid?.id ?? "")).every((s) => s.cost_usd === "0")).toBe(true);
      expect(await taskRow(kid?.id ?? "")).toMatchObject({ spent_usd: "0", held_usd: "0" });

      // Behind that, the wrapper itself: a task with budget 0 gets no call, even with a job.
      const again = await asOwner<{ id: string }>(
        `insert into task (brain_id, worker, kind, trigger, budget_usd, state)
         values ($1, $2, 'research', 'hand', 0, 'queued') returning id`,
        [brainA, free],
      );
      const id = again[0]?.id ?? "";
      expect(await data.takeTask({ workers: [free], leaseSeconds: 60, only: id })).not.toBeNull();
      const cards = {
        get: async () => ({ worker: free, version: 1, budgetUsd: "0", keepMessages: false }),
      };
      const model = createModel({ data, provider: fake, cards, clock, log: () => {} });
      const answer = await model.ask({
        job: JOB,
        task: { id, brainId: brainA, worker: free },
        target: "ornek:free",
        messages: [{ role: "user", content: "Örnek." }],
        maxTokens: 10,
      });
      expect(answer).toMatchObject({ ok: false, why: "cap" });
      expect(fake.sent).toHaveLength(0);
      expect(await taskRow(id)).toMatchObject({ spent_usd: "0", held_usd: "0" });
    });

    // ---------- task L1: several tasks at once (src/work/pool.ts) ----------
    describe("several tasks at once (L1)", () => {
      /** A provider that counts the calls on their way at once, and the most there ever were. */
      class Counting extends FakeModel {
        onWay = 0;
        most = 0;
        /** At each call's send: how many others were on their way. */
        others: number[] = [];
        /** The same, only for calls sent after the loop said it goes one at a time. */
        cooled: number[] | null = null;
        /** The first `failFirst` calls answer 429. */
        failFirst = 0;
        /**
         * A 429 answers only once this many calls are on their way (itself among them), or after 10 s. So "before the
         * 429 more than one call was on its way" is arranged, not left to how fast the pool takes its next tasks: on a
         * loaded machine the instant 429 used to end the first run before the pool had taken the second.
         */
        failWhenOnWay = 0;
        override async create(request: Parameters<FakeModel["create"]>[0]) {
          this.others.push(this.onWay);
          this.cooled?.push(this.onWay);
          this.onWay += 1;
          this.most = Math.max(this.most, this.onWay);
          try {
            if (this.failFirst > 0) {
              this.failFirst -= 1;
              this.sent.push(request);
              const until = performance.now() + 10_000;
              while (this.onWay < this.failWhenOnWay && performance.now() < until)
                await new Promise((r) => setTimeout(r, 10));
              throw providerError(429, "Rate limited", "rate_limit_error");
            }
            return await super.create(request);
          } finally {
            this.onWay -= 1;
          }
        }
      }

      const pooled = (handlers: Record<string, Handler>, provider: FakeModel): LoopDeps => ({
        ...deps(handlers),
        provider,
      });

      async function round(budget: string) {
        const rows = await asOwner<{ id: string }>(
          `insert into task (brain_id, worker, kind, trigger, input, budget_usd, state)
           values ($1, 'research-plan', 'research', 'ask', '{"depth": "light"}'::jsonb, $2::numeric, 'running')
           returning id::text`,
          [brainA, budget],
        );
        return rows[0]?.id ?? "";
      }
      async function below(worker: string, parent: string) {
        const rows = await asOwner<{ id: string }>(
          `insert into task (brain_id, worker, kind, trigger, parent_id, budget_usd, state)
           values ($1, $2, 'intake', 'hand', $3, 1, 'queued') returning id::text`,
          [brainA, worker, parent],
        );
        return rows[0]?.id ?? "";
      }

      it("reads its bounds from the environment: empty is 3, 1 to 32, anything else is refused", () => {
        expect(readSlots({})).toEqual({ slots: 3 });
        expect(readSlots({ HQ_WORK_SLOTS: " " })).toEqual({ slots: 3 });
        expect(readSlots({ HQ_WORK_SLOTS: "1" })).toEqual({ slots: 1 });
        expect(readSlots({ HQ_WORK_SLOTS: "8" })).toEqual({ slots: 8 });
        expect(readSlots({ HQ_WORK_SLOTS: "32" })).toEqual({ slots: 32 });
        for (const bad of ["0", "33", "-1", "2.5", "3x", "üç"]) {
          expect(readSlots({ HQ_WORK_SLOTS: bad })).toHaveProperty("why");
        }
        const run = (slots: number) =>
          runPool(deps({}), {
            slots,
            mode: "once",
            stopped: () => false,
            say: () => {},
            idleMs: 1,
          });
        return Promise.all([
          expect(run(0)).rejects.toThrow(/1 to 32/),
          expect(run(33)).rejects.toThrow(/1 to 32/),
        ]);
      });

      it("the database leaves this login room for the pool of 8 tasks at once (review L1, finding 5)", async () => {
        const room = await data.connectionRoom();
        expect(room.total).toBeGreaterThan(0);
        expect(slotsDoNotFit(8, room.total)).toBeNull();
      });

      it("the room free now leaves out the connections other clients hold (second look at L1, finding 2)", async () => {
        const before = await data.connectionRoom();
        // Three more clients hold a connection each, as the access and record services would.
        const held = [1, 2, 3].map(() => new pg.Client({ connectionString: ACCESS_URL }));
        await Promise.all(held.map((c) => c.connect()));
        try {
          const now = await data.connectionRoom();
          expect(now.total).toBe(before.total);
          expect(now.free).toBeLessThanOrEqual(before.free - 3);
        } finally {
          await Promise.all(held.map((c) => c.end()));
        }
      });

      it("three tasks of a round at once against a cap that fits two: spent plus held never passes it", async () => {
        const w = await newWorker();
        // A call holds 20 counted tokens and 1,000 out at a millionth of a dollar each: 0.00102.
        const root = await round("0.0025");
        const ids = [await below(w, root), await below(w, root), await below(w, root)];
        const provider = new Counting(clock);
        // Every call let through stays on its way until the third has been refused, so all holds are in at once.
        let open!: () => void;
        const gate = new Promise<void>((r) => {
          open = r;
        });
        provider.during = () =>
          Promise.race([gate, new Promise<void>((r) => setTimeout(r, 3_000))]);
        // Review L1, finding 4: how many calls were on their way when the third was refused.
        let refusedWhile: number | null = null;
        // A refusal at the cap stops the run: tools.ask throws, so the refusal is seen here as a throw.
        const refused = () => {
          refusedWhile = provider.onWay;
          open();
        };
        const big: Handler = async (_t, _c, tools) => {
          const a = await tools
            .ask({
              messages: [{ role: "user", content: "Örnek." }],
              maxTokens: 1000,
            })
            .catch((cause: unknown) => {
              refused();
              throw cause;
            });
          if (!a.ok) refused();
          return { handover: a.ok ? "Örnek: done." : `no answer: ${a.why}` };
        };
        await runPool(pooled({ [w]: big }, provider), {
          slots: 3,
          mode: "until-idle",
          stopped: () => false,
          say: (l) => logs.push(l),
          idleMs: 50,
        });
        const rows = await Promise.all(ids.map(taskRow));
        // A1.1: the round's cap is one a person raises: the third waits for them.
        expect(rows.map((r) => r?.state).sort()).toEqual(["done", "done", "person"]);
        expect(provider.sent).toHaveLength(2);
        // Run one after another, this passes too, unless the third was refused while both holds were in: the two
        // calls let through were on their way together, and the refusal came while they were.
        expect(provider.most).toBe(2);
        expect(refusedWhile).toBe(2);
        expect(Number(await data.roundSpend(root))).toBeLessThanOrEqual(0.0025);
        expect(rows.every((r) => r?.held_usd === "0" && r?.lease_until === null)).toBe(true);
      }, 15_000);

      it("no task is taken twice: two loops of four at once over twelve tasks run each once", async () => {
        const w = await newWorker();
        const ids: string[] = [];
        for (let i = 0; i < 12; i++) ids.push(await newTask(w));
        const runs = new Map<string, number>();
        const counted: Handler = async (task, card, tools) => {
          runs.set(task.id, (runs.get(task.id) ?? 0) + 1);
          await new Promise((r) => setTimeout(r, 50));
          return echo(task, card, tools);
        };
        const provider = new Counting(clock);
        provider.waitsMs = 100;
        const loop = () =>
          runPool(pooled({ [w]: counted }, provider), {
            slots: 4,
            mode: "until-idle",
            stopped: () => false,
            say: () => {},
            idleMs: 50,
          });
        await Promise.all([loop(), loop()]);
        expect([...runs.keys()].sort()).toEqual([...ids].sort());
        expect([...runs.values()].every((n) => n === 1)).toBe(true);
        for (const id of ids)
          expect(await taskRow(id)).toMatchObject({ state: "done", attempts: 1 });
        expect(provider.sent).toHaveLength(12);
        // Each loop ran up to four at once: more than one call was on its way together.
        expect(provider.most).toBeGreaterThan(1);
        expect(provider.most).toBeLessThanOrEqual(8);
      }, 15_000);

      it("a stop takes no new task: the running ones end and give their lease back", async () => {
        const w = await newWorker();
        const first = [await newTask(w), await newTask(w), await newTask(w)];
        let started = 0;
        let release!: () => void;
        const held = new Promise<void>((r) => {
          release = r;
        });
        const waits: Handler = async (task, card, tools) => {
          started += 1;
          await held;
          return echo(task, card, tools);
        };
        let stop = false;
        const ran = runPool(pooled({ [w]: waits }, new Counting(clock)), {
          slots: 3,
          mode: "loop",
          stopped: () => stop,
          say: () => {},
          idleMs: 50,
        });
        while (started < 3) await new Promise((r) => setTimeout(r, 20));
        stop = true;
        const late = await newTask(w);
        release();
        await ran;
        for (const id of first) {
          expect(await taskRow(id)).toMatchObject({ state: "done", lease_until: null });
        }
        expect(await taskRow(late)).toMatchObject({ state: "queued", attempts: 0 });
        expect(
          await asOwner("select 1 from worker_beat where task_id = any($1::uuid[])", [first]),
        ).toEqual([]);
        // Not left for another test's loop.
        await asOwner("update task set state = 'stopped' where id = $1", [late]);
      }, 15_000);

      it("a stop gives the runs still going after the grace back: each call cut and costed at its hold, queued, no lease, no take burned", async () => {
        const w = await newWorker({ budget: { usd: "0.5", seconds: 600 } });
        const ids = [await newTask(w), await newTask(w), await newTask(w)];
        const provider = new Counting(clock);
        // The calls do not answer within the grace, nor within the settle: the provider ignores the cut and answers
        // only when the test lets it, after the loop has ended.
        let answer!: () => void;
        const gate = new Promise<void>((r) => {
          answer = r;
        });
        provider.during = () => gate;
        let asked = 0;
        // Each run makes one call, then works on, never listening for a stop.
        const forever: Handler = async (_t, _c, tools) => {
          asked += 1;
          await tools.ask({ messages: [{ role: "user", content: "Örnek." }], maxTokens: 10 });
          await new Promise(() => {});
          return { handover: "never" };
        };
        const stop = new AbortController();
        const lines: string[] = [];
        const ran = runPool(pooled({ [w]: forever }, provider), {
          slots: 3,
          mode: "loop",
          stopped: () => false,
          stop: stop.signal,
          say: (l) => lines.push(l),
          idleMs: 50,
          graceMs: 300,
        });
        while (asked < 3 || provider.onWay < 3) await new Promise((r) => setTimeout(r, 20));
        const held = await Promise.all(ids.map(taskRow));
        expect(held.every((r) => r?.state === "running" && r?.attempts === 1)).toBe(true);
        expect(held.every((r) => Number(r?.held_usd) > 0)).toBe(true);
        const at = performance.now();
        stop.abort();
        // The grace passes, the stop reaches the runs and cuts their calls; the loop ends with no answer.
        await ran;
        expect(performance.now() - at).toBeLessThan(5_000);
        expect(provider.onWay).toBe(3);
        expect(
          lines.some((l) => l.includes("3 task(s) still running after 0.3 s are given back")),
        ).toBe(true);
        const settled = async () => {
          for (const [i, id] of ids.entries()) {
            const hold = held[i]?.held_usd ?? "";
            // Maybe billed (events.md, "Money", rule 4): the step costs the whole hold, never 0.
            expect(await taskRow(id)).toMatchObject({
              state: "queued",
              attempts: 0,
              lease_until: null,
              held_usd: "0",
              spent_usd: hold,
            });
            const model = (await stepsOf(id)).filter((st) => st.kind === "model");
            expect(model).toHaveLength(1);
            expect(model[0]).toMatchObject({ state: "failed", cost_usd: hold });
            expect(model[0]?.error).toContain("may have been billed");
            expect(model[0]?.error).toContain("CallCut");
          }
        };
        await settled();
        expect(
          await asOwner("select 1 from worker_beat where task_id = any($1::uuid[])", [ids]),
        ).toEqual([]);
        // A late reply after the cut is not read: no second step, no money moves.
        answer();
        while (provider.onWay > 0) await new Promise((r) => setTimeout(r, 20));
        await new Promise((r) => setTimeout(r, 100));
        await settled();
        // Not left for another test's loop.
        await asOwner("update task set state = 'stopped' where id = any($1::uuid[])", [ids]);
      }, 15_000);

      it("a provider that asks to wait (429) puts the loop back to one task at a time", async () => {
        const w = await newWorker();
        for (let i = 0; i < 6; i++) await newTask(w);
        const provider = new Counting(clock);
        provider.failFirst = 1;
        provider.failWhenOnWay = 3;
        provider.waitsMs = 1_000;
        // The calls sent before the cool-down answer only once it has begun (or after 10 s): the three runs taken
        // before the 429 are all going when the loop says it goes one at a time, however slow the machine is, and no
        // fourth task is taken at three at once because the second call happened to answer first.
        provider.during = async () => {
          const until = performance.now() + 10_000;
          while (provider.cooled === null && performance.now() < until)
            await new Promise((r) => setTimeout(r, 10));
        };
        const waitsForModel: Handler = async (_t, _c, tools) => {
          const a = await tools.ask({
            messages: [{ role: "user", content: "Örnek." }],
            maxTokens: 10,
          });
          if (a.ok) return { handover: "Örnek: done." };
          return { handover: "Örnek: waits.", later: { seconds: 60, wait: "model_down" } };
        };
        const lines: string[] = [];
        let goingAtCool = 0;
        await runPool(pooled({ [w]: waitsForModel }, provider), {
          slots: 3,
          mode: "until-idle",
          stopped: () => false,
          say: (l) => {
            lines.push(l);
            if (l.includes("one task at a time") && provider.cooled === null) {
              provider.cooled = [];
              goingAtCool = provider.onWay;
            }
          },
          idleMs: 50,
        });
        expect(lines.some((l) => l.includes("one task at a time"))).toBe(true);
        // Before the 429 more than one call was on its way at once. After it, the runs already going may still send;
        // the three tasks taken after it each went alone (three at once would have sent them together).
        expect(provider.most).toBeGreaterThan(1);
        // Review L1, finding 4, and T9 review 3: the two runs still going at the cool-down had sent their calls
        // before it (they answer only once it has begun), so the cool-down saw exactly two on their way. The three
        // tasks taken after it each sent one call, and each went alone: nothing else was on its way.
        const cooled = provider.cooled ?? [];
        expect(goingAtCool).toBe(2);
        expect(cooled).toEqual([0, 0, 0]);
        expect(provider.sent).toHaveLength(6);
        // The one that waits is queued again for later, with no lease.
        const waiting = await asOwner<{ n: number }>(
          "select count(*)::int as n from task where worker = $1 and state = 'queued' and lease_until is null",
          [w],
        );
        expect(waiting[0]?.n).toBe(1);
        await asOwner("update task set state = 'stopped' where worker = $1 and state = 'queued'", [
          w,
        ]);
      }, 15_000);

      it("three at once with a provider that takes 2 s a call is about three times faster than one at a time", async () => {
        const time = async (slots: number) => {
          const w = await newWorker();
          for (let i = 0; i < 3; i++) await newTask(w);
          const provider = new Counting(clock);
          provider.waitsMs = 2_000;
          const started = performance.now();
          await runPool(pooled({ [w]: echo }, provider), {
            slots,
            mode: "until-idle",
            stopped: () => false,
            say: () => {},
            idleMs: 50,
          });
          expect(provider.sent).toHaveLength(3);
          return performance.now() - started;
        };
        const one = await time(1);
        const three = await time(3);
        expect(one).toBeGreaterThanOrEqual(6_000);
        expect(three).toBeLessThan(4_000);
        expect(one / three).toBeGreaterThan(2.2);
      }, 30_000);
    });
  });
}
