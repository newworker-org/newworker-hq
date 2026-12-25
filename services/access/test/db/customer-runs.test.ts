// A run of a customer's team on one case (docs/contracts/data.md, "A run on a case"): the order, who holds it, its steps,
// and its money, which HQ's month and total count without a name. Own database (vitest.config.ts): it owns the month and
// the total, and counts every step and every hold there is. Made-up model, no network, made-up names.

import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readBack } from "../../../../scripts/lib/case-read.js";
import { eraseCommand } from "../../../../scripts/lib/customer-erase.js";
import { checksFile, claimsFile, readingFile } from "../../src/customer/forms.js";
import { customers } from "../../src/data/customer/index.js";
import { keepPage } from "../../src/data/customer/pages.js";
import { runMoney } from "../../src/data/customer/run-money.js";
import { inCustomer } from "../../src/data/customer/tx.js";
import { createData } from "../../src/data/index.js";
import { MONTH_LOCK, totalSpend } from "../../src/data/money.js";
import { work } from "../../src/data/tx.js";
import { type Ask, createModel, type ModelDeps } from "../../src/model/index.js";
import type { Look } from "../../src/pages/types.js";
import { nodePool } from "../../src/platform/node.js";
import { json, version } from "../customer/sample.js";
import { AT, page } from "../support/case-world.js";
import { FakeModel, fakeCards, providerError, reply } from "../support/model.js";
import { TestClock } from "../support/platform.js";
import { makeCustomer } from "./customer-support.js";
import { ACCESS_URL, asOwner, OWNER_URL } from "./support.js";

const pool = nodePool(ACCESS_URL, () => {});
const clock = { now: () => new Date() };
const db = customers(pool, clock);
const data = createData(pool);
const owner = (sql: string, values: unknown[] = []) => asOwner(sql, values, true);
const one = async (sql: string, values: unknown[] = []) => (await owner(sql, values))[0] ?? {};

const MODEL = "ornek-model-is";
const ORDER = {
  models: { gather: MODEL, check: MODEL, write: MODEL },
  ...{ depth: "standard" as const, lookups: 40, searchPriced: "2026-12-25" },
};
const HQ_WORKER = "ornek-hq";

beforeAll(async () => {
  // One dollar a token, in and out: a call of 1 token in and 1 out holds 2 + 1 = 3 dollars and costs 2.
  await asOwner(
    `insert into model_price (model, valid_from, usd_in, usd_out, usd_cache_read, usd_cache_write, usd_cache_write_1h)
     values ($1, '2020-01-01', 1000000, 1000000, 1000000, 1000000, 1000000)`,
    [MODEL],
  );
  await asOwner("update model_route set model = $1 where job = 'read'", [MODEL]);
});
afterAll(() => pool.end());

let fake: FakeModel;
beforeEach(async () => {
  fake = new FakeModel(new TestClock());
  fake.count = 1;
  fake.usage = { input_tokens: 1, output_tokens: 1 };
  await asOwner("delete from budget where scope = 'total'");
  await asOwner("update budget set usd = 100000 where scope = 'month'");
  await asOwner("delete from worker_switch where worker = 'case-run'");
  // Runs that other tests left open are nobody's to take here.
  for (const { id } of await owner("select id from case_run where ended_at is null"))
    await db.stopRun(String(id), "rule:test");
  await asOwner("delete from spend_held");
});

const newCustomer = (monthUsd?: number | null) => makeCustomer(db, monthUsd);
type Mine = Awaited<ReturnType<typeof newCustomer>>;

/** An order, and the run a runner took on it. */
async function running(mine: Mine, limitUsd = "100", of?: string) {
  const caseId = of ?? (await mine.newCase());
  const { id } = await db.orderRun({ caseId, goal: "file", ...ORDER, limitUsd, who: mine.by });
  const run = await db.takeRun(60);
  if (run?.id !== id) throw new Error("another run was taken");
  return run;
}
type Run = Awaited<ReturnType<typeof running>>;

const BY = { part: "gather", talk: 1, who: "agent:researcher", model: MODEL } as const;
const wrapper = (run: Run, more: Partial<ModelDeps> = {}) =>
  createModel({
    ...{ data: runMoney(pool, run, BY), provider: fake, cards: fakeCards({}), clock },
    ...{ log: () => {}, stepRetryMs: [0, 0], ...more },
  });
const ask = (run: Run, more: Partial<Ask> = {}): Ask => ({
  task: { id: run.id, brainId: null, worker: BY.who },
  messages: [{ role: "user", content: "Örnek soru" }],
  maxTokens: 1,
  ...more,
});
const state = (run: { id: string }) =>
  one(
    "select state, reason, detail, tries, lapses, ended_at is not null as ended from case_run where id = $1",
    [run.id],
  );
const steps = (run: { id: string }) =>
  owner(
    "select n, part, talk, kind, state, model, cost_usd::text as usd, error, who from case_step where run_id = $1 order by n",
    [run.id],
  );
/** All the money HQ knows of without a name: what is spent, and what is held for calls on their way. */
const nameless = async () => {
  const r = await one(
    `select (select coalesce(sum(cost_usd), 0) from spend_kept)::text as spent,
            (select coalesce(sum(usd), 0) from spend_held)::text as held`,
  );
  return { spent: Number(r.spent), held: Number(r.held) };
};
const total = (usd: number) =>
  asOwner(
    `insert into budget (scope, usd) select 'total', $1 + (select coalesce(sum(cost_usd), 0) from run_step)
            + (select coalesce(sum(cost_usd), 0) from spend_kept) + (select coalesce(sum(held_usd), 0) from task)
     on conflict (scope) do update set usd = excluded.usd`,
    [usd],
  );
const refused = (work: Promise<unknown>) =>
  work.then(
    () => "done",
    (cause: Error) => cause.message,
  );

