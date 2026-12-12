// A Brain's draft, Taslak, and Onayla (plan 1, task R5.2; migration 0076). On a fixture Brain of "Örnek" names, against
// a real database, as hq_access: no link before Onayla (the route and the database), one after; a change over time does
// not block and a clash of two sources does until it is settled; a customer's session gets 403 on every draft route;
// baskets move and let_out_by is written; hiding a thing moves its facts; the read of a Brain of 400 things is a few
// statements. Ids and counts only in what a test prints.

import { draftReply } from "@hq/contracts";
import { Hono, type MiddlewareHandler } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SignedIn } from "../../src/auth/sign-in.js";
import { createData } from "../../src/data/index.js";
import { memberPool } from "../../src/data/tx.js";
import { nodePool } from "../../src/platform/node.js";
import { apiRoutes } from "../../src/routes/api.js";
import { devSettings } from "../support/platform.js";
import { ACCESS_URL, addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
const engineerEmail = `${unique("engineer")}@example.com`;
const guestEmail = `${unique("guest")}@example.com`;
let h: ReturnType<typeof harness>;
let engineer: ReturnType<typeof harness>;
let guest: ReturnType<typeof harness>;
let person = "";

const owner = <R extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  values: unknown[] = [],
) => asOwner<R>(sql, values, true);
const one = async (sql: string, values: unknown[] = []) =>
  ((await owner<{ id: string }>(sql, values))[0]?.id ?? "") as string;

beforeAll(async () => {
  h = harness(devSettings(email));
  person = (await addPerson(h.data, { email, name: "Örnek Kurucu", role: "founder" })).id;
  engineer = harness(devSettings(engineerEmail));
  await addPerson(engineer.data, {
    email: engineerEmail,
    name: "Örnek Mühendis",
    role: "engineer",
  });
  guest = harness(devSettings(guestEmail));
  await addPerson(guest.data, { email: guestEmail, name: "Örnek Misafir", role: "guest" });
});
afterAll(async () => {
  await Promise.all([h.end(), engineer.end(), guest.end()]);
});

/**
 * A company Brain whose own host is its domain, with one research round (a root and a fetcher under it) that found
 * four pages: one on its own host, two on a news host (2025 and 2026), one undated. Things: Örnek Liman (two facts) and
 * Örnek Çay (one fact). Two open clashes: two measures true from different days (code proposes a change over time),
 * and two facts of different pages (code proposes two sources). One question a place refused.
 */
async function fixture() {
  const slug = unique("ornek-taslak");
  const domain = `${slug}.example.com`;
  const brain = await one(
    `insert into brain (kind, slug, name, domain, identity_state, identity_at, identity_by, unit)
     values ('company', $1, 'Örnek Taslak', $2, 'confirmed', now(), $3, 'company') returning id::text`,
    [slug, domain, person],
  );
  const root = await one(
    `insert into task (brain_id, worker, kind, trigger, state, created_at)
     values ($1, 'research-plan', 'research', 'hand', 'done', now() - interval '1 hour') returning id::text`,
    [brain],
  );
  const fetcher = await one(
    `insert into task (brain_id, parent_id, worker, kind, trigger, state)
     values ($1, $2, 'fetcher', 'research', 'hand', 'done') returning id::text`,
    [brain, root],
  );
  const page = (url: string, date: string | null) =>
    one(
      `insert into record (brain_id, kind, origin, title, url, doc_date, meta, sensitivity)
       values ($1, 'web', 'crawl', 'Örnek sayfa', $2, $3::date, jsonb_build_object('found_by_task', $4::text), 1)
       returning id::text`,
      [brain, url, date, fetcher],
    );
  const own = await page(`https://www.${domain}/haber`, "2026-05-01");
  const news25 = await page("https://ornek-haber.example.com/a", "2025-03-01");
  const news26 = await page("https://ornek-haber.example.com/b", "2026-01-02");
  await page("https://ornek-gazete.example.com/c", null);
  const thing = (name: string) =>
    one(
      `insert into thing (brain_id, name, kind, section_code) values ($1, $2, 'org', 'B') returning id::text`,
      [brain, name],
    );
  const liman = await thing("Örnek Liman");
  const cay = await thing("Örnek Çay");
  const fact = (about: string, record: string | null, extra: { measure?: string } = {}) =>
    one(
      `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, state, record_id, time_kind,
                          true_from)
       values ($1, 'fact', $2, 'B', 'Örnek kısa', 'Örnek cümle.', 'hand', 'live', $3, $4, $5::date) returning id::text`,
      [brain, about, record, extra.measure === undefined ? null : "measure", extra.measure ?? null],
    );
  const newSize = await fact(liman, news26, { measure: "2026-01-01" });
  const oldSize = await fact(liman, news25, { measure: "2023-01-01" });
  const ownFact = await fact(cay, own);
  const pressFact = await fact(cay, news25);
  const clash = (a: string, b: string) =>
    one(
      `insert into queue_item (brain_id, kind, title, claim_id, payload)
       values ($1, 'clash', 'Örnek çelişki', $2, jsonb_build_object('other_claim_ids', jsonb_build_array($3::text)))
       returning id::text`,
      [brain, a, b],
    );
  const overTime = await clash(newSize, oldSize);
  const sources = await clash(ownFact, pressFact);
  await owner(
    `insert into looked (brain_id, task_id, question, state, places) values ($1, $2, 'I3', 'blocked', $3)`,
    [brain, fetcher, ["portal.ornek.example.com"]],
  );
  return { slug, brain, liman, cay, newSize, oldSize, ownFact, pressFact, overTime, sources };
}

