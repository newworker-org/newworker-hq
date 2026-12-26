// Editing a customer's hub before anything is published: every change waits in a draft, one row has one draft, and the
// customer reads the same bytes before and after.

import {
  type HubOursDraft,
  type HubOursEdit,
  type HubStage,
  hubOursHome,
  hubOursPlan,
  hubOursStage,
  hubPlan,
  hubStage,
  placed,
} from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadHubSamples } from "../../../../scripts/lib/hub-samples.js";
import { inCustomer } from "../../src/data/customer/tx.js";
import { hubHarness } from "./hub-support.js";
import { asOwner, cookieFrom, OWNER_URL } from "./support.js";

const SHORT = "ornek-ajans";
let h: Awaited<ReturnType<typeof hubHarness>>;
let cookie: string;
const call = async (path: string) => {
  const reply = await h.call(`/api/customers/${SHORT}/hub/${path}`);
  expect(reply.status, reply.text).toBe(200);
  return reply.json;
};
const act = (name: string, body: unknown, short = SHORT) =>
  h.call(`/api/customers/${short}/hub/acts/${name}`, { method: "POST", body });
const edit = async (body: HubOursEdit) => {
  const reply = await act("edit", body);
  expect(reply.status, reply.text).toBe(200);
  return (reply.json as { id: string | null }).id;
};
const refused = async (body: unknown) => {
  const reply = await act("edit", body);
  return [reply.status, (reply.json as { error: string }).error];
};
const drafts = async () => hubOursPlan.parse(await call("plan")).marks.drafts;
const draftOf = async (id: string | null) => (await drafts()).find((one) => one.id === id);
const stageNo = async (no: number) => hubStage.parse(await call(`stages/${no}`));
const theirs = async () => {
  const paths = [
    "frame",
    "home",
    "plan",
    "people",
    ...[1, 5, 8, 9, 10].map((no) => `stages/${no}`),
  ];
  return Promise.all(
    paths.map(async (path) => {
      const reply = await h.call(`/api/c/hub/${path}`, { cookie });
      expect(reply.status, `${path} ${reply.text}`).toBe(200);
      return reply.text;
    }),
  );
};
let stages: HubStage[];
const find = (what: (stage: HubStage) => boolean) => stages.find(what) as HubStage;

beforeAll(async () => {
  await loadHubSamples(OWNER_URL);
  h = await hubHarness();
  const email = "derya@ornek-ajans.example";
  cookie = cookieFrom((await h.signIn(email, await h.codeFor(email))).setCookie) as string;
  const plan = hubPlan.parse(await call("plan"));
  stages = await Promise.all(plan.products.flatMap((p) => p.stages).map((one) => stageNo(one.no)));
  const open = (await drafts()).map((one) => one.id);
  expect((await act("take_back", { drafts: open })).status).toBe(200);
}, 60_000);
afterAll(() => h.end());

