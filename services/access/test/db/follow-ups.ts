// Task A2: the worker loop gives the record service's follow-up tasks their card's budget and
// queues them (src/data/follow-ups.ts, src/work/loop.ts).
//
// These tests change the "month" budget row, which model-loop.test.ts owns: its tests run one after
// the other. So this file is not a test file of its own: model-loop.test.ts calls followUpTests() at
// its end, and these run after its other tests, in the same order.
//
// A follow-up task is written the way the record service writes it: signed in as hq_record, as
// hq_ingest, with its Brain named. Everything else is written as the owner, except the one task
// the access service writes itself (as hq_app). Made-up names only.

import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createData, type Data } from "../../src/data/index.js";
import { MONTH_LOCK, monthSpend } from "../../src/data/money.js";
import { work } from "../../src/data/tx.js";
import { monthWindow } from "../../src/model/index.js";
import { nodePool } from "../../src/platform/node.js";
import type { DbPool } from "../../src/platform/types.js";
import { queueFollowUps } from "../../src/work/loop.js";
import { TestClock } from "../support/platform.js";
import { ACCESS_URL, asOwner, OWNER_URL, unique } from "./support.js";

const RECORD_URL = process.env.RECORD_DATABASE_URL ?? "";

type TaskRow = {
  state: string;
  budget_usd: string;
  spent_usd: string;
  held_usd: string;
};