const read = async (slug: string) => {
  const r = await h.call(`/api/brains/${slug}/draft`);
  expect(r.status).toBe(200);
  return draftReply.parse(r.json);
};
const post = (slug: string, path: string, body?: unknown, as = h) =>
  as.call(`/api/brains/${slug}/draft${path}`, { method: "POST", body: body ?? {} });

/** A frozen room edition of the Brain citing one live room fact, as a link carries. */
async function edition(brain: string) {
  const fact = await one(
    `insert into claim (brain_id, kind, section_code, short, body, origin, seen_by, state, trust, check_verdict,
                        checked_by_worker, checked_at)
     values ($1, 'fact', 'B', 'Örnek kısa', 'Örnek cümle.', 'hand', 'room', 'live', 'checked', 'holds', 'checker', now())
     returning id::text`,
    [brain],
  );
  const line = { text: "Örnek özet.", claims: [fact] };
  // The report and its link in one statement: the check that a body names only linked facts runs at commit.
  const report = await one(
    `with r as (insert into report (brain_id, scope, scope_key, edition, room, body, sensitivity, written_by)
                values ($1, 'brain', '', 1, true, $2::jsonb, 1, 'reporter') returning id),
          l as (insert into report_claim (report_id, brain_id, claim_id, used) select id, $1, $3, true from r)
     select id::text from r`,
    [brain, JSON.stringify({ lead: line, highlights: [], people: [], gaps: [], next: [] }), fact],
  );
  await owner("update report set frozen = true where id = $1", [report]);
  return report;
}

describe("the draft's read", () => {
  it("shows the baskets, the clashes with code's proposals, the density and the newest round's footprint", async () => {
    const f = await fixture();
    const d = await read(f.slug);
    expect(d.state).toBe("draft");
    expect(d.approved_at).toBeNull();
    expect(d.baskets.ours.total).toBe(0);
    expect(d.baskets.blocked).toEqual({
      total: 1,
      items: [{ question: "I3", places: ["portal.ornek.example.com"] }],
    });
    const kinds = Object.fromEntries(d.clashes.items.map((c) => [c.item_id, [c.kind, c.proposed]]));
    expect(kinds).toEqual({
      [f.overTime]: ["over_time", true],
      [f.sources]: ["sources", true],
    });
    const time = d.clashes.items.find((c) => c.item_id === f.overTime);
    expect(time?.a.true_from).toBe("2026-01-01");
    expect(time?.b?.true_from).toBe("2023-01-01");
    expect(time?.a.host).toBe("ornek-haber.example.com");
    expect(d.density).toEqual({
      things: 2,
      live_facts: 4,
      one_fact_things: 0,
      open_questions: d.density.open_questions,
    });
    expect(d.footprint.press).toEqual({
      years: [
        { year: 2025, records: 1 },
        { year: 2026, records: 1 },
      ],
      undated: 1,
    });
    expect(d.footprint.own_newest).toBe("2026-05-01");
    expect(d.footprint.sizes_disagree).toBe(1);
    expect(d.footprint.old_figures).toBe(1);
    expect(d.footprint.blocked_sites).toEqual({ total: 1, hosts: ["portal.ornek.example.com"] });
    // Not judged yet: both block, the proposal of a change over time too, until a person taps it.
    expect(d.blocks).toEqual({ sources: 0, reading: 0, not_judged: 2 });
    expect(d.can_approve).toBe(false);
    // The proposal is shown, never stored.
    const stored = await owner<{ n: number }>(
      "select count(*)::int as n from queue_item where brain_id = $1 and clash_kind is not null",
      [f.brain],
    );
    expect(stored[0]?.n).toBe(0);
  });
});

