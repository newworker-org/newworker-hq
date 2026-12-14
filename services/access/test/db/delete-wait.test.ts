// Plan 6, task S4.3: Kalıcı sil. From an archived Brain only, through the danger request (copy first; since 0088, 14
// Dec 2026, no second founder on any Brain, though an old request that waited for one can still be confirmed, and
// those are planted straight in the database); the Brain waits as to_be_deleted with its erase day from config/danger.yaml, and any
// founder may stop the wait: it goes back to archived, as it was (design check 6). The erase itself is S5.3.
// Only the Brains this file makes are touched. Örnek data only.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apiError, dangerReply, dangerRequestReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { folderStore } from "../../src/platform/node.js";
import { readHouseRules } from "../../src/rules/house-file.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const houseRules = readHouseRules();
const WAIT = houseRules.danger.wait_days;
const store = folderStore(mkdtempSync(join(tmpdir(), "hq-delete-wait-")));
const emails = {
  a: `${unique("kurucu-a")}@example.com`,
  b: `${unique("kurucu-b")}@example.com`,
  eng: `${unique("muhendis")}@example.com`,
  customer: `${unique("musteri")}@example.com`,
};
let a: ReturnType<typeof harness>;
let b: ReturnType<typeof harness>;
let eng: ReturnType<typeof harness>;
let customer: ReturnType<typeof harness>;
let aId: string;
let bId: string;

beforeAll(async () => {
  a = harness(devSettings(emails.a), { copies: store, houseRules });
  aId = (await addPerson(a.data, { email: emails.a, name: "Örnek Kurucu" })).id;
  b = harness(devSettings(emails.b), { copies: store, houseRules });
  bId = (await addPerson(b.data, { email: emails.b, name: "Örnek Ortak" })).id;
  eng = harness(devSettings(emails.eng), { copies: store, houseRules });
  await addPerson(eng.data, { email: emails.eng, name: "Örnek Mühendis", role: "engineer" });
  customer = harness(devSettings(emails.customer), { copies: store, houseRules });
  await customer.data.addPerson({
    email: emails.customer,
    name: "Örnek Müşteri",
    role: "customer",
  });
});
afterAll(async () => {
  await Promise.all([a, b, eng, customer].map((h) => h.end()));
});

/** A Brain in the given state and life, with one record: an uploaded file, or a crawled web page. */
async function brain(
  state: string,
  life: string,
  origin: "upload" | "crawl" | "share_link" = "upload",
) {
  const slug = unique("ornek-silinecek");
  const name = `Örnek Silinecek ${slug.slice(-4)}`;
  const id = (
    await asOwner<{ id: string }>(
      "insert into brain (kind, slug, name, state) values ('company', $1, $2, $3) returning id::text",
      [slug, name, state],
      true,
    )
  )[0]?.id as string;
  await asOwner(
    `insert into record (brain_id, kind, origin, title, sensitivity)
     values ($1::uuid, case when $2 = 'crawl' then 'web' else 'file' end, $2, 'Örnek kaynak', 3)`,
    [id, origin],
    true,
  );
  if (life !== "active")
    await asOwner("update brain set life = $2 where id = $1::uuid", [id, life], true);
  return { id, slug, name };
}

const lifeOf = async (id: string) =>
  (
    await asOwner<{ life: string; days: number | null }>(
      `select life,
              delete_after - greatest(current_date, (now() at time zone 'Europe/Istanbul')::date) as days
         from brain where id = $1::uuid`,
      [id],
      true,
    )
  )[0];
const actsOf = async (id: string) =>
  (
    await asOwner<{ action: string; done_by: string; confirmed_by: string | null }>(
      "select action, done_by::text, confirmed_by::text from danger_act where brain_id = $1::uuid order by at, id",
      [id],
      true,
    )
  ).map((r) => [r.action, r.done_by, r.confirmed_by]);