export function followUpTests() {
  describe("follow-up tasks get their card's budget (A2)", () => {
    let pool: ReturnType<typeof nodePool>;
    let data: Data;
    const clock = new TestClock();
    const logs: string[] = [];
    let brain: string;

    const round = (lockWaitMs?: number) =>
      queueFollowUps({
        data,
        clock,
        log: (l) => logs.push(l),
        ...(lockWaitMs ? { lockWaitMs } : {}),
      });

    async function setCap(usd: string | null) {
      if (usd === null) await asOwner("delete from budget where scope = 'month'");
      else {
        await asOwner(
          "insert into budget (scope, usd) values ('month', $1) on conflict (scope) do update set usd = excluded.usd",
          [usd],
        );
      }
    }

    /** The month's money as the caps count it now, plus this many dollars, as exact text. */
    async function monthPlus(usd: string): Promise<string> {
      const { month } = await work(pool, (tx) => monthSpend(tx, monthWindow(clock.now())));
      const rows = await asOwner<{ usd: string }>(
        "select ($1::numeric + $2::numeric)::text as usd",
        [month, usd],
      );
      return rows[0]?.usd ?? "0";
    }

    /** A worker with a current card that starts on a read file. Its job is "read" unless null. */
    async function newWorker(
      options: { usd?: unknown; startsOn?: unknown; paused?: boolean; job?: string | null } = {},
    ): Promise<string> {
      const worker = unique("ornek-reader");
      const card = {
        worker,
        ...(options.job === null ? {} : { job: options.job ?? "read" }),
        starts_on: options.startsOn ?? ["record.parsed"],
        ...(options.usd === undefined ? {} : { budget: { usd: options.usd } }),
      };
      await asOwner(
        "insert into worker_card (worker, n, card, status) values ($1, 1, $2::jsonb, 'current')",
        [worker, JSON.stringify(card)],
      );
      if (options.paused !== undefined) {
        await asOwner("insert into worker_switch (worker, paused) values ($1, $2)", [
          worker,
          options.paused,
        ]);
      }
      return worker;
    }

    /** A parser task that read a file of the Brain: the parent of a follow-up. */
    async function parentTask(worker = "parser"): Promise<{ parent: string; record: string }> {
      const records = await asOwner<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, sensitivity)
         values ($1, 'file', 'upload', 'Örnek dosya', 3) returning id::text`,
        [brain],
        true,
      );
      const tasks = await asOwner<{ id: string }>(
        `insert into task (brain_id, worker, kind, trigger, state)
         values ($1, $2, 'intake', 'event', 'done') returning id::text`,
        [brain, worker],
      );
      return { parent: tasks[0]?.id ?? "", record: records[0]?.id ?? "" };
    }

    /** A follow-up task, as the record service writes it. Answers its id. */
    async function followUp(worker: string): Promise<string> {
      const { parent, record } = await parentTask();
      const client = new pg.Client({ connectionString: RECORD_URL });
      await client.connect();
      try {
        await client.query("begin");
        await client.query("set local role hq_ingest");
        await client.query("select set_config('hq.brain', $1, true)", [brain]);
        await client.query(
          `insert into task (brain_id, worker, kind, trigger, state, input, parent_id)
           values ($1, $2, 'intake', 'event', 'waiting', jsonb_build_object('record_id', $3::text), $4)
           on conflict do nothing`,
          [brain, worker, record, parent],
        );
        await client.query("commit");
      } finally {
        await client.end();
      }
      const rows = await asOwner<{ id: string }>(
        "select id::text from task where parent_id = $1 and worker = $2",
        [parent, worker],
      );
      const id = rows[0]?.id;
      if (!id) throw new Error("the follow-up task was not written");
      return id;
    }

    async function taskRow(id: string): Promise<TaskRow> {
      const rows = await asOwner<TaskRow>(
        "select state, budget_usd::text, spent_usd::text, held_usd::text from task where id = $1",
        [id],
      );
      const row = rows[0];
      if (!row) throw new Error(`no task ${id}`);
      return row;
    }

    const fundedLines = async (id: string) =>
      asOwner<{ detail: Record<string, unknown> }>(
        "select detail from audit where action = 'task.funded' and object = $1",
        [`task:${id}`],
      );

    const waitingUntouched = { state: "waiting", budget_usd: "0", spent_usd: "0", held_usd: "0" };

    beforeAll(async () => {
      if (!RECORD_URL) throw new Error("These tests need RECORD_DATABASE_URL (pnpm with-db).");
      pool = nodePool(ACCESS_URL, () => {});
      data = createData(pool);
      const rows = await asOwner<{ id: string }>(
        "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id",
        [unique("ornek-follow")],
      );
      brain = rows[0]?.id ?? "";
    });
    afterAll(async () => {
      await setCap("1000");
      await pool.end();
    });
    beforeEach(async () => {
      logs.length = 0;
      await setCap("1000");
      // Follow-ups of earlier tests here count against the month's room: they end.
      await asOwner(
        `update task set state = 'stopped'
          where trigger = 'event' and parent_id is not null and state in ('waiting', 'queued', 'running')`,
      );
    });

    it("a follow-up from the record service gets exactly its card's budget and is queued", async () => {
      const worker = await newWorker({ usd: 0.05 });
      const id = await followUp(worker);
      expect(await taskRow(id)).toEqual(waitingUntouched);
      const got = await round();
      expect(got).toMatchObject({ kind: "done", waiting: [] });
      expect(got.kind === "done" ? got.funded : []).toEqual([
        { task: id, worker, cardN: 1, budgetUsd: "0.05" },
      ]);
      expect(await taskRow(id)).toEqual({
        ...waitingUntouched,
        state: "queued",
        budget_usd: "0.05",
      });
      expect((await fundedLines(id)).map((l) => l.detail)).toEqual([
        { worker, card_n: 1, budget_usd: "0.05" },
      ]);
      expect(logs.join("\n")).toContain(`queued with 0.05 dollars`);
    });

    it("run again, or after a lost answer: no more money, no second line", async () => {
      const worker = await newWorker({ usd: "0.2" });
      const id = await followUp(worker);
      await round();
      const again = await round();
      expect(again).toEqual({ kind: "done", funded: [], waiting: [] });
      // Also when the round itself is retried at the same moment.
      await Promise.all([round(), round()]);
      expect(await taskRow(id)).toMatchObject({ state: "queued", budget_usd: "0.2" });
      expect(await fundedLines(id)).toHaveLength(1);
    });

    it("a paused worker's task stays waiting and costs nothing; once switched on, it is queued", async () => {
      const worker = await newWorker({ usd: 0.05, paused: true });
      const id = await followUp(worker);
      await round();
      expect(await taskRow(id)).toEqual(waitingUntouched);
      expect(await fundedLines(id)).toEqual([]);
      await asOwner("update worker_switch set paused = false where worker = $1", [worker]);
      await round();
      expect(await taskRow(id)).toMatchObject({ state: "queued", budget_usd: "0.05" });
    });

    it("no current card, or a card with no budget it can be given: the task stays waiting", async () => {
      const retired = await newWorker({ usd: 0.05 });
      const a = await followUp(retired);
      await asOwner("update worker_card set status = 'retired' where worker = $1", [retired]);
      const noBudget = await followUp(await newWorker());
      const zero = await followUp(await newWorker({ usd: 0 }));
      const notPlain = await followUp(await newWorker({ usd: "1e3" }));
      const negative = await followUp(await newWorker({ usd: "-1" }));
      const notMoney = await followUp(await newWorker({ usd: { much: true } }));
      await round();
      for (const id of [a, noBudget, zero, notPlain, negative, notMoney]) {
        expect(await taskRow(id)).toEqual(waitingUntouched);
        expect(await fundedLines(id)).toEqual([]);
      }
    });

    it("a card that no longer starts on a read file: the task stays waiting", async () => {
      const worker = await newWorker({ usd: 0.05 });
      const id = await followUp(worker);
      await asOwner(
        `update worker_card set card = jsonb_set(card, '{starts_on}', '["hand"]') where worker = $1`,
        [worker],
      );
      await round();
      expect(await taskRow(id)).toEqual(waitingUntouched);
    });

    it("a waiting task of another shape gets no money this way", async () => {
      const worker = await newWorker({ usd: 0.05 });
      const person = await asOwner<{ id: string }>(
        "insert into person (email, name) values ($1, 'Örnek Kişi') returning id::text",
        [`${unique()}@example.com`],
      );
      const { parent: handParent } = await parentTask("ornek-planner");
      // Each is written by the record service and then differs from what it writes in one way,
      // changed as the owner. An update keeps made_by, so each one fails on its shape alone.
      const shapes: [string, string, unknown[]][] = [
        ["no parent", "parent_id = null", []],
        ["by hand", "trigger = 'hand'", []],
        ["a schedule", "trigger = 'schedule'", []],
        ["a budget already", "budget_usd = 0.01", []],
        ["money spent", "spent_usd = 0.01", []],
        ["research, not intake", "kind = 'research'", []],
        ["asked by a person", "asked_by = $2::uuid", [person[0]?.id]],
        ["a dry run", "dry_run = true", []],
        ["taken before", "attempts = 1", []],
        ["a handover", "handover = 'Örnek'", []],
        ["a dedupe", "dedupe = $2", [unique("ornek-dedupe")]],
        ["more in its input", `input = input || '{"more": 1}'`, []],
        ["a parent that is not the record service's", "parent_id = $2::uuid", [handParent]],
        ["queued already", "state = 'queued'", []],
      ];
      const ids: [string, string][] = [];
      for (const [name, change, values] of shapes) {
        // The record service's shape first, with a parent of its own (one per parent and worker).
        const id = await followUp(worker);
        await asOwner(`update task set ${change} where id = $1`, [id, ...values]);
        ids.push([name, id]);
      }
      await round();
      for (const [name, id] of ids) {
        const row = await taskRow(id);
        expect({ name, budget: row.budget_usd, lines: (await fundedLines(id)).length }).toEqual({
          name,
          budget: name === "a budget already" ? "0.01" : "0",
          lines: 0,
        });
      }
    }, 10_000);

    it("the same shape written by the access service gets no money and stays as it was (C8)", async () => {
      const worker = await newWorker({ usd: 0.05 });
      const { parent, record } = await parentTask();
      // Exactly the follow-up shape: waiting, by an event, a parent, budget 0. Written as hq_app.
      const made = await work(pool, (tx) =>
        tx.query<{ id: string }>(
          `insert into task (brain_id, worker, kind, trigger, state, input, parent_id)
           values ($1, $2, 'intake', 'event', 'waiting', jsonb_build_object('record_id', $3::text), $4)
           returning id::text as id`,
          [brain, worker, record, parent],
        ),
      );
      const fromApp = made[0]?.id ?? "";
      const before = await asOwner(
        "select t.*, (t.input = $2::jsonb) as same_input from task t where id = $1",
        [fromApp, JSON.stringify({ record_id: record })],
      );
      expect(before[0]).toMatchObject({ made_by: "hq_app", same_input: true, ...waitingUntouched });
      // The same worker's task from the record service is funded in the same round.
      const fromRecord = await followUp(worker);
      const got = await round();
      expect(got.kind === "done" ? got.funded.map((f) => f.task) : []).toEqual([fromRecord]);
      const after = await asOwner(
        "select t.*, (t.input = $2::jsonb) as same_input from task t where id = $1",
        [fromApp, JSON.stringify({ record_id: record })],
      );
      expect(after).toEqual(before);
      expect(await fundedLines(fromApp)).toEqual([]);
    });

    it("a card with no job: queued with budget 0, whatever its budget, and no room asked (C8)", async () => {
      const zero = await followUp(await newWorker({ job: null, usd: 0 }));
      const some = await followUp(await newWorker({ job: null, usd: "0.5" }));
      const none = await followUp(await newWorker({ job: null }));
      // Less than no room in the month: a task with a job already holds more than is left. A
      // task with no job asks for no room at all, not even for 0 dollars.
      const holder = await followUp(await newWorker({ usd: "0.4" }));
      await asOwner("update task set state = 'queued', budget_usd = 0.4 where id = $1", [holder]);
      await setCap(await monthPlus("0.1"));
      const got = await round();
      expect(got).toMatchObject({ kind: "done", waiting: [] });
      for (const id of [zero, some, none]) {
        expect(await taskRow(id)).toEqual({ ...waitingUntouched, state: "queued" });
        expect((await fundedLines(id)).map((l) => l.detail.budget_usd)).toEqual(["0"]);
      }
      // And with no cap for the month at all. A task with a job comes first in the round: it
      // stays waiting, and the round goes on to the task with no job behind it.
      const withJob = await followUp(await newWorker({ usd: "0.05" }));
      const noCap = await followUp(await newWorker({ job: null, usd: 0 }));
      await setCap(null);
      const later = await round();
      expect(later.kind === "done" ? later.funded.map((f) => f.task) : []).toEqual([noCap]);
      expect(await taskRow(withJob)).toEqual(waitingUntouched);
      expect(await fundedLines(withJob)).toEqual([]);
      expect(await taskRow(noCap)).toEqual({ ...waitingUntouched, state: "queued" });
      // With a cap again, only the task with a job is left to fund. Then nothing more.
      await setCap("1000");
      const capped = await round();
      expect(capped.kind === "done" ? capped.funded.map((f) => f.task) : []).toEqual([withJob]);
      expect(await round()).toEqual({ kind: "done", funded: [], waiting: [] });
    });

    it("a card with a job and budget 0 is still not funded (C8)", async () => {
      const id = await followUp(await newWorker({ job: "read", usd: 0 }));
      await round();
      expect(await taskRow(id)).toEqual(waitingUntouched);
      expect(await fundedLines(id)).toEqual([]);
    });

    it("the month's cap: a task is queued only when its budget fits in the month's room", async () => {
      const worker = await newWorker({ usd: "0.4" });
      const first = await followUp(worker);
      const second = await followUp(worker);
      // Room for one budget and a bit, not for two.
      await setCap(await monthPlus("0.6"));
      const got = await round();
      expect(got).toMatchObject({ kind: "done", waiting: [{ task: second, why: "month" }] });
      expect(await taskRow(first)).toMatchObject({ state: "queued", budget_usd: "0.4" });
      expect(await taskRow(second)).toEqual(waitingUntouched);
      expect(logs.join("\n")).toContain("1 wait, the month has no room");
      // The first one spends part of its budget: what it may still spend still counts.
      await asOwner("update task set spent_usd = 0.1, held_usd = 0.1 where id = $1", [first]);
      await round();
      expect(await taskRow(second)).toEqual(waitingUntouched);
      // Exactly enough room: it fits.
      await asOwner("update task set state = 'done', held_usd = 0 where id = $1", [first]);
      await setCap(await monthPlus("0.4"));
      await round();
      expect(await taskRow(second)).toMatchObject({ state: "queued", budget_usd: "0.4" });
    });

    it("no cap for the month: nothing is given money", async () => {
      const id = await followUp(await newWorker({ usd: 0.05 }));
      await setCap(null);
      await round();
      expect(await taskRow(id)).toEqual(waitingUntouched);
    });

    it("a round with a limit gives money to no more tasks than the limit", async () => {
      const worker = await newWorker({ usd: "0.01" });
      const ids = [await followUp(worker), await followUp(worker), await followUp(worker)];
      await setCap(await monthPlus("5"));
      const got = await queueFollowUps({ data, clock, log: () => {}, limit: 2 });
      expect(got).toMatchObject({ kind: "done" });
      const states = await Promise.all(ids.map(async (id) => (await taskRow(id)).state));
      expect(states.filter((s) => s === "queued")).toHaveLength(2);
      expect(states.filter((s) => s === "waiting")).toHaveLength(1);
    });

    it("two loops at once give out no more than the month holds", async () => {
      const worker = await newWorker({ usd: "0.3" });
      const ids = [await followUp(worker), await followUp(worker), await followUp(worker)];
      await setCap(await monthPlus("0.5")); // room for one
      // Each loop takes one task (limit 1), and a task another loop holds is skipped, so the two
      // loops take different tasks. Only the month's lock keeps both from being given money.
      const pools = [nodePool(ACCESS_URL, () => {}), nodePool(ACCESS_URL, () => {})];
      try {
        // The first loop is slow to commit, so the second runs while the first one's gift is
        // not yet visible. Without the month's lock, both would be given money.
        const slow: DbPool = {
          connect: async () => {
            const client = await pools[0]!.connect();
            const query = client.query.bind(client) as (...a: unknown[]) => Promise<unknown>;
            client.query = (async (...a: unknown[]) => {
              if (a[0] === "commit") await new Promise((r) => setTimeout(r, 500));
              return query(...a);
            }) as typeof client.query;
            return client;
          },
        };
        const loops = [createData(slow), createData(pools[1]!)];
        const rounds = await Promise.all(
          loops.map((d) =>
            queueFollowUps({ data: d, clock, log: () => {}, limit: 1 }).then((r) =>
              r.kind === "done" ? r.funded.length : -1,
            ),
          ),
        );
        expect(rounds.reduce((a, b) => a + b, 0)).toBe(1);
      } finally {
        await Promise.all(pools.map((p) => p.end()));
      }
      const states = await Promise.all(ids.map(async (id) => (await taskRow(id)).state));
      expect(states.filter((s) => s === "queued")).toHaveLength(1);
      expect(states.filter((s) => s === "waiting")).toHaveLength(2);
    });

    it("the month's lock is waited for a short time only: busy, and nothing changes", async () => {
      const id = await followUp(await newWorker({ usd: 0.05 }));
      const other = new pg.Client({ connectionString: OWNER_URL });
      await other.connect();
      try {
        await other.query("begin");
        await other.query("select pg_advisory_xact_lock($1)", [MONTH_LOCK]);
        const before = Date.now();
        expect(await round(200)).toEqual({ kind: "busy" });
        expect(Date.now() - before).toBeLessThan(5000);
        expect(await taskRow(id)).toEqual(waitingUntouched);
        expect(logs.join("\n")).toContain("the month's lock was busy");
      } finally {
        await other.query("rollback");
        await other.end();
      }
      await round();
      expect(await taskRow(id)).toMatchObject({ state: "queued" });
    });
  });
}
