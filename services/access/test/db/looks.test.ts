// Task C1.3 (plan 5; migration 0056): every read of ours inside a customer's Brain writes one line (who, when, what)
// before it is answered; their owner reads the list. A look by their own people writes none. No customer door yet
// (C2): their requests come through a door made here, with data built on their session (memberPool). Örnek data only.

import { looksReply, newBrainReply } from "@hq/contracts";
import { Hono, type MiddlewareHandler } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { VIEW_HEADER } from "../../src/auth/face.js";
import type { SignedIn } from "../../src/auth/sign-in.js";
import { createData } from "../../src/data/index.js";
import { memberPool } from "../../src/data/tx.js";
import { nodePool } from "../../src/platform/node.js";
import { apiRoutes } from "../../src/routes/api.js";
import { placeOf } from "../../src/routes/looks.js";
import { devSettings } from "../support/platform.js";
import { ACCESS_URL, addPerson, asOwner, harness, unique } from "./support.js";

const founderEmail = `${unique("founder")}@example.com`;
const ORIGIN = "http://localhost:8787";
let h: ReturnType<typeof harness>;
const pool = nodePool(ACCESS_URL, () => {});
const ours = createData(pool);
let founderId: string;
let theirs: { id: string; slug: string };
let prospect: { id: string; slug: string };

async function brain(name: string, state: string) {
  const reply = await h.call("/api/brains", {
    method: "POST",
    body: { name, kind: "company", state },
  });
  expect(reply.status).toBe(201);
  const made = newBrainReply.parse(reply.json).brain;
  return { id: made.id, slug: made.slug };
}

/** A customer's person of "theirs", asking through a door made here. */
async function customer(role: "owner" | "member") {
  const { person } = await ours.addPerson({
    email: `${unique("ornek-musteri")}@example.com`,
    name: "Örnek Ayşe",
    role: "customer",
  });
  const now = new Date();
  await ours.addMember({ brainId: theirs.id, personId: person.id, role, addedBy: founderId, now });
  const session = await ours.startSession({
    personId: person.id,
    tokenSha256: unique("token"),
    now,
    expiresAt: new Date(now.getTime() + 60 * 60 * 1000),
    ip: null,
    agent: null,
  });
  const door: MiddlewareHandler<SignedIn> = async (c, next) => {
    c.set("person", person);
    c.set("session", session);
    return next();
  };
  const app = new Hono();
  app.route("/api", apiRoutes(h.platform, createData(memberPool(pool, session)), door));
  return async (path: string) => {
    const reply = await app.request(`${ORIGIN}/api${path}`, {
      headers: { accept: "application/json" },
    });
    return { status: reply.status, json: (await reply.json()) as unknown };
  };
}

const lines = async (brainId: string) =>
  asOwner<{ by_name: string; what: string; n: number; at: Date }>(
    "select by_name, what, n, at from look where brain_id = $1 order by what, at",
    [brainId],
    true,
  );

beforeAll(async () => {
  h = harness(devSettings(founderEmail));
  founderId = (await addPerson(h.data, { email: founderEmail, name: "Örnek Kurucu" })).id;
  theirs = await brain(`Örnek Yapı ${unique("c")}`, "customer");
  prospect = await brain(`Örnek Aday ${unique("p")}`, "prospect");
});
afterAll(async () => {
  await h.end();
  await pool.end();
});

