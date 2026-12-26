// Publishing a customer's hub: everything that waits goes out at once or nothing does, no row that changed meanwhile is
// overwritten, and an agreed day moves with the customer's own yes only. The plan here is made by publishing it.

import {
  type HubOursChange,
  type HubOursEdit,
  hubOursChanges,
  hubOursStage,
  hubPlan,
  hubStage,
} from "@hq/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { inCustomer } from "../../src/data/customer/tx.js";
import { hubHarness } from "./hub-support.js";

let h: Awaited<ReturnType<typeof hubHarness>>;
let c: Awaited<ReturnType<typeof h.customer>>;
/** The first two may answer for the stages (direction and its deputy), the third may not. */
let cookies: string[];
let measure: string;
const FIRST = "2027-03-01";

const read = async (path: string) => {
  const reply = await h.call(`/api/customers/${c.short}/hub/${path}`);
  expect(reply.status, reply.text).toBe(200);
  return reply.json;
};
const act = (name: string, body: unknown) =>
  h.call(`/api/customers/${c.short}/hub/acts/${name}`, { method: "POST", body });
const edit = async (body: HubOursEdit) => {
  const reply = await act("edit", body);
  expect(reply.status, reply.text).toBe(200);
  return (reply.json as { id: string }).id;
};
const waiting = async () => hubOursChanges.parse(await read("changes"));
const change = async (id: string) =>
  (await waiting()).changes.find((one) => one.id === id) as HubOursChange;
type Done = { published: number; clashed: string[]; asked: unknown[]; error?: string };
const publish = async (seen?: string) => {
  const reply = await act("publish", { seen: seen ?? (await waiting()).seen });
  return { status: reply.status, ...(reply.json as Done) };
};
const theirs = async (path: string, who = 0) => {
  const reply = await h.call(`/api/c/hub/${path}`, { cookie: cookies[who] as string });
  expect(reply.status, reply.text).toBe(200);
  return reply.json;
};
const answers = async (name: string, body: unknown) => {
  const reply = await h.call(`/api/c/hub/acts/${name}`, {
    ...{ method: "POST", body, cookie: cookies[0] as string },
  });
  expect(reply.status, reply.text).toBe(200);
};
const plan = async () => hubPlan.parse(await theirs("plan"));
const stageNo = async (no: number) => hubStage.parse(await theirs(`stages/${no}`));
/** A stage of its own for a test, published. */
let made = 0;
async function stage(name = `Örnek aşama ${++made}`) {
  const fresh = { product_id: c.productId, name, day: FIRST };
  const id = await edit({ object: "stage", change: fresh });
  expect(await publish()).toMatchObject({ published: 1 });
  const one = (await plan()).products[0]?.stages.find((s) => s.id === id);
  return { id, no: one?.no as number };
}
const drop = async () => {
  const ids = (await waiting()).changes.map((one) => one.id);
  if (ids.length > 0) await act("take_back", { drafts: ids });
};

beforeAll(async () => {
  h = await hubHarness();
  c = await h.customer("Örnek Yayın", 3);
  cookies = await Promise.all(c.people.slice(0, 2).map((p) => h.walkIn(c.short, p)));
  const [one, two] = c.people;
  measure = await inCustomer(h.pool, c.id, `ours:${h.founder.id}`, async (tx) => {
    await tx.query(
      `insert into customer_duty (customer_id, side, topic, their_person, their_deputy, since)
       values ($1, 'theirs', 'direction', $2, $3, current_date - 9)`,
      [c.id, one?.id, two?.id],
    );
    const [row] = await tx.query<{ id: string }>(
      `insert into hub_measure (customer_id, name, unit, direction, every)
       values ($1, 'Örnek süre', 'dakika', 'down', 'week') returning id::text`,
      [c.id],
    );
    return row?.id as string;
  });
}, 60_000);
beforeEach(drop);
afterAll(() => h.end());

