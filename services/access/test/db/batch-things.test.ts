// GET batches/:id/things (contract line F5.4): the things a drop wrote live facts about, for Haritada gör.
// Against a real database, as hq_access. Made-up "Örnek" data.

import { randomUUID } from "node:crypto";
import { batchThingsReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readSettings } from "../../src/settings.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

let me: ReturnType<typeof harness>;
let anon: ReturnType<typeof harness>;
let brain = { id: "", slug: "" };
const batch = randomUUID();
const other = randomUUID();
const oldDrop = randomUUID();
const ids: Record<string, string> = {};

async function thing(name: string, section = "B", mergedInto: string | null = null) {
  const rows = await asOwner<{ id: string }>(
    "insert into thing (brain_id, name, section_code, merged_into) values ($1, $2, $3, $4) returning id::text",
    [brain.id, name, section, mergedInto],
    true,
  );
  return rows[0]?.id ?? "";
}

async function claim(
  record: string,
  about: string | null,
  to: string | null,
  o: { state?: string; at?: string; section?: string } = {},
) {
  const rows = await asOwner<{ id: string }>(
    `insert into claim (brain_id, kind, about_id, to_id, relation, section_code, short, body, origin, record_id, state, created_at)
     values ($1, $2, $3, $4, $5, $6, 'Örnek kısa', 'Örnek cümle.', 'hand', $7, $8, $9::timestamptz)
     returning id::text`,
    [
      brain.id,
      to ? "relation" : "fact",
      about,
      to,
      to ? "part_of" : null,
      o.section ?? "B",
      record,
      o.state ?? "live",
      o.at ?? "2026-12-01T10:00:00Z",
    ],
    true,
  );
  return rows[0]?.id ?? "";
}

async function record(batchId: string | null, title: string) {
  const rows = await asOwner<{ id: string }>(
    `insert into record (brain_id, kind, origin, title, sensitivity, batch_id, state)
     values ($1, 'file', 'upload', $2, 3, $3, 'read') returning id::text`,
    [brain.id, title, batchId],
    true,
  );
  return rows[0]?.id ?? "";
}

beforeAll(async () => {
  const email = `${unique("harita")}@example.com`;
  me = harness(devSettings(email));
  anon = harness(readSettings({}));
  await addPerson(me.data, { email, name: "Örnek Kurucu", role: "founder" });
  const slug = unique("ornek-harita");
  const rows = await asOwner<{ id: string }>(
    "insert into brain (kind, slug, name, state) values ('company', $1, $2, 'target') returning id::text",
    [slug, `Örnek ${slug}`],
  );
  brain = { id: rows[0]?.id ?? "", slug };
  for (const b of [batch, other, oldDrop]) {
    await asOwner("insert into batch (id, brain_id) values ($1, $2)", [b, brain.id], true);
  }
  // Two files of the drop: one through an upload row (no batch_id on the record), one the way a drop made before F1 is.
  const viaUpload = await record(null, "Örnek yükleme");
  await asOwner(
    `insert into upload (brain_id, batch_id, name, bytes, how, state, record_id, ended_at)
     values ($1, $2, 'ornek.txt', 10, 'one_call', 'kept', $3, now())`,
    [brain.id, batch, viaUpload],
    true,
  );
  const viaBatch = await record(oldDrop, "Örnek eski");
  const elsewhere = await record(other, "Örnek başka");
  ids.a = await thing("Örnek A");
  ids.b = await thing("Örnek B");
  ids.c = await thing("Örnek C");
  ids.hidden = await thing("Örnek Gizli", "H");
  ids.merged = await thing("Örnek Birleşen", "B", ids.a);
  // The drop: A has 2 facts (+ its merged thing's 1) and the link; B the link and 1 fact; hidden area left out.
  ids.a1 = await claim(viaUpload, ids.a, null, { at: "2026-12-01T10:00:00Z" });
  ids.a2 = await claim(viaUpload, ids.a, null, { at: "2026-12-02T10:00:00Z" });
  ids.m1 = await claim(viaUpload, ids.merged, null, { at: "2026-12-03T10:00:00Z" });
  ids.link = await claim(viaUpload, ids.a, ids.b, { at: "2026-12-04T10:00:00Z" });
  ids.b1 = await claim(viaUpload, ids.b, null, { at: "2026-12-05T10:00:00Z" });
  ids.h1 = await claim(viaUpload, ids.hidden, null, { section: "H" });
  ids.proposed = await claim(viaUpload, ids.c, null, { state: "proposed" });
  ids.elsewhere = await claim(elsewhere, ids.c, null);
  // A drop made before F1 (its records carry the batch).
  ids.old1 = await claim(viaBatch, ids.c, null);
  ids.self = await claim(viaUpload, ids.merged, ids.a, { at: "2026-12-06T10:00:00Z" }); // both ends meet in A
  ids.old = oldDrop;
});

