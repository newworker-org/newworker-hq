// The sheets behind a dot and the fix by hand (C3), against a real database, as hq_access.

import { randomUUID } from "node:crypto";
import {
  apiError,
  claimSheet,
  isReportSheet,
  newBrainReply,
  RECORD_SHEET_FIRST,
  recordSheet,
  replaceReply,
  thingSheet,
} from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  RECORD_SHEET_CHARS,
  RECORD_SHEET_CLAIMS,
  THING_SHEET_CLAIMS,
  THING_SHEET_QUESTIONS,
  THING_SHEET_TIES,
} from "../../src/data/sheets.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;
let personId = "";

beforeAll(async () => {
  h = harness(devSettings(email));
  personId = (await addPerson(h.data, { email, name: "Örnek Kurucu" })).id;
});
afterAll(() => h.end());

const errorOf = (json: unknown) => apiError.parse(json).error;

async function made(state?: string) {
  const reply = await h.call("/api/brains", {
    method: "POST",
    body: { name: `Örnek Sayfa ${unique("x")}`, kind: "company", ...(state ? { state } : {}) },
  });
  expect(reply.status, JSON.stringify(reply.json)).toBe(201);
  return newBrainReply.parse(reply.json).brain;
}

async function thing(
  brainId: string,
  name: string,
  o: { section?: string; kind?: string; merged?: string; level?: number } = {},
) {
  const rows = await asOwner<{ id: string }>(
    `insert into thing (brain_id, name, section_code, kind, merged_into, sensitivity)
     values ($1, $2, $3, $4, $5, coalesce($6::int, 1))
     returning id::text`,
    [brainId, name, o.section ?? "B", o.kind ?? "other", o.merged ?? null, o.level ?? null],
    true,
  );
  return rows[0]?.id ?? "";
}

type C = {
  about?: string;
  to?: string;
  kind?: string;
  section?: string;
  question?: string;
  state?: string;
  trust?: string;
  level?: number;
  record?: string;
  passage?: string;
  quote?: string;
  from?: string;
  until?: string;
  origin?: string;
  short?: string;
  body?: string;
};
async function claim(brainId: string, c: C = {}) {
  const rows = await asOwner<{ id: string }>(
    `insert into claim (brain_id, kind, about_id, to_id, relation, section_code, question_code,
                        short, body, origin, state, trust, sensitivity_stated, record_id, passage_id,
                        quote, true_from, true_to, date_basis)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18,
             case when $17::date is null and $18::date is null then null else 'file' end)
     returning id::text`,
    [
      brainId,
      c.kind ?? (c.to ? "relation" : "fact"),
      c.about ?? null,
      c.to ?? null,
      c.to ? "part_of" : null,
      c.section ?? "B",
      c.question ?? null,
      c.short ?? "Örnek kısa",
      c.body ?? "Örnek cümle.",
      c.origin ?? "hand",
      c.state ?? "live",
      c.trust ?? "draft",
      c.level ?? null,
      c.record ?? null,
      c.passage ?? null,
      c.quote ?? null,
      c.from ?? null,
      c.until ?? null,
    ],
    true,
  );
  return rows[0]?.id ?? "";
}

async function record(brainId: string, o: { removed?: boolean; level?: number } = {}) {
  const cs = randomUUID();
  const rows = await asOwner<{ id: string }>(
    `with r as (
       insert into record (brain_id, kind, origin, title, sensitivity, state, path, removed_at, removed_by)
       values ($1, 'file', 'typed', 'Örnek Belge', $4::int, 'read', 'Örnek/belge.pdf',
               case when $2::boolean then now() end, case when $2::boolean then $3::uuid end)
       returning id),
     c as (
       insert into change_set (id, brain_id, kind, record_id, state)
       select $3::uuid, $1, 'remove_file', id, 'applied' from r where $2::boolean)
     select id::text from r`,
    [brainId, o.removed ?? false, cs, o.level ?? 1],
    true,
  );
  return rows[0]?.id ?? "";
}

async function passage(
  brainId: string,
  recordId: string,
  o: {
    page?: number | null;
    body?: string;
    level?: number;
    start?: number;
    pii?: { kind: string; start: number; end: number }[];
  } = {},
) {
  const rows = await asOwner<{ id: string }>(
    `insert into passage (brain_id, record_id, page, start_char, body, context, sensitivity)
     values ($1, $2, $3, $4, $5, 'Örnek çevre', 1) returning id::text`,
    [brainId, recordId, o.page ?? 1, o.start ?? 0, o.body ?? "Örnek metin."],
    true,
  );
  const id = rows[0]?.id ?? "";
  // A passage takes its record's level; a number inside it (pii) lifts it to 3.
  const spans = o.pii ?? ((o.level ?? 1) >= 3 ? [{ kind: "phone", start: 0, end: 5 }] : null);
  if (spans !== null) {
    await asOwner(
      "update passage set pii = $2::jsonb where id = $1",
      [id, JSON.stringify(spans)],
      true,
    );
  }
  return id;
}

