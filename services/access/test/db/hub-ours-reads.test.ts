// Our side of the hub, read: the customer's own answers with what only we see beside them, and nothing of ours in theirs.
// The two invented customers in one database, each read through its own sign-in and through our door.

import {
  type HubHome,
  hubHome,
  hubOursCustomers,
  hubOursFrame,
  hubOursHome,
  hubOursPeople,
  hubOursPlan,
  hubOursStage,
  hubPeople,
  hubPlan,
  hubStage,
} from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadHubSamples } from "../../../../scripts/lib/hub-samples.js";
import { inCustomer } from "../../src/data/customer/tx.js";
import { devSettings } from "../support/platform.js";
import { hubHarness } from "./hub-support.js";
import { addPerson, asOwner, cookieFrom, harness, OWNER_URL, unique } from "./support.js";

const CUSTOMERS = [
  { short: "ornek-ajans", name: "Örnek Ajans", email: "derya@ornek-ajans.example" },
  { short: "ornek-uretim", name: "Örnek Üretim", email: "orhan@ornek-uretim.example" },
] as const;
const [AJANS, URETIM] = CUSTOMERS;
type Short = (typeof CUSTOMERS)[number]["short"];

let h: Awaited<ReturnType<typeof hubHarness>>;
const cookies = {} as Record<Short, string>;
const theirs = async (short: Short, path: string) => {
  const reply = await h.call(`/api/c/hub/${path}`, { cookie: cookies[short] });
  expect(reply.status, `${path}: ${reply.text}`).toBe(200);
  return reply;
};
const ours = async (short: string, path: string) => {
  const reply = await h.call(`/api/customers/${short}/hub/${path}`);
  expect(reply.status, `${path}: ${reply.text}`).toBe(200);
  return reply;
};
const act = (short: string, name: string, body: unknown) =>
  h.call(`/api/customers/${short}/hub/acts/${name}`, { method: "POST", body });
const idOf = async (short: string) =>
  (
    await asOwner<{ id: string }>(
      "select customer_id::text as id from customer_short_name where short = $1",
      [short],
      true,
    )
  )[0]?.id as string;
/** Rows of ours, written as one of us writes them. */
const write = async <R>(short: string, sql: string, values: unknown[] = []) =>
  inCustomer(h.pool, await idOf(short), `ours:${h.founder.id}`, (tx) => tx.query<R>(sql, values));

beforeAll(async () => {
  await loadHubSamples(OWNER_URL);
  h = await hubHarness();
  for (const { short, email } of CUSTOMERS) {
    const reply = await h.signIn(email, await h.codeFor(email));
    expect(reply.status, reply.text).toBe(200);
    cookies[short] = cookieFrom(reply.setCookie) as string;
  }
}, 60_000);
afterAll(() => h.end());

describe.each(CUSTOMERS)("$name on our side", ({ short }) => {
  it("has the plan, every stage and the people as the customer reads them", async () => {
    const plan = hubPlan.parse((await theirs(short, "plan")).json);
    expect(hubPlan.parse(hubOursPlan.parse((await ours(short, "plan")).json))).toEqual(plan);
    const people = (await ours(short, "people")).json;
    expect(hubPeople.parse(hubOursPeople.parse(people))).toEqual(
      hubPeople.parse((await theirs(short, "people")).json),
    );
    for (const { no } of plan.products.flatMap((p) => p.stages)) {
      const seen = hubStage.parse((await theirs(short, `stages/${no}`)).json);
      const stage = hubStage.parse(hubOursStage.parse((await ours(short, `stages/${no}`)).json));
      // To answer is the customer's: we can do it nowhere.
      expect(stage).toEqual({ ...seen, can: { answer_date: false, answer_approval: false } });
    }
  });

  it("has the main page with what waits for anybody of the customer, and the last seven days", async () => {
    const seen = hubHome.parse((await theirs(short, "home")).json);
    const home = hubOursHome.parse((await ours(short, "home")).json);
    const { waits, news, letter, ...rest } = hubHome.parse(home);
    const { waits: hers, news: told, letter: _, ...same } = seen;
    expect(rest).toEqual(same);
    for (const wait of hers) expect(waits).toContainEqual(wait);
    expect(letter?.text.length).toBeGreaterThan(20);
    // The same lines of news where the two spans meet. The customer's leave out what the reader did.
    const from = [news.since, told.since ?? ""].map((at) => Date.parse(at ?? "") || 0);
    const both = (list: HubHome["news"]["lines"]) =>
      list.filter((l) => Date.parse(l.at) > Math.max(...from));
    const me = (await theirs(short, "frame")).json as { me: { id: string } };
    expect(both(news.lines).filter((l) => l.by?.id !== me.me.id)).toEqual(both(told.lines));
  });

  it("has a frame with one of us in it, and the number of what waits for us", async () => {
    const frame = hubOursFrame.parse((await ours(short, "frame")).json);
    const { today, time_zone, company } = (await theirs(short, "frame")).json as typeof frame;
    const home = hubOursHome.parse((await ours(short, "home")).json);
    expect(frame).toEqual({
      today,
      time_zone,
      company,
      short,
      me: {
        id: h.founder.id,
        name: "Örnek Kurucu",
        title: null,
        side: "ours",
        address_as: null,
      },
      sides: { work: null, hub: { waits: home.marks.waits.length }, panel: null },
    });
  });
});