describe("publishing", () => {
  it("makes a plan of drafts, with what hangs on its stages and in its order", async () => {
    const fresh = (name: string, after?: string) =>
      edit({
        object: "stage",
        change: { product_id: c.productId, name, day: FIRST, ...(after && { after }) },
      });
    const a = await fresh("Örnek bir");
    const b = await fresh("Örnek iki");
    const between = await fresh("Örnek ara", a);
    const line = { stage_id: between, name: "Örnek teslim", line: "Örnek satır" };
    await edit({ object: "delivery", change: line });
    await edit({
      object: "test",
      change: {
        ...{ stage_id: between, sentence: "Örnek cümle", limit: 8 },
        result: { day: "2026-12-20", passed: false, result: 6, out_of: null },
      },
    });
    await edit({ object: "approval", change: { stage_id: between } });
    await edit({ object: "letter", change: { text: "Örnek merhaba" } });
    await edit({
      object: "measure_value",
      change: { measure_id: measure, day: "2026-12-21", value: 12.5 },
    });
    await edit({
      object: "system_access",
      change: { system: "Örnek", may: "Okur", since: "2026-12-01", our_person: h.founder.id },
    });
    const list = await waiting();
    expect(list.changes).toHaveLength(9);
    expect(list.changes.find((one) => one.object === "delivery")).toMatchObject({
      ...{ name: "Örnek teslim", within: "Örnek ara", clash: null, now: null },
      product: { product: "newshift" },
    });
    expect((await plan()).products[0]?.stages ?? []).toEqual([]);

    const done = await publish();
    expect(done).toMatchObject({ status: 200, published: 9, clashed: [] });
    // The third may not answer, and is not told that something waits.
    expect(done.asked).toMatchObject([
      {
        person: { id: c.people[0]?.id },
        things: [{ kind: "approval", on: { name: "Örnek ara" }, day: FIRST }],
      },
      { person: { id: c.people[1]?.id } },
    ]);
    expect(done.asked).toHaveLength(2);
    const stages = (await plan()).products[0]?.stages ?? [];
    expect(stages.map((one) => one.id)).toEqual([a, between, b]);
    expect(stages.map((one) => one.state)).toEqual(["planned", "asked", "planned"]);
    const middle = await stageNo(stages[1]?.no as number);
    expect(middle).toMatchObject({
      date: FIRST,
      deliveries: [{ name: "Örnek teslim", line: "Örnek satır", state: "planned" }],
      tests: [{ sentence: "Örnek cümle", results: [{ passed: false, result: 6 }] }],
    });
    expect(await theirs("home")).toMatchObject({ letter: { text: "Örnek merhaba" } });
    expect(await theirs("people")).toMatchObject({ access: [{ system: "Örnek" }] });
    expect(await waiting()).toMatchObject({ changes: [] });
    expect(await publish()).toMatchObject({ status: 409, error: "nothing_to_publish" });
  });

  it("changes rows, moves them and takes them out", async () => {
    const { id, no } = await stage();
    const names = ["Örnek a", "Örnek b", "Örnek c"];
    for (const name of names)
      await edit({ object: "delivery", change: { stage_id: id, name, after: null } });
    await publish();
    const list = (await stageNo(no)).deliveries;
    const [first, second, third] = list.map((one) => one.id) as [string, string, string];
    await edit({ object: "delivery", id: first, change: { after: third } });
    await edit({ object: "delivery", id: second, change: { removed: true } });
    await edit({ object: "delivery", id: third, change: { name: "Örnek yeni", state: "ready" } });
    await edit({ object: "stage", id, change: { ready: 40, state: "working" } });
    const moved = (await waiting()).changes.find((one) => one.object_id === first);
    expect(moved).toMatchObject({ place: [1, 3], clash: null });
    expect(await publish()).toMatchObject({ published: 4 });
    const now = await stageNo(no);
    expect(now).toMatchObject({ ready: 40, state: "working" });
    expect(now.deliveries).toMatchObject([
      { id: third, name: "Örnek yeni", state: "ready" },
      { id: first },
    ]);
  });

  it("gives a stage up last, and asks nothing about it", async () => {
    const { id, no } = await stage();
    await edit({ object: "delivery", change: { stage_id: id, name: "Örnek" } });
    await edit({ object: "approval", change: { stage_id: id } });
    await edit({
      object: "stage",
      id,
      change: { name: "Örnek son", state: "dropped", reason: "Örnek neden" },
    });
    expect(await publish()).toMatchObject({ published: 2, asked: [] });
    expect(await stageNo(no)).toMatchObject({
      ...{ name: "Örnek son", state: "dropped", approvals: [] },
      deliveries: [{ name: "Örnek" }],
    });
  });

  it("corrects a value and a note, and keeps the one before", async () => {
    const value = (n: number) =>
      edit({
        object: "measure_value",
        change: { measure_id: measure, day: "2026-12-14", value: n },
      });
    await value(20);
    await publish();
    await value(18);
    expect((await waiting()).changes[0]).toMatchObject({ now: { value: 20 }, name: "Örnek süre" });
    expect(await publish()).toMatchObject({ published: 1 });
    await edit({ object: "letter", change: { text: "Örnek ikinci" } });
    await publish();
    expect(await theirs("home")).toMatchObject({ letter: { text: "Örnek ikinci" } });
    const rows = await inCustomer(h.pool, c.id, null, (tx) =>
      tx.query<{ n: number }>(
        "select count(*)::int as n from hub_measure_value where day = '2026-12-14'",
      ),
    );
    expect(rows[0]?.n).toBe(2);
  });
});