const get = (slug: string, path: string) => h.call(`/api/brains/${slug}/${path}`);
const replace = (slug: string, id: string, body: unknown) =>
  h.call(`/api/brains/${slug}/claims/${id}/replace`, { method: "POST", body });
const claimRow = async (id: string) =>
  (
    await asOwner<Record<string, unknown>>(
      `select *, to_char(true_from,'YYYY-MM-DD') as tf, to_char(true_to,'YYYY-MM-DD') as tt from claim where id = $1`,
      [id],
      true,
    )
  )[0] ?? {};

describe("GET things/:id", () => {
  it("answers the contract shape, bounded, with ties, holes and the latest report", async () => {
    const brain = await made();
    const t = await thing(brain.id, "Örnek Proje", { section: "P" });
    const other = await thing(brain.id, "Örnek Sistem", { section: "P" });
    const merged = await thing(brain.id, "Örnek Eski", { section: "P", merged: other });
    await claim(brain.id, { about: t, section: "P", kind: "decision" });
    await claim(brain.id, { about: t, section: "P", kind: "fact", state: "superseded" });
    const tie = await claim(brain.id, { about: t, to: other, section: "P" });
    await claim(brain.id, { about: t, to: merged, section: "P" });
    const reply = await get(brain.slug, `things/${t}`);
    expect(reply.status, JSON.stringify(reply.json)).toBe(200);
    const sheet = thingSheet.parse(reply.json);
    expect(sheet.thing).toMatchObject({
      id: t,
      name: "Örnek Proje",
      section_code: "P",
      kind: "other",
    });
    expect(sheet.claims.map((c) => c.kind)).toEqual(["decision", "relation", "relation"]);
    expect(sheet.ties).toEqual([
      { claim_id: tie, relation: "part_of", other: { id: other, name: "Örnek Sistem" } },
    ]);
    expect(sheet.open_questions.length).toBeGreaterThan(0);
    expect(sheet.report).toBeNull();
    await asOwner(
      `insert into report (brain_id, scope, scope_key, edition, body, sensitivity, written_by)
       values ($1, 'thing', $2, 1, $3, 1, 'reporter')`,
      [
        brain.id,
        t,
        JSON.stringify({
          lead: { text: "Örnek özet.", claims: [] },
          notable: [],
          people: [],
          changed: [],
          gaps: [],
          next: [],
        }),
      ],
      true,
    );
    const again = thingSheet.parse((await get(brain.slug, `things/${t}`)).json);
    const body = again.report?.body;
    expect(body && !isReportSheet(body) ? body.lead.text : null).toBe("Örnek özet.");
  });

  it("answers 404 for another Brain's thing, a bad slug or id, and a Brain it cannot see", async () => {
    const a = await made();
    const b = await made();
    const t = await thing(a.id, "Örnek Gizli");
    expect((await get(b.slug, `things/${t}`)).status).toBe(404);
    expect((await get("yok-boyle-bir-beyin", `things/${t}`)).status).toBe(404);
    expect((await get(a.slug, "things/not-an-id")).status).toBe(404);
    expect(errorOf((await get(b.slug, `things/${t}`)).json)).toBe("not_found");
  });

  it("still answers a merged thing (an old link), and hides a person thing below level 3", async () => {
    const brain = await made();
    const a = await thing(brain.id, "Örnek Ana");
    const gone = await thing(brain.id, "Örnek Birleşmiş", { merged: a });
    expect((await get(brain.slug, `things/${gone}`)).status).toBe(200);
    const person = await thing(brain.id, "Örnek Müdür", { section: "I", kind: "role" });
    const view = (level: number) => ({ level, sections: ["B", "P", "I"] });
    expect(await h.data.sheets.thing(brain.slug, person, view(2))).toBeNull();
    expect(await h.data.sheets.thing(brain.slug, person, view(3))).not.toBeNull();
    // A claim above the asker's level is left out of the list.
    await claim(brain.id, { about: a, level: 4 });
    await claim(brain.id, { about: a });
    expect((await h.data.sheets.thing(brain.slug, a, view(2)))?.claims).toHaveLength(1);
    expect((await h.data.sheets.thing(brain.slug, a, view(4)))?.claims).toHaveLength(2);
  });
});