describe("what only we see", () => {
  it("is beside each answer: the draft with its stage, the private note", async () => {
    const { marks } = hubOursPlan.parse((await ours(AJANS.short, "plan")).json);
    expect(marks.drafts).toHaveLength(1);
    const [draft] = marks.drafts;
    expect(draft).toMatchObject({
      object: "stage",
      change: { ready: 70 },
      state: "waiting",
      by: { name: "Örnek Mert", side: "ours" },
    });
    expect(marks.notes.map((n) => [n.by?.name, n.stage, n.person])).toEqual([
      ["Örnek Ada", null, null],
    ]);
    // A stage has what is about it, and nothing else.
    const at = hubOursStage.parse((await ours(AJANS.short, `stages/${draft?.stage}`)).json);
    expect(at.marks.drafts).toEqual([draft]);
    expect(at.marks.notes).toEqual([]);
    const other = draft?.stage === 1 ? 2 : 1;
    expect(
      hubOursStage.parse((await ours(AJANS.short, `stages/${other}`)).json).marks.drafts,
    ).toEqual([]);
  });

  it("never changes a byte of what the customer reads", async () => {
    const paths = ["frame", "home", "plan", "people", "stages/1", "stages/9"];
    const read = async () =>
      Promise.all(paths.map(async (path) => (await theirs(AJANS.short, path)).text));
    const before = await read();
    const plan = hubPlan.parse((await theirs(AJANS.short, "plan")).json);
    const stage = plan.products.flatMap((p) => p.stages).find((s) => s.no === 9);
    const person = hubPeople.parse((await theirs(AJANS.short, "people")).json).theirs[0];
    for (const body of [
      { text: "Örnek not, aşama", stage: 9 },
      { text: "Örnek not, kişi", person: person?.id },
      { text: "Örnek not" },
    ])
      expect((await act(AJANS.short, "add_note", body)).status).toBe(200);
    await write(
      AJANS.short,
      `insert into hub_draft (customer_id, object, change) values
         ($1, 'delivery', jsonb_build_object('stage_id', $2::text, 'name', 'Örnek gizli teslim')),
         ($1, 'letter', '{"text": "Örnek gizli mektup"}')`,
      [await idOf(AJANS.short), stage?.id],
    );
    const [held] = await write<{ id: string; no: number }>(
      AJANS.short,
      "select id, no from hub_meeting where state = 'held' and note_state <> 'shared' limit 1",
    );
    expect(held).toBeTruthy();
    await write(
      AJANS.short,
      `insert into hub_task (customer_id, meeting_id, text, their_person) values ($1, $2, 'Örnek gizli görev', $3)`,
      [await idOf(AJANS.short), held?.id, person?.id],
    );
    expect(await read()).toEqual(before);

    const { marks, waits } = hubOursHome.parse((await ours(AJANS.short, "home")).json);
    expect(marks.drafts.map((d) => [d.object, d.stage])).toEqual([
      ["stage", marks.drafts[0]?.stage],
      ["delivery", 9],
      ["letter", null],
    ]);
    expect(marks.hidden).toContainEqual(
      expect.objectContaining({ kind: "meeting", no: Number(held?.no) }),
    );
    expect(waits.map((w) => w.on.name)).not.toContain("Örnek gizli görev");
    const people = hubOursPeople.parse((await ours(AJANS.short, "people")).json);
    expect(people.marks.notes.map((n) => [n.text, n.person])).toEqual([
      ["Örnek not, kişi", person?.id],
    ]);
  });

  it("a row that was removed or taken back is gone on our side too", async () => {
    const plan = hubPlan.parse((await theirs(URETIM.short, "plan")).json);
    const stage = plan.products.flatMap((p) => p.stages).find((s) => s.deliveries.length > 0);
    await write(
      URETIM.short,
      "update hub_delivery set removed_at = now() where stage_id = $1 and ord = 1",
      [stage?.id],
    );
    const [asked] = await write<{ id: string }>(
      URETIM.short,
      "insert into hub_approval (customer_id, stage_id) values ($1, $2) returning id::text",
      [await idOf(URETIM.short), stage?.id],
    );
    await write(URETIM.short, "update hub_approval set taken_back_at = now() where id = $1", [
      asked?.id,
    ]);
    const seen = hubStage.parse((await theirs(URETIM.short, `stages/${stage?.no}`)).json);
    const own = hubOursStage.parse((await ours(URETIM.short, `stages/${stage?.no}`)).json);
    expect(seen.deliveries).toHaveLength((stage?.deliveries.length ?? 0) - 1);
    expect([own.deliveries, own.approvals]).toEqual([seen.deliveries, []]);
  });
});