/** How many questions the example team asks at the depth of the order. */
const ASKED = version().team.questions.filter((q) => q.depth !== "deep").length;
describe("the order", () => {
  it("waits with what was ordered, and says so in the log", async () => {
    const mine = await newCustomer();
    const caseId = await mine.newCase();
    const { id } = await db.orderRun({
      caseId,
      goal: "card",
      ...ORDER,
      limitUsd: "3",
      who: mine.by,
    });
    expect(
      await one(
        "select case_id, goal, setup, limit_usd::text as usd, state, tries, who from case_run where id = $1",
        [id],
      ),
    ).toEqual({
      case_id: caseId,
      goal: "card",
      setup: {
        ...{ models: ORDER.models, depth: "standard", questions: ASKED, lookups: 40 },
        prices: { [MODEL]: "2020-01-01", search: "2026-12-25" },
      },
      usd: "3",
      state: "waiting",
      tries: 0,
      who: mine.by,
    });
    expect(
      await one(
        "select act, object, result, case_id, run_id, who from customer_log where object = 'run' and object_id = $1",
        [id],
      ),
    ).toEqual({
      act: "added",
      object: "run",
      result: "waiting",
      case_id: caseId,
      run_id: id,
      who: mine.by,
    });
  });

  it("is refused for a case that has a run, for a closed one, and without a limit for the month", async () => {
    const mine = await newCustomer();
    const order = (caseId: string, who = mine.by) =>
      refused(db.orderRun({ caseId, goal: "card", ...ORDER, limitUsd: "3", who }));
    const caseId = await mine.newCase();
    expect(await order(caseId)).toBe("done");
    expect(await order(caseId)).toContain("has a run already");
    const closed = await mine.newCase();
    await db.move({ caseId: closed, to: "closed", result: "dropped", who: mine.by });
    expect(await order(closed)).toContain("closed");

    const none = await newCustomer(null);
    expect(await order(await none.newCase(), none.by)).toContain("month_usd");
  });
});

describe("what the team's file says for an order", () => {
  const setupOf = async (more: object) => {
    const mine = await newCustomer();
    const caseId = await mine.newCase();
    const o = { caseId, goal: "card" as const, ...ORDER, limitUsd: "3", who: mine.by, ...more };
    const { id } = await db.orderRun(o);
    return (await one("select setup from case_run where id = $1", [id])).setup;
  };
  it("counts where the order says nothing: how many questions, and how many lookups", async () => {
    const { limits, questions } = version().team;
    for (const [depth, asked] of [
      ["quick", ["quick"]],
      ["deep", ["quick", "standard", "deep"]],
    ] as const)
      expect(await setupOf({ depth, lookups: undefined })).toMatchObject({
        ...{ depth, lookups: limits.lookups[depth] },
        questions: questions.filter((q) => (asked as readonly string[]).includes(q.depth)).length,
      });
  });
  it("says before anything is paid whether the quick look may end the run", async () => {
    const mine = await newCustomer();
    const caseId = await mine.newCase("Örnek Ambalaj", "https://ornek-ambalaj.example");
    const o = { caseId, goal: "file" as const, ...ORDER, limitUsd: "3", who: mine.by };
    const said = await db.planRun(o);
    expect(said).toMatchObject({ mode: "list", cardEnds: ["one_answer", "under_line"] });
    expect(said.setup).toMatchObject({ depth: "standard", lookups: 40 });
    expect(await owner("select 1 from case_run where case_id = $1", [caseId])).toEqual([]);
    await db.move({ caseId, to: "reading", who: mine.by });
    expect(await db.planRun(o)).toMatchObject({ cardEnds: null });
  });
  it("is refused with a model that has no price yet", async () => {
    const models = { ...ORDER.models, write: "ornek-model-none" };
    expect(await refused(setupOf({ models }))).toBe("There is no price for ornek-model-none");
  });
});

const SHUT = "https://ornek-dergi.example";
describe("how a run stands", () => {
  it("in numbers and keys: its take, its steps, its lookups, and its money", async () => {
    const mine = await newCustomer();
    const run = await running(mine, "7");
    expect(await db.runStands(run.id)).toEqual({
      ...{ id: run.id, caseId: run.caseId, goal: "file", state: "running", tries: 1 },
      ...{ reason: null, detail: null, waitsSince: null, limitUsd: "7", usd: "0" },
      ...{ steps: 0, calls: 0, lookups: 0, seconds: expect.any(Number) },
    });
    await wrapper(run).ask(ask(run));
    const step = { part: "gather", talk: 1, who: BY.who } as const;
    const shut = { address: `${SHUT}/b`, at: AT, opened: "shut", why: "closed" } as const;
    for (const look of [page(`${SHUT}/a`, { text: "Örnek" }), shut])
      await db.pageRead(run, { who: BY.who, look, listId: null }, (pageId) => ({
        ...{ ...step, kind: "page", pageId },
      }));
    await db.addStep(run, { ...step, kind: "note", message: { text: "Örnek" } });
    await db.endRun(run, { state: "stopped", reason: "rule", detail: "bankrupt" });
    expect(await db.runStands(run.id)).toMatchObject({
      ...{ state: "stopped", reason: "rule", detail: "bankrupt", usd: "2" },
      ...{ steps: 4, calls: 1, lookups: 1 },
    });
  });
});

