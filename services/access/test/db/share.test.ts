// The guest door, against the real database through the real guest pool (hq_guest in hq_share).
// Links and room editions are planted by the owner, in the order the report guard allows (insert,
// links, set constraints report_cites_linked immediate, freeze). Sample names start with "Örnek".

import { randomInt } from "node:crypto";
import { prospectPage, THING_KINDS_PERSON } from "@hq/contracts";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createGuestData, guestWork, MAP_SQL } from "../../src/data/guest.js";
import { findIdentifiers } from "../../src/model/finders.js";
import { GUEST_POOL, guestPool, nodeCrypto } from "../../src/platform/node.js";
import type { DbClient, DbPool } from "../../src/platform/types.js";
import { riskyAreasOf } from "../../src/work/sorter-config.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, OWNER_URL, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;

beforeAll(async () => {
  // The money and people areas are loaded, so the HQ side's Map carries `attention` (B-S5) and the share map must not.
  h = harness(devSettings(email), { riskyAreas: riskyAreasOf() });
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
});
afterAll(() => h.end());

// ---------- planting, as the owner ----------

type Owner = pg.Client;

async function ownerTx<T>(run: (c: Owner) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: OWNER_URL });
  await c.connect();
  try {
    await c.query("begin");
    await c.query("set local hq.all_brains = 'on'");
    const out = await run(c);
    await c.query("commit");
    return out;
  } finally {
    await c.end();
  }
}

async function madeBrain(kind: "company" = "company") {
  const reply = await h.call("/api/brains", {
    method: "POST",
    body: { name: `Örnek Misafir ${unique("x")}`, kind },
  });
  expect(reply.status, JSON.stringify(reply.json)).toBe(201);
  const brain = (reply.json as { brain: { id: string; slug: string; name: string } }).brain;
  return brain;
}

async function thing(
  c: Owner,
  brainId: string,
  name: string,
  section: string,
  kind = "org",
): Promise<string> {
  const r = await c.query<{ id: string }>(
    "insert into thing (brain_id, name, section_code, kind) values ($1, $2, $3, $4) returning id",
    [brainId, name, section, kind],
  );
  return (r.rows[0] as { id: string }).id;
}

type Fact = {
  about?: string | null;
  to?: string | null;
  section?: string;
  short: string;
  body?: string;
  seen?: "room" | "us";
  trust?: "checked" | "confirmed" | "draft";
  state?: string;
  stated?: number | null;
  question?: string | null;
};
async function fact(c: Owner, brainId: string, f: Fact): Promise<string> {
  const trust = f.trust ?? "checked";
  const r = await c.query<{ id: string }>(
    `insert into claim (brain_id, kind, about_id, to_id, relation, section_code, question_code, short, body,
                        origin, seen_by, state, trust, sensitivity_stated,
                        check_verdict, checked_by_worker, checked_at)
     values ($1, $10, $2, $3, $11, $4, $12, $5, $6, 'hand', $7, $8, $9, $13,
             case when $9 = 'checked' then 'holds' end,
             case when $9 = 'checked' then 'checker' end,
             case when $9 = 'checked' then now() end)
     returning id`,
    [
      brainId,
      f.about ?? null,
      f.to ?? null,
      f.section ?? "B",
      f.short,
      f.body ?? "Örnek cümle.",
      f.seen ?? "room",
      f.state ?? "live",
      trust === "confirmed" ? "checked" : trust,
      f.to ? "relation" : "fact",
      f.to ? "part_of" : null,
      f.question ?? null,
      f.stated ?? null,
    ],
  );
  return (r.rows[0] as { id: string }).id;
}

const line = (text: string, claims: string[]) => ({ text, claims });

/** A frozen room edition linking exactly `claims`. */
async function room(
  c: Owner,
  brainId: string,
  claims: string[],
  body: Record<string, unknown>,
  edition = 1,
): Promise<string> {
  const r = await c.query<{ id: string }>(
    `insert into report (brain_id, scope, scope_key, edition, room, body, sensitivity, written_by)
     values ($1, 'brain', '', $2, true, $3::jsonb, 1, 'reporter') returning id`,
    [brainId, edition, JSON.stringify(body)],
  );
  const id = (r.rows[0] as { id: string }).id;
  await c.query(
    "insert into report_claim (report_id, brain_id, claim_id, used) select $1, $2, x, true from unnest($3::uuid[]) x",
    [id, brainId, claims],
  );
  await c.query("set constraints report_cites_linked immediate");
  await c.query("update report set frozen = true where id = $1", [id]);
  // The next report of this transaction is inserted before its links: the check waits again.
  await c.query("set constraints report_cites_linked deferred");
  return id;
}

const ALL = ["I", "B", "D", "N", "P", "Y", "H", "F"];
const randomCode = () => String(randomInt(0, 1_000_000)).padStart(6, "0");

type Made = { id: string; token: string; code: string };
async function link(
  brainId: string,
  reportId: string | null,
  o: { sections?: string[]; expires?: string; revoked?: boolean; code?: string } = {},
): Promise<Made> {
  const token = nodeCrypto.randomToken();
  const code = o.code ?? randomCode();
  const rows = await asOwner<{ id: string }>(
    `insert into share_link (brain_id, token_sha256, code_sha256, sections, allow_flags, allow_answers,
                             expires_at, revoked_at, report_id)
     values ($1, $2, $3, $4, false, false, now() + $5::interval, case when $6 then now() end, $7)
     returning id`,
    [
      brainId,
      await nodeCrypto.sha256Hex(token),
      await nodeCrypto.sha256Hex(code),
      o.sections ?? ALL,
      o.expires ?? "5 days",
      o.revoked ?? false,
      reportId,
    ],
    true,
  );
  return { id: (rows[0] as { id: string }).id, token, code };
}

const linkRow = async (id: string) =>
  (
    await asOwner<{ tries: number; locked_at: Date | null; expires_at: Date }>(
      "select tries, locked_at, expires_at from share_link where id = $1",
      [id],
      true,
    )
  )[0] as { tries: number; locked_at: Date | null; expires_at: Date };