describe("a change of a row", () => {
  it("waits in one draft, which goes when all is as it stands", async () => {
    const stage = find((one) => one.state === "planned");
    const at = { object: "stage" as const, id: stage.id };
    const id = await edit({ ...at, change: { name: "Örnek ad" } });
    expect(await edit({ ...at, change: { ready: 30 } })).toBe(id);
    expect(await draftOf(id)).toMatchObject({
      object_id: stage.id,
      stage: stage.no,
      change: { name: "Örnek ad", ready: 30 },
      was: { name: stage.name, ready: stage.ready },
      by: { name: "Örnek Kurucu" },
    });
    expect((await stageNo(stage.no)).name).toBe(stage.name);
    expect(await edit({ ...at, change: { name: stage.name } })).toBe(id);
    expect((await draftOf(id))?.change).toEqual({ ready: 30 });
    expect(await edit({ ...at, change: { ready: stage.ready } })).toBeNull();
    expect(await drafts()).toEqual([]);
  });

  it("names the approver, and gives a stage up only with a reason", async () => {
    const stage = find((one) => one.state === "planned");
    const at = { object: "stage" as const, id: stage.id };
    const people = (await call("people")) as { theirs: { id: string; name: string }[] };
    const person = people.theirs.find((one) => one.id !== stage.approver?.id);
    const id = await edit({ ...at, change: { approver: person?.id as string } });
    expect((await draftOf(id))?.person).toMatchObject({ id: person?.id, name: person?.name });
    expect(await refused({ ...at, change: { approver: h.founder.id } })).toEqual([
      404,
      "not_found",
    ]);
    expect(await refused({ ...at, change: { state: "dropped" } })).toEqual([400, "reason_missing"]);
    await edit({ ...at, change: { state: "dropped", reason: "Örnek neden" } });
    expect((await draftOf(id))?.change).toMatchObject({ state: "dropped", reason: "Örnek neden" });
    await edit({ ...at, change: { state: "working" } });
    expect((await draftOf(id))?.change).toEqual({ approver: person?.id, state: "working" });
    await act("take_back", { drafts: [id] });
  });

  it("leaves a closed stage as it is, and one that waits for its answer in its state", async () => {
    const done = find((one) => one.state === "done");
    const asked = find((one) => one.state === "asked");
    const of = (stage: HubStage, change: object) => ({ object: "stage", id: stage.id, change });
    expect(await refused(of(done, { ready: 50 }))).toEqual([409, "stage_closed"]);
    expect(await refused(of(asked, { state: "working" }))).toEqual([409, "waits_for_answer"]);
    expect(await refused(of(asked, { state: "done" }))).toEqual([400, "bad_request"]);
    expect(await refused(of(asked, { day: "2027-03-01" }))).toEqual([400, "bad_request"]);
    expect(
      await refused({ object: "delivery", change: { stage_id: done.id, name: "Örnek" } }),
    ).toEqual([409, "stage_closed"]);
  });

  it("lets a test that was tried keep its words, and takes another try", async () => {
    const tried = find((one) => one.state !== "done" && one.tests.length > 0);
    const [test] = tried.tests;
    const at = { object: "test" as const, id: test?.id as string };
    const [customer] = await asOwner<{ id: string }>(
      "select customer_id::text as id from customer_short_name where short = $1",
      [SHORT],
      true,
    );
    await inCustomer(h.pool, customer?.id as string, `ours:${h.founder.id}`, (tx) =>
      tx.query(
        "insert into hub_test_result (customer_id, test_id, day, passed) values ($1, $2, '2026-12-20', false)",
        [customer?.id, at.id],
      ),
    );
    expect(await refused({ ...at, change: { sentence: "Örnek başka" } })).toEqual([
      409,
      "test_tried",
    ]);
    const result = { day: "2026-12-24", passed: true, result: 48, out_of: 50 };
    const id = await edit({ ...at, change: { result } });
    expect((await draftOf(id))?.change).toEqual({ result });
    expect(await refused({ ...at, change: { result: { ...result, result: null } } })).toEqual([
      400,
      "bad_request",
    ]);
    expect(await edit({ ...at, change: { result: null } })).toBeNull();
  });
});

describe("a day", () => {
  it("of a stage they know is asked for with a reason, and moved back it is not asked", async () => {
    const stage = find((one) => one.state === "planned" && one.asked_date === null);
    const ask = (day: string) => ({
      object: "stage_date" as const,
      change: { stage_id: stage.id, day, reason: "Örnek neden" },
    });
    expect(await refused(ask(stage.date))).toEqual([409, "same_day"]);
    expect(
      await refused({ ...ask("2027-06-01"), change: { ...ask("2027-06-01").change, reason: " " } }),
    ).toEqual([400, "bad_request"]);
    const id = await edit(ask("2027-06-01"));
    expect(await edit(ask("2027-06-08"))).toBe(id);
    expect(await draftOf(id)).toMatchObject({
      stage: stage.no,
      change: { day: "2027-06-08", seen: { agreed: stage.date, asked: null } },
    });
    expect(await edit(ask(stage.date))).toBeNull();
  });

  it("that is asked already can be taken back or replaced", async () => {
    const stage = find((one) => one.asked_date !== null);
    const open = stage.dates.find((one) => one.state === "asked");
    const id = await edit({
      object: "stage_date",
      id: open?.id as string,
      change: { taken_back: true },
    });
    expect((await draftOf(id))?.object_id).toBe(open?.id);
    const other = await edit({
      object: "stage_date",
      change: { stage_id: stage.id, day: "2027-02-01", reason: "Örnek" },
    });
    expect((await draftOf(other))?.change.seen).toEqual({
      agreed: stage.date,
      asked: stage.asked_date,
    });
    await act("take_back", { drafts: [id, other] });
    expect(await drafts()).toEqual([]);
  });
});