afterAll(async () => {
  await me.end();
  await anon.end();
});

const things = (id: string, hide: string[] = [], cap?: number) =>
  me.data.batchThings(brain.id, id, hide, cap);

describe("GET batches/:id/things", () => {
  it("lists live facts of the drop under their things, a link under both, a merged thing under its root", async () => {
    const got = await things(batch);
    expect(got?.more).toBe(false);
    const byId = Object.fromEntries((got?.things ?? []).map((t) => [t.id, t]));
    // A: the link, a2, a1, m1 (merged in), self (both ends in A, once), newest first.
    expect(byId[ids.a ?? ""]?.facts).toEqual([ids.self, ids.link, ids.m1, ids.a2, ids.a1]);
    expect(byId[ids.b ?? ""]?.facts).toEqual([ids.b1, ids.link]);
    expect(byId[ids.a ?? ""]?.section_code).toBe("B");
    // Not listed: the merged thing itself, the proposed fact, the other batch's fact, the hidden area.
    expect(byId[ids.merged ?? ""]).toBeUndefined();
    expect(byId[ids.c ?? ""]).toBeUndefined();
    expect(byId[ids.hidden ?? ""]).toBeDefined();
    // Most facts first.
    expect(got?.things.map((t) => t.id)).toEqual([ids.a, ids.b, ids.hidden]);
  });

  it("leaves out hidden areas, as the Map does", async () => {
    const got = await things(batch, ["H"]);
    expect(got?.things.map((t) => t.id)).toEqual([ids.a, ids.b]);
  });

  it("finds a drop made before F1 through record_batch", async () => {
    const got = await things(oldDrop);
    expect(got?.things).toEqual([{ id: ids.c, section_code: "B", facts: [ids.old1] }]);
  });

  it("stops at the cap and says more", async () => {
    const got = await things(batch, ["H"], 3);
    expect(got?.more).toBe(true);
    expect(got?.things.flatMap((t) => t.facts)).toHaveLength(3);
    expect(got?.things[0]?.facts).toEqual([ids.self, ids.link, ids.m1]);
    const exact = await things(batch, ["H"], 7);
    expect(exact?.more).toBe(false);
  });

  it("answers null for a batch of no Brain's, and an empty drop gives an empty list", async () => {
    expect(await things(randomUUID())).toBeNull();
    expect(await things(other)).toEqual({
      things: [{ id: ids.c, section_code: "B", facts: [ids.elsewhere] }],
      more: false,
    });
  });

  it("the route: shape, 404 on a bad id, 404 without a sign-in", async () => {
    const ok = await me.call(`/api/brains/${brain.slug}/batches/${batch}/things`);
    expect(ok.status).toBe(200);
    expect(batchThingsReply.safeParse(ok.json).success).toBe(true);
    expect((await me.call(`/api/brains/${brain.slug}/batches/not-an-id/things`)).status).toBe(404);
    expect((await me.call(`/api/brains/${brain.slug}/batches/${randomUUID()}/things`)).status).toBe(
      404,
    );
    expect((await anon.call(`/api/brains/${brain.slug}/batches/${batch}/things`)).status).not.toBe(
      200,
    );
  });
});