const opens = async (id: string) =>
  Number(
    (
      await asOwner<{ n: string }>(
        "select count(*) as n from share_open where link_id = $1",
        [id],
        true,
      )
    )[0]?.n,
  );

const unlock = (l: { token: string }, code: string, extra: Record<string, string> = {}) =>
  h.call(`/api/p/${l.token}/unlock`, { method: "POST", body: { code }, headers: extra });
const page = (l: { token: string }, code: string | null, extra: Record<string, string> = {}) =>
  h.call(`/api/p/${l.token}/page`, {
    headers: { ...(code === null ? {} : { "x-share-code": code }), ...extra },
  });

const HEADERS: Record<string, string> = {
  "x-robots-tag": "noindex, nofollow, noarchive",
  "referrer-policy": "no-referrer",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
};
function expectGuestHeaders(headers: Headers, what: string) {
  for (const [k, v] of Object.entries(HEADERS)) expect(headers.get(k), `${what}: ${k}`).toBe(v);
  expect(headers.get("set-cookie"), `${what}: no cookie`).toBeNull();
}

// ---------- a simple open link ----------

async function simple() {
  const brain = await madeBrain();
  const made = await ownerTx(async (c) => {
    const t = await thing(c, brain.id, "Örnek Birim", "B");
    const f = await fact(c, brain.id, { about: t, short: "Örnek açık bilgi" });
    const body = {
      lead: line("Örnek özet.", [f]),
      notable: [line("Örnek öne çıkan.", [f])],
      people: [],
      changed: [],
      gaps: [line("Örnek bulunamayan.", [f])],
      next: [],
    };
    const report = await room(c, brain.id, [f], body);
    return { report, body, t, f };
  });
  const l = await link(brain.id, made.report);
  return { brain, ...made, l };
}

describe("wrong shape of token, wrong token (T1)", () => {
  it("a token that does not exist is 404 on both calls; a code is never asked about it", async () => {
    const stranger = { token: nodeCrypto.randomToken() };
    const u = await unlock(stranger, "123456");
    expect(u.status).toBe(404);
    expect(u.json).toEqual({ error: "not_found" });
    const p = await page(stranger, "123456");
    expect(p.status).toBe(404);
  });

  it("a 42-character token is 404 and the guest pool saw no statement", async () => {
    const seen: string[] = [];
    const spy: DbPool = {
      connect: async () => {
        const client = await (h.platform.guestDb as DbPool).connect();
        const query = client.query.bind(client);
        return {
          query: (sql: string, v?: unknown[]) => {
            seen.push(sql);
            return query(sql, v);
          },
          release: (d?: boolean) => client.release(d),
        } as DbClient;
      },
    };
    const spied = harness(devSettings(email), { guestDb: spy });
    const short = nodeCrypto.randomToken().slice(1);
    expect(short).toHaveLength(42);
    const a = await spied.call(`/api/p/${short}/unlock`, {
      method: "POST",
      body: { code: "123456" },
    });
    const b = await spied.call(`/api/p/${short}/page`, { headers: { "x-share-code": "123456" } });
    expect(a.status).toBe(404);
    expect(b.status).toBe(404);
    expect(seen).toEqual([]);
    await spied.end();
  });
});

describe("the code, the tries and the lock (T2, T3)", () => {
  it("a wrong code is 403 and counts one try; a right code is 200", async () => {
    const s = await simple();
    expect((await unlock(s.l, "000000")).json).toEqual({ error: "wrong_code" });
    expect((await linkRow(s.l.id)).tries).toBe(s.l.code === "000000" ? 0 : 1);
    const ok = await unlock(s.l, s.l.code);
    expect(ok.status).toBe(200);
    expect(ok.json).toEqual({ ok: true });
  });

  it("the tenth wrong code locks for good: 423, also to the right code; tries stay at ten", async () => {
    const s = await simple();
    const wrong = s.l.code === "000001" ? "000002" : "000001";
    for (let i = 1; i <= 9; i++) {
      const r = await unlock(s.l, wrong);
      expect(r.status, `try ${i}`).toBe(403);
    }
    expect((await linkRow(s.l.id)).tries).toBe(9);
    const tenth = await unlock(s.l, wrong);
    expect(tenth.status).toBe(423);
    expect(tenth.json).toEqual({ error: "locked" });
    const row = await linkRow(s.l.id);
    expect(row.tries).toBe(10);
    expect(row.locked_at).not.toBeNull();
    expect((await unlock(s.l, s.l.code)).status).toBe(423);
    expect((await page(s.l, s.l.code)).status).toBe(423);
    expect((await unlock(s.l, wrong)).status).toBe(423);
    expect((await linkRow(s.l.id)).tries).toBe(10); // a locked link counts no more
  });

  it("a right code does not clear the count", async () => {
    const s = await simple();
    const wrong = s.l.code === "000001" ? "000002" : "000001";
    for (let i = 0; i < 5; i++) await unlock(s.l, wrong);
    expect((await unlock(s.l, s.l.code)).status).toBe(200);
    for (let i = 0; i < 4; i++) expect((await unlock(s.l, wrong)).status).toBe(403);
    expect((await linkRow(s.l.id)).tries).toBe(9);
    expect((await unlock(s.l, s.l.code)).status).toBe(200);
    expect((await unlock(s.l, wrong)).status).toBe(423);
    expect((await unlock(s.l, s.l.code)).status).toBe(423);
  });

  it("the page call counts a wrong code, a missing header and a header that is not a code", async () => {
    const s = await simple();
    const wrong = s.l.code === "000001" ? "000002" : "000001";
    expect((await page(s.l, wrong)).status).toBe(403);
    expect((await linkRow(s.l.id)).tries).toBe(1);
    expect((await page(s.l, null)).status).toBe(403);
    expect((await linkRow(s.l.id)).tries).toBe(2);
    expect((await page(s.l, "12")).status).toBe(403); // does not parse as a code
    expect((await page(s.l, "x".repeat(300))).status).toBe(403);
    expect((await linkRow(s.l.id)).tries).toBe(4);
    // not six digits but long enough: counted as well, through the unlock call
    expect((await unlock(s.l, "abcdef")).status).toBe(403);
    expect((await linkRow(s.l.id)).tries).toBe(5);
  });

  it("spaces and dashes are taken out: '123 456' and '123-456' are 123456", async () => {
    const brain = await madeBrain();
    const l = await link(brain.id, null, { code: "123456" });
    expect((await unlock(l, "123 456")).status).toBe(200);
    expect((await unlock(l, " 123-456 ")).status).toBe(200);
    expect((await page(l, "123 456")).status).toBe(200);
    expect((await linkRow(l.id)).tries).toBe(0);
  });

  it("25 wrong codes at once: exactly ten are counted, nine 403 and sixteen 423", async () => {
    const s = await simple();
    const wrong = s.l.code === "000001" ? "000002" : "000001";
    const replies = await Promise.all(Array.from({ length: 25 }, () => unlock(s.l, wrong)));
    const by = (n: number) => replies.filter((r) => r.status === n).length;
    expect(by(403)).toBe(9);
    expect(by(423)).toBe(16);
    expect(replies.length).toBe(25);
    expect((await linkRow(s.l.id)).tries).toBe(10);
  });

  it("25 wrong page calls at once count the same way", async () => {
    const s = await simple();
    const wrong = s.l.code === "000001" ? "000002" : "000001";
    const replies = await Promise.all(Array.from({ length: 25 }, () => page(s.l, wrong)));
    expect(replies.filter((r) => r.status === 403)).toHaveLength(9);
    expect(replies.filter((r) => r.status === 423)).toHaveLength(16);
    expect((await linkRow(s.l.id)).tries).toBe(10);
  });
});