describe("who holds a run", () => {
  it("is taken once, and again when its runner is gone. The one before can do nothing more", async () => {
    const mine = await newCustomer();
    const run = await running(mine);
    expect(run).toMatchObject({ goal: "file", setup: { depth: "standard" }, tries: 1 });
    expect(await db.takeRun(60)).toBeNull();
    expect(await db.keepRun(run, 60)).toBe(true);

    await owner("update case_run set lease_until = now() - interval '1 second' where id = $1", [
      run.id,
    ]);
    const again = await db.takeRun(60);
    expect(again).toMatchObject({ id: run.id, tries: 2 });
    expect(await db.keepRun(run, 60)).toBe(false);
    expect(await db.endRun(run, { state: "done" })).toBe(false);
    expect(await refused(db.addStep(run, { part: "gather", kind: "note", who: BY.who }))).toContain(
      "another runner",
    );
    expect(await state(run)).toMatchObject({ state: "running", lapses: 1 });
    expect(await db.endRun(again as Run, { state: "done" })).toBe(true);
    expect(await state(run)).toMatchObject({ state: "done", ended: true });
  });

  it("is not taken for good when its runner dies each time", async () => {
    const run = await running(await newCustomer());
    for (const lapses of [1, 2]) {
      await owner("update case_run set lease_until = now() - interval '1 second' where id = $1", [
        run.id,
      ]);
      expect(await db.takeRun(60)).toMatchObject({ id: run.id });
      expect(await state(run)).toMatchObject({ lapses });
    }
    await owner("update case_run set lease_until = now() - interval '1 second' where id = $1", [
      run.id,
    ]);
    expect(await db.takeRun(60)).toBeNull();
    expect(await state(run)).toMatchObject({
      state: "failed",
      reason: "broken",
      detail: "runner_died",
    });
  });

  it("gives it back for a while, and takes it when that is over", async () => {
    const run = await running(await newCustomer());
    expect(await db.giveBackRun(run, { seconds: 600 })).toBe(true);
    expect(await state(run)).toMatchObject({ state: "waiting", reason: null });
    expect(await db.takeRun(60)).toBeNull();
    await owner("update case_run set wake_at = now() where id = $1", [run.id]);
    expect(await db.takeRun(60)).toMatchObject({ id: run.id, tries: 2 });
    expect(await state(run)).toMatchObject({ state: "running", reason: null, lapses: 0 });
  });

  it("waits for a service that doesn't answer, says which, and stops after so many hours without an answer", async () => {
    const run = await running(await newCustomer());
    const wait = (held: Run, reason: "model_down" | "search_down", again: boolean) =>
      db.waitRun(held, { reason, seconds: 60, again, hours: 6 });
    const later = async (hours: number) => {
      await owner(
        "update case_run set wake_at = now(), waits_since = waits_since - make_interval(hours => $2) where id = $1",
        [run.id, hours],
      );
      const held = await db.takeRun(60);
      if (held?.id !== run.id) throw new Error("another run was taken");
      return held;
    };
    expect(await wait(run, "model_down", false)).toBe(true);
    expect(await state(run)).toMatchObject({ state: "waiting", reason: "model_down" });
    // It answered in between, so the hours begin again.
    let held = await later(7);
    await wait(held, "search_down", false);
    expect(await state(run)).toMatchObject({ state: "waiting", reason: "search_down" });
    held = await later(5);
    await wait(held, "search_down", true);
    expect(await state(run)).toMatchObject({ state: "waiting", reason: "search_down" });
    held = await later(1);
    expect(await wait(held, "search_down", true)).toBe(true);
    expect(await state(run)).toMatchObject({
      ...{ state: "stopped", reason: "waited", detail: "search_down" },
    });
    expect(await wait(held, "search_down", true)).toBe(false);
    // Somebody lets it go on: the hours begin again.
    await db.goOnRun(run.id, "rule:test");
    const [row] = await owner("select waits_since, ended_at from case_run where id = $1", [run.id]);
    expect(row).toEqual({ waits_since: null, ended_at: null });
  });

  it("stops for a person, and goes on for one, also with more money", async () => {
    const mine = await newCustomer();
    const run = await running(mine);
    await db.stopRun(run.id, mine.by);
    expect(await state(run)).toMatchObject({ state: "stopped", reason: "person" });
    expect(await db.keepRun(run, 60)).toBe(false);
    await db.goOnRun(run.id, mine.by, "7");
    expect(
      await one("select state, limit_usd::text as usd from case_run where id = $1", [run.id]),
    ).toEqual({ state: "waiting", usd: "7" });
    const again = (await db.takeRun(60)) as Run;
    expect(again).toMatchObject({ id: run.id, limitUsd: "7" });
    await db.endRun(again, { state: "done" });
    expect(await refused(db.goOnRun(run.id, mine.by))).toContain("done");
    expect(
      (
        await owner(
          "select result, who from customer_log where object = 'run' and object_id = $1 order by seq",
          [run.id],
        )
      ).map((l) => l.result),
    ).toEqual(["waiting", "running", "stopped/person", "waiting", "running", "done"]);
  });

  it("stops when its case is closed", async () => {
    const mine = await newCustomer();
    const run = await running(mine);
    await db.move({ caseId: run.caseId, to: "closed", result: "dropped", who: mine.by });
    expect(await state(run)).toMatchObject({ state: "stopped", reason: "case_closed" });
    expect(await refused(db.goOnRun(run.id, mine.by))).toContain("closed");
  });
});

describe("HQ's switch, and its question whether work waits", () => {
  it("counts a run that waits or runs, and no other", async () => {
    const mine = await newCustomer();
    await asOwner(
      "update task set state = 'done', lease_until = null where state in ('queued', 'running')",
    );
    expect((await data.dueWork()).loop).toBe(false);
    const run = await running(mine);
    expect((await data.dueWork()).loop).toBe(true);
    await db.giveBackRun(run, { seconds: 600 });
    expect((await data.dueWork()).loop).toBe(true);
    await db.stopRun(run.id, mine.by);
    expect((await data.dueWork()).loop).toBe(false);
  });

  it("off: no run is taken, and one that runs makes no call more", async () => {
    const mine = await newCustomer();
    const run = await running(mine);
    const off = (paused: boolean) => data.switches.set("case-run", paused, mine.by.slice(5));
    expect(await off(true)).toEqual({ paused: true });
    expect(await wrapper(run).ask(ask(run))).toMatchObject({
      ok: false,
      why: "task_not_running",
      reason: "the task is switched_off",
    });
    expect(fake.sent).toHaveLength(0);
    await db.giveBackRun(run, { seconds: 0 });
    expect(await db.takeRun(60)).toBeNull();
    expect((await data.dueWork()).loop).toBe(false);
    await off(false);
    expect(await db.takeRun(60)).toMatchObject({ id: run.id });
  });

  it("its page says why nothing takes it: the switch, with the day it was turned off, or a customer that rests", async () => {
    const mine = await newCustomer();
    const caseId = await mine.newCase();
    const { id } = await db.orderRun({
      caseId,
      goal: "file",
      ...ORDER,
      limitUsd: "9",
      who: mine.by,
    });
    const rests = async () => (await db.runToLookAt(id)).rests;
    expect(await rests()).toBeNull();
    const off = (paused: boolean) => data.switches.set("case-run", paused, mine.by.slice(5));
    await off(true);
    const first = await rests();
    expect(first).toEqual({ why: "switch", since: expect.stringMatching(/^\d{4}-\d\d-\d\dT/) });
    // Turned off twice, it still rests since the first time.
    await off(true);
    expect(await rests()).toEqual(first);
    await off(false);
    await off(true);
    expect(await rests()).not.toEqual(first);
    await off(false);
    await mine.load("paused", 100);
    expect(await rests()).toEqual({ why: "paused" });
  });
});