describe("Onayla and the share link", () => {
  it("a change over time does not block, two sources do until settled; no link before Onayla, one after", async () => {
    const f = await fixture();
    const report = await edition(f.brain);
    // Before Onayla: the route answers draft, and the database refuses a link written past the route.
    const early = await h.call(`/api/brains/${f.slug}/links`, {
      method: "POST",
      body: { report_id: report },
    });
    expect([early.status, early.json]).toEqual([409, { error: "draft" }]);
    await expect(
      owner(
        `insert into share_link (brain_id, token_sha256, sections, expires_at)
         values ($1, $2, array['B'], now() + interval '1 day')`,
        [f.brain, unique("token")],
      ),
    ).rejects.toMatchObject({ code: "HQ004" });

    // A change over time: the newer fact stands, the older one is superseded, the item is closed.
    const t = await post(f.slug, `/clashes/${f.overTime}`, { kind: "over_time" });
    expect([t.status, t.json]).toEqual([
      200,
      { item_id: f.overTime, kind: "over_time", decision: "take_new" },
    ]);
    const facts = await owner<{ id: string; state: string }>(
      "select id::text, state from claim where id = any($1::uuid[])",
      [[f.newSize, f.oldSize]],
    );
    expect(Object.fromEntries(facts.map((x) => [x.id, x.state]))).toEqual({
      [f.newSize]: "live",
      [f.oldSize]: "superseded",
    });
    // Two sources, said but not decided: it still blocks.
    const s = await post(f.slug, `/clashes/${f.sources}`, { kind: "sources" });
    expect(s.status).toBe(200);
    let d = await read(f.slug);
    expect(d.blocks).toEqual({ sources: 1, reading: 0, not_judged: 0 });
    expect(d.clashes.items.map((c) => [c.kind, c.proposed, c.blocks])).toEqual([
      ["sources", false, true],
    ]);
    const refused = await post(f.slug, "/approve");
    expect([refused.status, refused.json]).toEqual([
      409,
      { error: "draft_blocked", blocks: { sources: 1, reading: 0, not_judged: 0 } },
    ]);
    // A clash a person judged a change over time and left open blocks nothing.
    const third = await one(
      `insert into queue_item (brain_id, kind, title, claim_id, clash_kind, payload)
       values ($1, 'clash', 'Örnek çelişki', $2, 'over_time', jsonb_build_object('other_claim_ids', jsonb_build_array($3::text)))
       returning id::text`,
      [f.brain, f.ownFact, f.pressFact],
    );
    d = await read(f.slug);
    expect(d.clashes.items.find((c) => c.item_id === third)?.blocks).toBe(false);
    expect(d.blocks.sources).toBe(1);
    // The person decides it: both are true. Then Onayla goes through, by an engineer.
    const both = await post(f.slug, `/clashes/${f.sources}`, {
      kind: "sources",
      decision: "both_true",
    });
    expect(both.status).toBe(200);
    // A guest may not press it.
    expect((await post(f.slug, "/approve", undefined, guest)).status).toBe(403);
    const ok = await post(f.slug, "/approve", undefined, engineer);
    expect(ok.status).toBe(200);
    expect((ok.json as { approved_by: string }).approved_by).toBe("Örnek Mühendis");
    d = await read(f.slug);
    expect([d.state, d.approved_by, d.can_approve]).toEqual(["approved", "Örnek Mühendis", false]);
    expect((await post(f.slug, "/approve")).status).toBe(409);
    const audit = await owner<{ n: number }>(
      "select count(*)::int as n from audit where action = 'brain.approve' and object = $1",
      [`brain:${f.brain}`],
    );
    expect(audit[0]?.n).toBe(1);

    const link = await h.call(`/api/brains/${f.slug}/links`, {
      method: "POST",
      body: { report_id: report },
    });
    expect(link.status).toBe(201);
    await owner(
      `insert into share_link (brain_id, token_sha256, sections, expires_at)
       values ($1, $2, array['B'], now() + interval '1 day')`,
      [f.brain, unique("token")],
    );
  });

  it("a sources clash refuses a decision that is not one of the queue's; over_time refuses another decision", async () => {
    const f = await fixture();
    expect(
      (await post(f.slug, `/clashes/${f.sources}`, { kind: "sources", decision: "dismiss" }))
        .status,
    ).toBe(400);
    expect(
      (await post(f.slug, `/clashes/${f.overTime}`, { kind: "over_time", decision: "keep_old" }))
        .status,
    ).toBe(400);
    expect(
      (await post(f.slug, "/clashes/00000000-0000-4000-8000-000000000000", { kind: "sources" }))
        .status,
    ).toBe(404);
  });
});

