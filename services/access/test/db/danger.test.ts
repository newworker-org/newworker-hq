// Plan 6, task S4.1: the danger request, against the real database, with a stand-in act registered in DANGER_RUNS
// (the real acts come with S4.2 and S4.3). Since 0088 (14 Dec 2026) no act waits for a second founder: the typed name
// is the yes, on a customer's Brain too. A request that waited from before 0088 can still be confirmed or cancelled;
// those tests plant such a request straight in the database. Design check 5: self-confirm, engineer, guest, a
// customer's person, "Onlar" and an outside key are all refused; a failing copy stops the act. Only the Brains this
// file makes are touched. Örnek data only.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apiError, dangerReply, dangerRequestReply } from "@hq/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { DANGER_RUNS, type DangerContext, sameName } from "../../src/data/danger.js";
import { folderStore } from "../../src/platform/node.js";
import type { FileStore } from "../../src/platform/types.js";
import { readHouseRules } from "../../src/rules/house-file.js";
import { accessKeyPair, accessSettings, devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const houseRules = readHouseRules();
const store = folderStore(mkdtempSync(join(tmpdir(), "hq-danger-")));
const failing: FileStore = {
  ...store,
  put: () => Promise.reject(new Error("Örnek: the bucket is down")),
};
const emails = {
  a: `${unique("kurucu-a")}@example.com`,
  b: `${unique("kurucu-b")}@example.com`,
  eng: `${unique("muhendis")}@example.com`,
  guest: `${unique("misafir")}@example.com`,
  customer: `${unique("musteri")}@example.com`,
};
let a: ReturnType<typeof harness>;
let b: ReturnType<typeof harness>;
let bFailing: ReturnType<typeof harness>;
let eng: ReturnType<typeof harness>;
let guest: ReturnType<typeof harness>;
let customer: ReturnType<typeof harness>;
let keyed: ReturnType<typeof harness>;
let pair: Awaited<ReturnType<typeof accessKeyPair>>;
let aId: string;
let bId: string;

/** The stand-in act: it runs only from active or paused, and says what it was given. */
const ran: DangerContext[] = [];
/** The real Boşalt (S4.2), put back after this file. */
const realFlush = DANGER_RUNS.flush;
beforeAll(async () => {
  DANGER_RUNS.flush = {
    from: ["active", "paused"],
    run: async (_tx, ctx) => {
      ran.push(ctx);
      return undefined;
    },
  };
  a = harness(devSettings(emails.a), { copies: store, houseRules });
  aId = (await addPerson(a.data, { email: emails.a, name: "Örnek Kurucu" })).id;
  b = harness(devSettings(emails.b), { copies: store, houseRules });
  bId = (await addPerson(b.data, { email: emails.b, name: "Örnek Ortak" })).id;
  bFailing = harness(devSettings(emails.b), { copies: failing });
  eng = harness(devSettings(emails.eng), { copies: store });
  await addPerson(eng.data, { email: emails.eng, name: "Örnek Mühendis", role: "engineer" });
  guest = harness(devSettings(emails.guest), { copies: store });
  await addPerson(guest.data, { email: emails.guest, name: "Örnek Misafir", role: "guest" });
  customer = harness(devSettings(emails.customer), { copies: store });
  await customer.data.addPerson({
    email: emails.customer,
    name: "Örnek Müşteri",
    role: "customer",
  });
  pair = await accessKeyPair();
  keyed = harness(accessSettings(), { accessKeys: pair.keys, copies: store });
});
afterEach(() => {
  ran.length = 0;
});
afterAll(async () => {
  DANGER_RUNS.flush = realFlush;
  await Promise.all([a, b, bFailing, eng, guest, customer, keyed].map((h) => h.end()));
});

async function brain(state: "prospect" | "customer", life = "active", kind = "company") {
  const slug = unique("ornek-tehlike");
  const name = `Örnek İzmir ${slug.slice(-4)} A.Ş.`;
  const id = (
    await asOwner<{ id: string }>(
      "insert into brain (kind, slug, name, state) values ($1, $2, $3, $4) returning id::text",
      [kind, slug, name, state],
      true,
    )
  )[0]?.id as string;
  if (life !== "active") {
    await asOwner("update brain set life = $2 where id = $1::uuid", [id, life], true);
  }
  await asOwner(
    `insert into record (brain_id, kind, origin, title, sensitivity, storage_key)
     select $1::uuid, 'file', 'upload', 'Örnek dosya ' || n, 3, 'brains/' || $1::text || '/raw/' || repeat(n::text, 64)
       from generate_series(1, 2) as n`,
    [id],
    true,
  );
  return { id, slug, name };
}

const rowsOf = (table: string, brainId: string) =>
  asOwner<Record<string, unknown>>(
    `select * from public.${table} where brain_id = $1 order by 1`,
    [brainId],
    true,
  );
const ask = (h: ReturnType<typeof harness>, slug: string, name: string, action = "flush") =>
  h.call(`/api/brains/${slug}/danger`, { method: "POST", body: { action, name } });
const errorOf = (json: unknown) => apiError.parse(json).error;
/** A request that waited from before 0088: asked by a founder, no copy yet, so it still waits. */
async function oldWaiting(brainId: string, askedBy: string, action = "flush") {
  const counts = { records: 2, facts: 0, things: 0, links: 0, kept_files: 2, bytes: 0 };
  return (
    await asOwner<{ id: string }>(
      `insert into danger_request (brain_id, action, asked_by, counts)
       values ($1::uuid, $2, $3::uuid, $4::jsonb) returning id::text`,
      [brainId, action, askedBy, JSON.stringify(counts)],
      true,
    )
  )[0]?.id as string;
}
const dangerCards = (brainId: string) =>
  asOwner<{ id: string }>(
    "select id::text from queue_item where brain_id = $1::uuid and kind = 'danger'",
    [brainId],
    true,
  );

describe("the name typed", () => {
  it("is the Brain's name in Turkish case rules, spaces at the ends aside", () => {
    expect(sameName("Örnek İzmir A.Ş.", "Örnek İzmir A.Ş.")).toBe(true);
    expect(sameName("  ÖRNEK İZMİR A.Ş. ", "Örnek İzmir A.Ş.")).toBe(true);
    expect(sameName("örnek izmir a.ş.", "Örnek İzmir A.Ş.")).toBe(true);
    expect(sameName("ORNEK IZMIR A.S.", "Örnek İzmir A.Ş.")).toBe(false);
    expect(sameName("Örnek Izmir A.Ş.", "Örnek İzmir A.Ş.")).toBe(false);
    expect(sameName("Örnek İzmir", "Örnek İzmir A.Ş.")).toBe(false);
    expect(sameName("", "")).toBe(false);
  });
});

describe("GET danger", () => {
  it("shows the acts built, with the numbers of what would go; there is no second founder", async () => {
    const p = await brain("prospect");
    const got = await a.call(`/api/brains/${p.slug}/danger`);
    expect(got.status).toBe(200);
    const reply = dangerReply.parse(got.json);
    // Yeniden kur is priced from the Reader's card (test/db/rebuild.test.ts holds it); here the other two.
    expect(reply.acts.map((x) => x.action)).toEqual(["flush", "rebuild", "erase"]);
    expect({ ...reply, acts: reply.acts.filter((x) => x.action !== "rebuild") }).toEqual({
      acts: [
        {
          action: "flush",
          numbers: { records: 2, facts: 0, things: 0, links: 0, kept_files: 2, bytes: 0 },
          price_usd: null,
          wait_days: null,
          closed: null,
        },
        {
          action: "erase",
          numbers: { records: 2, facts: 0, things: 0, links: 0, kept_files: 2, bytes: 0 },
          price_usd: null,
          wait_days: 14,
          closed: "life",
        },
      ],
      second_founder: false,
      waiting: [],
    });
    // A customer's Brain has no second founder either.
    const c = await brain("customer", "archived");
    const closed = dangerReply.parse((await a.call(`/api/brains/${c.slug}/danger`)).json);
    expect(closed.second_founder).toBe(false);
    expect(closed.acts.find((x) => x.action === "flush")?.closed).toBe("life");
  });
});

describe("an act on a prospect's Brain", () => {
  it("a wrong name asks nothing and copies nothing", async () => {
    const p = await brain("prospect");
    for (const name of ["", "Örnek", p.name.replace("İ", "I"), `${p.name}x`]) {
      const got = await ask(a, p.slug, name);
      expect(got.status).toBe(400);
      expect(errorOf(got.json)).toBe("wrong_name");
    }
    expect(await rowsOf("danger_request", p.id)).toEqual([]);
    expect(await rowsOf("brain_copy", p.id)).toEqual([]);
    expect(ran).toEqual([]);
  });

  it("the right name: the copy first, its key on the request, then the act and one line in the log", async () => {
    const p = await brain("prospect");
    const got = await ask(a, p.slug, p.name.toLocaleUpperCase("tr-TR"));
    expect(got.status).toBe(200);
    const { request } = dangerRequestReply.parse(got.json);
    expect(request).toMatchObject({
      action: "flush",
      state: "done",
      asked_by: { id: aId, name: "Örnek Kurucu" },
      confirmed_by: null,
    });
    const copies = await rowsOf("brain_copy", p.id);
    expect(copies).toHaveLength(1);
    expect(copies[0]).toMatchObject({ why: "flush", made_by: aId });
    const [req] = await rowsOf("danger_request", p.id);
    expect(req).toMatchObject({ id: request.id, snapshot_key: copies[0]?.key, confirmed_by: null });
    expect(ran).toHaveLength(1);
    expect(ran[0]?.copy.key).toBe(copies[0]?.key);
    const acts = await asOwner<{ action: string; done_by: string; confirmed_by: string | null }>(
      "select action, done_by::text, confirmed_by::text from danger_act where brain_id = $1 order by at",
      [p.id],
      true,
    );
    expect(acts).toEqual([
      { action: "copy", done_by: aId, confirmed_by: null },
      { action: "flush", done_by: aId, confirmed_by: null },
    ]);
  });

  it("a copy that fails stops everything: no request, no act, no line", async () => {
    const p = await brain("prospect");
    const failingA = harness(devSettings(emails.a), { copies: failing });
    try {
      const got = await ask(failingA, p.slug, p.name);
      expect(got.status).toBe(503);
      expect(errorOf(got.json)).toBe("copy_failed");
    } finally {
      await failingA.end();
    }
    const noStore = harness(devSettings(emails.a));
    try {
      expect((await ask(noStore, p.slug, p.name)).status).toBe(503);
    } finally {
      await noStore.end();
    }
    expect(await rowsOf("danger_request", p.id)).toEqual([]);
    expect(await rowsOf("danger_act", p.id)).toEqual([]);
    expect(ran).toEqual([]);
  });

  it("an act that does not start from the Brain's life, and an act not built, are refused", async () => {
    const p = await brain("prospect", "archived");
    const got = await ask(a, p.slug, p.name);
    expect(got.status).toBe(409);
    expect(errorOf(got.json)).toBe("not_allowed");
    const q = await brain("prospect");
    expect((await ask(a, q.slug, q.name, "restore")).status).toBe(409);
    expect(await rowsOf("danger_request", q.id)).toEqual([]);
  });

  it("our own Brain may be emptied and rebuilt, but never deleted: erase is refused and writes nothing", async () => {
    const own = (
      await asOwner<{ id: string; slug: string; name: string }>(
        "select id::text, slug, name from brain where kind = 'own'",
      )
    )[0];
    if (!own) throw new Error("no own Brain");
    const shown = dangerReply.parse((await a.call(`/api/brains/${own.slug}/danger`)).json);
    expect(shown.second_founder).toBe(false);
    expect(shown.acts.map((x) => [x.action, x.closed])).toEqual([
      ["flush", null],
      ["rebuild", null],
      ["erase", "own"],
    ]);
    // Kalıcı sil: refused, and no erase request is written. (The other files of this run share our own Brain, so
    // only the erase rows are looked at, and the real Boşalt on it is run in test/db/flush.test.ts, not here.)
    const erased = await ask(a, own.slug, own.name, "erase");
    expect(erased.status).toBe(403);
    expect(errorOf(erased.json)).toBe("not_allowed");
    expect(
      await asOwner(
        "select 1 from danger_request where brain_id = $1::uuid and action = 'erase'",
        [own.id],
        true,
      ),
    ).toEqual([]);
    expect(ran).toEqual([]);
  });
});

describe("an act on a customer's Brain", () => {
  it("runs at once: the copy, the act and one line, no second founder and no card", async () => {
    const c = await brain("customer");
    const asked = await ask(a, c.slug, c.name);
    expect(asked.status, JSON.stringify(asked.json)).toBe(200);
    const { request } = dangerRequestReply.parse(asked.json);
    expect(request).toMatchObject({
      action: "flush",
      state: "done",
      asked_by: { id: aId },
      confirmed_by: null,
    });
    expect(ran).toHaveLength(1);
    expect(ran[0]).toMatchObject({ askedBy: aId, confirmedBy: null });
    expect(await rowsOf("brain_copy", c.id)).toHaveLength(1);
    const acts = await asOwner<{ action: string; done_by: string; confirmed_by: string | null }>(
      "select action, done_by::text, confirmed_by::text from danger_act where brain_id = $1 order by at",
      [c.id],
      true,
    );
    expect(acts).toEqual([
      { action: "copy", done_by: aId, confirmed_by: null },
      { action: "flush", done_by: aId, confirmed_by: null },
    ]);
    expect(await dangerCards(c.id)).toEqual([]);
    const waiting = dangerReply.parse((await b.call(`/api/brains/${c.slug}/danger`)).json);
    expect(waiting.waiting).toEqual([]);
    expect(waiting.second_founder).toBe(false);
    const lines = await asOwner<{ act: string }>(
      "select act from history_line where brain_id = $1 and kind = 'danger' order by at, id",
      [c.id],
      true,
    );
    expect(lines.map((l) => l.act)).toContain("flush");
  });

  it("an old request that still waits: the asker cannot confirm; another founder's Onayla runs it", async () => {
    const c = await brain("customer");
    const id = await oldWaiting(c.id, aId);
    const waiting = dangerReply.parse((await b.call(`/api/brains/${c.slug}/danger`)).json).waiting;
    expect(waiting.map((w) => [w.id, w.state, w.asked_by.name, w.numbers.kept_files])).toEqual([
      [id, "waiting", "Örnek Kurucu", 2],
    ]);
    // nobody confirms their own request
    const self = await a.call(`/api/brains/${c.slug}/danger/${id}/confirm`, { method: "POST" });
    expect(self.status).toBe(403);
    expect(errorOf(self.json)).toBe("own_request");
    expect(ran).toEqual([]);
    // the other founder
    const yes = await b.call(`/api/brains/${c.slug}/danger/${id}/confirm`, { method: "POST" });
    expect(yes.status, JSON.stringify(yes.json)).toBe(200);
    expect(dangerRequestReply.parse(yes.json).request).toMatchObject({
      state: "done",
      confirmed_by: { id: bId, name: "Örnek Ortak" },
    });
    expect(ran).toHaveLength(1);
    expect(ran[0]).toMatchObject({ askedBy: aId, confirmedBy: bId });
    const acts = await asOwner<{ action: string; done_by: string; confirmed_by: string | null }>(
      "select action, done_by::text, confirmed_by::text from danger_act where brain_id = $1 order by at",
      [c.id],
      true,
    );
    expect(acts).toEqual([
      { action: "copy", done_by: bId, confirmed_by: null },
      { action: "flush", done_by: aId, confirmed_by: bId },
    ]);
    const twice = await b.call(`/api/brains/${c.slug}/danger/${id}/confirm`, { method: "POST" });
    expect(twice.status).toBe(409);
    expect(ran).toHaveLength(1);
  });

  it("a new ask while an old request waits is refused as in the queue, and nothing runs", async () => {
    const c = await brain("customer");
    await oldWaiting(c.id, aId);
    const again = await ask(b, c.slug, c.name);
    expect(again.status).toBe(409);
    expect(errorOf(again.json)).toBe("in_queue");
    expect(ran).toEqual([]);
    expect(await rowsOf("brain_copy", c.id)).toEqual([]);
    expect(await rowsOf("danger_request", c.id)).toHaveLength(1);
  });

  it("a Brain that was archived while its copy was made is refused, and no request is written", async () => {
    const c = await brain("customer");
    const turning = harness(devSettings(emails.a), {
      copies: {
        ...store,
        async put(key, body, bytes) {
          await store.put(key, body, bytes);
          if (key.endsWith("/cover.json")) {
            await asOwner("update brain set life = 'archived' where id = $1::uuid", [c.id], true);
          }
        },
      },
    });
    try {
      const got = await ask(turning, c.slug, c.name);
      expect(got.status).toBe(409);
      expect(errorOf(got.json)).toBe("not_allowed");
    } finally {
      await turning.end();
    }
    expect(ran).toEqual([]);
    expect(await rowsOf("danger_request", c.id)).toEqual([]);
  });

  it("Reddet ends an old request; nothing runs, and a later Onayla is refused", async () => {
    const c = await brain("customer");
    const id = await oldWaiting(c.id, aId);
    const no = await b.call(`/api/brains/${c.slug}/danger/${id}/cancel`, { method: "POST" });
    expect(no.status).toBe(200);
    expect(dangerRequestReply.parse(no.json).request).toMatchObject({
      state: "cancelled",
      cancelled_by: { id: bId },
    });
    const late = await b.call(`/api/brains/${c.slug}/danger/${id}/confirm`, { method: "POST" });
    expect(late.status).toBe(409);
    expect(errorOf(late.json)).toBe("already_decided");
    expect(ran).toEqual([]);
    expect(await rowsOf("brain_copy", c.id)).toEqual([]);
  });

  it("an old request's Onayla whose copy fails runs nothing, and the request still waits", async () => {
    const c = await brain("customer");
    const id = await oldWaiting(c.id, aId);
    const got = await bFailing.call(`/api/brains/${c.slug}/danger/${id}/confirm`, {
      method: "POST",
    });
    expect(got.status).toBe(503);
    expect(errorOf(got.json)).toBe("copy_failed");
    expect(ran).toEqual([]);
    const [req] = await rowsOf("danger_request", c.id);
    expect(req).toMatchObject({ confirmed_by: null, snapshot_key: null, cancelled_by: null });
  });
});

describe("who is refused (design check 5)", () => {
  it("an engineer, a guest, a customer's person and Onlar: every call, and nothing is written", async () => {
    const c = await brain("customer");
    // An old request that waits, so the confirm and cancel calls have a real one to reach.
    const id = await oldWaiting(c.id, aId);
    const calls = [
      ["GET", `/api/brains/${c.slug}/danger`],
      ["POST", `/api/brains/${c.slug}/danger`],
      ["POST", `/api/brains/${c.slug}/danger/${id}/confirm`],
      ["POST", `/api/brains/${c.slug}/danger/${id}/cancel`],
    ] as const;
    for (const [h, refusal] of [
      [eng, "not_allowed"],
      [guest, "not_on_the_list"],
      [customer, "not_on_the_list"],
    ] as const) {
      for (const [method, path] of calls) {
        const body = method === "GET" ? undefined : { action: "flush", name: c.name };
        const got = await h.call(path, { method, body });
        expect([path, got.status, errorOf(got.json)]).toEqual([path, 403, refusal]);
      }
    }
    for (const view of ["owner", "member"]) {
      for (const [method, path] of calls) {
        const got = await b.call(path, {
          method,
          body: method === "GET" ? undefined : { action: "flush", name: c.name },
          headers: { "x-hq-view": view },
        });
        expect([path, got.status]).toEqual([path, 403]);
      }
    }
    expect(ran).toEqual([]);
    const [req] = await rowsOf("danger_request", c.id);
    expect(req).toMatchObject({ confirmed_by: null, cancelled_by: null, snapshot_key: null });
  });

  it("an outside key: a token of someone not on the list, and one signed by another key", async () => {
    const p = await brain("prospect");
    const stranger = await pair.token({ email: `${unique()}@example.com` }, keyed.clock.now());
    const got = await keyed.call(`/api/brains/${p.slug}/danger`, {
      method: "POST",
      body: { action: "flush", name: p.name },
      token: stranger,
    });
    expect(got.status).toBe(403);
    const forged = await pair.token({ email: emails.a, key: pair.stranger }, keyed.clock.now());
    const other = await keyed.call(`/api/brains/${p.slug}/danger`, {
      method: "POST",
      body: { action: "flush", name: p.name },
      token: forged,
    });
    expect(other.status).toBe(401);
    expect(ran).toEqual([]);
    expect(await rowsOf("danger_request", p.id)).toEqual([]);
  });
});