describe("GET claims/:id", () => {
  it("answers the contract shape with its source, its passage and its marks", async () => {
    const brain = await made();
    const rec = await record(brain.id);
    const p = await passage(brain.id, rec, { page: 4, body: "Örnek geçit." });
    await asOwner("update passage set page_last = 6 where id = $1", [p], true);
    const c = await claim(brain.id, {
      record: rec,
      passage: p,
      quote: "Örnek alıntı",
      from: "2026-01-01",
    });
    await asOwner(
      "insert into mark (brain_id, kind, claim_id, reason, by_person) values ($1, 'flag', $2, 'wrong', $3)",
      [brain.id, c, personId],
      true,
    );
    const reply = await get(brain.slug, `claims/${c}`);
    expect(reply.status, JSON.stringify(reply.json)).toBe(200);
    const { claim: got } = claimSheet.parse(reply.json);
    expect(got).toMatchObject({
      id: c,
      state: "live",
      true_from: "2026-01-01",
      true_to: null,
      quote: "Örnek alıntı",
      marks: 1,
      source: { id: rec, title: "Örnek Belge", kind: "file" },
      passage: { id: p, page: 4, page_last: 6, body: "Örnek geçit.", context: "Örnek çevre" },
    });
  });

  it("answers 404 for another Brain, and for a claim above the asker's level", async () => {
    const a = await made();
    const b = await made();
    const c = await claim(a.id);
    expect((await get(b.slug, `claims/${c}`)).status).toBe(404);
    const secret = await claim(a.id, { level: 4 });
    expect(await h.data.sheets.claim(a.slug, secret, { level: 3, sections: ["B"] })).toBeNull();
    expect(await h.data.sheets.claim(a.slug, secret, { level: 4, sections: ["B"] })).not.toBeNull();
    expect(await h.data.sheets.claim(a.slug, c, { level: 4, sections: ["P"] })).toBeNull();
  });

  it("leaves the passage out when the asker may not see it", async () => {
    const brain = await made();
    const rec = await record(brain.id);
    const p = await passage(brain.id, rec);
    const c = await claim(brain.id, { record: rec, passage: p, quote: "Örnek" });
    // Another fact of the record is secret: the record's level (record_seen) rises, and the passage hides.
    await claim(brain.id, { record: rec, level: 4 });
    const low = await h.data.sheets.claim(brain.slug, c, { level: 3, sections: ["B"] });
    expect(low?.claim.passage).toBeNull();
    expect(low?.claim.source?.id).toBe(rec);
    const high = await h.data.sheets.claim(brain.slug, c, { level: 4, sections: ["B"] });
    expect(high?.claim.passage?.id).toBe(p);
  });
});

describe("GET records/:id", () => {
  it("answers the contract shape, pages grouped, the text read at the asker's level", async () => {
    const brain = await made();
    const rec = await record(brain.id);
    const p1 = await passage(brain.id, rec, { page: 1, start: 0, body: "Örnek bir." });
    await passage(brain.id, rec, { page: 1, start: 20, body: "Örnek iki." });
    await passage(brain.id, rec, { page: 2, start: 0, body: "Örnek üç.", level: 3 });
    await claim(brain.id, { record: rec, passage: p1, quote: "Örnek bir" });
    const reply = await get(brain.slug, `records/${rec}`);
    expect(reply.status, JSON.stringify(reply.json)).toBe(200);
    const { record: got } = recordSheet.parse(reply.json);
    expect(got).toMatchObject({
      id: rec,
      title: "Örnek Belge",
      kind: "file",
      path: "Örnek/belge.pdf",
    });
    expect(got.claims).toHaveLength(1);
    expect(got.pages.map((p) => [p.page, p.text])).toEqual([
      [1, "Örnek bir.\n\nÖrnek iki."],
      [2, "Örnek üç."],
    ]);
    const low = await h.data.sheets.record(brain.slug, rec, { level: 2, sections: ["B"] });
    expect(low?.record.pages.map((p) => p.page)).toEqual([1]);
  });

  it("answers 404 for another Brain and for a removed record", async () => {
    const a = await made();
    const b = await made();
    const rec = await record(a.id);
    expect((await get(b.slug, `records/${rec}`)).status).toBe(404);
    const gone = await record(a.id, { removed: true });
    expect((await get(a.slug, `records/${gone}`)).status).toBe(404);
  });
});