const erase = (h: ReturnType<typeof harness>, slug: string, name: string) =>
  h.call(`/api/brains/${slug}/danger`, { method: "POST", body: { action: "erase", name } });
const stopWait = (h: ReturnType<typeof harness>, slug: string) =>
  h.call(`/api/brains/${slug}/delete-wait/cancel`, { method: "POST" });
const errorOf = (json: unknown) => apiError.parse(json).error;
const eraseAct = async (h: ReturnType<typeof harness>, slug: string) =>
  dangerReply
    .parse((await h.call(`/api/brains/${slug}/danger`)).json)
    .acts.find((x) => x.action === "erase");

describe("Kalıcı sil", () => {
  it("starts only from an archived Brain, and says how long it will wait", async () => {
    const active = await brain("prospect", "active");
    expect(await eraseAct(a, active.slug)).toMatchObject({
      closed: "life",
      wait_days: WAIT.prospect_with_files,
    });
    const refused = await erase(a, active.slug, active.name);
    expect([refused.status, errorOf(refused.json)]).toEqual([409, "not_allowed"]);
    expect((await lifeOf(active.id))?.life).toBe("active");
    const pub = await brain("prospect", "archived", "crawl");
    expect(await eraseAct(a, pub.slug)).toMatchObject({
      closed: null,
      wait_days: WAIT.prospect_public_only,
    });
    const target = await brain("target", "archived", "crawl");
    expect((await eraseAct(a, target.slug))?.wait_days).toBe(WAIT.target);
  });

  it("a prospect's archived Brain: copy first, then it waits with its erase day; Durdur puts it back as it was", async () => {
    const p = await brain("prospect", "archived");
    const got = await erase(a, p.slug, p.name);
    expect(got.status).toBe(200);
    const reply = dangerRequestReply.parse(got.json);
    expect(reply.request).toMatchObject({ action: "erase", state: "done" });
    expect(reply.brain.life).toBe("to_be_deleted");
    expect(reply.brain.delete_asked?.by.name).toBe("Örnek Kurucu");
    expect(await lifeOf(p.id)).toEqual({ life: "to_be_deleted", days: WAIT.prospect_with_files });
    expect(
      await asOwner<{ n: number }>(
        "select count(*)::int as n from brain_copy where brain_id = $1::uuid and why = 'erase'",
        [p.id],
        true,
      ),
    ).toEqual([{ n: 1 }]);
    // Any founder stops the wait, not only the asker.
    const stopped = await stopWait(b, p.slug);
    expect(stopped.status).toBe(200);
    expect(dangerRequestReply.parse(stopped.json).request).toMatchObject({
      state: "cancelled",
      cancelled_by: { id: bId },
    });
    expect(await lifeOf(p.id)).toEqual({ life: "archived", days: null });
    expect(await actsOf(p.id)).toEqual([
      ["copy", aId, null],
      ["to_be_deleted", aId, null],
      ["cancel_delete", bId, null],
    ]);
    const twice = await stopWait(b, p.slug);
    expect([twice.status, errorOf(twice.json)]).toEqual([409, "not_allowed"]);
  });

  it("a customer's archived Brain runs at once, then 14 days; a stop cancels the unconfirmed request", async () => {
    const c = await brain("customer", "archived");
    const got = await erase(a, c.slug, c.name);
    expect(got.status, JSON.stringify(got.json)).toBe(200);
    expect(dangerRequestReply.parse(got.json).request).toMatchObject({
      state: "done",
      confirmed_by: null,
    });
    expect(await lifeOf(c.id)).toEqual({ life: "to_be_deleted", days: WAIT.customer });
    const stopped = await stopWait(b, c.slug);
    expect(stopped.status).toBe(200);
    expect(dangerRequestReply.parse(stopped.json).request).toMatchObject({
      state: "cancelled",
      cancelled_by: { id: bId },
    });
    expect(await lifeOf(c.id)).toEqual({ life: "archived", days: null });
    expect(await actsOf(c.id)).toEqual([
      ["copy", aId, null],
      ["to_be_deleted", aId, null],
      ["cancel_delete", bId, null],
    ]);
  });

  it("an old request that waited is confirmed by the other founder, then 14 days; a stop leaves the confirmed request as it is", async () => {
    const c = await brain("customer", "archived");
    const id = (
      await asOwner<{ id: string }>(
        `insert into danger_request (brain_id, action, asked_by, counts)
         values ($1::uuid, 'erase', $2::uuid, '{"records":1,"facts":0,"things":0,"links":0,"kept_files":0,"bytes":0}'::jsonb)
         returning id::text`,
        [c.id, aId],
        true,
      )
    )[0]?.id as string;
    // While it waits, a new ask is refused and the Brain stays archived.
    const again = await erase(a, c.slug, c.name);
    expect([again.status, errorOf(again.json)]).toEqual([409, "in_queue"]);
    expect((await lifeOf(c.id))?.life).toBe("archived");
    const yes = await b.call(`/api/brains/${c.slug}/danger/${id}/confirm`, { method: "POST" });
    expect(yes.status, JSON.stringify(yes.json)).toBe(200);
    expect(await lifeOf(c.id)).toEqual({ life: "to_be_deleted", days: WAIT.customer });
    const stopped = await stopWait(a, c.slug);
    expect(stopped.status).toBe(200);
    expect(dangerRequestReply.parse(stopped.json).request).toMatchObject({
      state: "done",
      confirmed_by: { id: bId },
      cancelled_by: null,
    });
    expect(await lifeOf(c.id)).toEqual({ life: "archived", days: null });
    expect((await actsOf(c.id)).slice(-2)).toEqual([
      ["to_be_deleted", aId, bId],
      ["cancel_delete", aId, null],
    ]);
  });

  it("a file sent through a share link is not a public fact; a target and a sector wait their own days", async () => {
    const sent = await brain("prospect", "archived", "share_link");
    expect((await eraseAct(a, sent.slug))?.wait_days).toBe(WAIT.prospect_with_files);
    for (const [state, days] of [
      ["target", WAIT.target],
      ["sector", WAIT.sector],
    ] as const) {
      const x = await brain(state, "archived", "crawl");
      expect((await erase(a, x.slug, x.name)).status).toBe(200);
      expect(await lifeOf(x.id)).toEqual({ life: "to_be_deleted", days });
    }
  });

  it("without the house's wait days it is refused before any copy is made", async () => {
    const bare = harness(devSettings(emails.a), { copies: store });
    try {
      const p = await brain("prospect", "archived");
      const got = await erase(bare, p.slug, p.name);
      expect(got.status).toBeGreaterThanOrEqual(400);
      expect(await lifeOf(p.id)).toEqual({ life: "archived", days: null });
      expect(await actsOf(p.id)).toEqual([]);
    } finally {
      await bare.end();
    }
  });

  it("our own Brain is never marked, and only a founder stops a wait", async () => {
    const own = (
      await asOwner<{ slug: string; name: string }>(
        "select slug, name from brain where kind = 'own'",
      )
    )[0];
    if (!own) throw new Error("no own Brain");
    expect((await eraseAct(a, own.slug))?.closed).toBe("own");
    expect((await erase(a, own.slug, own.name)).status).toBe(403);
    const p = await brain("prospect", "archived");
    await erase(a, p.slug, p.name);
    for (const [h, refusal] of [
      [eng, "not_allowed"],
      [customer, "not_on_the_list"],
    ] as const) {
      const got = await stopWait(h, p.slug);
      expect([got.status, errorOf(got.json)]).toEqual([403, refusal]);
    }
    for (const view of ["owner", "member"]) {
      const got = await b.call(`/api/brains/${p.slug}/delete-wait/cancel`, {
        method: "POST",
        headers: { "x-hq-view": view },
      });
      expect(got.status).toBe(403);
    }
    expect((await lifeOf(p.id))?.life).toBe("to_be_deleted");
  });
});
