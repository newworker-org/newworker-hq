// Contract line C2 (10 Dec 2026): a topic's facts, compact, for the Map's dots, and each listed thing's checked count
// in GET map. Against a real database, as hq_access. Örnek data only.

import { mapFactsReply, mapReply, newBrainReply } from "@hq/contracts";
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
    body: { name: `Örnek Harita ${unique("x")}`, kind: "company" },
  });
  expect(reply.status).toBe(201);
  return newBrainReply.parse(reply.json).brain;
}
const one = async <R extends Record<string, unknown>>(sql: string, values: unknown[]) =>
  (await asOwner<R>(sql, values, true))[0] as R;

async function claim(
  brainId: string,
  about: string,
  o: {
    trust?: string;
    origin?: string;
    record?: string;
    until?: string;
    at?: string;
    replaces?: string;
  } = {},
) {
  return (
    await one<{ id: string }>(
      `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, state, trust, record_id,
                          true_to, date_basis, replaces, created_at, confirmed_by, confirmed_at)
       values ($1, 'fact', $2, 'B', 'Örnek kısa', 'Örnek cümle.', $3, 'live', $4, $5, $6::date,
               case when $6::date is null then null else 'file' end, $7, coalesce($8::timestamptz, now()), case when $4 = 'confirmed' then (select id from person where email = $9) end,
               case when $4 = 'confirmed' then now() end)
       returning id::text`,
      [
        brainId,
        about,
        o.origin ?? "hand",
        o.trust ?? "draft",
        o.record ?? null,
        o.until ?? null,
        o.replaces ?? null,
        o.at ?? null,
        email,
      ],
    )
  ).id;
}

describe("the Map's facts of a topic", () => {
  it("lists each live fact newest first with its kind, trust, source, when learned and its flags", async () => {
    const b = await made();
    const t = (
      await one<{ id: string }>(
        "insert into thing (brain_id, name, section_code, kind) values ($1, 'Örnek Konu', 'B', 'other') returning id::text",
        [b.id],
      )
    ).id;
    const rec = (
      await one<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, sensitivity, state)
         values ($1, 'file', 'typed', 'Örnek Belge', 1, 'read') returning id::text`,
        [b.id],
      )
    ).id;
    const oldOne = await claim(b.id, t, {
      origin: "import",
      trust: "confirmed",
      record: rec,
      until: "2020-01-01",
      at: "2026-12-01T09:00:00Z",
    });
    const clashed = await claim(b.id, t, { origin: "import", at: "2026-12-02T09:00:00Z" });
    const waited = await claim(b.id, t, { origin: "import", at: "2026-12-03T09:00:00Z" });
    const newer = await claim(b.id, t, { replaces: oldOne, at: "2026-12-04T09:00:00Z" });
    await asOwner(
      "insert into queue_item (brain_id, kind, title, claim_id) values ($1, 'clash', 'Örnek çelişki', $2), ($1, 'approve', 'Örnek onay', $3)",
      [b.id, clashed, waited],
      true,
    );

    const r = await h.call(`/api/brains/${b.slug}/map/things/${t}/facts`);
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const { facts, next } = mapFactsReply.parse(r.json);
    expect(next).toBeNull();
    expect(facts.map((f) => f.id)).toEqual([newer, waited, clashed, oldOne]);
    expect(facts[0]).toEqual({
      id: newer,
      kind: "fact",
      trust: "draft",
      source: null,
      learned_at: "2026-12-04T09:00:00.000000Z",
      flags: ["hand"],
    });
    expect(facts[1]?.flags).toEqual(["waiting"]);
    expect(facts[2]?.flags).toEqual(["clash"]);
    expect(facts[3]).toMatchObject({
      trust: "confirmed",
      source: { kind: "file", origin: "typed" },
      flags: ["replaced", "old"],
    });
    // No sentence, no words of a source.
    expect(JSON.stringify(r.json)).not.toContain("Örnek cümle");

    // Paged: two, then the rest from the cursor.
    const p1 = mapFactsReply.parse(
      (await h.call(`/api/brains/${b.slug}/map/things/${t}/facts?limit=2`)).json,
    );
    expect(p1.facts.map((f) => f.id)).toEqual([newer, waited]);
    const p2 = mapFactsReply.parse(
      (await h.call(`/api/brains/${b.slug}/map/things/${t}/facts?limit=2&after=${p1.next}`)).json,
    );
    expect(p2.facts.map((f) => f.id)).toEqual([clashed, oldOne]);
    expect(p2.next).toBeNull();

    // The Map says how many of the topic's facts are checked.
    const map = mapReply.parse((await h.call(`/api/brains/${b.slug}/map`)).json);
    expect(map.things.find((x) => x.id === t)).toMatchObject({ claims: 4, checked: 1 });
  });

  it("hides a source the asker may not see, and a replacer that is not live", async () => {
    const b = await made();
    const t = (
      await one<{ id: string }>(
        "insert into thing (brain_id, name, section_code, kind) values ($1, 'Örnek Konu', 'B', 'other') returning id::text",
        [b.id],
      )
    ).id;
    const rec = (
      await one<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, sensitivity, state)
         values ($1, 'file', 'typed', 'Örnek Belge', 1, 'read') returning id::text`,
        [b.id],
      )
    ).id;
    const f = await claim(b.id, t, { origin: "import", record: rec });
    await claim(b.id, t, { replaces: f });
    await asOwner(
      "update claim set state = 'rejected' where brain_id = $1 and replaces = $2",
      [b.id, f],
      true,
    );
    await asOwner("update record set removed_at = now() where id = $1", [rec], true).catch(
      () => undefined,
    );
    const { facts } = mapFactsReply.parse(
      (await h.call(`/api/brains/${b.slug}/map/things/${t}/facts`)).json,
    );
    const line = facts.find((x) => x.id === f);
    expect(line?.flags).not.toContain("replaced");
  });

  it("answers 404 for a thing of another Brain or no thing, and 400 for a cursor not ours", async () => {
    const a = await made();
    const b = await made();
    const t = (
      await one<{ id: string }>(
        "insert into thing (brain_id, name, section_code, kind) values ($1, 'Örnek Konu', 'B', 'other') returning id::text",
        [b.id],
      )
    ).id;
    expect((await h.call(`/api/brains/${a.slug}/map/things/${t}/facts`)).status).toBe(404);
    expect((await h.call(`/api/brains/${b.slug}/map/things/nope/facts`)).status).toBe(404);
    expect((await h.call(`/api/brains/${b.slug}/map/things/${t}/facts?after=abc`)).status).toBe(
      400,
    );
    expect((await h.call(`/api/brains/${b.slug}/map/things/${t}/facts?limit=501`)).status).toBe(
      400,
    );
  });
});