describe("POST claims/:id/replace", () => {
  async function fixture(extra: C = {}) {
    const brain = await made();
    const t = await thing(brain.id, "Örnek Konu");
    const rec = await record(brain.id);
    const p = await passage(brain.id, rec);
    const old = await claim(brain.id, {
      about: t,
      record: rec,
      passage: p,
      quote: "Örnek alıntı",
      kind: "decision",
      from: "2026-01-01",
      until: "2026-06-30",
      ...extra,
    });
    return { brain, t, rec, p, old };
  }

  it("writes a new hand claim, retires the old one, closes its items, changes nothing in place", async () => {
    const { brain, t, rec, p, old } = await fixture();
    await asOwner("update claim set change_kind = 'new_fact' where id = $1", [old], true);
    const items = await asOwner<{ id: string }>(
      `insert into queue_item (brain_id, kind, title, claim_id) values
         ($1, 'score', 'Örnek denetim', $2), ($1, 'approve', 'Örnek onay', $2) returning id::text`,
      [brain.id, old],
      true,
    );
    const reply = await replace(brain.slug, old, {
      body: "  Örnek yeni cümle burada.  ",
      true_to: "2026-09-30",
    });
    expect(reply.status, JSON.stringify(reply.json)).toBe(201);
    const { claim: made } = replaceReply.parse(reply.json);
    expect(made).toMatchObject({
      kind: "decision",
      short: "Örnek yeni cümle burada.",
      trust: "draft",
      replaces: old,
    });
    const now = await claimRow(made.id);
    expect(now).toMatchObject({
      origin: "hand",
      created_by: personId,
      state: "live",
      trust: "draft",
      replaces: old,
      about_id: t,
      record_id: rec,
      passage_id: p,
      quote: "Örnek alıntı",
      section_code: "B",
      change_kind: null,
      key_kind: null,
      task_id: null,
      worker: null,
      tf: "2026-01-01",
      tt: "2026-09-30",
      date_basis: "stated",
    });
    const was = await claimRow(old);
    expect(was).toMatchObject({
      state: "superseded",
      retired_reason: "hand_fix",
      change_kind: "new_fact",
      body: "Örnek cümle.",
      tt: "2026-06-30",
    });
    expect(was.retired_at).not.toBeNull();
    const after = await asOwner<{ state: string; decision: string; decided_by: string }>(
      "select state, decision, decided_by::text from queue_item where claim_id = $1",
      [old],
      true,
    );
    expect(after).toHaveLength(2);
    expect(
      after.every(
        (r) => r.state === "dismissed" && r.decision === "superseded" && r.decided_by === personId,
      ),
    ).toBe(true);
    expect(items).toHaveLength(2);
    const audit = await asOwner<{ detail: unknown }>(
      "select detail from audit where action = 'claim.replace' and object = $1",
      [`claim:${made.id}`],
    );
    expect(audit.map((a) => a.detail)).toEqual([{ replaces: old }]);
    const drift = await asOwner<{ n: number }>(
      `select count(*)::int as n from (
         (select brain_id, batch_id, key, n from tally_sum where brain_id = $1
            except select brain_id, batch_id, key, n from tally_counts($1))
         union all
         (select brain_id, batch_id, key, n from tally_counts($1)
            except select brain_id, batch_id, key, n from tally_sum where brain_id = $1)) z`,
      [brain.id],
      true,
    );
    expect(drift[0]?.n).toBe(0);
  });

  it("keeps the old dates and basis when the call gives none, and cuts short at the last space", async () => {
    const { brain, old } = await fixture({ body: "x" });
    const long = "Örnek çok uzun bir cümle ki kırk sekiz harfi geçiyor ve kesilmeli.";
    const { claim: made } = replaceReply.parse(
      (await replace(brain.slug, old, { body: long })).json,
    );
    expect(made.short).toBe("Örnek çok uzun bir cümle ki kırk sekiz harfi");
    const now = await claimRow(made.id);
    expect(now).toMatchObject({ tf: "2026-01-01", tt: "2026-06-30", date_basis: "file" });
  });

  it("refuses a second fix, a claim that is not live, bad dates and a long short", async () => {
    const { brain, old } = await fixture();
    expect((await replace(brain.slug, old, { body: "Örnek bir." })).status).toBe(201);
    const again = await replace(brain.slug, old, { body: "Örnek iki." });
    expect(again.status).toBe(400);
    expect(errorOf(again.json)).toBe("bad_request");
    const proposed = await claim(brain.id, { state: "proposed" });
    expect((await replace(brain.slug, proposed, { body: "Örnek." })).status).toBe(400);
    const live = await claim(brain.id, { from: "2026-03-01" });
    expect((await replace(brain.slug, live, { body: "Örnek", true_to: "2026-02-01" })).status).toBe(
      400,
    );
    expect(
      (
        await replace(brain.slug, live, {
          body: "Örnek",
          true_from: "2026-05-01",
          true_to: "2026-02-01",
        })
      ).status,
    ).toBe(400);
    expect((await replace(brain.slug, live, { body: "Örnek", short: "x".repeat(49) })).status).toBe(
      400,
    );
    expect((await replace(brain.slug, live, { body: "   " })).status).toBe(400);
    expect((await claimRow(live)).state).toBe("live");
  });

  it("answers 404 for another Brain's claim, 409 in an archived Brain", async () => {
    const { brain, old } = await fixture();
    const other = await made();
    expect((await replace(other.slug, old, { body: "Örnek." })).status).toBe(404);
    // A Brain that is archived (the state is set by the owner; the claim is written while it was open).
    await asOwner("update brain set life = 'archived' where id = $1", [brain.id]);
    const reply = await replace(brain.slug, old, { body: "Örnek." });
    expect(reply.status).toBe(409);
    expect(errorOf(reply.json)).toBe("brain_archived");
    expect((await claimRow(old)).state).toBe("live");
  });

  it("a fix above the asker's level is null, and keeps the claim live", async () => {
    const { brain, old } = await fixture({ level: 4 });
    const input = { body: "Örnek." };
    expect(
      await h.data.sheets.replace(brain.slug, old, personId, input, { level: 3, sections: ["B"] }),
    ).toBeNull();
    expect((await claimRow(old)).state).toBe("live");
  });

  it("dismisses only the open items; a done one keeps its decision", async () => {
    const { brain, old } = await fixture();
    const item = (state: string) =>
      asOwner<{ id: string }>(
        `insert into queue_item (brain_id, kind, title, claim_id, state, decision, decided_by, decided_at)
         values ($1, 'score', 'Örnek', $2, $3, case when $3 = 'done' then 'ok' end,
                 case when $3 = 'done' then $4::uuid end, case when $3 = 'done' then now() end)
         returning id::text`,
        [brain.id, old, state, personId],
        true,
      ).then((r) => r[0]?.id ?? "");
    const open = await item("open");
    const done = await item("done");
    expect((await replace(brain.slug, old, { body: "Örnek." })).status).toBe(201);
    const rows = await asOwner<{ id: string; state: string; decision: string | null }>(
      "select id::text, state, decision from queue_item where brain_id = $1",
      [brain.id],
      true,
    );
    expect(rows.find((r) => r.id === open)).toMatchObject({
      state: "dismissed",
      decision: "superseded",
    });
    expect(rows.find((r) => r.id === done)).toMatchObject({ state: "done", decision: "ok" });
  });

  it("refuses a rejected and a superseded claim with 400", async () => {
    const { brain } = await fixture();
    for (const state of ["rejected", "superseded"]) {
      const c = await claim(brain.id, { state });
      expect((await replace(brain.slug, c, { body: "Örnek." })).status).toBe(400);
    }
  });

  it("two fixes at once give one 201 and one 400", async () => {
    const { brain, old } = await fixture();
    const two = await Promise.all([
      replace(brain.slug, old, { body: "Örnek A." }),
      replace(brain.slug, old, { body: "Örnek B." }),
    ]);
    expect(two.map((r) => r.status).sort()).toEqual([201, 400]);
    const live = await asOwner<{ n: number }>(
      "select count(*)::int as n from claim where brain_id = $1 and about_id is not null and state = 'live'",
      [brain.id],
      true,
    );
    expect(live[0]?.n).toBe(1);
  });
});

