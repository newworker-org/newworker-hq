// GET /api/month, signed in to the database as hq_access. Steps are written as the owner, with
// their own moments, in months long gone (2001), so no other test file's steps fall in them.
// The top bar's sum must equal the sum of run_step.cost_usd for the month (events.md, "Money").

import { monthReply } from "@hq/contracts";
import pg from "pg";
import { beforeAll, describe, expect, it } from "vitest";
import { monthMoney, spendOf } from "../../src/data/money.js";
import type { Tx } from "../../src/data/tx.js";
import { monthWindow } from "../../src/model/index.js";
import { devSettings, TestClock } from "../support/platform.js";
import { addPerson, asOwner, harness, OWNER_URL, unique } from "./support.js";

let email: string;
let taskId: string;
let n = 0;

/** One step as the owner, written at this moment and costing this much. */
async function step(at: string, cost: string) {
  n += 1;
  await asOwner(
    `insert into run_step (task_id, n, worker, kind, verb, cost_usd, at)
     values ($1, $2, 'ornek-worker', 'model', 'read', $3::numeric, $4::timestamptz)`,
    [taskId, n, cost, at],
  );
}

/** GET /api/month as the page asks it, with the service's clock at this moment. */
async function monthAt(at: string) {
  const h = harness(devSettings(email), { clock: new TestClock(new Date(at).getTime()) });
  try {
    const reply = await h.call("/api/month");
    expect(reply.status).toBe(200);
    return monthReply.parse(reply.json);
  } finally {
    await h.end();
  }
}

beforeAll(async () => {
  email = `${unique()}@example.com`;
  const h = harness(devSettings(email));
  try {
    await addPerson(h.data, { email });
  } finally {
    await h.end();
  }
  // A task that says it spent more than its steps: the bar counts the steps only. It holds
  // nothing: other test files check the month's caps at the same time, and a hold counts there.
  const rows = await asOwner<{ id: string }>(
    `insert into task (worker, trigger, state, spent_usd, wake_at, created_at)
     values ('ornek-worker', 'hand', 'done', 99, '2001-02-10', '2001-02-10') returning id`,
  );
  taskId = rows[0]?.id ?? "";
  // Both sides of each month edge, to the millisecond.
  await step("2001-01-31T23:59:59.999Z", "4.000000");
  await step("2001-02-01T00:00:00.000Z", "1.250000");
  await step("2001-02-14T12:00:00.000Z", "0.000007");
  await step("2001-02-28T23:59:59.999Z", "0.5");
  await step("2001-03-01T00:00:00.000Z", "8");
});

describe("GET /api/month", () => {
  it("signed out: 401 not_signed_in", async () => {
    const none = harness({ env: "development", access: null, devSignInEmail: null, robot: null });
    try {
      const reply = await none.call("/api/month");
      expect(reply.status).toBe(401);
      expect(reply.json).toEqual({ error: "not_signed_in" });
    } finally {
      await none.end();
    }
  });

  it("the steps written in the month, from its first millisecond to its last, and no others", async () => {
    const got = await monthAt("2001-02-15T09:00:00.000Z");
    expect(got.month).toBe("2001-02");
    expect(got.spent_usd).toBe(1.750007);
  });

  it("never the task's own spent_usd: only run_step.cost_usd", async () => {
    const rows = await asOwner<{ usd: string }>(
      `select coalesce(sum(cost_usd), 0)::text as usd from run_step
        where at >= '2001-02-01T00:00:00Z' and at < '2001-03-01T00:00:00Z'`,
    );
    expect((await monthAt("2001-02-01T00:00:00.000Z")).spent_usd).toBe(Number(rows[0]?.usd));
  });

  it("on each side of the edge, the month the clock is in", async () => {
    expect(await monthAt("2001-01-31T23:59:59.999Z")).toMatchObject({
      month: "2001-01",
      spent_usd: 4,
    });
    expect(await monthAt("2001-02-28T23:59:59.999Z")).toMatchObject({
      month: "2001-02",
      spent_usd: 1.750007,
    });
    expect(await monthAt("2001-03-01T00:00:00.000Z")).toMatchObject({
      month: "2001-03",
      spent_usd: 8,
    });
  });

  it("a month with no steps: 0, not missing", async () => {
    expect(await monthAt("2001-06-10T00:00:00.000Z")).toMatchObject({
      month: "2001-06",
      spent_usd: 0,
    });
  });

  it("the reply's shape: the month, the spend, and the cap as a number or null, and today (list 7, line 3)", async () => {
    const got = await monthAt("2001-02-15T09:00:00.000Z");
    expect(Object.keys(got)).toEqual(["month", "spent_usd", "cap_usd", "today_usd"]);
    expect(got.cap_usd === null || typeof got.cap_usd === "number").toBe(true);
  });

  it("the cap is the budget row 'month', or null when there is none", async () => {
    // model.test.ts changes that row while it runs, so the row is set here in a transaction
    // that is rolled back: what this test reads is its own, and no other file sees it.
    const client = new pg.Client({ connectionString: OWNER_URL });
    await client.connect();
    const tx: Tx = { query: async (sql, values) => (await client.query(sql, values)).rows };
    const window = monthWindow(new Date("2001-02-15T09:00:00.000Z"));
    try {
      await client.query("begin");
      await client.query(
        `insert into budget (scope, usd) values ('month', 123.45)
         on conflict (scope) do update set usd = excluded.usd`,
      );
      expect(await monthMoney(tx, window)).toEqual({ spentUsd: "1.750007", capUsd: "123.45" });
      await client.query("delete from budget where scope = 'month'");
      expect((await monthMoney(tx, window)).capUsd).toBeNull();
    } finally {
      await client.query("rollback");
      await client.end();
    }
  });

  it("never what tasks hold: a hold counts for the caps, and not on the bar", async () => {
    // In one transaction that is rolled back, so no other test file ever sees the hold.
    const client = new pg.Client({ connectionString: OWNER_URL });
    await client.connect();
    const tx: Tx = { query: async (sql, values) => (await client.query(sql, values)).rows };
    try {
      await client.query("begin");
      const held = await client.query<{ id: string }>(
        `insert into task (worker, trigger, state, held_usd, wake_at, created_at)
         values ('ornek-worker', 'hand', 'running', 50, '2001-02-10', '2001-02-10') returning id`,
      );
      const heldTask = held.rows[0]?.id ?? "";
      const window = monthWindow(new Date("2001-02-15T09:00:00.000Z"));
      const bar = await monthMoney(tx, window);
      const caps = await spendOf(tx, heldTask, window);
      expect(Number(bar.spentUsd)).toBe(1.750007);
      expect(Number(caps.month)).toBeGreaterThanOrEqual(50 + 1.750007);
    } finally {
      await client.query("rollback");
      await client.end();
    }
  });
});