describe("the comparison is the database's, over digests (timing)", () => {
  it("a code whose hash starts like the real one is a plain wrong code: same answer, same count", async () => {
    // Look for codes whose SHA-256 shares the first two bytes with the real code's: the answer must not
    // differ from any other wrong code (the digest is compared in the database, never in this service).
    const real = "424242";
    const target = (await nodeCrypto.sha256Hex(real)).slice(0, 4);
    let near: string | null = null;
    for (let n = 0; n < 1_000_000 && near === null; n++) {
      const c = String(n).padStart(6, "0");
      if (c !== real && (await nodeCrypto.sha256Hex(c)).startsWith(target)) near = c;
    }
    expect(near).not.toBeNull();
    const brain = await madeBrain();
    const l = await link(brain.id, null, { code: real });
    const a = await unlock(l, near as string);
    const b = await unlock(l, "000000");
    expect(a.status).toBe(403);
    expect(b.status).toBe(403);
    expect(a.json).toEqual(b.json);
    expect((await linkRow(l.id)).tries).toBe(2);
  });
});

describe("a cross-site unlock (T11)", () => {
  it("is 403 cross_site and counts no try", async () => {
    const s = await simple();
    const r = await h.call(`/api/p/${s.l.token}/unlock`, {
      method: "POST",
      body: { code: "000000" },
      headers: { "sec-fetch-site": "cross-site" },
    });
    expect(r.status).toBe(403);
    expect(r.json).toEqual({ error: "cross_site" });
    expectGuestHeaders(r.headers, "cross-site");
    expect((await linkRow(s.l.id)).tries).toBe(0);
  });
});

describe("a link that should be closed reads nothing (T15)", () => {
  // Task F11.3 (gap 4, migration 0087): with its right code a closed link answers 410 link_closed, so the page can say
  // "Bu bağlantı artık açık değil."; with a wrong code it stays 404, as an unknown token. Neither reads anything.
  const closed = (r: { status: number; json: unknown }) => {
    expect(r.status).toBe(410);
    expect(r.json).toEqual({ error: "link_closed" });
  };
  const wrongOf = (code: string) => (code === "000001" ? "000002" : "000001");

  it("expired: 410 on both calls with the right code, 404 with a wrong one; no try is counted", async () => {
    const brain = await madeBrain();
    const l = await link(brain.id, null, { expires: "-1 second" });
    closed(await unlock(l, l.code));
    closed(await page(l, l.code));
    expect((await unlock(l, wrongOf(l.code))).status).toBe(404);
    expect((await page(l, wrongOf(l.code))).status).toBe(404);
    expect((await linkRow(l.id)).tries).toBe(0);
  });

  it("revoked: 410 with the right code, 404 with a wrong one", async () => {
    const brain = await madeBrain();
    const l = await link(brain.id, null, { revoked: true });
    closed(await unlock(l, l.code));
    closed(await page(l, l.code));
    expect((await page(l, wrongOf(l.code))).status).toBe(404);
  });

  it("its Brain archived: 410 with the right code", async () => {
    const s = await simple();
    expect((await page(s.l, s.l.code)).status).toBe(200);
    await asOwner("update brain set life = 'archived' where id = $1", [s.brain.id], true);
    closed(await unlock(s.l, s.l.code));
    closed(await page(s.l, s.l.code));
  });

  it("revoked between the unlock and the page: the page is 410", async () => {
    const s = await simple();
    expect((await unlock(s.l, s.l.code)).status).toBe(200);
    await asOwner("update share_link set revoked_at = now() where id = $1", [s.l.id], true);
    closed(await page(s.l, s.l.code));
  });

  it("closed between the two pieces of work of one page call: none, and nothing is read", async () => {
    const s = await simple();
    let revoked = false;
    const pool: DbPool = {
      connect: async () => {
        const client = await (h.platform.guestDb as DbPool).connect();
        const query = client.query.bind(client);
        return {
          query: async (sql: string, v?: unknown[]) => {
            const r = await query(sql, v);
            if (sql === "commit" && !revoked) {
              revoked = true; // after the unlock has committed
              await asOwner(
                "update share_link set revoked_at = now() where id = $1",
                [s.l.id],
                true,
              );
            }
            return r;
          },
          release: (d?: boolean) => client.release(d),
        } as DbClient;
      },
    };
    const data = createGuestData(pool, nodeCrypto);
    expect(await data.page(s.l.token, s.l.code, 100)).toEqual({ answer: "none" });
    expect(await opens(s.l.id)).toBe(0);
  });

  it("raised to level 3 after the link was made: the report is null, the rest is sent", async () => {
    const s = await simple();
    expect(prospectPage.parse((await page(s.l, s.l.code)).json).report).not.toBeNull();
    await asOwner("update claim set sensitivity_stated = 3 where id = $1", [s.f], true);
    const r = await page(s.l, s.l.code);
    expect(r.status).toBe(200);
    const body = prospectPage.parse(r.json);
    expect(body.report).toBeNull();
    expect(body.map.brain.name).toBe(s.brain.name);
  });
});