describe("baskets and hiding", () => {
  it("a fact moves into ours (by hand when no reason), into ask, and out; let out by hand is written", async () => {
    const f = await fixture();
    const ours = await post(f.slug, `/facts/${f.ownFact}`, { basket: "ours" });
    expect(ours.json).toEqual({
      claim_id: f.ownFact,
      basket: "ours",
      hold_reason: "by_hand",
      let_out: false,
    });
    const rival = await post(f.slug, `/facts/${f.pressFact}`, { basket: "ours", reason: "rival" });
    expect((rival.json as { hold_reason: string }).hold_reason).toBe("rival");
    const ask = await post(f.slug, `/facts/${f.newSize}`, { basket: "ask" });
    expect((ask.json as { basket: string }).basket).toBe("ask");
    let d = await read(f.slug);
    expect([d.baskets.ours.total, d.baskets.ask.total]).toEqual([2, 1]);
    expect(d.baskets.ours.items.map((x) => x.hold_reason).sort()).toEqual(["by_hand", "rival"]);
    expect(d.baskets.ask.items[0]?.thing).toBe("Örnek Liman");
    expect(d.baskets.ask.items[0]?.host).toBe("ornek-haber.example.com");

    const out = await post(f.slug, `/facts/${f.pressFact}`, { basket: null });
    expect(out.json).toEqual({
      claim_id: f.pressFact,
      basket: null,
      hold_reason: "rival",
      let_out: true,
    });
    const row = await owner<{ let_out_by: string; basket: string | null }>(
      "select let_out_by::text, basket from claim where id = $1",
      [f.pressFact],
    );
    expect(row[0]).toEqual({ let_out_by: person, basket: null });
    // A fact never held goes out with nobody named.
    const plain = await post(f.slug, `/facts/${f.newSize}`, { basket: null });
    expect((plain.json as { let_out: boolean }).let_out).toBe(false);
    d = await read(f.slug);
    expect([d.baskets.ours.total, d.baskets.ask.total]).toEqual([1, 0]);
    // A fact of another Brain, or none: not found.
    const other = await fixture();
    expect((await post(f.slug, `/facts/${other.ownFact}`, { basket: "ask" })).status).toBe(404);
    expect((await post(f.slug, `/facts/${f.ownFact}`, { basket: "theirs" })).status).toBe(400);
  });

  it("hiding a thing moves its live facts into ours by hand; showing it takes back only those", async () => {
    const f = await fixture();
    await post(f.slug, `/facts/${f.oldSize}`, { basket: "ours", reason: "theirs_failure" });
    // The thing's other live fact moves; the one held already keeps its own reason.
    const hide = await post(f.slug, `/things/${f.liman}`, { hide: true });
    expect(hide.json).toEqual({ thing_id: f.liman, hidden: true, moved: 1 });
    const held = await owner<{ id: string; basket: string; hold_reason: string }>(
      "select id::text, basket, hold_reason from claim where about_id = $1",
      [f.liman],
    );
    expect(Object.fromEntries(held.map((x) => [x.id, [x.basket, x.hold_reason]]))).toEqual({
      [f.newSize]: ["ours", "by_hand"],
      [f.oldSize]: ["ours", "theirs_failure"],
    });
    const show = await post(f.slug, `/things/${f.liman}`, { hide: false });
    expect(show.json).toEqual({ thing_id: f.liman, hidden: false, moved: 1 });
    const d = await read(f.slug);
    expect(d.baskets.ours.items.map((x) => x.claim_id)).toEqual([f.oldSize]);
    expect((await post(f.slug, `/things/${f.ownFact}`, { hide: true })).status).toBe(404);
  });
});