describe("who wrote the fact, what it replaced, what it is about, and personal data", () => {
  const view = (level: number) => ({ level, sections: ["B"] });

  it("a hand fix reads as hand, replaces the old one, and the old one says who replaced it (the newest)", async () => {
    const brain = await made();
    const t = await thing(brain.id, "Örnek Konu");
    const old = await claim(brain.id, { about: t, origin: "import" });
    const first = replaceReply.parse(
      (await replace(brain.slug, old, { body: "Örnek ilk düzeltme." })).json,
    ).claim.id;
    const second = replaceReply.parse(
      (await replace(brain.slug, first, { body: "Örnek ikinci düzeltme." })).json,
    ).claim.id;
    const fresh = claimSheet.parse((await get(brain.slug, `claims/${first}`)).json).claim;
    expect(fresh).toMatchObject({ origin: "hand", replaces: old, replaced_by: second });
    const oldest = claimSheet.parse((await get(brain.slug, `claims/${old}`)).json).claim;
    expect(oldest).toMatchObject({ origin: "import", replaces: null, replaced_by: first });
    const newest = claimSheet.parse((await get(brain.slug, `claims/${second}`)).json).claim;
    expect(newest).toMatchObject({ replaces: first, replaced_by: null });
    // Two fixes of the same fact are not possible through the API; make a second newer one by hand.
    const later = await claim(brain.id, { about: t, origin: "hand" });
    await asOwner("update claim set replaces = $2 where id = $1", [later, old], true);
    const pick = claimSheet.parse((await get(brain.slug, `claims/${old}`)).json).claim;
    expect(pick.replaced_by).toBe(later);
  });

  it("replaces and replaced_by are null when the other fact is above the asker's level", async () => {
    const brain = await made();
    const low = await claim(brain.id);
    const high = await claim(brain.id, { level: 4 });
    await asOwner("update claim set replaces = $2 where id = $1", [high, low], true);
    const lowRead = await h.data.sheets.claim(brain.slug, low, view(3));
    expect(lowRead?.claim.replaced_by).toBeNull();
    expect((await h.data.sheets.claim(brain.slug, low, view(4)))?.claim.replaced_by).toBe(high);
    const mid = await claim(brain.id);
    const above = await claim(brain.id, { level: 4 });
    await asOwner("update claim set replaces = $2 where id = $1", [mid, above], true);
    expect((await h.data.sheets.claim(brain.slug, mid, view(3)))?.claim.replaces).toBeNull();
    expect((await h.data.sheets.claim(brain.slug, mid, view(4)))?.claim.replaces).toBe(above);
  });

  it("about names the thing, and is null for no thing or a thing the asker may not see", async () => {
    const brain = await made();
    const t = await thing(brain.id, "Örnek Konu");
    const person = await thing(brain.id, "Örnek Rol", { kind: "role" });
    const secret = await thing(brain.id, "Örnek Başka Alan", { section: "P" });
    const about = await claim(brain.id, { about: t });
    const none = await claim(brain.id);
    const aboutPerson = await claim(brain.id, { about: person });
    const sheet = async (id: string, level = 4) => {
      const got = await h.data.sheets.claim(brain.slug, id, view(level));
      return claimSheet.parse(got).claim;
    };
    expect((await sheet(about)).about).toEqual({ id: t, name: "Örnek Konu" });
    expect((await sheet(none)).about).toBeNull();
    expect((await sheet(aboutPerson)).about).toEqual({ id: person, name: "Örnek Rol" });
    // A thing in an area the asker does not see is not named, though the fact itself may be read.
    const aboutOther = await claim(brain.id, { about: secret });
    expect((await sheet(aboutOther)).about).toBeNull();
    const wide = await h.data.sheets.claim(brain.slug, aboutOther, {
      level: 4,
      sections: ["B", "P"],
    });
    expect(claimSheet.parse(wide).claim.about).toEqual({ id: secret, name: "Örnek Başka Alan" });
  });

  it("the passage of a fact carries its spans; the source page carries them shifted by code points", async () => {
    const brain = await made();
    const rec = await record(brain.id);
    // The first passage holds a letter outside the Basic Multilingual Plane (two code units, one code point).
    const first = "😀 Örnek ad ve 0528 123 45 67 burada.";
    const second = "Ara: 0528 765 43 21 son.";
    const p1 = await passage(brain.id, rec, {
      page: 1,
      start: 0,
      body: first,
      pii: [{ kind: "phone", start: 14, end: 28 }],
    });
    const p2 = await passage(brain.id, rec, {
      page: 1,
      start: 100,
      body: second,
      pii: [{ kind: "phone", start: 5, end: 19 }],
    });
    const c = await claim(brain.id, { record: rec, passage: p2, quote: "Örnek" });
    const plain = await claim(brain.id, { record: rec, passage: p1, quote: "Örnek" });
    const got = claimSheet.parse((await get(brain.slug, `claims/${c}`)).json).claim;
    expect(got.passage?.pii).toEqual([{ kind: "phone", start: 5, end: 19 }]);
    expect(plain).not.toBe("");
    const sheet = recordSheet.parse((await get(brain.slug, `records/${rec}`)).json).record;
    const page = sheet.pages[0];
    expect(page?.text).toBe(`${first}\n\n${second}`);
    const before = Array.from(`${first}\n\n`).length;
    expect(before).toBe(first.length + 2 - 1); // the emoji is one code point, two code units
    expect(page?.pii).toEqual([
      { kind: "phone", start: 14, end: 28 },
      { kind: "phone", start: before + 5, end: before + 19 },
    ]);
    const text = Array.from(page?.text ?? "");
    expect(text.slice(before + 5, before + 19).join("")).toBe("0528 765 43 21");
  });

  it("leaves pii out when there is no span", async () => {
    const brain = await made();
    const rec = await record(brain.id);
    const p = await passage(brain.id, rec, { body: "Örnek düz metin." });
    const c = await claim(brain.id, { record: rec, passage: p, quote: "Örnek" });
    const got = claimSheet.parse((await get(brain.slug, `claims/${c}`)).json).claim;
    expect(got.passage).not.toHaveProperty("pii");
    const sheet = recordSheet.parse((await get(brain.slug, `records/${rec}`)).json).record;
    expect(sheet.pages[0]).not.toHaveProperty("pii");
  });
});