describe("what waits for us", () => {
  const waitsOf = async (short: string) =>
    hubOursHome.parse((await ours(short, "home")).json).marks.waits;

  it("a late stage, a day the customer owes nothing for, and one that came back", async () => {
    const c = await h.customer("Örnek Bekleyen");
    const at = async (name: string, day: string, ord: number) =>
      (
        await write<{ id: string }>(
          c.short,
          `with s as (insert into hub_stage (customer_id, product_id, ord, name, state) values ($1, $2, $3, $4, 'working') returning id),
                d as (insert into hub_stage_date (customer_id, stage_id, day, state) select $1, id, $5, 'first' from s)
           select id::text from s`,
          [c.id, c.productId, ord, name, day],
        )
      )[0]?.id as string;
    await at("Örnek geciken", "2026-10-01", 1);
    const asked = await at("Örnek onayda", "2026-10-02", 2);
    await at("Örnek ileride", "2126-10-01", 3);
    await write(c.short, "insert into hub_approval (customer_id, stage_id) values ($1, $2)", [
      c.id,
      asked,
    ]);
    const kinds = async () => (await waitsOf(c.short)).map((w) => [w.kind, w.on?.name ?? null]);
    expect(await kinds()).toEqual([
      ["late", "Örnek geciken"],
      ["no_meeting", null],
    ]);

    // The customer sends it back: now it waits for us, once, though its day has passed too.
    const cookie = await h.walkIn(c.short, c.first);
    await write(c.short, "update hub_stage set approver = $2 where id = $1", [asked, c.first.id]);
    const [approval] = await write<{ id: string }>(
      c.short,
      "select id::text from hub_approval where stage_id = $1",
      [asked],
    );
    const sent = await h.call("/api/c/hub/acts/answer_approval", {
      method: "POST",
      cookie,
      body: { approval_id: approval?.id, answer: "sent_back", note: "Örnek düzeltme" },
    });
    expect(sent.status, sent.text).toBe(200);
    expect(await kinds()).toEqual([
      ["late", "Örnek geciken"],
      ["sent_back", "Örnek onayda"],
      ["no_meeting", null],
    ]);

    const request = await h.call("/api/c/hub/acts/send_request", {
      method: "POST",
      cookie,
      body: { kind: "ask", title: "Örnek soru" },
    });
    expect(request.status, request.text).toBe(200);
    const answer = (await waitsOf(c.short)).find((w) => w.kind === "answer");
    expect(answer).toMatchObject({ on: { kind: "request", name: "Örnek soru" } });
    expect(Date.parse(answer?.at ?? "")).toBeGreaterThan(Date.now());

    // The page is read on the day it is opened: this one was here a moment ago.
    expect(await kinds()).not.toContainEqual(["away", null]);
  });

  it("a customer who has not been here for two weeks", async () => {
    const c = await h.customer("Örnek Uzak");
    const kinds = async () => (await waitsOf(c.short)).map((w) => w.kind);
    // Nobody was let in yet, so nobody is away.
    expect(await kinds()).not.toContain("away");
    const email = `${unique("ornek-uzak")}@example.com`;
    const person = await addPerson(h.data, { email, name: "Örnek Uzak Kişi" });
    await asOwner("update person set role = 'customer' where id = $1", [person.id]);
    await write(
      c.short,
      `insert into customer_access (customer_id, person_id, their_person, hub, panel, since)
         values ($1, $2, $3, true, false, now() - interval '20 days')`,
      [c.id, person.id, c.first.id],
    );
    expect(await kinds()).toContain("away");
  });
});

