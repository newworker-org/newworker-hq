// Plan 6, task S4.1b (migration 0072): the danger acts' cards. Since 0088 (14 Dec 2026) a new ask runs at once and
// opens no card. A request that waited from before 0088 still has its card, on Bugün and in the bar's count; it closes
// when the request runs or is cancelled, and the decide call takes nothing on it. Those tests plant such a request and
// its card straight in the database, as 0072 wrote them. A Brain marked for deletion whose day came gets one day card; stopping the wait clears
// it. Only the Brains this file makes are touched. Örnek data only; ids and counts in every message.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dangerRequestReply, queueReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { folderStore } from "../../src/platform/node.js";
import { readHouseRules } from "../../src/rules/house-file.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const houseRules = readHouseRules();
const store = folderStore(mkdtempSync(join(tmpdir(), "hq-danger-cards-")));
const emails = {
  a: `${unique("kurucu-a")}@example.com`,
  b: `${unique("kurucu-b")}@example.com`,
};
let a: ReturnType<typeof harness>;
let b: ReturnType<typeof harness>;
let aId: string;
let bId: string;

beforeAll(async () => {
  a = harness(devSettings(emails.a), { copies: store, houseRules });
  aId = (await addPerson(a.data, { email: emails.a, name: "Örnek Kurucu" })).id;
  b = harness(devSettings(emails.b), { copies: store, houseRules });
  bId = (await addPerson(b.data, { email: emails.b, name: "Örnek Ortak" })).id;
});
afterAll(async () => {
  await Promise.all([a, b].map((h) => h.end()));
});

/** A customer's Brain in the given life, with one uploaded file. */
async function brain(life: "active" | "archived") {
  const slug = unique("ornek-kart");
  const name = `Örnek Kart ${slug.slice(-4)}`;
  const id = (
    await asOwner<{ id: string }>(
      "insert into brain (kind, slug, name, state) values ('company', $1, $2, 'customer') returning id::text",
      [slug, name],
      true,
    )
  )[0]?.id as string;
  await asOwner(
    `insert into record (brain_id, kind, origin, title, sensitivity)
     values ($1::uuid, 'file', 'upload', 'Örnek kaynak', 3)`,
    [id],
    true,
  );
  if (life !== "active")
    await asOwner("update brain set life = $2 where id = $1::uuid", [id, life], true);
  return { id, slug, name };
}

const ask = async (slug: string, name: string, action: "flush" | "erase") =>
  dangerRequestReply.parse(
    (await a.call(`/api/brains/${slug}/danger`, { method: "POST", body: { action, name } })).json,
  ).request;
/** A request from before 0088 that still waits, asked by the first founder, with its open card as 0072 wrote it. */
async function oldWaiting(brainId: string, action: "flush" | "erase") {
  const id = (
    await asOwner<{ id: string }>(
      `insert into danger_request (brain_id, action, asked_by, counts)
       values ($1::uuid, $2, $3::uuid, '{"records":1,"facts":0,"things":0,"links":0,"kept_files":0,"bytes":0}'::jsonb)
       returning id::text`,
      [brainId, action, aId],
      true,
    )
  )[0]?.id as string;
  await asOwner(
    `insert into queue_item (brain_id, kind, title, payload)
     values ($1::uuid, 'danger', 'Tehlikeli adım onay bekliyor',
             jsonb_build_object('request_id', $2::text, 'action', $3::text, 'asked_by', $4::text))`,
    [brainId, id, action, aId],
    true,
  );
  return id;
}
const linesOf = async (slug: string) =>
  queueReply.parse((await b.call(`/api/queue?brain=${slug}`)).json).items;
const cardsOf = async (id: string) =>
  asOwner<{ kind: string; state: string; decision: string | null; decided_by: string | null }>(
    `select kind, state, decision, decided_by::text from queue_item
      where brain_id = $1::uuid and kind in ('danger', 'danger_day') order by created_at, id`,
    [id],
    true,
  );

describe("the card of an old request that waits", () => {
  it("is open while the request waits, says who asked, and takes no decide", async () => {
    const c = await brain("active");
    const reqId = await oldWaiting(c.id, "flush");
    const req = { id: reqId };
    const lines = await linesOf(c.slug);
    const card = lines.find((l) => l.kind === "danger");
    expect(card?.danger).toEqual({
      request_id: req.id,
      action: "flush",
      asked_by: { id: aId, name: "Örnek Kurucu" },
    });
    expect(card?.brain?.slug).toBe(c.slug);
    // Counted for the second founder, shown but not counted for the asker.
    const totalOf = async (h: ReturnType<typeof harness>) =>
      queueReply.parse((await h.call(`/api/queue?brain=${c.slug}`)).json).total;
    expect(await totalOf(b)).toBe(1);
    expect(await totalOf(a)).toBe(0);
    expect(
      queueReply
        .parse((await a.call(`/api/queue?brain=${c.slug}`)).json)
        .items.some((l) => l.kind === "danger"),
    ).toBe(true);
    const decide = await b.call(`/api/queue/${card?.id}/decide`, {
      method: "POST",
      body: { decision: "dismiss" },
    });
    expect(decide.status).toBe(400);
    expect((await cardsOf(c.id)).map((x) => x.state)).toEqual(["open"]);
  });

  it("closes as dismissed when a founder refuses the request", async () => {
    const c = await brain("active");
    const req = { id: await oldWaiting(c.id, "flush") };
    const no = await b.call(`/api/brains/${c.slug}/danger/${req.id}/cancel`, { method: "POST" });
    expect(no.status, JSON.stringify(no.json)).toBe(200);
    expect(await cardsOf(c.id)).toEqual([
      { kind: "danger", state: "dismissed", decision: "refuse", decided_by: bId },
    ]);
    expect((await linesOf(c.slug)).some((l) => l.kind === "danger")).toBe(false);
  });

  it("closes as done when a second founder confirms, and Kalıcı sil's wait starts", async () => {
    const c = await brain("archived");
    const req = { id: await oldWaiting(c.id, "erase") };
    const yes = await b.call(`/api/brains/${c.slug}/danger/${req.id}/confirm`, { method: "POST" });
    expect(yes.status, JSON.stringify(yes.json)).toBe(200);
    expect(await cardsOf(c.id)).toEqual([
      { kind: "danger", state: "done", decision: "confirm", decided_by: bId },
    ]);
  });

  it("goes with the Brain's other cards when the confirmed act is Boşalt", async () => {
    const c = await brain("active");
    const req = { id: await oldWaiting(c.id, "flush") };
    const yes = await b.call(`/api/brains/${c.slug}/danger/${req.id}/confirm`, { method: "POST" });
    expect(yes.status, JSON.stringify(yes.json)).toBe(200);
    expect(await cardsOf(c.id)).toEqual([]);
  });

  it("a new ask opens no card: it runs at once", async () => {
    const c = await brain("archived");
    const req = await ask(c.slug, c.name, "erase");
    expect(req.state).toBe("done");
    expect(await cardsOf(c.id)).toEqual([]);
    expect((await linesOf(c.slug)).some((l) => l.kind === "danger")).toBe(false);
  });
});