describe("an agreed day", () => {
  it("stays until the customer says yes, and a question can be taken back", async () => {
    const { id, no } = await stage();
    const ask = (day: string) =>
      edit({ object: "stage_date", change: { stage_id: id, day, reason: "Örnek neden" } });
    await ask("2027-03-08");
    const done = await publish();
    expect(done.asked).toMatchObject([
      { things: [{ kind: "date", on: { no }, day: "2027-03-08" }] },
      {},
    ]);
    expect(await stageNo(no)).toMatchObject({ date: FIRST, asked_date: "2027-03-08" });
    // Another day in place of the one that is asked: the first question goes.
    await ask("2027-03-15");
    expect(await publish()).toMatchObject({ published: 1 });
    const open = (await stageNo(no)).dates.find((one) => one.state === "asked");
    expect(open?.date).toBe("2027-03-15");
    await edit({ object: "stage_date", id: open?.id as string, change: { taken_back: true } });
    await publish();
    expect(await stageNo(no)).toMatchObject({ date: FIRST, asked_date: null });
    await ask("2027-03-22");
    await publish();
    const last = (await stageNo(no)).dates.find((one) => one.state === "asked");
    await answers("answer_date", { date_id: last?.id, answer: "accepted" });
    expect(hubOursStage.parse(await read(`stages/${no}`))).toMatchObject({ date: "2027-03-22" });
  });
});

describe("a row that changed meanwhile", () => {
  it("is not overwritten: nothing goes out until one of us chose", async () => {
    const { id, no } = await stage();
    const ask = (day: string) =>
      edit({ object: "stage_date", change: { stage_id: id, day, reason: "Örnek neden" } });
    await ask("2027-03-08");
    await publish();
    const open = (await stageNo(no)).dates.find((one) => one.state === "asked");
    const draft = await ask("2027-03-15");
    const other = await edit({ object: "stage", id, change: { ready: 20 } });
    await answers("answer_date", { date_id: open?.id, answer: "accepted" });
    expect(await change(draft)).toMatchObject({
      now: { agreed: "2027-03-08", asked: null },
      clash: { why: "changed", keys: ["day"] },
    });
    expect(await publish()).toMatchObject({ published: 0, clashed: [draft], asked: [] });
    expect((await stageNo(no)).ready).toBe(0);
    expect(await change(draft)).toMatchObject({ state: "clashed" });
    expect(await change(other)).toMatchObject({ state: "waiting", clash: null });
    // Written once more over what stands there now, it goes out.
    expect(await ask("2027-03-15")).toBe(draft);
    expect(await change(draft)).toMatchObject({ state: "waiting", clash: null });
    expect(await publish()).toMatchObject({ published: 2 });
    expect(await stageNo(no)).toMatchObject({ date: "2027-03-08", asked_date: "2027-03-15" });
  });

  it("can be closed or answered: then the change can only be taken back", async () => {
    const { id, no } = await stage();
    await edit({ object: "approval", change: { stage_id: id } });
    await publish();
    const question = (await stageNo(no)).approvals[0]?.id as string;
    const back = await edit({ object: "approval", id: question, change: { taken_back: true } });
    const name = await edit({ object: "stage", id, change: { name: "Örnek başka" } });
    await answers("answer_approval", { approval_id: question, answer: "approved" });
    expect((await change(back)).clash).toEqual({ why: "gone", keys: [] });
    expect((await change(name)).clash).toEqual({ why: "closed", keys: [] });
    expect((await publish()).clashed.sort()).toEqual([back, name].sort());
    expect((await stageNo(no)).state).toBe("done");
  });

  it("by another of us, after the list was read, asks to read it again", async () => {
    const { id, no } = await stage();
    await edit({ object: "stage", id, change: { ready: 10 } });
    const { seen } = await waiting();
    await edit({ object: "stage", id, change: { ready: 11 } });
    expect(await publish(seen)).toMatchObject({ status: 409, error: "changed_meanwhile" });
    expect((await stageNo(no)).ready).toBe(0);
  });
});

describe("taking back", () => {
  it("takes one word of a change and leaves the rest", async () => {
    const { id } = await stage();
    const draft = await edit({ object: "stage", id, change: { name: "Örnek ad", ready: 30 } });
    expect((await act("take_back", { drafts: [draft], only: "name" })).status).toBe(200);
    expect(await change(draft)).toMatchObject({ change: { ready: 30 }, was: { ready: 0 } });
    expect((await act("take_back", { drafts: [draft], only: "ready" })).status).toBe(200);
    expect((await waiting()).changes).toEqual([]);
  });

  it("lets a new question and a new stage go that nobody knew of", async () => {
    const { id } = await stage();
    const asked = await edit({ object: "approval", change: { stage_id: id } });
    expect(await edit({ object: "approval", id: asked, change: { taken_back: true } })).toBeNull();
    const fresh = { product_id: c.productId, name: "Örnek", day: FIRST };
    const made = await edit({ object: "stage", change: fresh });
    await edit({ object: "delivery", change: { stage_id: made, name: "Örnek" } });
    await edit({ object: "stage", id: made, change: { state: "dropped", reason: "Örnek" } });
    expect((await waiting()).changes).toEqual([]);
  });
});