describe("who may", () => {
  it("a customer's session gets 403 on every draft route, and Onlar too", async () => {
    const f = await fixture();
    expect(
      (await h.call(`/api/brains/${f.slug}/draft`, { headers: { "x-hq-view": "owner" } })).status,
    ).toBe(403);
    expect((await guest.call(`/api/brains/${f.slug}/draft`)).status).toBe(403);
    const pool = nodePool(ACCESS_URL, () => {});
    try {
      const ours = createData(pool);
      const { person: them } = await ours.addPerson({
        email: `${unique("ornek-musteri")}@example.com`,
        name: "Örnek Müşteri",
        role: "customer",
      });
      const now = new Date();
      await ours.addMember({
        brainId: f.brain,
        personId: them.id,
        role: "owner",
        addedBy: person,
        now,
      });
      const session = await ours.startSession({
        personId: them.id,
        tokenSha256: unique("token"),
        now,
        expiresAt: new Date(now.getTime() + 60 * 60 * 1000),
        ip: null,
        agent: null,
      });
      const door: MiddlewareHandler<SignedIn> = async (c, next) => {
        c.set("person", them);
        c.set("session", session);
        return next();
      };
      const app = new Hono();
      app.route("/api", apiRoutes(h.platform, createData(memberPool(pool, session)), door));
      const ask = async (path: string, method = "GET", body?: unknown) => {
        const r = await app.request(`http://localhost:8787/api${path}`, {
          method,
          headers: {
            accept: "application/json",
            "sec-fetch-site": "same-origin",
            ...(body === undefined ? {} : { "content-type": "application/json" }),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        return r.status;
      };
      const b = `/brains/${f.slug}/draft`;
      for (const [path, method, body] of [
        [b, "GET"],
        [`${b}/facts/${f.ownFact}`, "POST", { basket: "ours" }],
        [`${b}/things/${f.liman}`, "POST", { hide: true }],
        [`${b}/clashes/${f.sources}`, "POST", { kind: "sources" }],
        [`${b}/approve`, "POST", {}],
      ] as [string, string, unknown?][]) {
        expect([method, path, await ask(path, method, body)]).toEqual([method, path, 403]);
      }
      const after = await owner<{ approved: boolean; held: number; judged: number }>(
        `select b.approved_at is not null as approved,
                (select count(*)::int from claim where brain_id = b.id and basket is not null) as held,
                (select count(*)::int from queue_item where brain_id = b.id and clash_kind is not null) as judged
           from brain b where b.id = $1`,
        [f.brain],
      );
      expect(after[0]).toEqual({ approved: false, held: 0, judged: 0 });
    } finally {
      await pool.end();
    }
  });
});

describe("at scale", () => {
  it("reads a Brain of 400 things in a few statements, well under a second", async () => {
    const f = await fixture();
    await owner(
      `with t as (insert into thing (brain_id, name, kind, section_code)
                  select $1, 'Örnek şey ' || g, 'org', 'B' from generate_series(1, 400) g returning id)
       insert into claim (brain_id, kind, about_id, section_code, short, body, origin, state, basket, hold_reason)
       select $1, 'fact', t.id, 'B', 'Örnek kısa', 'Örnek cümle ' || k, 'hand', 'live',
              case when k = 1 then 'ours' end, case when k = 1 then 'by_hand' end
         from t cross join generate_series(1, 3) k`,
      [f.brain],
    );
    await owner(
      `insert into queue_item (brain_id, kind, title, claim_id, payload)
       select $1, 'clash', 'Örnek çelişki', c.id, jsonb_build_object('other_claim_ids', jsonb_build_array($2::text))
         from claim c where c.brain_id = $1 and c.basket = 'ours' limit 150`,
      [f.brain, f.oldSize],
    );
    await owner("analyze claim");
    await owner("analyze queue_item");
    const pool = nodePool(ACCESS_URL, () => {});
    let statements = 0;
    const real = pool.connect.bind(pool);
    (pool as { connect: unknown }).connect = async () => {
      const client = await real();
      const q = client.query.bind(client) as (...a: unknown[]) => unknown;
      (client as { query: unknown }).query = (...a: unknown[]) => {
        const sql = typeof a[0] === "string" ? a[0] : "";
        if (!/^\s*(begin|commit|rollback|set local|select set_config)\b/i.test(sql))
          statements += 1;
        return q(...a);
      };
      return client;
    };
    try {
      const data = createData(pool);
      const t0 = performance.now();
      const d = await data.draft.read(f.brain);
      const ms = performance.now() - t0;
      console.log(`R5.2 scale: draft read in ${ms.toFixed(0)} ms, ${statements} statements`);
      expect(d?.baskets.ours.total).toBe(400);
      expect(d?.baskets.ours.items.length).toBe(200);
      expect(d?.clashes.total).toBe(152);
      expect(d?.clashes.items.length).toBe(100);
      expect(d?.density.things).toBe(402);
      expect(statements).toBeLessThanOrEqual(7);
      expect(ms).toBeLessThan(1000);
    } finally {
      (pool as { connect: unknown }).connect = real;
      await pool.end();
    }
  }, 60_000);
});