describe("the money of a call", () => {
  it("is held while it is on its way, then spent, in the run and in HQ's month and total. HQ sees no name", async () => {
    const run = await running(await newCustomer());
    const before = await nameless();
    const hqs = () =>
      one(`select (select count(*) from task)::int as task, (select count(*) from run_step)::int as step,
                  (select count(*) from queue_item)::int as queue, (select count(*) from history_line)::int as history, (select count(*) from audit)::int as audit`);
    const rows = await hqs();
    await total(1000);
    const DAY = { from: new Date(Date.now() - 3_600_000), to: new Date(Date.now() + 3_600_000) };
    const monthBefore = Number((await data.monthSpend(DAY)).month);
    let [during, month] = [before, 0];
    fake.during = async () => {
      during = await nameless();
      month = Number((await data.monthSpend(DAY)).month);
    };
    const kept: unknown[] = [];
    const answer = await wrapper(run).ask(
      ask(run, {
        keep: (r) => {
          kept.push(r);
          return { said: r.content };
        },
      }),
    );
    expect(answer).toMatchObject({ ok: true, costUsd: "2" });
    expect(during).toEqual({ spent: before.spent, held: before.held + 3 });
    expect(month).toBe(monthBefore + 3);
    expect(Number((await data.monthSpend(DAY)).month)).toBe(monthBefore + 2);
    expect(await nameless()).toEqual({ spent: before.spent + 2, held: before.held });
    expect(await steps(run)).toEqual([
      {
        n: 1,
        part: "gather",
        talk: 1,
        kind: "model",
        state: "ok",
        model: MODEL,
        usd: "2",
        error: null,
        who: BY.who,
      },
    ]);
    expect(
      await one(
        "select message, tokens_in, tokens_out, ms is not null as timed from case_step where run_id = $1",
        [run.id],
      ),
    ).toEqual({
      message: { said: reply(MODEL, {}).content },
      tokens_in: 1,
      tokens_out: 1,
      timed: true,
    });
    expect(await hqs()).toEqual(rows);
  });

  it("keeps an answer with its personal values put back, so the talk can go on as it was", async () => {
    const run = await running(await newCustomer());
    fake.script = (request) =>
      JSON.stringify(request.messages).match(/\[\[phone-\d+\]\]/)?.[0] ?? "none";
    await wrapper(run).ask(
      ask(run, {
        messages: [{ role: "user", content: "Ara: 0532 123 45 67" }],
        keep: (r) => r.content,
      }),
    );
    expect(JSON.stringify(fake.sent)).not.toContain("123 45 67");
    expect(
      (
        await one("select message -> 0 ->> 'text' as said from case_step where run_id = $1", [
          run.id,
        ])
      ).said,
    ).toBe("0532 123 45 67");
  });

  it("of a search is its price, and its answer is kept", async () => {
    const run = await running(await newCustomer());
    const search = { query: "Örnek arama", results: ["https://ornek.example/"] };
    const answer = await wrapper(run).callPriced({
      ...{ task: ask(run).task, target: "search", usd: "0.5", verb: "found", what: "A search" },
      ...{ send: async () => search, keep: (r) => r },
    });
    expect(answer).toMatchObject({ ok: true, costUsd: "0.5" });
    expect(
      await one(
        "select kind, model, cost_usd::text as usd, message from case_step where run_id = $1",
        [run.id],
      ),
    ).toEqual({
      kind: "search",
      model: null,
      usd: "0.5",
      message: search,
    });
  });

  it("is nothing when the provider refused, and the whole hold when nobody knows", async () => {
    const run = await running(await newCustomer());
    const before = await nameless();
    fake.fail = providerError(529);
    expect(await wrapper(run).ask(ask(run))).toMatchObject({
      ok: false,
      why: "failed",
      unbilled: true,
    });
    fake.fail = new Error("lost");
    expect(await wrapper(run).ask(ask(run))).toMatchObject({
      ok: false,
      why: "failed",
      unbilled: false,
    });
    expect((await steps(run)).map((s) => [s.state, s.usd])).toEqual([
      ["failed", "0"],
      ["failed", "3"],
    ]);
    expect(await nameless()).toEqual({ spent: before.spent + 3, held: before.held });
  });
});

