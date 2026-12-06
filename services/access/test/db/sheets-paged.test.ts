// The sheets read on, paged (H3e): a thing's facts, a source's text, and the ties through claim_to,
// against a real database, as hq_access. Örnek data is planted in bulk with generate_series.

import {
  apiError,
  newBrainReply,
  RECORD_SHEET_FIRST,
  recordPagesReply,
  recordSheet,
  THING_SHEET_CLAIMS,
  thingClaimsReply,
  thingSheet,
} from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  claimsAfterSql,
  passagesReadSql,
  RECORD_SHEET_CHARS,
  TIES_SQL,
} from "../../src/data/sheets.js";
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
    body: { name: `Örnek Sayfa ${unique("x")}`, kind: "company" },
  });
  expect(reply.status, JSON.stringify(reply.json)).toBe(201);
  return newBrainReply.parse(reply.json).brain;
}

async function thing(brainId: string, name: string) {
  const rows = await asOwner<{ id: string }>(
    `insert into thing (brain_id, name, section_code, kind, sensitivity)
     values ($1, $2, 'B', 'other', 1) returning id::text`,
    [brainId, name],
    true,
  );
  return rows[0]?.id ?? "";
}

/** A fact that rests on the record: it is what puts the record in record_seen (its level and areas). */
async function seen(brainId: string, rec: string) {
  await asOwner(
    `insert into claim (brain_id, kind, section_code, short, body, origin, record_id)
     values ($1, 'fact', 'B', 'Örnek', 'Örnek', 'hand', $2)`,
    [brainId, rec],
    true,
  );
}

async function record(brainId: string) {
  const rows = await asOwner<{ id: string }>(
    `insert into record (brain_id, kind, origin, title, sensitivity, state, path)
     values ($1, 'file', 'typed', 'Örnek Belge', 1, 'read', 'Örnek/belge.pdf') returning id::text`,
    [brainId],
    true,
  );
  return rows[0]?.id ?? "";
}

const get = (slug: string, path: string) => h.call(`/api/brains/${slug}/${path}`);
const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
const code = (json: unknown) => apiError.parse(json).error;

/** 450 live facts of one thing over three kinds, 12 of them at level 4, ties of created_at on purpose. */
async function plantFacts(brainId: string, about: string) {
  await asOwner(
    `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, state, created_at, sensitivity_stated)
     select $1, (array['fact','decision','quote'])[1 + g % 3], $2, 'B', 'Örnek ' || g, 'Örnek ' || g, 'hand', 'live',
            date_trunc('second', now()) - (g / 7) * interval '1 second',
            case when g % 40 = 0 then 4 end
       from generate_series(1, 462) g`,
    [brainId, about],
    true,
  );
  await asOwner("analyze claim");
}