describe("a private note", () => {
  it("is corrected by a new one, and names a thing of this customer only", async () => {
    const c = await h.customer("Örnek Not");
    const first = await act(c.short, "add_note", { text: "  Örnek yanlış  ", person: c.first.id });
    expect(first.status, first.text).toBe(200);
    const { id } = first.json as { id: string };
    const again = { text: "Örnek doğru", person: c.first.id, corrects: id };
    expect((await act(c.short, "add_note", again)).status).toBe(200);
    const { notes } = hubOursPeople.parse((await ours(c.short, "people")).json).marks;
    expect(notes.map((n) => [n.text, n.by?.name])).toEqual([["Örnek doğru", "Örnek Kurucu"]]);

    const other = await h.customer("Örnek Başka");
    for (const body of [
      { text: "Örnek", person: other.first.id },
      { text: "Örnek", corrects: id, person: other.first.id },
      { text: "Örnek", stage: 1 },
      { text: "Örnek", meeting: 7 },
    ]) {
      const reply = await act(c.short, "add_note", body);
      expect([reply.status, reply.json]).toEqual([404, { error: "not_found" }]);
    }
    for (const body of [{}, { text: " " }, { text: "a", stage: 1, meeting: 1 }, { text: 5 }])
      expect((await act(c.short, "add_note", body)).status).toBe(400);
  });
});

describe("who may come in", () => {
  it("a founder or an engineer, to a customer that is there", async () => {
    for (const path of ["frame", "home", "plan", "people", "stages/1", "files/1"]) {
      const reply = await h.call(`/api/customers/${unique()}/hub/${path}`);
      expect([path, reply.status, reply.json]).toEqual([path, 404, { error: "not_found" }]);
    }
    for (const path of ["stages/999", "stages/x", "files/999", "nothing"])
      expect((await h.call(`/api/customers/${AJANS.short}/hub/${path}`)).status).toBe(404);
    expect((await act(AJANS.short, "nothing", {})).status).toBe(404);
    const { customers } = hubOursCustomers.parse((await h.call("/api/customers")).json);
    const names = customers.map((c) => c.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "tr")));
    expect(customers).toContainEqual(
      expect.objectContaining({ short: AJANS.short, name: AJANS.name, state: "active" }),
    );
  });

  it("not a guest, and not the customer: their cookie opens nothing here", async () => {
    // Our door knows our own sign-in only, whatever cookie of theirs comes along.
    const email = `${unique("ornek-musteri")}@example.com`;
    await addPerson(h.data, { email, name: "Örnek Misafir", role: "guest" });
    const other = harness(devSettings(email));
    for (const path of ["/api/customers", `/api/customers/${AJANS.short}/hub/home`]) {
      const reply = await other.call(path, { cookie: cookies[AJANS.short] });
      expect(reply.status).toBe(403);
    }
    await other.end();
  });
});