describe("the limits", () => {
  it.each([
    ["run", async (_: Mine) => {}, "2.99"],
    [
      "product",
      async (m: Mine) => {
        await m.load("active", 2.99);
      },
      "100",
    ],
    [
      "month",
      async (_: Mine) => {
        await asOwner("update budget set usd = 2.99 where scope = 'month'");
      },
      "100",
    ],
    [
      "total",
      async (_: Mine) => {
        await total(2.99);
      },
      "100",
    ],
  ])(
    "the one of the %s stops the run before anything is sent, and it may go on later",
    async (limit, set, limitUsd) => {
      const mine = await newCustomer();
      // Earlier months are no part of this one.
      if (limit === "month") await owner("update spend_kept set at = at - interval '2 months'");
      const run = await running(mine, limitUsd);
      await set(mine);
      const queue = () => one("select count(*)::int as n from queue_item");
      const before = [await nameless(), await queue()];
      expect(await wrapper(run).ask(ask(run))).toMatchObject({ ok: false, why: "cap", cap: limit });
      expect(fake.sent).toHaveLength(0);
      expect(await state(run)).toMatchObject({ state: "stopped", reason: "money", detail: limit });
      expect(await steps(run)).toMatchObject([{ kind: "note", state: "skipped", usd: "0" }]);
      expect([await nameless(), await queue()]).toEqual(before);

      await mine.load("active", 1000);
      await asOwner("update budget set usd = 100000 where scope = 'month'");
      await asOwner("delete from budget where scope = 'total'");
      await db.goOnRun(run.id, mine.by, "100");
      const again = (await db.takeRun(60)) as Run;
      expect(await wrapper(again).ask(ask(again))).toMatchObject({ ok: true });
    },
  );

  it("count what earlier runs of the product spent this month, and what calls on their way hold", async () => {
    const mine = await newCustomer(8);
    const first = await running(mine);
    await wrapper(first).ask(ask(first)); // 2 spent
    await db.endRun(first, { state: "done" });
    const [a, b] = [await running(mine), await running(mine)];
    const other: unknown[] = [];
    fake.during = async () => {
      fake.during = null;
      other.push(await wrapper(b).ask(ask(b))); // 2 spent and 3 held: 3 more is 8, and fits
      other.push(await wrapper(b).ask(ask(b))); // 4 spent and 3 held: 3 more is 10
    };
    expect(await wrapper(a).ask(ask(a))).toMatchObject({ ok: true });
    expect(other).toMatchObject([{ ok: true }, { ok: false, cap: "product" }]);
  });

  it("stop a copy that needs a total and has none", async () => {
    const run = await running(await newCustomer());
    expect(await wrapper(run, { totalNeeded: true }).ask(ask(run))).toMatchObject({
      ok: false,
      cap: "total",
    });
  });

  it("one lock for both sides: of a call of HQ's and a customer's at the same moment only one gets the last room", async () => {
    const mine = await newCustomer();
    const run = await running(mine);
    fake.waitsMs = 50; // the first one still holds its money when the second one asks
    const hq = createModel({
      data,
      provider: fake,
      cards: fakeCards({}),
      clock,
      log: () => {},
      stepRetryMs: [0, 0],
    });
    for (let n = 0; n < 5; n += 1) {
      const task = await data.startTask({
        ...{ brainId: null, worker: HQ_WORKER, kind: "research", trigger: "hand", askedBy: null },
        ...{ budgetUsd: "100", dryRun: false },
      });
      await total(5);
      // Both stand at the lock before either gets it.
      const waiting =
        "select count(*)::int as n from pg_locks where locktype = 'advisory' and not granted and database = (select oid from pg_database where datname = current_database())";
      let answers: Promise<unknown[]> = Promise.resolve([]);
      await holding(MONTH_LOCK, async () => {
        answers = Promise.all([
          hq.ask({
            job: "read",
            task: { id: task, brainId: null, worker: HQ_WORKER },
            messages: [{ role: "user", content: "Örnek" }],
            maxTokens: 1,
          }),
          wrapper(run).ask(ask(run)),
        ]);
        await expect.poll(async () => (await one(waiting)).n, { timeout: 5000 }).toBe(2);
      });
      const done = (await answers) as { ok: boolean; cap?: string }[];
      expect(done.filter((a) => a.ok)).toHaveLength(1);
      expect(done.find((a) => !a.ok)).toMatchObject({ why: "cap", cap: "total" });
      if (!done[1]?.ok) {
        await db.goOnRun(run.id, mine.by);
        Object.assign(run, await db.takeRun(60));
      }
    }
  });
});

/** Holds an advisory lock on a connection of its own while "during" runs. */
async function holding(key: number, during: () => Promise<void>) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("select pg_advisory_xact_lock($1)", [key]);
    await during();
  } finally {
    await client.query("rollback");
    client.release();
  }
}

describe("a program that dies with a call on its way", () => {
  it("leaves a hold. The next one writes it as a step at its highest cost, and an answer that comes late costs nothing more", async () => {
    const run = await running(await newCustomer());
    const before = await nameless();
    let again: Run | null = null;
    let between: unknown[] = [];
    fake.during = async () => {
      await owner("update case_run set lease_until = now() - interval '1 second' where id = $1", [
        run.id,
      ]);
      again = await db.takeRun(60);
      between = [await nameless(), await steps(run)];
    };
    expect(await wrapper(run).ask(ask(run))).toMatchObject({ ok: true });
    expect(again).toMatchObject({ tries: 2 });
    expect(between).toMatchObject([
      { spent: before.spent + 3, held: before.held },
      [{ n: 1, kind: "note", state: "failed", usd: "3" }],
    ]);
    expect((await steps(run)).map((s) => [s.kind, s.usd])).toEqual([
      ["note", "3"],
      ["model", "0"],
    ]);
    expect((await steps(run))[1]?.error).toContain("counted already");
    expect(await nameless()).toEqual({ spent: before.spent + 3, held: before.held });
  });

  it("a paid answer that could not be saved ends the run, and its cost is saved", async () => {
    const run = await running(await newCustomer());
    const before = await nameless();
    const side = runMoney(pool, run, BY);
    let tries = 0;
    const broken = {
      ...side,
      writeStep: async () => {
        tries += 1;
        throw new Error("not saved");
      },
    };
    await expect(wrapper(run, { data: broken }).ask(ask(run))).rejects.toThrow("not saved");
    expect(tries).toBe(3);
    expect(await state(run)).toMatchObject({ state: "failed", reason: "not_recorded" });
    expect(await steps(run)).toMatchObject([{ kind: "note", state: "failed", usd: "3" }]);
    expect(await nameless()).toEqual({ spent: before.spent + 3, held: before.held });
  });

  it("a step is written once, also when the answer to its saving got lost", async () => {
    const run = await running(await newCustomer());
    const side = runMoney(pool, run, BY);
    let lost = true;
    const flaky: typeof side = {
      ...side,
      writeStep: async (step, hold) => {
        const done = await side.writeStep(step, hold);
        if (!lost) return done;
        lost = false;
        throw new Error("the answer got lost");
      },
    };
    const before = await nameless();
    expect(await wrapper(run, { data: flaky }).ask(ask(run))).toMatchObject({
      ok: true,
      step: { n: 1 },
    });
    expect(await steps(run)).toHaveLength(1);
    expect(await nameless()).toEqual({ spent: before.spent + 2, held: before.held });
  });
});