describe("a thing's facts, paged", () => {
  it("sends 200 and a cursor, then 200 and 50, each once and in the sheet's order; the level cuts every page", async () => {
    const brain = await made();
    const t = await thing(brain.id, "Örnek Konu");
    await plantFacts(brain.id, t);
    const ours = await asOwner<{ n: number }>(
      "select count(*)::int as n from claim where brain_id = $1 and about_id = $2 and sensitivity <= 3",
      [brain.id, t],
      true,
    );
    const visible = ours[0]?.n ?? 0;
    expect(visible).toBeGreaterThan(400);

    const view = { level: 3, sections: ["B"] };
    const first = thingSheet.parse(await h.data.sheets.thing(brain.slug, t, view));
    expect(first.claims).toHaveLength(THING_SHEET_CLAIMS);
    expect(first.claims_next).toBeTruthy();

    const all = [...first.claims];
    let next = first.claims_next ?? null;
    const sizes: number[] = [];
    while (next !== null) {
      const page = thingClaimsReply.parse(
        await h.data.sheets.thingClaims(brain.slug, t, next, 200, view),
      );
      sizes.push(page.claims.length);
      all.push(...page.claims);
      next = page.next;
    }
    expect(sizes).toEqual([200, visible - 400].filter((n) => n > 0));
    expect(all).toHaveLength(visible);
    expect(new Set(all.map((c) => c.id)).size).toBe(visible);

    const expected = await asOwner<{ id: string }>(
      `select id::text from claim where brain_id = $1 and about_id = $2 and state = 'live' and sensitivity <= 3
        order by kind, created_at desc, id desc`,
      [brain.id, t],
      true,
    );
    expect(all.map((c) => c.id)).toEqual(expected.map((r) => r.id));

    // The same over the call, at the owner's level: every fact, 200 at a time.
    const sheet = thingSheet.parse((await get(brain.slug, `things/${t}`)).json);
    expect(sheet.claims).toHaveLength(200);
    const more = await get(brain.slug, `things/${t}/claims?after=${sheet.claims_next}&limit=200`);
    expect(more.status).toBe(200);
    expect(thingClaimsReply.parse(more.json).claims).toHaveLength(200);
  });

  it("a thing of 200 facts has no cursor; a thing the asker may not see is 404", async () => {
    const brain = await made();
    const t = await thing(brain.id, "Örnek Az");
    await asOwner(
      `insert into claim (brain_id, kind, about_id, section_code, short, body, origin)
       select $1, 'fact', $2, 'B', 'Örnek', 'Örnek', 'hand' from generate_series(1, 200)`,
      [brain.id, t],
      true,
    );
    const sheet = thingSheet.parse((await get(brain.slug, `things/${t}`)).json);
    expect(sheet.claims).toHaveLength(200);
    expect(sheet.claims_next ?? null).toBeNull();
    const none = await get(brain.slug, `things/${crypto.randomUUID()}/claims`);
    expect(none.status).toBe(404);
  });

  it("a bad cursor or a bad limit is 400 bad_request", async () => {
    const brain = await made();
    const t = await thing(brain.id, "Örnek Konu");
    const other = Buffer.from(JSON.stringify({ p: 1, s: 2, i: crypto.randomUUID() })).toString(
      "base64url",
    );
    const notJson = Buffer.from("not json at all").toString("base64url");
    for (const q of [
      "after=x",
      `after=${other}`,
      `after=${notJson}`,
      "after=a.b",
      `after=${enc({ k: "fact", t: "2026-13-45T99:99:99.000000Z", i: crypto.randomUUID() })}`,
      `after=${enc({ k: "fact", t: "2026-02-30T10:00:00.000000Z", i: crypto.randomUUID() })}`,
      "limit=0",
      "limit=201",
    ]) {
      const r = await get(brain.slug, `things/${t}/claims?${q}`);
      expect(r.status, q).toBe(400);
      expect(code(r.json)).toBe("bad_request");
    }
  });
});

