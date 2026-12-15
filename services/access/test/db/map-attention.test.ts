// Contract line B-S5 (esad, 15 Dec 2026): what waits on each Map topic, `attention: { open, clash, unconfirmed }` in
// GET map, for the Dikkat view. Against a real database, as hq_access. Örnek data only.

import { mapFactsReply, mapReply, newBrainReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { VIEW_HEADER } from "../../src/auth/face.js";
import { riskyAreasOf } from "../../src/work/sorter-config.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;
let bare: ReturnType<typeof harness>;

beforeAll(async () => {
  h = harness(devSettings(email), { riskyAreas: riskyAreasOf() });
  bare = harness(devSettings(email));
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
});
afterAll(async () => {
  await h.end();
  await bare.end();
});

async function made() {
  const reply = await h.call("/api/brains", {
    method: "POST",
    body: { name: `Örnek Dikkat ${unique("x")}`, kind: "company" },
  });
  expect(reply.status).toBe(201);
  return newBrainReply.parse(reply.json).brain;
}
const one = async <R extends Record<string, unknown>>(sql: string, values: unknown[]) =>
  (await asOwner<R>(sql, values, true))[0] as R;

async function thing(brainId: string, name = "Örnek Konu", mergedInto: string | null = null) {
  return (
    await one<{ id: string }>(
      `insert into thing (brain_id, name, section_code, kind, merged_into)
       values ($1, $2, 'B', 'other', $3) returning id::text`,
      [brainId, name, mergedInto],
    )
  ).id;
}

async function fact(brainId: string, about: string, section = "B", trust = "draft") {
  return (
    await one<{ id: string }>(
      `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, state, trust,
                          confirmed_by, confirmed_at)
       values ($1, 'fact', $2, $3, 'Örnek kısa', 'Örnek cümle.', 'hand', 'live', $4,
               case when $4 = 'confirmed' then (select id from person where email = $5) end,
               case when $4 = 'confirmed' then now() end)
       returning id::text`,
      [brainId, about, section, trust, email],
    )
  ).id;
}

async function item(brainId: string, kind: string, claimId: string) {
  return (
    await one<{ id: string }>(
      "insert into queue_item (brain_id, kind, title, claim_id) values ($1, $2, 'Örnek iş', $3) returning id::text",
      [brainId, kind, claimId],
    )
  ).id;
}

async function attentionOf(
  slug: string,
  id: string,
  via = h,
  headers: Record<string, string> = {},
) {
  const r = await via.call(`/api/brains/${slug}/map`, { headers });
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  const raw = (r.json as { things: { id: string; attention?: unknown }[] }).things.find(
    (t) => t.id === id,
  );
  mapReply.parse(r.json);
  expect(raw, "the thing is listed").toBeDefined();
  return raw?.attention;
}

/** The planted picture: 2 open items, 1 fact in an open clash, 1 unconfirmed and 1 confirmed money fact. */
async function planted() {
  const b = await made();
  const t = await thing(b.id);
  const f1 = await fact(b.id, t);
  const f2 = await fact(b.id, t);
  const clashed = await fact(b.id, t);
  const money = await fact(b.id, t, "Y");
  const sure = await fact(b.id, t, "Y", "confirmed");
  const i1 = await item(b.id, "approve", f1);
  const i2 = await item(b.id, "correction", f2);
  const c1 = await item(b.id, "clash", clashed);
  return { b, t, f1, f2, clashed, money, sure, i1, i2, c1 };
}

describe("GET map: attention (B-S5)", () => {
  it("counts open items, facts in an open clash and unconfirmed money and people facts", async () => {
    const p = await planted();
    expect(await attentionOf(p.b.slug, p.t)).toEqual({ open: 2, clash: 1, unconfirmed: 1 });

    // The same meanings as the dots' flags (GET map/things/:id/facts): never two answers.
    const r = await h.call(`/api/brains/${p.b.slug}/map/things/${p.t}/facts`);
    const facts = mapFactsReply.parse(r.json).facts;
    expect(facts.filter((f) => f.flags.includes("waiting")).length).toBe(2);
    expect(facts.filter((f) => f.flags.includes("clash")).length).toBe(1);

    // A thing with nothing waiting has zeros; a people fact counts as a money one does.
    const calm = await thing(p.b.id, "Örnek Sakin");
    await fact(p.b.id, calm);
    expect(await attentionOf(p.b.slug, calm)).toEqual({ open: 0, clash: 0, unconfirmed: 0 });
    await fact(p.b.id, calm, "P");
    expect(await attentionOf(p.b.slug, calm)).toEqual({ open: 0, clash: 0, unconfirmed: 1 });
  });

  it("an item decided no longer counts, nor does a fact no longer live", async () => {
    const p = await planted();
    await asOwner(
      "update queue_item set state = 'done', decided_at = now() where id = $1",
      [p.i1],
      true,
    );
    expect(await attentionOf(p.b.slug, p.t)).toEqual({ open: 1, clash: 1, unconfirmed: 1 });
    await asOwner(
      "update queue_item set state = 'dismissed', decided_at = now() where id = $1",
      [p.c1],
      true,
    );
    expect(await attentionOf(p.b.slug, p.t)).toEqual({ open: 1, clash: 0, unconfirmed: 1 });
    // Retired: the fact and its open item both stop counting.
    await asOwner(
      "update claim set state = 'closed' where id = any($1::uuid[])",
      [[p.f2, p.money]],
      true,
    );
    expect(await attentionOf(p.b.slug, p.t)).toEqual({ open: 0, clash: 0, unconfirmed: 0 });
  });

  it("counts the facts of a thing merged into it, as its claims do", async () => {
    const p = await planted();
    const gone = await thing(p.b.id, "Örnek Eski", p.t);
    const f = await fact(p.b.id, gone);
    await item(p.b.id, "approve", f);
    expect(await attentionOf(p.b.slug, p.t)).toEqual({ open: 3, clash: 1, unconfirmed: 1 });
  });

  it("another Brain's items never count", async () => {
    const p = await planted();
    const other = await made();
    // The owner, past every rule, points an item of another Brain at this Brain's fact.
    await item(other.id, "approve", p.sure);
    await item(other.id, "clash", p.sure);
    expect(await attentionOf(p.b.slug, p.t)).toEqual({ open: 2, clash: 1, unconfirmed: 1 });
  });

  it("is left out for a customer's face, and when the areas are not loaded", async () => {
    const p = await planted();
    // The face never shows our Bekleyen and clash marks (the facts' flags, the card's waiting and clashes).
    expect(await attentionOf(p.b.slug, p.t, h, { [VIEW_HEADER]: "member" })).toBeUndefined();
    expect(await attentionOf(p.b.slug, p.t, h, { [VIEW_HEADER]: "owner" })).toBeUndefined();
    expect(await attentionOf(p.b.slug, p.t, bare)).toBeUndefined();
  });
});
