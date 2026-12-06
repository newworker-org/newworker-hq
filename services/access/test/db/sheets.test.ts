// The sheets behind a dot and the fix by hand (C3), against a real database, as hq_access.

import { randomUUID } from "node:crypto";
import {
  apiError,
  claimSheet,
  newBrainReply,
  recordSheet,
  replaceReply,
  thingSheet,
} from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  RECORD_SHEET_CHARS,
  RECORD_SHEET_CLAIMS,
  RECORD_SHEET_PASSAGES,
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
  o: { section?: string; kind?: string; merged?: string } = {},
) {
  const rows = await asOwner<{ id: string }>(
    `insert into thing (brain_id, name, section_code, kind, merged_into) values ($1, $2, $3, $4, $5)
     returning id::text`,
    [brainId, name, o.section ?? "B", o.kind ?? "other", o.merged ?? null],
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

async function record(brainId: string, o: { removed?: boolean } = {}) {
  const cs = randomUUID();
  const rows = await asOwner<{ id: string }>(
    `with r as (
       insert into record (brain_id, kind, origin, title, sensitivity, state, path, removed_at, removed_by)
       values ($1, 'file', 'typed', 'Örnek Belge', 1, 'read', 'Örnek/belge.pdf',
               case when $2::boolean then now() end, case when $2::boolean then $3::uuid end)
       returning id),
     c as (
       insert into change_set (id, brain_id, kind, record_id, state)
       select $3::uuid, $1, 'remove_file', id, 'applied' from r where $2::boolean)
     select id::text from r`,
    [brainId, o.removed ?? false, cs],
    true,
  );
  return rows[0]?.id ?? "";
}

async function passage(
  brainId: string,
  recordId: string,
  o: { page?: number | null; body?: string; level?: number; start?: number } = {},
) {
  const rows = await asOwner<{ id: string }>(
    `insert into passage (brain_id, record_id, page, start_char, body, context, sensitivity)
     values ($1, $2, $3, $4, $5, 'Örnek çevre', 1) returning id::text`,
    [brainId, recordId, o.page ?? 1, o.start ?? 0, o.body ?? "Örnek metin."],
    true,
  );
  const id = rows[0]?.id ?? "";
  // A passage takes its record's level; a name or number inside it (pii) lifts it to 3.
  if ((o.level ?? 1) >= 3) {
    await asOwner(
      'update passage set pii = \'[{"kind":"name"}]\'::jsonb where id = $1',
      [id],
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
    expect(again.report?.body.lead.text).toBe("Örnek özet.");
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
    await asOwner("update brain set state = 'archived' where id = $1", [brain.id]);
    const reply = await replace(brain.slug, old, { body: "Örnek." });
    expect(reply.status).toBe(409);
    expect(errorOf(reply.json)).toBe("brain_archived");
    expect((await claimRow(old)).state).toBe("live");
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

describe("the bounds, at scale", () => {
  it("a thing with 10,000 live facts answers 200 through claim_about, fast", {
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
    await get(brain.slug, `things/${t}`);
    const t0 = performance.now();
    const reply = await get(brain.slug, `things/${t}`);
    const ms = performance.now() - t0;
    console.log(`SCALE thing sheet, 10000 facts: ${ms.toFixed(0)} ms`);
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
    expect(text).toContain("claim_about");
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

  it("a record with 3,000 passages stops at the character bound, in whole passages", {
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
    await get(brain.slug, `records/${rec}`);
    const t0 = performance.now();
    const reply = await get(brain.slug, `records/${rec}`);
    const ms = performance.now() - t0;
    console.log(`SCALE record sheet, 3000 passages: ${ms.toFixed(0)} ms`);
    expect(reply.status).toBe(200);
    const { record: got } = recordSheet.parse(reply.json);
    const passages = Math.floor(RECORD_SHEET_CHARS / 150);
    const chars = got.pages.reduce((n, p) => n + p.text.replaceAll("\n\n", "").length, 0);
    expect(chars).toBe(passages * 150);
    expect(chars).toBeLessThanOrEqual(RECORD_SHEET_CHARS);
    expect(passages).toBeLessThan(3000);
    expect(RECORD_SHEET_PASSAGES).toBeGreaterThan(3000);
    expect(ms).toBeLessThan(300);
  });
});