describe("a source's text, paged", () => {
  async function plant(brainId: string, rec: string) {
    // 1,300 passages: pages 1 to 20 (some with a null start), then 100 with no page at all.
    await asOwner(
      `insert into passage (brain_id, record_id, page, start_char, body, sensitivity)
       select $1, $2, case when g < 1200 then 1 + g / 60 end,
              case when g % 9 = 0 then null else g % 60 end, 'Örnek ' || g, 1
         from generate_series(0, 1299) g`,
      [brainId, rec],
      true,
    );
    await seen(brainId, rec);
    await asOwner("analyze passage");
  }

  it("sends 500 and a cursor; reading on gives every passage once, in order, nulls last", async () => {
    const brain = await made();
    const rec = await record(brain.id);
    await plant(brain.id, rec);
    const first = recordSheet.parse((await get(brain.slug, `records/${rec}`)).json).record;
    const bodies = (pages: { text: string }[]) => pages.flatMap((p) => p.text.split("\n\n"));
    expect(bodies(first.pages)).toHaveLength(RECORD_SHEET_FIRST);
    expect(first.pages_next).toBeTruthy();

    const got = bodies(first.pages);
    let next = first.pages_next ?? null;
    const sizes: number[] = [];
    while (next !== null) {
      const r = await get(brain.slug, `records/${rec}/pages?after=${next}&limit=500`);
      expect(r.status, JSON.stringify(r.json)).toBe(200);
      const page = recordPagesReply.parse(r.json);
      sizes.push(bodies(page.pages).length);
      got.push(...bodies(page.pages));
      next = page.next;
    }
    expect(sizes).toEqual([500, 300]);
    const expected = await asOwner<{ body: string }>(
      `select body from passage where record_id = $1
        order by page nulls last, start_char nulls last, id`,
      [rec],
      true,
    );
    expect(got).toEqual(expected.map((r) => r.body));
    expect(new Set(got).size).toBe(1300);
  });

  it("small limits walk the same text; a cursor at a null page and a null start works", async () => {
    const brain = await made();
    const rec = await record(brain.id);
    await plant(brain.id, rec);
    const got: string[] = [];
    let next: string | undefined;
    for (let n = 0; n < 200; n++) {
      const r = await h.data.sheets.recordPages(brain.slug, rec, next, 37);
      if (r === null || r === "bad_cursor") throw new Error("no page");
      got.push(...r.pages.flatMap((p) => p.text.split("\n\n")));
      if (r.next === null) break;
      next = r.next;
    }
    const expected = await asOwner<{ body: string }>(
      `select body from passage where record_id = $1
        order by page nulls last, start_char nulls last, id`,
      [rec],
      true,
    );
    expect(got).toEqual(expected.map((r) => r.body));
  });

  it("the character bound still stops the first page, in whole passages", async () => {
    const brain = await made();
    const rec = await record(brain.id);
    await asOwner(
      `insert into passage (brain_id, record_id, page, start_char, body, sensitivity)
       select $1, $2, 1, g, repeat('ö', 1000), 1 from generate_series(0, 399) g`,
      [brain.id, rec],
      true,
    );
    await seen(brain.id, rec);
    const { record: got } = recordSheet.parse((await get(brain.slug, `records/${rec}`)).json);
    const n = got.pages.reduce((k, p) => k + p.text.split("\n\n").length, 0);
    expect(n).toBe(RECORD_SHEET_CHARS / 1000);
    expect(got.pages_next).toBeTruthy();
    const rest = recordPagesReply.parse(
      (await get(brain.slug, `records/${rec}/pages?after=${got.pages_next}`)).json,
    );
    expect(rest.pages.reduce((k, p) => k + p.text.split("\n\n").length, 0)).toBe(400 - n);
    expect(rest.next).toBeNull();
  });

  it("a first passage longer than the bound is sent alone, and the cursor points past it", async () => {
    const brain = await made();
    const rec = await record(brain.id);
    await asOwner(
      `insert into passage (brain_id, record_id, page, start_char, body, sensitivity)
       select $1, $2, 1, g * 1000000, case g when 0 then repeat('ö', $3::int) else 'Örnek sonraki ' || g end, 1
         from generate_series(0, 2) g`,
      [brain.id, rec, RECORD_SHEET_CHARS + 1],
      true,
    );
    await seen(brain.id, rec);
    const { record: got } = recordSheet.parse((await get(brain.slug, `records/${rec}`)).json);
    expect(got.pages.reduce((k, p) => k + p.text.split("\n\n").length, 0)).toBe(1);
    expect(got.pages_next).toBeTruthy();
    const rest = recordPagesReply.parse(
      (await get(brain.slug, `records/${rec}/pages?after=${got.pages_next}`)).json,
    );
    expect(rest.pages.map((x) => x.text).join("\n\n")).toBe("Örnek sonraki 1\n\nÖrnek sonraki 2");
    expect(rest.next).toBeNull();
  });

  it("a bad cursor or a bad limit is 400; a record the asker may not open is 404", async () => {
    const brain = await made();
    const rec = await record(brain.id);
    const other = Buffer.from(JSON.stringify({ k: "fact", t: "x", i: "y" })).toString("base64url");
    const notJson = Buffer.from("{nope").toString("base64url");
    for (const q of [
      "after=x",
      `after=${other}`,
      `after=${notJson}`,
      `after=${enc({ p: 1e15, s: null, i: crypto.randomUUID() })}`,
      `after=${enc({ p: null, s: 2 ** 31, i: crypto.randomUUID() })}`,
      "limit=0",
      "limit=501",
    ]) {
      const r = await get(brain.slug, `records/${rec}/pages?${q}`);
      expect(r.status, q).toBe(400);
      expect(code(r.json)).toBe("bad_request");
    }
    expect((await get(brain.slug, `records/${crypto.randomUUID()}/pages`)).status).toBe(404);
    expect(
      await h.data.sheets.recordPages(brain.slug, rec, undefined, 10, { level: 0, sections: [] }),
    ).toBeNull();
  });
});