describe("what is new", () => {
  it("is a draft whose id the rows on it name, and all of it goes together", async () => {
    const stage = find((one) => one.state === "planned");
    const made = (await edit({
      object: "stage",
      change: {
        product_id: stage.product.id,
        name: "Örnek aşama",
        day: "2027-04-01",
        after: stage.id,
      },
    })) as string;
    const test = await edit({
      object: "test",
      change: { stage_id: made, sentence: "Örnek sınama", limit: 95 },
    });
    await edit({ object: "delivery", change: { stage_id: made, name: "Örnek teslim" } });
    // Its day just moves: nobody was told of it.
    expect(await edit({ object: "stage", id: made, change: { day: "2027-04-08" } })).toBe(made);
    expect(await draftOf(made)).toMatchObject({
      object_id: null,
      stage: null,
      change: { day: "2027-04-08", name: "Örnek aşama" },
      was: null,
    });
    expect(
      await edit({ object: "test", id: test as string, change: { removed: true } }),
    ).toBeNull();
    expect((await drafts()).map((one) => one.object)).toEqual(["stage", "delivery"]);
    await act("take_back", { drafts: [made] });
    expect(await drafts()).toEqual([]);
  });

  it("asks for an approval once, and not while one is open", async () => {
    const stage = find((one) => one.state === "working" || one.state === "planned");
    const ask = { object: "approval" as const, change: { stage_id: stage.id } };
    const id = await edit(ask);
    expect(await edit(ask)).toBe(id);
    const asked = find((one) => one.state === "asked");
    expect(await refused({ ...ask, change: { stage_id: asked.id } })).toEqual([
      409,
      "waits_for_answer",
    ]);
    const open = asked.approvals.find((one) => one.answer === null);
    await edit({ object: "approval", id: open?.id as string, change: { taken_back: true } });
    await act("take_back", { drafts: (await drafts()).map((one) => one.id) });
  });

  it("goes when it is taken back: nobody heard the question or knew of the stage", async () => {
    const stage = find((one) => one.state === "working" || one.state === "planned");
    const asked = await edit({ object: "approval", change: { stage_id: stage.id } });
    expect(
      await edit({ object: "approval", id: asked as string, change: { taken_back: true } }),
    ).toBeNull();
    const fresh = { product_id: stage.product.id, name: "Örnek", day: "2027-05-01" };
    const made = await edit({ object: "stage", change: fresh });
    await edit({ object: "delivery", change: { stage_id: made as string, name: "Örnek" } });
    await edit({
      object: "stage",
      id: made as string,
      change: { state: "dropped", reason: "Örnek" },
    });
    expect(await drafts()).toEqual([]);
  });

  it("is a value, the first day's note, and who opens a system", async () => {
    const [measure] = hubOursHome.parse(await call("home")).marks.measures;
    expect(measure?.last).not.toBeNull();
    const value = (day: string, n: number) => ({
      object: "measure_value" as const,
      change: { measure_id: measure?.id as string, day, value: n },
    });
    const id = await edit(value("2027-01-04", 12.5));
    expect(await edit(value("2027-01-04", 13))).toBe(id);
    expect((await draftOf(id))?.change).toMatchObject({ value: 13, seen: null });

    const letter = await edit({ object: "letter", change: { text: "Örnek mektup" } });
    expect(await edit({ object: "letter", change: { text: "Örnek mektup, iki" } })).toBe(letter);
    expect(await draftOf(letter)).toMatchObject({ person: { side: "ours" }, stage: null });

    const access = {
      ...{ system: "Örnek sistem", may: "Yalnızca okur", since: "2027-01-04" },
      our_person: h.founder.id,
    };
    const opened = await edit({ object: "system_access", change: access });
    expect((await draftOf(opened))?.person?.id).toBe(h.founder.id);
    const both = { ...access, product_id: stages[0]?.product.id };
    expect(await refused({ object: "system_access", change: both })).toEqual([400, "bad_request"]);
    await act("take_back", { drafts: (await drafts()).map((one) => one.id) });
  });

  it("names only what is this customer's", async () => {
    const other = await h.customer("Örnek Başka");
    const mine = find((one) => one.state === "planned");
    const day = "2027-04-01";
    for (const body of [
      { object: "stage", change: { product_id: other.productId, name: "Örnek", day } },
      { object: "stage", id: other.productId, change: { ready: 5 } },
      { object: "delivery", change: { stage_id: other.productId, name: "Örnek" } },
      { object: "stage_date", change: { stage_id: other.id, day, reason: "Örnek" } },
    ])
      expect(await refused(body)).toEqual([404, "not_found"]);
    const reply = await act(
      "edit",
      { object: "stage", id: mine.id, change: { ready: 5 } },
      other.short,
    );
    expect(reply.status).toBe(404);
    expect((await act("take_back", { drafts: [mine.id] })).status).toBe(404);
  });
});