describe("the page, and what is in it", () => {
  it("is the room edition exactly, the map and the card, and parses as prospectPage", async () => {
    const s = await simple();
    const r = await page(s.l, s.l.code);
    expect(r.status).toBe(200);
    const body = prospectPage.parse(r.json);
    expect(body.report?.body).toEqual(s.body);
    expect(body.report?.edition).toBe(1);
    expect(body.map.brain).toEqual({
      slug: s.brain.slug,
      name: s.brain.name,
      kind: "company",
      phase: null,
    });
    expect(body.map.things.map((t) => t.name)).toEqual(["Örnek Birim"]);
    expect(body.map.things[0]?.claims).toBe(1);
    expect(body.map.sections.map((x) => x.code)).toEqual(["I", "B", "D", "N", "Y"]);
    expect(body.card).toBeNull(); // no card was written
    expectGuestHeaders(r.headers, "page");
  });

  it("never carries the Map's attention (B-S5), even with items open on its facts", async () => {
    const s = await simple();
    await asOwner(
      "insert into queue_item (brain_id, kind, title, claim_id) values ($1, 'approve', 'Örnek iş', $2), ($1, 'clash', 'Örnek çelişki', $2)",
      [s.brain.id, s.f],
      true,
    );
    const r = await page(s.l, s.l.code);
    expect(r.status).toBe(200);
    const things = (r.json as { map: { things: Record<string, unknown>[] } }).map.things;
    expect(things.map((t) => t.name)).toEqual(["Örnek Birim"]);
    for (const t of things) expect(t).not.toHaveProperty("attention");
    expect(JSON.stringify(r.json)).not.toContain("attention");
  });

  it("carries the headers on 200, 403, 404 and 423 of both calls", async () => {
    const s = await simple();
    const wrong = s.l.code === "000001" ? "000002" : "000001";
    expectGuestHeaders((await unlock(s.l, s.l.code)).headers, "unlock 200");
    expectGuestHeaders((await page(s.l, s.l.code)).headers, "page 200");
    expectGuestHeaders((await unlock(s.l, wrong)).headers, "unlock 403");
    expectGuestHeaders((await page(s.l, wrong)).headers, "page 403");
    expectGuestHeaders(
      (await unlock({ token: nodeCrypto.randomToken() }, "123456")).headers,
      "unlock 404",
    );
    expectGuestHeaders((await page({ token: "kisa" }, "123456")).headers, "page 404");
    for (let i = 0; i < 8; i++) await unlock(s.l, wrong);
    const locked = await unlock(s.l, wrong);
    expect(locked.status).toBe(423);
    expectGuestHeaders(locked.headers, "unlock 423");
    expectGuestHeaders((await page(s.l, s.l.code)).headers, "page 423");
    const bad = await h.call(`/api/p/${s.l.token}/unlock`, { method: "POST", rawBody: "{" });
    expect(bad.status).toBe(400);
    expectGuestHeaders(bad.headers, "unlock 400");
  });

  it("needs no sign-in, sets no cookie, and a request with our cookie is still a guest request", async () => {
    const s = await simple();
    const r = await page(s.l, s.l.code, { cookie: "hq_session=bir-oturum-degeri" });
    expect(r.status).toBe(200);
    expect(r.setCookie).toBeNull();
  });

  it("holds no money: no key ends in _usd", async () => {
    const s = await simple();
    const r = await page(s.l, s.l.code);
    const keys: string[] = [];
    const walk = (v: unknown) => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object") {
        for (const [k, x] of Object.entries(v)) {
          keys.push(k);
          walk(x);
        }
      }
    };
    walk(r.json);
    expect(keys.length).toBeGreaterThan(10);
    expect(keys.filter((k) => /_usd$/i.test(k) || /usd|price|cost/i.test(k))).toEqual([]);
  });

  it("runs as hq_guest in the role hq_share, and a guest piece of work reads no table it was not given (T14)", async () => {
    const pool = h.platform.guestDb as DbPool;
    const who = await guestWork(pool, "a".repeat(64), "b".repeat(64), (tx) =>
      tx.query<{ s: string; u: string; r: string; t: string; c: string }>(
        `select session_user as s, current_user as u, current_setting('role') as r,
                current_setting('hq.share_token_sha256') as t, current_setting('hq.share_code_sha256') as c`,
      ),
    );
    expect(who[0]).toEqual({
      s: "hq_guest",
      u: "hq_share",
      r: "hq_share",
      t: "a".repeat(64),
      c: "b".repeat(64),
    });
    // Outside the piece of work nothing is left on the connection.
    const client = await pool.connect();
    try {
      const after = await client.query<{ u: string; r: string; t: string }>(
        "select current_user as u, current_setting('role') as r, coalesce(current_setting('hq.share_token_sha256', true), '') as t",
      );
      expect(after.rows[0]).toEqual({ u: "hq_guest", r: "none", t: "" });
    } finally {
      client.release();
    }
    await expect(
      guestWork(pool, "a".repeat(64), "b".repeat(64), (tx) =>
        tx.query("select count(*) from report"),
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      guestWork(pool, "a".repeat(64), "b".repeat(64), (tx) =>
        tx.query("select count(*) from share_link"),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });
});

describe("one share_open line a minute for a link (T21)", () => {
  it("five page calls in a minute write one line; a minute later one more", async () => {
    const s = await simple();
    for (let i = 0; i < 5; i++) expect((await page(s.l, s.l.code)).status).toBe(200);
    expect(await opens(s.l.id)).toBe(1);
    h.clock.move(61_000);
    expect((await page(s.l, s.l.code)).status).toBe(200);
    expect(await opens(s.l.id)).toBe(2);
  });

  it("a wrong code, a locked link and an unlock call write none", async () => {
    const s = await simple();
    const wrong = s.l.code === "000001" ? "000002" : "000001";
    await page(s.l, wrong);
    await unlock(s.l, s.l.code);
    expect(await opens(s.l.id)).toBe(0);
  });
});

describe("what the guest role can and cannot read (T12)", () => {
  async function world() {
    const brain = await madeBrain();
    const other = await madeBrain();
    const w = await ownerTx(async (c) => {
      // Things: an open one, a person (kind role: level 3), one whose only facts are level 3, one only in
      // our area H, one in F.
      const open = await thing(c, brain.id, "Örnek Açık Birim", "B");
      const open2 = await thing(c, brain.id, "Örnek İkinci Birim", "D");
      const person = await thing(c, brain.id, "Örnek Kişi ÖRNEK-GİZLİ-2", "B", "role");
      const secretThing = await thing(c, brain.id, "Örnek Gizli Birim ÖRNEK-GİZLİ-3", "B");
      const inH = await thing(c, brain.id, "Örnek Sorun Birimi ÖRNEK-GİZLİ-4", "H");
      const inF = await thing(c, brain.id, "Örnek Uygunluk Birimi ÖRNEK-GİZLİ-5", "F");
      const inP = await thing(c, brain.id, "Örnek İnsanlar Birimi ÖRNEK-GİZLİ-6", "P");
      const draftThing = await thing(c, brain.id, "Örnek Taslak Birim ÖRNEK-GİZLİ-7", "N");
      const usThing = await thing(c, brain.id, "Örnek Bizim Birim ÖRNEK-GİZLİ-8", "Y");

      const room1 = await fact(c, brain.id, {
        about: open,
        short: "Örnek açık bir",
        question: null,
      });
      const room2 = await fact(c, brain.id, {
        about: open2,
        section: "D",
        short: "Örnek açık iki",
      });
      const rel = await fact(c, brain.id, { about: open, to: open2, short: "Örnek ilişki" });
      await fact(c, brain.id, { about: secretThing, short: "ÖRNEK-GİZLİ-1 seviye üç", stated: 3 });
      await fact(c, brain.id, { about: person, short: "ÖRNEK-GİZLİ-2 kişi bilgisi" });
      await fact(c, brain.id, { about: inH, section: "H", short: "ÖRNEK-GİZLİ-4 sorun" });
      await fact(c, brain.id, { about: inF, section: "F", short: "ÖRNEK-GİZLİ-5 uygunluk" });
      await fact(c, brain.id, { about: inP, section: "P", short: "ÖRNEK-GİZLİ-6 insanlar" });
      await fact(c, brain.id, {
        about: draftThing,
        section: "N",
        short: "ÖRNEK-GİZLİ-7 taslak",
        trust: "draft",
      });
      await fact(c, brain.id, {
        about: usThing,
        section: "Y",
        short: "ÖRNEK-GİZLİ-8 bizim",
        seen: "us",
      });
      await fact(c, brain.id, { about: open, short: "ÖRNEK-GİZLİ-9 öneri", state: "proposed" });
      await fact(c, brain.id, { about: open, short: "ÖRNEK-GİZLİ-10 eski", state: "superseded" });
      // The Map's rule says "level 2 or lower": a level-2 fact is shown.
      const two = await fact(c, brain.id, { about: open, short: "Örnek seviye iki", stated: 2 });

      await c.query(`update brain set card = $2::jsonb where id = $1`, [
        brain.id,
        JSON.stringify({
          title: "Örnek Başlık",
          tags: ["Örnek", "mobilya"],
          groups: [
            {
              key: "who",
              fields: [{ label: "Kim", value: "ÖRNEK-GİZLİ-11 kişi", state: "found" }],
            },
            {
              key: "shape",
              fields: [{ label: "Biçim", value: "Örnek şirket biçimi", state: "found" }],
            },
            { key: "what", fields: [{ label: "Ne yapar", value: null, state: null }] },
            {
              key: "run",
              fields: [{ label: "Nasıl çalışır", value: "Örnek işleyiş", state: "ours" }],
            },
          ],
          voice: { label: "Ses", value: "ÖRNEK-GİZLİ-12 ses", state: null },
          for_us: [{ label: "Bizim için", value: "ÖRNEK-GİZLİ-13 bizim" }],
        }),
      ]);
      const body = {
        lead: line("Örnek özet.", [room1]),
        notable: [
          line("Örnek öne çıkan.", [room1, room2]),
          line("Örnek seviye iki satırı.", [two]),
        ],
        people: [],
        changed: [line("Örnek değişen.", [rel])],
        gaps: [line("Örnek bulunamayan.", [room1])],
        next: [line("Örnek sıradaki.", [room2])],
      };
      const report = await room(c, brain.id, [room1, room2, rel, two], body);

      // A second Brain, with its own link, facts, things and card.
      const ot = await thing(c, other.id, "Örnek Öteki Birim ÖRNEK-GİZLİ-14", "B");
      const of = await fact(c, other.id, { about: ot, short: "ÖRNEK-GİZLİ-15 öteki bilgi" });
      await c.query("update brain set card = $2::jsonb where id = $1", [
        other.id,
        JSON.stringify({
          title: "ÖRNEK-GİZLİ-16 öteki kart",
          tags: [],
          groups: [
            { key: "shape", fields: [{ label: "Biçim", value: "ÖRNEK-GİZLİ-17", state: null }] },
          ],
        }),
      ]);
      const oReport = await room(c, other.id, [of], {
        lead: line("ÖRNEK-GİZLİ-18 öteki özet.", [of]),
        notable: [],
        people: [],
        changed: [],
        gaps: [],
        next: [],
      });
      return { body, report, oReport };
    });
    const l = await link(brain.id, w.report);
    const lo = await link(other.id, w.oReport);
    return { brain, other, l, lo, ...w };
  }

  it("holds none of the markers, and does hold what is for the room", async () => {
    const w = await world();
    const r = await page(w.l, w.l.code);
    expect(r.status).toBe(200);
    const text = JSON.stringify(r.json);
    for (let n = 1; n <= 18; n++)
      expect(text, `ÖRNEK-GİZLİ-${n}`).not.toContain(`ÖRNEK-GİZLİ-${n}`);
    expect(text).not.toContain("ÖRNEK-GİZLİ");
    const page_ = prospectPage.parse(r.json);
    expect(page_.report?.body).toEqual(w.body);
    expect(page_.map.things.map((t) => t.name).sort()).toEqual([
      "Örnek Açık Birim",
      "Örnek İkinci Birim",
    ]);
    // the shown areas only: not İnsanlar (P), Sorunlar (H), Uygunluk (F)
    expect(page_.map.sections.map((s) => s.code)).toEqual(["I", "B", "D", "N", "Y"]);
    expect(text).not.toMatch(/Sorunlar|Uygunluk|İnsanlar/);
    expect(page_.map.sections.find((s) => s.code === "B")?.claims).toBe(3); // room1, the tie and the level-two fact
    expect(page_.map.holes.every((x) => ["I", "B", "D", "N", "Y"].includes(x.section_code))).toBe(
      true,
    );
    // the card: shape, what and run, never who, voice or for_us
    expect(page_.card?.title).toBe("Örnek Başlık");
    expect(page_.card?.groups.map((g) => g.key)).toEqual(["shape", "what", "run"]);
    expect(page_.card?.groups[1]?.fields[0]?.value).toBeNull();
    expect(text).not.toMatch(/"who"|for_us|voice|Bizim için|"Ses"/);
    // one tie between the two listed things
    expect(page_.map.ties).toHaveLength(1);
  });

  it("the other Brain's link reads the other Brain, and none of the first one's markers", async () => {
    const w = await world();
    const r = await page(w.lo, w.lo.code);
    const text = JSON.stringify(r.json);
    expect(r.status).toBe(200);
    expect(text).toContain("Örnek Öteki Birim");
    expect(text).not.toContain("Örnek Açık Birim");
    expect(text).not.toContain("Örnek Başlık");
    // the other brain's own markers are in ITS room facts (levels 1) -- they are its own for-the-room words
    expect(prospectPage.parse(r.json).map.brain.slug).toBe(w.other.slug);
    // and the first Brain's link never reads the other's
    const first = JSON.stringify((await page(w.l, w.l.code)).json);
    expect(first).not.toContain("Öteki");
    // a link made for one Brain with the code of another's: nothing
    expect((await page({ token: w.l.token }, w.lo.code)).status).toBe(403);
  });

  it("a guest piece of work cannot read what the row rules keep back, also by asking for it", async () => {
    const w = await world();
    const pool = h.platform.guestDb as DbPool;
    const th = await nodeCrypto.sha256Hex(w.l.token);
    const ch = await nodeCrypto.sha256Hex(w.l.code);
    const rows = await guestWork(pool, th, ch, async (tx) => ({
      claims: await tx.query<{ short: string; section_code: string; sensitivity: number }>(
        "select short, section_code, sensitivity from claim",
      ),
      things: await tx.query<{ name: string }>("select name from thing"),
      records: await tx.query("select id from record"),
      brains: await tx.query<{ slug: string }>("select slug from brain"),
    }));
    expect(rows.claims.every((c) => c.sensitivity <= 2 && !/GİZLİ/.test(c.short))).toBe(true);
    expect(rows.claims.every((c) => ["I", "B", "D", "N", "Y"].includes(c.section_code))).toBe(true);
    expect(rows.things.map((t) => t.name).sort()).toEqual([
      "Örnek Açık Birim",
      "Örnek İkinci Birim",
    ]);
    expect(rows.brains).toEqual([{ slug: w.brain.slug }]);
    // ... and not with the wrong code
    const none = await guestWork(pool, th, await nodeCrypto.sha256Hex("not-the-code"), async (tx) =>
      tx.query("select id from claim"),
    );
    expect(none).toEqual([]);
    await expect(
      guestWork(pool, th, ch, (tx) => tx.query("select merged_into from thing")),
    ).rejects.toMatchObject({
      code: "42501",
    });
    await expect(
      guestWork(pool, th, ch, (tx) => tx.query("select * from thing")),
    ).rejects.toMatchObject({
      code: "42501",
    });
  });
});

describe("a checked identifier never leaves unmasked (T13)", () => {
  it("is masked in a card value, a thing's name and a report line", async () => {
    const brain = await madeBrain();
    const made = await ownerTx(async (c) => {
      const t = await thing(c, brain.id, "Örnek Birim ornek.kisi@example.com", "B");
      const f = await fact(c, brain.id, { about: t, short: "Örnek bilgi" });
      await c.query("update brain set card = $2::jsonb where id = $1", [
        brain.id,
        JSON.stringify({
          title: "Örnek Başlık ornek.baslik@example.com",
          tags: ["Ara: 0528 123 45 67"],
          groups: [
            {
              key: "shape",
              fields: [
                {
                  label: "IBAN TR140000000123456789012345",
                  value: "IBAN: TR14 0000 0001 2345 6789 0123 45",
                  state: null,
                },
                { label: "Telefon", value: "Ara: +90 528 123 45 67 yarın.", state: null },
                { label: "Posta", value: "ornek.can@example.com", state: null },
              ],
            },
          ],
        }),
      ]);
      const report = await room(c, brain.id, [f], {
        lead: line("Hesap TR140000000123456789012345 Örnek Ali.", [f]),
        notable: [line("Yazın: ornek.satis@example.com veya 0528 123 45 67", [f])],
        people: [],
        changed: [],
        gaps: [],
        next: [],
      });
      return report;
    });
    const l = await link(brain.id, made);
    const logs0 = h.logs.length;
    const r = await page(l, l.code);
    expect(r.status).toBe(200);
    const text = JSON.stringify(r.json);
    for (const raw of [
      "ornek.kisi@example.com",
      "ornek.baslik@example.com",
      "0528 123 45 67",
      "TR140000000123456789012345",
      "TR14 0000 0001 2345 6789 0123 45",
      "+90 528 123 45 67",
      "ornek.can@example.com",
      "ornek.satis@example.com",
    ]) {
      expect(text, raw).not.toContain(raw);
    }
    expect(text).toContain("•••");
    expect(text).toContain("Örnek Birim •••");
    // The page's ids are random, and 13 or more of their digits in groups split by dashes can pass the card check
    // (a Luhn sum): CI found one at offset 1184, 11 Dec. An id is no identifier of a person, so the ids are taken out
    // before the scan, and every other string is scanned as before.
    const withoutIds = text.replace(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
      "id",
    );
    expect(findIdentifiers(withoutIds, Number.POSITIVE_INFINITY)).toEqual([]);
    const body = prospectPage.parse(r.json);
    expect(body.card?.groups[0]?.fields[0]?.value).toBe("IBAN: •••");
    // the log says how many strings were masked, as a number, and shows no text
    const logged = h.logs.slice(logs0).join("\n");
    expect(logged).toMatch(/\d+ string\(s\) masked/);
    expect(logged).not.toMatch(/example\.com|TR14|0528/);
  });
});

describe("a fault and the log (T6, T24)", () => {
  it("a failing page call answers the bare code and logs /api/p/…, never the token, the code or the hash", async () => {
    const s = await simple();
    const logs: string[] = [];
    const real = h.platform.guestDb as DbPool;
    const th = await nodeCrypto.sha256Hex(s.l.token);
    const failing: DbPool = {
      connect: async () => {
        const client = await real.connect();
        const query = client.query.bind(client);
        return {
          query: (sql: string, v?: unknown[]) => {
            if (sql.includes("share_room_report")) {
              return Promise.reject(
                Object.assign(new Error(`boom for ${s.l.token} ${s.l.code} ${th}`), {
                  code: "XX000",
                }),
              );
            }
            return query(sql, v);
          },
          release: (d?: boolean) => client.release(d),
        } as DbClient;
      },
    };
    const f = harness(devSettings(email), { guestDb: failing, log: (l) => logs.push(l) });
    const r = await f.call(`/api/p/${s.l.token}/page`, { headers: { "x-share-code": s.l.code } });
    expect(r.status).toBe(500);
    expect(r.json).toEqual({ error: "server_error" });
    expectGuestHeaders(r.headers, "500");
    const all = [...logs, ...f.logs].join("\n");
    expect(all).toContain("/api/p/…/page");
    for (const secret of [s.l.token, s.l.code, th, await nodeCrypto.sha256Hex(s.l.code), "boom"]) {
      expect(all).not.toContain(secret);
    }
    await f.end();
  });

  it("no token, code or hash is in any log line of the whole run so far", async () => {
    const s = await simple();
    h.logs.length = 0;
    await unlock(s.l, "000000");
    await page(s.l, s.l.code);
    await page({ token: s.l.token.slice(1) }, s.l.code);
    const all = h.logs.join("\n");
    for (const secret of [s.l.token, s.l.code, await nodeCrypto.sha256Hex(s.l.token)]) {
      expect(all).not.toContain(secret);
    }
  });
});

describe("a guest read has a time limit, and the guest pool a size and a wait limit (review should-fix 1)", () => {
  /** The guest pool, with every statement that `pick` chooses replaced by `instead`. */
  const swapping = (pick: (sql: string) => boolean, instead: string): DbPool => ({
    connect: async () => {
      const client = await (h.platform.guestDb as DbPool).connect();
      const query = client.query.bind(client);
      return {
        query: (sql: string, v?: unknown[]) => (pick(sql) ? query(instead) : query(sql, v)),
        release: (d?: boolean) => client.release(d),
      } as DbClient;
    },
  });

  it("a guest transaction carries statement_timeout 3 s and lock_timeout 2 s, for itself only", async () => {
    const pool = h.platform.guestDb as DbPool;
    const inside = await guestWork(pool, "a".repeat(64), "b".repeat(64), (tx) =>
      tx.query<{ s: string; l: string }>(
        "select current_setting('statement_timeout') as s, current_setting('lock_timeout') as l",
      ),
    );
    expect(inside[0]).toEqual({ s: "3s", l: "2s" });
    const client = await pool.connect();
    try {
      const after = await client.query<{ s: string; l: string }>(
        "select current_setting('statement_timeout') as s, current_setting('lock_timeout') as l",
      );
      expect(after.rows[0]).toEqual({ s: "0", l: "0" });
    } finally {
      client.release();
    }
  });

  it("a slow statement is cut at 3 s and the page answers the bare 500 with the headers", async () => {
    const s = await simple();
    const logs: string[] = [];
    // The Map read stands in for a read that has gone slow: pg_sleep(30) through the guest pool.
    const slow = swapping((sql) => sql === MAP_SQL, "select pg_sleep(30)");
    const f = harness(devSettings(email), { guestDb: slow, log: (l) => logs.push(l) });
    const began = Date.now();
    const r = await f.call(`/api/p/${s.l.token}/page`, { headers: { "x-share-code": s.l.code } });
    const took = Date.now() - began;
    expect(r.status).toBe(500);
    expect(r.json).toEqual({ error: "server_error" });
    expectGuestHeaders(r.headers, "500 after a cut statement");
    expect(took).toBeGreaterThanOrEqual(2_900);
    expect(took).toBeLessThan(8_000);
    const all = [...logs, ...f.logs].join("\n");
    expect(all).toContain("57014"); // query_canceled, by statement_timeout
    expect(all).not.toContain(s.l.token);
    await f.end();
  }, 30_000);

  it("an unlock that waits for the link's row lock gives up after 2 s: 500, and no try is counted", async () => {
    const s = await simple();
    const logs: string[] = [];
    const f = harness(devSettings(email), { log: (l) => logs.push(l) });
    const holder = new pg.Client({ connectionString: OWNER_URL });
    await holder.connect();
    try {
      await holder.query("begin");
      await holder.query("set local hq.all_brains = 'on'");
      await holder.query("select id from share_link where id = $1 for update", [s.l.id]);
      const began = Date.now();
      const r = await f.call(`/api/p/${s.l.token}/unlock`, {
        method: "POST",
        body: { code: "000000" },
      });
      const took = Date.now() - began;
      expect(r.status).toBe(500);
      expect(r.json).toEqual({ error: "server_error" });
      expectGuestHeaders(r.headers, "500 after a lock wait");
      expect(took).toBeGreaterThanOrEqual(1_900);
      expect(took).toBeLessThan(6_000);
      expect([...logs, ...f.logs].join("\n")).toContain("55P03"); // lock_not_available
    } finally {
      await holder.query("rollback");
      await holder.end();
      await f.end();
    }
    expect((await linkRow(s.l.id)).tries).toBe(0);
  }, 30_000);

  it("the guest pool holds at most 4 connections and a request waits at most 5 s for one", async () => {
    expect(GUEST_POOL).toEqual({ max: 4, connectionTimeoutMillis: 5_000 });
    const s = await simple();
    const logs: string[] = [];
    const pool = guestPool(process.env.GUEST_DATABASE_URL as string, () => {});
    const f = harness(devSettings(email), { guestDb: pool, log: (l) => logs.push(l) });
    const held: DbClient[] = [];
    try {
      for (let i = 0; i < GUEST_POOL.max; i++) held.push(await pool.connect());
      const began = Date.now();
      const r = await f.call(`/api/p/${s.l.token}/page`, {
        headers: { "x-share-code": s.l.code },
      });
      const took = Date.now() - began;
      expect(r.status).toBe(500);
      expect(r.json).toEqual({ error: "server_error" });
      expectGuestHeaders(r.headers, "500 after the wait for a connection");
      expect(took).toBeGreaterThanOrEqual(4_900);
      expect(took).toBeLessThan(9_000);
      expect([...logs, ...f.logs].join("\n")).not.toContain(s.l.token);
    } finally {
      for (const c of held) c.release();
      await f.end();
      await pool.end();
    }
    // Nothing was counted: the request never reached the database.
    expect((await linkRow(s.l.id)).tries).toBe(0);
  }, 30_000);
});

describe("the Map read itself (review coulds 4 and 5)", () => {
  it("leaves people out by their kind, not only by their level", async () => {
    const brain = await madeBrain();
    const ids = await ownerTx(async (c) => {
      const person = await thing(c, brain.id, "Örnek Kişi Rolü", "B", "role");
      const org = await thing(c, brain.id, "Örnek Birim Kurum", "B");
      await fact(c, brain.id, { about: person, short: "Örnek kişi bilgisi" });
      await fact(c, brain.id, { about: org, short: "Örnek kurum bilgisi" });
      return { person, org };
    });
    // As the owner, who sees every row: only the read's own filter can leave the person out.
    const listed = async (people: string[]) =>
      ownerTx(async (c) => {
        const r = await c.query<{ things: { id: string; kind: string }[] }>(MAP_SQL, [
          brain.id,
          "company",
          40,
          50,
          people,
        ]);
        return (r.rows[0]?.things ?? []).map((t) => t.id);
      });
    expect(await listed([])).toContain(ids.person); // without the filter the person is there
    const out = await listed([...THING_KINDS_PERSON]);
    expect(out).toContain(ids.org);
    expect(out).not.toContain(ids.person);
  });

  it("a Map that does not parse answers the bare 500, and its log line holds no content", async () => {
    const s = await simple();
    const logs: string[] = [];
    const broken: DbPool = {
      connect: async () => {
        const client = await (h.platform.guestDb as DbPool).connect();
        const query = client.query.bind(client);
        return {
          query: async (sql: string, v?: unknown[]) => {
            const r = await query(sql, v);
            if (sql === MAP_SQL && r.rows[0]) r.rows[0].sections = "Örnek bozuk";
            return r;
          },
          release: (d?: boolean) => client.release(d),
        } as DbClient;
      },
    };
    const f = harness(devSettings(email), { guestDb: broken, log: (l) => logs.push(l) });
    const r = await f.call(`/api/p/${s.l.token}/page`, { headers: { "x-share-code": s.l.code } });
    expect(r.status).toBe(500);
    expect(r.json).toEqual({ error: "server_error" });
    expectGuestHeaders(r.headers, "500 for a Map that does not parse");
    const all = [...logs, ...f.logs].join("\n");
    expect(all).toContain(`guest page for link ${s.l.id}: the map has the wrong shape`);
    for (const content of ["Örnek", s.l.token, s.l.code, s.brain.name, s.brain.slug]) {
      expect(all).not.toContain(content);
    }
    await f.end();
  });
});

describe("the page call's statements are few (T21 and the scale)", () => {
  it("the second piece of work is begin, role, set_config, three reads, commit", async () => {
    const s = await simple();
    const pieces: string[][] = [];
    const real = h.platform.guestDb as DbPool;
    const counting: DbPool = {
      connect: async () => {
        const client = await real.connect();
        const mine: string[] = [];
        pieces.push(mine);
        const query = client.query.bind(client);
        return {
          query: (sql: string, v?: unknown[]) => {
            mine.push(sql);
            return query(sql, v);
          },
          release: (d?: boolean) => client.release(d),
        } as DbClient;
      },
    };
    const data = createGuestData(counting, nodeCrypto);
    const reply = await data.page(s.l.token, s.l.code, 100);
    expect(reply.answer).toBe("ok");
    expect(pieces).toHaveLength(2);
    expect(pieces[0]).toHaveLength(5); // begin, role, set_config, share_unlock, commit
    expect((pieces[1] as string[]).length).toBeLessThanOrEqual(8);
    // every statement of the guest door begins in hq_share and none names a Brain
    for (const sql of pieces.flat()) expect(sql).not.toMatch(/hq\.brain|set_config\('hq\.brain/);
  });
});