describe("who sees the cards", () => {
  it("an engineer neither sees nor counts a danger card", async () => {
    const email = `${unique("muhendis")}@example.com`;
    const eng = harness(devSettings(email), { copies: store, houseRules });
    await addPerson(eng.data, { email, name: "Örnek Mühendis", role: "engineer" });
    try {
      const c = await brain("active");
      await oldWaiting(c.id, "flush");
      const got = queueReply.parse((await eng.call(`/api/queue?brain=${c.slug}`)).json);
      expect(got.items.some((l) => l.kind === "danger")).toBe(false);
      expect(got.total).toBe(0);
    } finally {
      await eng.end();
    }
  });
});

describe("the day card", () => {
  it("comes once when a Brain's deletion day came, and goes when the wait is stopped", async () => {
    const c = await brain("archived");
    const later = await brain("archived");
    await asOwner(
      `update brain set life = 'to_be_deleted', delete_after = (now() at time zone 'Europe/Istanbul')::date + 2
        where id = $1::uuid`,
      [c.id],
      true,
    );
    await asOwner(
      `update brain set life = 'to_be_deleted', delete_after = (now() at time zone 'Europe/Istanbul')::date + 5
        where id = $1::uuid`,
      [later.id],
      true,
    );
    // An erase request that started the wait, as Kalıcı sil leaves it, so the wait can be stopped.
    await asOwner(
      `insert into danger_request (brain_id, action, asked_by, counts, snapshot_key, confirmed_by, confirmed_at)
       values ($1::uuid, 'erase', $2::uuid, '{}', 'brains/ornek/copies/1', $3::uuid, now())`,
      [c.id, aId, bId],
      true,
    );
    // The loop gives the day; here, the day after the first Brain's day and before the other's.
    const day = (
      await asOwner<{ day: string }>(
        "select to_char(delete_after, 'YYYY-MM-DD') as day from brain where id = $1::uuid",
        [c.id],
        true,
      )
    )[0]?.day as string;
    const next = (
      await asOwner<{ day: string }>("select to_char($1::date + 1, 'YYYY-MM-DD') as day", [day])
    )[0]?.day as string;
    const before = (
      await asOwner<{ day: string }>("select to_char($1::date - 1, 'YYYY-MM-DD') as day", [day])
    )[0]?.day as string;
    await a.data.danger.dayCards(before);
    expect(await cardsOf(c.id)).toEqual([]);
    // This file has its own database: the only Brain whose day came is this one.
    expect(await a.data.danger.dayCards(next)).toBe(1);
    expect(await a.data.danger.dayCards(next)).toBe(0);
    expect((await cardsOf(c.id)).map((x) => [x.kind, x.state])).toEqual([["danger_day", "open"]]);
    expect(await cardsOf(later.id)).toEqual([]);
    const line = (await linesOf(c.slug)).find((l) => l.kind === "danger_day");
    expect(line?.danger_day).toBe(day);
    // Gördüm works on a Brain marked for deletion (it changes nothing else); here on a second Brain whose day came.
    const seen = await brain("archived");
    await asOwner(
      `update brain set life = 'to_be_deleted', delete_after = (now() at time zone 'Europe/Istanbul')::date + 2
        where id = $1::uuid`,
      [seen.id],
      true,
    );
    await a.data.danger.dayCards(next);
    const seenLine = (await linesOf(seen.slug)).find((l) => l.kind === "danger_day");
    const press = await a.call(`/api/queue/${seenLine?.id}/decide`, {
      method: "POST",
      body: { decision: "dismiss" },
    });
    expect(press.status, JSON.stringify(press.json)).toBe(200);
    expect((await cardsOf(seen.id)).map((x) => [x.kind, x.state])).toEqual([
      ["danger_day", "dismissed"],
    ]);
    const stop = await a.call(`/api/brains/${c.slug}/delete-wait/cancel`, { method: "POST" });
    expect(stop.status, JSON.stringify(stop.json)).toBe(200);
    expect((await cardsOf(c.id)).map((x) => [x.kind, x.state])).toEqual([
      ["danger_day", "dismissed"],
    ]);
  });
});