describe("a read of ours inside a customer's Brain", () => {
  it("writes one line per person, place and hour, and their owner reads it at once", async () => {
    const ayse = await customer("owner");
    expect((await h.call(`/api/brains/${theirs.slug}/map`)).status).toBe(200);
    expect((await h.call(`/api/brains/${theirs.slug}/map`)).status).toBe(200);
    expect((await h.call(`/api/brains/${theirs.slug}`)).status).toBe(200);
    expect(await lines(theirs.id)).toEqual([
      { by_name: "Örnek Kurucu", what: "brain", n: 1, at: new Date("2026-11-27T09:00:00.000Z") },
      { by_name: "Örnek Kurucu", what: "map", n: 2, at: new Date("2026-11-27T09:00:00.000Z") },
    ]);

    const list = await ayse(`/brains/${theirs.slug}/looks`);
    expect(list.status).toBe(200);
    const looks = looksReply.parse(list.json).looks;
    expect(looks.map((l) => [l.by, l.what, l.n])).toEqual(
      expect.arrayContaining([
        ["Örnek Kurucu", "map", 2],
        ["Örnek Kurucu", "brain", 1],
      ]),
    );

    // The next hour is a line of its own.
    h.clock.move(60 * 60_000);
    await h.call(`/api/brains/${theirs.slug}/map?per_area=8`);
    expect((await lines(theirs.id)).filter((l) => l.what === "map").map((l) => l.n)).toEqual([
      2, 1,
    ]);
  });

  it("counts a look through Onlar; a read Onlar refuses was no look", async () => {
    const before = (await lines(theirs.id)).length;
    await h.call(`/api/brains/${theirs.slug}/package`, { headers: { [VIEW_HEADER]: "member" } });
    await h.call(`/api/brains/${theirs.slug}/phase`, { headers: { [VIEW_HEADER]: "member" } });
    const after = await lines(theirs.id);
    expect(after.length).toBe(before + 1);
    expect(after.map((l) => l.what)).toContain("package");
    expect(after.map((l) => l.what)).not.toContain("phase");
  });

  it("writes nothing for a Brain that is not a customer's, or for the list itself", async () => {
    await h.call(`/api/brains/${prospect.slug}/map`);
    expect(await lines(prospect.id)).toEqual([]);
    const before = (await lines(theirs.id)).length;
    expect((await h.call(`/api/brains/${theirs.slug}/looks`)).status).toBe(200);
    expect((await lines(theirs.id)).length).toBe(before);
  });
});

describe("what counts as a read inside the Brain", () => {
  it("counts a HEAD, the Queue narrowed to the Brain, and a job of the Brain; not a 404, a write or an unnamed Queue", async () => {
    const before = (await lines(theirs.id)).map((l) => `${l.what}:${l.n}`);
    const task = (
      await asOwner<{ id: string }>(
        `insert into task (brain_id, worker, trigger, state) values ($1, $2, 'hand', 'done') returning id::text`,
        [theirs.id, unique("ornek-bakis")],
        true,
      )
    )[0]?.id as string;

    expect((await h.call(`/api/brains/${theirs.slug}/package`, { method: "HEAD" })).status).toBe(
      200,
    );
    expect((await h.call(`/api/queue?brain=${theirs.slug}`)).status).toBe(200);
    expect((await h.call(`/api/tasks/${task}`)).status).toBe(200);
    // No look: a place that does not exist, a write, the Queue of every Brain.
    expect((await h.call(`/api/brains/${theirs.slug}/map/`)).status).toBe(404);
    expect((await h.call(`/api/brains/${theirs.slug}/no-such-place`)).status).toBe(404);
    await h.call(`/api/brains/${theirs.slug}/package`, { method: "PUT", body: {} });
    expect((await h.call(`/api/queue`)).status).toBe(200);

    const after = await lines(theirs.id);
    const added = after.filter((l) => !before.includes(`${l.what}:${l.n}`)).map((l) => l.what);
    expect(added.sort()).toEqual(["package", "queue", `tasks/${task}`].sort());
  });
});

describe("their own people", () => {
  it("write no line when they read, and only Sahip reads the list", async () => {
    const ayse = await customer("owner");
    const cem = await customer("member");
    const before = (await lines(theirs.id)).length;
    expect((await ayse(`/brains/${theirs.slug}/map`)).status).toBe(200);
    expect((await cem(`/brains/${theirs.slug}/map`)).status).toBe(200);
    expect((await lines(theirs.id)).length).toBe(before);
    expect((await cem(`/brains/${theirs.slug}/looks`)).status).toBe(403);
    expect(
      (await h.call(`/api/brains/${theirs.slug}/looks`, { headers: { [VIEW_HEADER]: "member" } }))
        .status,
    ).toBe(403);
    expect(
      (await h.call(`/api/brains/${theirs.slug}/looks`, { headers: { [VIEW_HEADER]: "owner" } }))
        .status,
    ).toBe(200);
  });
});

describe("the place a read names", () => {
  it("is the address inside the Brain, without its question", () => {
    expect(placeOf("/api/brains/ornek-yapi")).toEqual({ slug: "ornek-yapi", what: "brain" });
    expect(placeOf("/api/brains/ornek-yapi/things/abc/")).toEqual({
      slug: "ornek-yapi",
      what: "things/abc",
    });
    expect(placeOf("/api/brains")).toBeNull();
    expect(placeOf("/api/live")).toBeNull();
  });
});
