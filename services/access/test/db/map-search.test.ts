// Task F7.4 (14 Dec 2026): the Map's search over topics, facts and files, each group its first few and its total.
// Against a real database, as hq_access. Örnek data only.

import { mapSearchReply, newBrainReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;

beforeAll(async () => {
  h = harness(devSettings(email));
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
});
afterAll(() => h.end());

async function made() {
  const reply = await h.call("/api/brains", {
    method: "POST",
    body: { name: `Örnek Arama ${unique("x")}`, kind: "company" },
  });
  expect(reply.status).toBe(201);
  return newBrainReply.parse(reply.json).brain;
}
const one = async <R extends Record<string, unknown>>(sql: string, values: unknown[]) =>
  (await asOwner<R>(sql, values, true))[0] as R;

const thing = async (
  brainId: string,
  name: string,
  o: { aliases?: string[]; merged?: string } = {},
) =>
  (
    await one<{ id: string }>(
      `insert into thing (brain_id, name, aliases, section_code, kind, merged_into)
       values ($1, $2, $3::text[], 'B', 'other', $4) returning id::text`,
      [brainId, name, o.aliases ?? [], o.merged ?? null],
    )
  ).id;

const record = async (brainId: string, title: string, removed = false) => {
  const id = (
    await one<{ id: string }>(
      `insert into record (brain_id, kind, origin, title, sensitivity, state)
       values ($1, 'file', 'typed', $2, 1, 'read') returning id::text`,
      [brainId, title],
    )
  ).id;
  if (removed) {
    await asOwner(
      `with s as (insert into change_set (brain_id, kind, state, record_id, made_by)
                  values ($1, 'remove_file', 'applied', $2, (select id from person where email = $3)) returning id)
       update record set removed_at = now(), removed_by = (select id from s) where id = $2`,
      [brainId, id, email],
      true,
    );
  }
  return id;
};

const claim = async (
  brainId: string,
  about: string,
  body: string,
  o: { record?: string; state?: string; at?: string } = {},
) =>
  (
    await one<{ id: string }>(
      `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, state, trust, record_id,
                          created_at)
       values ($1, 'fact', $2, 'B', 'Örnek kısa', $3, 'hand', $4, 'draft', $5, coalesce($6::timestamptz, now()))
       returning id::text`,
      [brainId, about, body, o.state ?? "live", o.record ?? null, o.at ?? null],
    )
  ).id;

const search = async (slug: string, q: string, limit?: number) => {
  const r = await h.call(
    `/api/brains/${slug}/map/search?q=${encodeURIComponent(q)}${limit ? `&limit=${limit}` : ""}`,
  );
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  return mapSearchReply.parse(r.json);
};

describe("the Map's search", () => {
  it("finds topics by name or alias, facts by sentence and files by title, folded the Turkish way", async () => {
    const b = await made();
    const big = await thing(b.id, "İŞLEM Merkezi");
    const small = await thing(b.id, "Örnek Depo", { aliases: ["Ana işlem yeri"] });
    await thing(b.id, "Örnek Eski İşlem", { merged: big });
    const file = await record(b.id, "İşlem Kılavuzu 2026");
    await record(b.id, "Silinmiş işlem notu", true);
    const f1 = await claim(b.id, big, "Her işlem iki gün sürer.", {
      record: file,
      at: "2026-12-01T09:00:00Z",
    });
    const f2 = await claim(b.id, big, "Örnek ISLEM sırası sabahtır.", {
      at: "2026-12-02T09:00:00Z",
    });
    await claim(b.id, small, "Depo pazar günü kapalıdır.");
    await claim(b.id, big, "Eski işlem kuralı.", { state: "closed" });

    const s = await search(b.slug, "işlem");
    expect(s.topics.total).toBe(2);
    // Most facts first; the merged topic is left out.
    expect(s.topics.items).toEqual([
      { id: big, name: "İŞLEM Merkezi", section_code: "B", claims: 2 },
      { id: small, name: "Örnek Depo", section_code: "B", claims: 1 },
    ]);
    expect(s.facts.total).toBe(2);
    expect(s.facts.items.map((f) => f.id)).toEqual([f2, f1]);
    expect(s.facts.items[1]).toEqual({
      id: f1,
      kind: "fact",
      trust: "draft",
      body: "Her işlem iki gün sürer.",
      section_code: "B",
      about: { id: big, name: "İŞLEM Merkezi" },
    });
    // A removed file is left out; a file's count is its live facts.
    expect(s.files).toEqual({
      items: [{ id: file, title: "İşlem Kılavuzu 2026", kind: "file", claims: 1 }],
      total: 1,
    });

    // The same in plain Latin letters.
    const plain = await search(b.slug, "ISLEM");
    expect(plain.topics.total).toBe(2);
    expect(plain.facts.total).toBe(2);
    expect(plain.files.total).toBe(1);
  });

  it("sends the first `limit` of each group with the whole total", async () => {
    const b = await made();
    const t = await thing(b.id, "Örnek Konu");
    for (let i = 0; i < 7; i++) {
      await claim(b.id, t, `Örnek satır ${i} fatura.`, { at: `2026-12-0${i + 1}T09:00:00Z` });
    }
    const s = await search(b.slug, "fatura");
    expect(s.facts.total).toBe(7);
    expect(s.facts.items).toHaveLength(5);
    expect(s.facts.items[0]?.body).toBe("Örnek satır 6 fatura.");
    const two = await search(b.slug, "fatura", 2);
    expect(two.facts.items).toHaveLength(2);
    expect(two.facts.total).toBe(7);
    expect(two.topics).toEqual({ items: [], total: 0 });
  });

  it("takes wildcards as letters and refuses a bad question", async () => {
    const b = await made();
    const t = await thing(b.id, "Örnek %100 Konu");
    await thing(b.id, "Örnek Başka");
    const s = await search(b.slug, "%1");
    expect(s.topics.items.map((x) => x.id)).toEqual([t]);
    expect((await search(b.slug, "%%")).topics.total).toBe(0);
    expect((await h.call(`/api/brains/${b.slug}/map/search?q=a`)).status).toBe(400);
    expect((await h.call(`/api/brains/${b.slug}/map/search?q=ab&limit=51`)).status).toBe(400);
    expect((await h.call(`/api/brains/${b.slug}/map/search`)).status).toBe(400);
    expect((await h.call("/api/brains/orneksiz-beyin-yok/map/search?q=ab")).status).toBe(404);
  });
});