describe("the access rules of the sheets", () => {
  const view = (level: number, sections = ["B", "P", "I"]) => ({ level, sections });

  it("a record above the asker's level is null, and a claim's source with it", async () => {
    const brain = await made();
    const rec = await record(brain.id, { level: 3 });
    expect(await h.data.sheets.record(brain.slug, rec, view(2))).toBeNull();
    expect(await h.data.sheets.record(brain.slug, rec, view(3))).not.toBeNull();
    const c = await claim(brain.id, { record: rec });
    // A claim takes its record's level, so the claim itself is hidden below it.
    expect(await h.data.sheets.claim(brain.slug, c, view(2))).toBeNull();
    expect((await h.data.sheets.claim(brain.slug, c, view(3)))?.claim.source?.id).toBe(rec);
  });

  it("ties are read both ways, without self-ties, and the area check comes before the limit", async () => {
    const brain = await made();
    const a = await thing(brain.id, "Örnek A");
    const b = await thing(brain.id, "Örnek B");
    const hidden = await thing(brain.id, "Örnek Gizli Alan", { section: "I" });
    const high = await thing(brain.id, "Örnek Yüksek", { kind: "role" }); // a role is level 3
    const out = await claim(brain.id, { about: a, to: b });
    const inn = await claim(brain.id, { about: b, to: a });
    await claim(brain.id, { about: a, to: a });
    await claim(brain.id, { about: hidden, to: a });
    await claim(brain.id, { about: a, to: high });
    await claim(brain.id, { about: a, to: b, level: 4 });
    const sheet = await h.data.sheets.thing(brain.slug, a, view(2, ["B", "P"]));
    const got = sheet?.ties.map((t) => `${t.claim_id}:${t.other.id}`).sort();
    expect(got).toEqual([`${out}:${b}`, `${inn}:${b}`].sort());
    // Many ties the asker cannot see do not push the visible ones out of the bounded list.
    for (let i = 0; i < 3; i++) await claim(brain.id, { about: hidden, to: a });
    expect((await h.data.sheets.thing(brain.slug, a, view(2, ["B", "P"])))?.ties).toHaveLength(2);
  });

  it("a thing's report above the asker's level is null", async () => {
    const brain = await made();
    const t = await thing(brain.id, "Örnek Rapor");
    await asOwner(
      `insert into report (brain_id, scope, scope_key, edition, body, sensitivity, written_by)
       values ($1, 'thing', $2, 1, $3, 1, 'reporter')`,
      [
        brain.id,
        t,
        JSON.stringify({
          lead: { text: "Örnek.", claims: [] },
          notable: [],
          people: [],
          changed: [],
          gaps: [],
          next: [],
        }),
      ],
      true,
    );
    // A report takes the level of the facts it names.
    const secret = await claim(brain.id, { about: t, level: 3 });
    await asOwner(
      `insert into report_claim (report_id, brain_id, claim_id, used)
       select id, brain_id, $2, true from report where brain_id = $1 and scope_key = $3`,
      [brain.id, secret, t],
      true,
    );
    expect((await h.data.sheets.thing(brain.slug, t, view(2)))?.report).toBeNull();
    expect((await h.data.sheets.thing(brain.slug, t, view(3)))?.report).not.toBeNull();
  });
});

