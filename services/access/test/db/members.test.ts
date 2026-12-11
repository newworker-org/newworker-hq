// 0052 (plan 5, C1.1): a customer's person reaches their own Brain and no other. The data module names the Brain of
// the session from the members table and refuses any other before it names it; the database refuses too. A removed
// person loses every session at once. No customer sign-in yet (C2): the sessions are made here. Örnek data only.

import { newBrainReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mayEnter } from "../../src/auth/sign-in.js";
import { createData } from "../../src/data/index.js";
import { memberPool, NoMembership, NotYourBrain } from "../../src/data/tx.js";
import { nodePool } from "../../src/platform/node.js";
import { devSettings } from "../support/platform.js";
import { ACCESS_URL, addPerson, asOwner, harness, unique } from "./support.js";

const founderEmail = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;
const pool = nodePool(ACCESS_URL, () => {});
const ours = createData(pool);

type Made = { id: string; slug: string };
let a: Made;
let b: Made;
let founderId: string;

async function brain(name: string): Promise<Made> {
  const reply = await h.call("/api/brains", { method: "POST", body: { name, kind: "company" } });
  expect(reply.status).toBe(201);
  const made = newBrainReply.parse(reply.json).brain;
  return { id: made.id, slug: made.slug };
}

/** A customer's person, a member of one Brain, with an open session made here: the data a request of theirs gets. */
async function customer(of: Made, role: "owner" | "member") {
  const { person } = await ours.addPerson({
    email: `${unique("ornek-musteri")}@example.com`,
    name: "Örnek Müşteri",
    role: "customer",
  });
  const now = new Date();
  await ours.addMember({ brainId: of.id, personId: person.id, role, addedBy: founderId, now });
  const sessionId = await ours.startSession({
    personId: person.id,
    tokenSha256: unique("token"),
    now,
    expiresAt: new Date(now.getTime() + 60 * 60 * 1000),
    ip: null,
    agent: null,
  });
  return { person, sessionId, data: createData(memberPool(pool, sessionId)) };
}

beforeAll(async () => {
  h = harness(devSettings(founderEmail));
  founderId = (await addPerson(h.data, { email: founderEmail, name: "Örnek Kurucu" })).id;
  a = await brain(`Örnek Yapı ${unique("a")}`);
  b = await brain(`Örnek Başka ${unique("b")}`);
  // One fact in each Brain, so a read has something to find or to miss.
  for (const of of [a, b]) {
    await asOwner(
      `insert into claim (brain_id, kind, section_code, short, body, origin, seen_by)
       values ($1, 'fact', 'B', 'Örnek kısa', 'Örnek cümle.', 'hand', 'us')`,
      [of.id],
      true,
    );
  }
});
afterAll(async () => {
  await h.end();
  await pool.end();
});

describe("a customer's session reaches only its own Brain", () => {
  it("the Brain list and a Brain's page show only their own Brain", async () => {
    const ayse = await customer(a, "owner");
    const cards = await ayse.data.brainCards();
    expect(cards.map((c) => c.id)).toEqual([a.id]);
    expect(await ayse.data.brainPage(b.slug)).toBeNull();
    expect((await ayse.data.brainPage(a.slug))?.brain.id).toBe(a.id);
    // Our side still sees both.
    const all = (await ours.brainCards()).map((c) => c.id);
    expect(all).toEqual(expect.arrayContaining([a.id, b.id]));
  });

  it("every read and write that names another Brain is refused before the Brain is named", async () => {
    const ali = await customer(a, "member");
    const tries: Array<() => Promise<unknown>> = [
      () => ali.data.ownKeysOf(b.id),
      () => ali.data.scanRecords(b.id),
      () => ali.data.listBatches(b.id, null, 10),
      () => ali.data.tallyBacklog(b.id),
      () => ali.data.ensureBatch(b.id, crypto.randomUUID(), ali.person.id),
    ];
    for (const attempt of tries) await expect(attempt()).rejects.toBeInstanceOf(NotYourBrain);
    // The same reads of their own Brain work.
    await expect(ali.data.ownKeysOf(a.id)).resolves.toBeDefined();
    await expect(ali.data.listBatches(a.id, null, 10)).resolves.toEqual([]);
  });

  it("the database refuses too, when a statement names another Brain past the module", async () => {
    const bora = await customer(b, "owner");
    // A raw transaction with the session named and Brain A named by hand: the seal gives nothing.
    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query("set local role hq_app");
      await client.query("select set_config('hq.session', $1, true)", [bora.sessionId]);
      await client.query("select set_config('hq.brain', $1, true)", [a.id]);
      const facts = await client.query("select count(*)::int as n from claim where brain_id = $1", [
        a.id,
      ]);
      const brains = await client.query("select count(*)::int as n from brain where id = $1", [
        a.id,
      ]);
      expect([facts.rows[0]?.n, brains.rows[0]?.n]).toEqual([0, 0]);
      await expect(
        client.query("insert into conversation (brain_id, started_by) values ($1, $2)", [
          a.id,
          bora.person.id,
        ]),
      ).rejects.toMatchObject({ code: "42501" });
    } finally {
      await client.query("rollback");
      client.release();
    }
  });

  it("a removed person loses every session at once and does no more work", async () => {
    const cem = await customer(a, "member");
    await expect(cem.data.listBatches(a.id, null, 10)).resolves.toEqual([]);
    const removed = await ours.removeMember({
      personId: cem.person.id,
      removedBy: founderId,
      now: new Date(),
    });
    expect(removed?.removed_by).toBe(founderId);
    const open = await asOwner<{ n: number }>(
      "select count(*)::int as n from session where person_id = $1 and ended_at is null",
      [cem.person.id],
    );
    expect(open[0]?.n).toBe(0);
    await expect(cem.data.listBatches(a.id, null, 10)).rejects.toBeInstanceOf(NoMembership);
    await expect(cem.data.brainCards()).rejects.toBeInstanceOf(NoMembership);
  });

  it("a session past its end, or of a switched-off person, does no work", async () => {
    const eda = await customer(a, "member");
    const past = new Date(Date.now() - 60_000);
    const late = await ours.startSession({
      personId: eda.person.id,
      tokenSha256: unique("token"),
      now: new Date(past.getTime() - 60_000),
      expiresAt: past,
      ip: null,
      agent: null,
    });
    await expect(createData(memberPool(pool, late)).brainCards()).rejects.toBeInstanceOf(
      NoMembership,
    );
    await ours.switchOffPerson(eda.person.email, new Date());
    await expect(eda.data.brainCards()).rejects.toBeInstanceOf(NoMembership);
  });

  it("a customer's person never enters through our door, and only a customer's person is a member", async () => {
    const deniz = await customer(a, "member");
    expect(mayEnter(deniz.person)).toBe(false);
    const founder = await addPerson(h.data, { name: "Örnek Kurucu İki" });
    await expect(
      ours.addMember({
        brainId: a.id,
        personId: founder.id,
        role: "member",
        addedBy: founderId,
        now: new Date(),
      }),
    ).rejects.toMatchObject({ code: "23514" });
    // A customer's session adds no member, not even a customer of its own Brain.
    const { person: other } = await ours.addPerson({
      email: `${unique("ornek-musteri")}@example.com`,
      name: "Örnek Müşteri İki",
      role: "customer",
    });
    await expect(
      deniz.data.addMember({
        brainId: a.id,
        personId: other.id,
        role: "owner",
        addedBy: null,
        now: new Date(),
      }),
    ).rejects.toMatchObject({ code: "42501" });
  });
});