describe("the ties, and the plans of the three reads", () => {
  it("the request's limit is a parameter, never part of the SQL text", () => {
    const v = { level: 4, sections: ["B"] };
    const c = claimsAfterSql(crypto.randomUUID(), crypto.randomUUID(), v, null, 137);
    expect(c.text).not.toContain("138");
    expect(c.params).toContain(138);
    const p = passagesReadSql(crypto.randomUUID(), crypto.randomUUID(), v, null, 237);
    expect(p.text).not.toContain("238");
    expect(p.params).toContain(238);
  });

  it("the ties are the same rows as before: both ways, the far end seen, none to itself", async () => {
    const brain = await made();
    const t = await thing(brain.id, "Örnek A");
    const b = await thing(brain.id, "Örnek B");
    const c = await thing(brain.id, "Örnek C");
    const rel = (about: string, to: string) =>
      asOwner<{ id: string }>(
        `insert into claim (brain_id, kind, about_id, to_id, relation, section_code, short, body, origin)
         values ($1, 'relation', $2, $3, 'part_of', 'B', 'Örnek', 'Örnek', 'hand') returning id::text`,
        [brain.id, about, to],
        true,
      ).then((r) => r[0]?.id ?? "");
    const out = await rel(t, b);
    const into = await rel(c, t);
    await rel(t, t);
    const sheet = thingSheet.parse((await get(brain.slug, `things/${t}`)).json);
    expect(sheet.ties.map((x) => [x.claim_id, x.other.name]).sort()).toEqual(
      [
        [out, "Örnek B"],
        [into, "Örnek C"],
      ].sort(),
    );
  });

  it("with 20,000 relation claims planted, the three reads name their indexes", {
    timeout: 120_000,
  }, async () => {
    const brain = await made();
    const t = await thing(brain.id, "Örnek Konu");
    const noise = await thing(brain.id, "Örnek Gürültü");
    await asOwner(
      `insert into claim (brain_id, kind, about_id, to_id, relation, section_code, short, body, origin)
       select $1, 'relation', $2, $3, 'part_of', 'B', 'Örnek', 'Örnek', 'hand' from generate_series(1, 20000)`,
      [brain.id, noise, noise === t ? null : await thing(brain.id, `Örnek Uç ${unique("u")}`)],
      true,
    );
    await asOwner(
      `insert into claim (brain_id, kind, about_id, section_code, short, body, origin)
       select $1, 'fact', $2, 'B', 'Örnek', 'Örnek', 'hand' from generate_series(1, 8000)`,
      [brain.id, t],
      true,
    );
    await asOwner(
      `insert into claim (brain_id, kind, about_id, to_id, relation, section_code, short, body, origin)
       select $1, 'relation', $3, $2, 'part_of', 'B', 'Örnek', 'Örnek', 'hand' from generate_series(1, 30)`,
      [brain.id, t, noise],
      true,
    );
    const rec = await record(brain.id);
    const other = await record(brain.id);
    await asOwner(
      `insert into passage (brain_id, record_id, page, start_char, body, sensitivity)
       select $1, case when g % 4 <> 0 then $2::uuid else $3::uuid end, 1 + g / 50, g, 'Örnek', 1
         from generate_series(1, 20000) g`,
      [brain.id, rec, other],
      true,
    );
    await seen(brain.id, rec);
    await asOwner("analyze claim");
    await asOwner("analyze passage");

    const v = { level: 4, sections: ["B"] };
    const plan = async (text: string, params: unknown[]) =>
      JSON.stringify(
        (
          await asOwner<{ "QUERY PLAN": unknown }>(`explain (format json) ${text}`, params, true)
        )[0],
      );
    const ties = await plan(TIES_SQL, [brain.id, t, 4, ["B"], ["person"]]);
    expect(ties).toContain("claim_to");
    const q = claimsAfterSql(brain.id, t, v, null, 200);
    expect(await plan(q.text, q.params)).toContain("claim_about_live");
    const p = passagesReadSql(brain.id, rec, v, null, 500);
    expect(await plan(p.text, p.params)).toContain("passage_record_order");

    // A later page, with the "or" conditions of a cursor, must use the same indexes.
    const mid = await asOwner<{ id: string; kind: string; at: string }>(
      `select id::text, kind,
              to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at
         from claim where brain_id = $1 and about_id = $2 and kind = 'fact' order by id limit 1 offset 4000`,
      [brain.id, t],
      true,
    );
    const m = mid[0];
    expect(m).toBeTruthy();
    const later = claimsAfterSql(
      brain.id,
      t,
      v,
      { k: "fact", t: m?.at ?? "", i: m?.id ?? "" },
      200,
    );
    expect(await plan(later.text, later.params)).toContain("claim_about_live");
    const keys = [
      { p: 100, s: 5000, i: crypto.randomUUID() },
      { p: null, s: 5000, i: crypto.randomUUID() },
      { p: 100, s: null, i: crypto.randomUUID() },
      { p: null, s: null, i: crypto.randomUUID() },
    ];
    for (const key of keys) {
      const after = passagesReadSql(brain.id, rec, v, key, 500);
      expect(await plan(after.text, after.params), JSON.stringify(key)).toContain(
        "passage_record_order",
      );
    }
  });
});