const erasePerson = (mine: Mine, run: Run) =>
  eraseCommand(
    ["person", run.caseId, "p1", "--name", "Örnek Kişi", "--by", mine.by],
    OWNER_URL,
    () => {},
  );
/** Whoever looks again: the run's lease is over, and the next one takes it. */
const takenAway = async (run: Run) => {
  await owner("update case_run set lease_until = now() - interval '1 second' where id = $1", [
    run.id,
  ]);
  return (await db.takeRun(60)) as Run;
};

describe("words that arrive late", () => {
  const said = async (run: Run) =>
    (
      await owner(
        "select kind, cost_usd::text as usd, message from case_step where run_id = $1 order by n",
        [run.id],
      )
    ).map((s) => [s.kind, s.usd, s.message]);
  const talk = (run: Run, during: () => Promise<unknown>) => {
    fake.during = async () => {
      fake.during = null;
      await during();
    };
    return wrapper(run).ask(ask(run, { keep: (r) => r.content }));
  };
  const WORDS = reply(MODEL, {}).content;

  it("an answer after a person was erased leaves its cost and no words", async () => {
    const mine = await newCustomer();
    const run = await running(mine);
    expect(await talk(run, () => erasePerson(mine, run))).toMatchObject({ ok: true });
    expect(await said(run)).toEqual([["model", "2", null]]);
    expect(await state(run)).toMatchObject({ state: "stopped", reason: "words_gone" });
  });

  it("nor does one of a run that had stopped before, without a word in it", async () => {
    const mine = await newCustomer();
    const run = await running(mine);
    await talk(run, async () => {
      await db.stopRun(run.id, mine.by);
      expect(await erasePerson(mine, run)).toBe(0);
    });
    expect(await said(run)).toEqual([["model", "2", null]]);
    expect(await refused(db.goOnRun(run.id, mine.by))).toContain("no longer");
  });

  it("nor does one after the 14 days", async () => {
    const run = await running(await newCustomer());
    await wrapper(run).ask(ask(run, { keep: (r) => r.content }));
    await talk(run, () => data.forgetPages(14, new Date(Date.now() + 15 * 86_400_000)));
    expect(await said(run)).toEqual([
      ["model", "2", null],
      ["model", "2", null],
    ]);
  });

  it("an answer to a runner that was given up stands in nobody's talk", async () => {
    const run = await running(await newCustomer());
    await talk(run, () => takenAway(run));
    expect(await said(run)).toEqual([
      ["note", "3", null],
      ["model", "0", null],
    ]);
  });

  it("an answer after somebody stopped the run is kept: it is paid, and the run may go on", async () => {
    const mine = await newCustomer();
    const run = await running(mine);
    await talk(run, () => db.stopRun(run.id, mine.by));
    expect(await said(run)).toEqual([["model", "2", WORDS]]);
  });

  const look = (address: string): Look => ({
    ...{ address, at: new Date().toISOString(), final: address, status: 200, opened: "content" },
    ...{ title: "Örnek Kişi", date: "2026-11-03", text: "Örnek Kişi atandı." },
    ...{ menu: [], channels: [], films: [], unseen: [], links: [], changed: null },
    ...{ pictures: { silent: 0, said: [] }, own: 700 },
  });
  const pages = (run: Run) =>
    owner(
      "select address, final_address, title, text, beside is not null as beside, opened, run_id from case_page where case_id = $1 order by at",
      [run.caseId],
    );

  it("a page is kept with its words while its runner has the run. After that only the site is", async () => {
    const mine = await newCustomer();
    const run = await running(mine);
    const keep = (path: string) =>
      db.keepPage({
        ...{ caseId: run.caseId, who: BY.who, look: look(`https://ornek.example/${path}`), run },
      });
    await keep("ilk");
    await takenAway(run);
    await keep("ornek-kisi");
    const all = { opened: "content", run_id: run.id };
    expect(await pages(run)).toEqual([
      {
        ...{ address: "https://ornek.example/ilk", final_address: "https://ornek.example/ilk" },
        ...{ title: "Örnek Kişi", text: "Örnek Kişi atandı.", beside: true, ...all },
      },
      {
        ...{ address: "https://ornek.example/", final_address: null },
        ...{ title: null, text: null, beside: false, ...all },
      },
    ]);
  });

  it("an erase waits for a page that is being written, and takes its words too", async () => {
    const mine = await newCustomer();
    const run = await running(mine);
    let erased: Promise<number> = Promise.resolve(1);
    await inCustomer(pool, run.customerId, BY.who, async (tx) => {
      await tx.query("select 1 from case_run where id = $1 for update", [run.id]);
      erased = erasePerson(mine, run);
      const waiting =
        "select count(*)::int as n from pg_locks where not granted and locktype in ('transactionid', 'tuple')";
      await expect.poll(async () => (await one(waiting)).n, { timeout: 5000 }).toBe(1);
      const address = "https://ornek.example/ornek-kisi";
      await keepPage(tx, { caseId: run.caseId, who: BY.who, look: look(address), run });
    });
    expect(await erased).toBe(0);
    const [page, ...more] = await pages(run);
    expect([page?.text, page?.beside, more]).toEqual([null, false, []]);
    expect(JSON.stringify(page)).not.toMatch(/Kişi|kisi/);
  });

  it("a file is taken only from the runner that has the run, and for its own case", async () => {
    const mine = await newCustomer();
    const caseId = await mine.newCase("Örnek Ambalaj", "https://ornek-ambalaj.example");
    const run = await running(mine, "100", caseId);
    const sha = () => randomUUID().replaceAll("-", "").repeat(2);
    const claims = claimsFile.parse(json("claims.json"));
    const checks = checksFile.parse(json("checks.json"));
    const reading = readingFile.parse(json("reading.json"));
    const other = await running(mine);
    expect(
      await refused(db.addClaims({ caseId, file: claims, sha256: sha(), run: other })),
    ).toContain("another case");
    await db.addClaims({ caseId, file: claims, sha256: sha(), run });
    await db.addChecks({ caseId, file: checks, sha256: sha(), run });
    expect(
      await owner(
        `select 'claim' as what, count(*)::int as n, count(run_id)::int as of from case_claim where case_id = $1
         union all select 'check', count(*)::int, count(run_id)::int from case_claim_check where case_id = $1
         union all select 'score', count(*)::int, count(run_id)::int from case_score where case_id = $1
         union all select 'handed_in', count(*)::int, count(run_id)::int from customer_log where case_id = $1 and act = 'handed_in'`,
        [caseId],
      ),
    ).toEqual([
      { what: "claim", n: claims.claims.length, of: claims.claims.length },
      { what: "check", n: checks.checks.length, of: checks.checks.length },
      { what: "score", n: 2, of: 2 },
      { what: "handed_in", n: 2, of: 2 },
    ]);
    await takenAway(run);
    for (const late of [
      () => db.addClaims({ caseId, file: claims, sha256: sha(), run }),
      () => db.addChecks({ caseId, file: checks, sha256: sha(), run }),
      () => db.addReading({ caseId, file: reading, sha256: sha(), run }),
    ])
      expect(await refused(late())).toContain("another runner has it. Nothing was written");
  });
});