describe("the bounds, at scale", () => {
  it("a thing with 10,000 live facts answers 200 through an index on its thing, fast", {
    timeout: 120_000,
  }, async () => {
    const brain = await made();
    const t = await thing(brain.id, "Örnek Büyük");
    await asOwner(
      `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, state)
       select $1, 'fact', $2, 'B', 'Örnek ' || g, 'Örnek cümle ' || g, 'hand', 'live'
         from generate_series(1, 10000) g`,
      [brain.id, t],
      true,
    );
    // Other things hold the rest of the Brain, so the planner sees why the index is worth using.
    const rest = await thing(brain.id, "Örnek Diğer");
    await asOwner(
      `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, state)
       select $1, 'fact', $2, 'B', 'Örnek', 'Örnek', 'hand', 'live' from generate_series(1, 40000)`,
      [brain.id, rest],
      true,
    );
    await asOwner("analyze claim");
    // The fastest of five reads: other test files run beside this one, and their work only ever
    // adds to a single reading.
    const times: number[] = [];
    let reply = await get(brain.slug, `things/${t}`); // warm
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      reply = await get(brain.slug, `things/${t}`);
      times.push(Math.round(performance.now() - t0));
    }
    const ms = Math.min(...times);
    console.log(`SCALE thing sheet, 10000 facts: ${times.join(", ")} ms`);
    expect(reply.status).toBe(200);
    expect(thingSheet.parse(reply.json).claims).toHaveLength(THING_SHEET_CLAIMS);
    expect(ms).toBeLessThan(300);
    const plan = await asOwner<{ "QUERY PLAN": string }>(
      `explain select c.id from claim c where c.brain_id = $1 and c.about_id = $2 and c.state = 'live'
        and c.sensitivity <= 4 and c.section_code = any('{B}'::text[])
        order by c.kind, c.created_at desc, c.id desc limit ${THING_SHEET_CLAIMS}`,
      [brain.id, t],
      true,
    );
    const text = plan.map((r) => r["QUERY PLAN"]).join("\n");
    // Either index keyed on (brain_id, about_id) serves it: claim_about, or claim_sorter when a section filter
    // is in play (CI picked claim_sorter). What must never happen is a scan of the whole table.
    expect(text).toMatch(
      /Index Scan on (claim_about|claim_sorter)|Index Scan using (claim_about|claim_sorter)/,
    );
    expect(text).not.toMatch(/Seq Scan on claim/);
  });

  it("stops ties, questions and claims of a record at their bounds", async () => {
    const brain = await made();
    const t = await thing(brain.id, "Örnek Bağ");
    const o = await thing(brain.id, "Örnek Uç");
    await asOwner(
      `insert into claim (brain_id, kind, about_id, to_id, relation, section_code, short, body, origin)
       select $1, 'relation', $2, $3, 'part_of', 'B', 'Örnek', 'Örnek', 'hand' from generate_series(1, $4::int)`,
      [brain.id, t, o, THING_SHEET_TIES + 5],
      true,
    );
    const sheet = thingSheet.parse((await get(brain.slug, `things/${t}`)).json);
    expect(sheet.ties).toHaveLength(THING_SHEET_TIES);
    expect(sheet.open_questions.length).toBeLessThanOrEqual(THING_SHEET_QUESTIONS);
    const rec = await record(brain.id);
    await asOwner(
      `insert into claim (brain_id, kind, section_code, short, body, origin, record_id)
       select $1, 'fact', 'B', 'Örnek', 'Örnek', 'hand', $2 from generate_series(1, $3::int)`,
      [brain.id, rec, RECORD_SHEET_CLAIMS + 5],
      true,
    );
    const got = recordSheet.parse((await get(brain.slug, `records/${rec}`)).json);
    expect(got.record.claims).toHaveLength(RECORD_SHEET_CLAIMS);
  });

  it("a record with 3,000 passages sends its first 500, in whole passages, with a cursor", {
    timeout: 120_000,
  }, async () => {
    const brain = await made();
    const rec = await record(brain.id);
    await asOwner(
      `insert into passage (brain_id, record_id, page, start_char, body, sensitivity)
       select $1, $2, 1 + g / 30, g, repeat('ö', 150), 1 from generate_series(0, 2999) g`,
      [brain.id, rec],
      true,
    );
    await claim(brain.id, { record: rec });
    await asOwner("analyze passage");
    // The fastest of five reads: other test files run beside this one, and their work only ever
    // adds to a single reading.
    const times: number[] = [];
    let reply = await get(brain.slug, `records/${rec}`); // warm
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      reply = await get(brain.slug, `records/${rec}`);
      times.push(Math.round(performance.now() - t0));
    }
    const ms = Math.min(...times);
    console.log(`SCALE record sheet, 3000 passages: ${times.join(", ")} ms`);
    expect(reply.status).toBe(200);
    const { record: got } = recordSheet.parse(reply.json);
    const passages = RECORD_SHEET_FIRST;
    const chars = got.pages.reduce((n, p) => n + p.text.replaceAll("\n\n", "").length, 0);
    expect(chars).toBe(passages * 150);
    expect(chars).toBeLessThanOrEqual(RECORD_SHEET_CHARS);
    expect(passages * 150).toBeLessThan(RECORD_SHEET_CHARS);
    expect(got.pages_next).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(ms).toBeLessThan(300);
  });
});