describe("the customer", () => {
  it("reads the same bytes whatever waits", async () => {
    const before = await theirs();
    const planned = find((one) => one.state === "planned" && one.asked_date === null);
    const asked = find((one) => one.state === "asked");
    const open = asked.approvals.find((one) => one.answer === null);
    const delivery = planned.deliveries[0] ?? asked.deliveries[0];
    const all: HubOursEdit[] = [
      { object: "stage", id: planned.id, change: { name: "Örnek", ready: 9, after: null } },
      {
        object: "stage_date",
        change: { stage_id: planned.id, day: "2027-06-01", reason: "Örnek" },
      },
      { object: "approval", change: { stage_id: planned.id } },
      { object: "approval", id: open?.id as string, change: { taken_back: true } },
      { object: "delivery", id: delivery?.id as string, change: { removed: true } },
      { object: "letter", change: { text: "Örnek" } },
      {
        object: "stage",
        change: { product_id: planned.product.id, name: "Örnek", day: "2027-05-01" },
      },
    ];
    // Two of us at once: still one draft a row.
    await Promise.all(all.flatMap((one) => [edit(one), one.object === "stage" ? null : edit(one)]));
    const found: HubOursDraft[] = await drafts();
    expect(found).toHaveLength(all.length);
    expect(await theirs()).toEqual(before);
    const own = hubOursStage.parse(await call(`stages/${planned.no}`));
    expect(own.marks.drafts.map((one) => one.object).sort()).toEqual(
      ["approval", "stage", "stage_date", ...(planned.deliveries[0] ? ["delivery"] : [])].sort(),
    );
    await act("take_back", { drafts: found.map((one) => one.id) });
    expect(await theirs()).toEqual(before);
  });
});

describe("the order after the moves", () => {
  it("puts each behind the one it names", () => {
    const rows = ["a", "b", "c"];
    expect(placed(rows, [{ id: "c", after: null }])).toEqual(["c", "a", "b"]);
    expect(placed(rows, [{ id: "a", after: "b" }])).toEqual(["b", "a", "c"]);
    expect(
      placed(rows, [
        { id: "y", after: "x" },
        { id: "x", after: "a" },
      ]),
    ).toEqual([...["a", "x", "y", "b", "c"]]);
    // A plan that is all new.
    expect(placed([], [{ id: "a" }, { id: "b" }, { id: "x", after: "a" }])).toEqual([
      "a",
      "x",
      "b",
    ]);
    expect(
      placed(rows, [{ id: "x" }, { id: "b", after: "gone" }, { id: "a", after: "a" }]),
    ).toEqual([...["a", "b", "c", "x"]]);
    expect(
      placed(rows, [
        { id: "a", after: "b" },
        { id: "b", after: "a" },
      ]),
    ).toEqual(["a", "b", "c"]);
  });
});