describe("the case while a run works on it", () => {
  const sha = () => randomUUID().replaceAll("-", "").repeat(2);
  const CASE = ["Örnek Ambalaj", "https://ornek-ambalaj.example"] as const;
  const claims = (stage: "card" | "file") => claimsFile.parse({ ...json("claims.json"), stage });
  const allHold = () => {
    const file = checksFile.parse(json("checks.json"));
    for (const c of file.checks) c.verdict = "holds";
    return file;
  };
  const caseState = async (caseId: string) => (await db.stands(caseId)).state;

  it("stands where it is until the run has finished, and then goes where its last score leads", async () => {
    const mine = await newCustomer();
    const caseId = await mine.newCase(...CASE);
    const run = await running(mine, "100", caseId);
    // The quick look moves it at once: it only asks whether the work goes on.
    await db.addClaims({ caseId, file: claims("card"), sha256: sha(), run });
    expect(await caseState(caseId)).toBe("reading");
    const again = { ...claims("file"), depth: "standard" as const };
    expect(await db.addClaims({ caseId, file: again, sha256: sha(), run })).toMatchObject({
      ...{ state: "reading", stays: "at_work" },
    });
    // A person's answer in the middle of it moves nothing either.
    const said = { caseId, key: "our_share", answer: "full" as const, who: mine.by };
    expect(await db.answer(said)).toMatchObject({ state: "reading", stays: "at_work" });
    const checks = allHold();
    checks.checks = checks.checks.map((c) => ({ ...c, claim: c.claim + 5 }));
    expect(await db.addChecks({ caseId, file: checks, sha256: sha(), run })).toMatchObject({
      stays: "at_work",
    });
    const scores = async () =>
      (await one("select count(*)::int as n from case_score where case_id = $1", [caseId])).n;
    const before = await scores();
    expect(await db.finishRun(run)).toBe(true);
    // The first five claims of the same run still stand unchecked behind nothing: the last answers count.
    expect([await caseState(caseId), await scores()]).toEqual(["to_decide", before]);
    expect(await state(run)).toMatchObject({ state: "done", reason: null });
    expect(await db.finishRun(run)).toBe(false);
  });

  it("is closed at once by a stop rule, and the run ends with it", async () => {
    const mine = await newCustomer();
    const caseId = await mine.newCase(...CASE);
    const run = await running(mine, "100", caseId);
    await db.addClaims({ caseId, file: claims("card"), sha256: sha(), run });
    const file = claims("file");
    file.stops = [{ rule: "bankrupt", answer: "yes", claims: ["c"], why: "Evet: karar var." }];
    // In the finished file it waits for the checker, as every claim behind the score does.
    expect(await db.addClaims({ caseId, file, sha256: sha(), run })).toMatchObject({
      ...{ state: "reading", stays: "unchecked" },
    });
    const checks = allHold();
    checks.checks = checks.checks.map((c) => ({ ...c, claim: c.claim + 5 }));
    await db.addChecks({ caseId, file: checks, sha256: sha(), run });
    expect(await caseState(caseId)).toBe("closed");
    expect(await state(run)).toMatchObject({
      state: "stopped",
      reason: "rule",
      detail: "bankrupt",
    });
  });

  it("its run stops when a person takes it in hand, and none is ordered while it waits for a person", async () => {
    const mine = await newCustomer();
    const caseId = await mine.newCase(...CASE);
    const run = await running(mine, "100", caseId);
    await db.move({ caseId, to: "later", who: mine.by });
    expect(await state(run)).toMatchObject({ state: "stopped", reason: "person" });
    await db.move({ caseId, to: "reading", who: mine.by });
    await db.move({ caseId, to: "to_decide", who: mine.by });
    const order = db.orderRun({ caseId, goal: "file", ...ORDER, limitUsd: "1", who: mine.by });
    expect(await refused(order)).toContain('stands in "to_decide" and waits for a person');
  });

  it("holds what is handed in against the run's own version of the team, not a newer one", async () => {
    const mine = await newCustomer();
    const caseId = await mine.newCase(...CASE);
    const run = await running(mine, "100", caseId);
    const newer = version();
    newer.profile.customer = mine.customer.short;
    for (const q of newer.team.questions) if (q.key === "second_plant") q.must = true;
    newer.team.questions.push({ ...newer.team.questions[0], key: "extra", must: true } as never);
    const folder = "2026-12-25-2";
    await db.loadTeam({ productId: mine.productId, folder, version: newer, who: mine.by });
    await db.addClaims({ caseId, file: claims("card"), sha256: sha(), run });
    const versions = await owner(
      `select distinct v.folder from team_version v where v.id in
         (select version_id from case_claim where case_id = $1 union select version_id from case_score where case_id = $1)`,
      [caseId],
    );
    expect(versions).toEqual([{ folder: "2026-12-25-1" }]);
    expect(await refused(db.addClaims({ caseId, file: claims("card"), sha256: sha() }))).toContain(
      "question extra: no claim",
    );
  });

  it("leaves a tally of its search when its words are gone", async () => {
    const mine = await newCustomer();
    const run = await running(mine);
    await db.endRun(run, { state: "stopped", reason: "money", detail: "run" });
    const tally = { searches: { our_sites: { made: 2 } } };
    await db.saveTally(run, tally);
    expect((await one("select tally from case_run where id = $1", [run.id])).tally).toEqual(tally);
  });
});

describe("what was said", () => {
  const withWords = async (mine: Mine) => {
    const run = await running(mine);
    await wrapper(run).ask(ask(run, { keep: (r) => r.content }));
    await db.addStep(run, {
      part: "gather",
      kind: "note",
      who: BY.who,
      message: { text: "Örnek \u0000 söz" },
    });
    return run;
  };
  const words = (run: Run) =>
    one("select count(message)::int as n from case_step where run_id = $1", [run.id]);

  it("goes after 14 days with the words of the pages, and then the run can't go on", async () => {
    const mine = await newCustomer();
    const [old, open] = [await withWords(mine), await withWords(mine)];
    await db.stopRun(old.id, mine.by);
    expect(await words(old)).toEqual({ n: 2 });
    await data.forgetPages(14, new Date(Date.now() + 13 * 86_400_000));
    expect(await words(old)).toEqual({ n: 2 });
    await data.forgetPages(14, new Date(Date.now() + 15 * 86_400_000));
    expect([await words(old), await words(open)]).toEqual([{ n: 0 }, { n: 0 }]);
    expect(await state(old)).toMatchObject({ state: "stopped", reason: "person" });
    expect(await state(open)).toMatchObject({ state: "stopped", reason: "words_gone" });
    expect(await refused(db.goOnRun(old.id, mine.by))).toContain("no longer");
  });

  it("goes at once when a person is erased", async () => {
    const mine = await newCustomer();
    const run = await withWords(mine);
    const lines: string[] = [];
    const status = await eraseCommand(
      ["person", run.caseId, "p1", "--name", "Örnek Kişi", "--by", mine.by],
      OWNER_URL,
      (l) => lines.push(l),
    );
    expect([status, lines.join("\n")]).toEqual([0, expect.stringContaining("2 steps")]);
    expect(await words(run)).toEqual({ n: 0 });
    expect(await state(run)).toMatchObject({ state: "stopped", reason: "words_gone" });
  });

  it("stands in no written-out case, and the rest of the run comes back with it", async () => {
    const mine = await newCustomer();
    const run = await withWords(mine);
    const text = await db.writeOut(run.caseId);
    const file = JSON.parse(text);
    expect(file.runs).toMatchObject([
      { id: run.id, state: "stopped", reason: "words_gone", has_words: false, lease_until: null },
    ]);
    expect(file.steps).toHaveLength(2);
    expect(text).not.toContain("Merhaba");
    const kept = await nameless();
    await eraseCase(run.caseId);
    await readBack(OWNER_URL, text, mine.by);
    expect(await steps(run)).toHaveLength(2);
    expect((await nameless()).spent).toBe(kept.spent);
    expect(JSON.parse(await db.writeOut(run.caseId)).runs).toEqual(file.runs);
  });
});

/** Takes one case out, so its file can be read back. */
const eraseCase = (caseId: string) =>
  owner(
    `do $$ declare t text; begin
       set local role hq_maint;
       delete from case_step where run_id in (select id from case_run where case_id = '${caseId}');
       foreach t in array array['customer_log', 'case_run', 'case_state', 'case_page'] loop
         execute format('delete from %I where case_id = %L', t, '${caseId}');
       end loop;
       delete from customer_case where id = '${caseId}';
     end $$`,
  );

describe("at the end", () => {
  it("the steps of all customers come to what HQ counted without a name, after every stop, crash and lost answer", async () => {
    const sums = await one(
      `select (select sum(cost_usd) from case_step)::text as named, (select sum(cost_usd) from spend_kept)::text as nameless,
              (select count(*) from spend_held)::int as held`,
    );
    expect(Number(sums.named)).toBeGreaterThan(0);
    expect(sums).toEqual({ named: sums.nameless, nameless: sums.nameless, held: 0 });
  });

  it("an erase of the customer leaves the money, also of a call on its way, and nothing else", async () => {
    const mine = await newCustomer();
    const run = await running(mine);
    await wrapper(run).ask(ask(run));
    const before = await nameless();
    await total(1000);
    const all = async () => Number((await work(pool, totalSpend))?.spentUsd);
    const spent = await all();
    await mine.load("ended", 1000);
    const lines: string[] = [];
    fake.during = async () => {
      await eraseCommand(
        ["customer", mine.customer.id, "--short", mine.customer.short, "--by", mine.by],
        OWNER_URL,
        (l) => lines.push(l),
      );
    };
    await expect(wrapper(run).ask(ask(run))).rejects.toThrow();
    expect(lines.join("\n")).toContain("  case_step: 1");
    expect(await nameless()).toEqual({ spent: before.spent + 3, held: before.held });
    expect(await all()).toBe(spent + 3);
    expect(
      await one(
        `select (select count(*) from case_run where customer_id = $1)::int + (select count(*) from case_step where customer_id = $1)::int as rows,
                        (select count(*) from spend_held where run_id = $2)::int as held`,
        [mine.customer.id, run.id],
      ),
    ).toEqual({ rows: 0, held: 0 });
  });
});
