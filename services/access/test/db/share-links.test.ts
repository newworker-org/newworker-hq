// Making and extending a share link (S4B), against the real database. Room editions are planted by the owner in the
// order the report guard allows (insert, links, set constraints immediate, freeze). Names start with "Örnek".

import { createHash } from "node:crypto";
import { extendReply, linkReply } from "@hq/contracts";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeLink } from "../../src/data/share-links.js";
import type { DbPool } from "../../src/platform/types.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, OWNER_URL, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
let h: ReturnType<typeof harness>;
let personId: string;

beforeAll(async () => {
  h = harness(devSettings(email));
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
  personId = (
    await asOwner<{ id: string }>("select id::text from person where email = $1", [email])
  )[0]?.id as string;
});
afterAll(() => h.end());

type Brain = { id: string; slug: string };
async function madeBrain(): Promise<Brain> {
  const reply = await h.call("/api/brains", {
    method: "POST",
    body: { name: `Örnek Bağlantı ${unique("x")}`, kind: "company" },
  });
  expect(reply.status).toBe(201);
  return (reply.json as { brain: Brain }).brain;
}

/** A report; with `room` and `freeze` a frozen room edition citing one live room fact. */
async function plantReport(
  brainId: string,
  o: { room: boolean; freeze: boolean; edition?: number } = { room: true, freeze: true },
): Promise<string> {
  const c = new pg.Client({ connectionString: OWNER_URL });
  await c.connect();
  try {
    await c.query("begin");
    await c.query("set local hq.all_brains = 'on'");
    const claim = (
      await c.query<{ id: string }>(
        `insert into claim (brain_id, kind, section_code, short, body, origin, seen_by, state, trust, check_verdict,
                            checked_by_worker, checked_at)
         values ($1, 'fact', 'B', 'Örnek kısa', 'Örnek cümle.', 'hand', 'room', 'live', 'checked', 'holds', 'checker', now())
         returning id`,
        [brainId],
      )
    ).rows[0] as { id: string };
    const line = { text: "Örnek özet.", claims: [claim.id] };
    const body = { lead: line, highlights: [], people: [], gaps: [], next: [] };
    const report = (
      await c.query<{ id: string }>(
        `insert into report (brain_id, scope, scope_key, edition, room, body, sensitivity, written_by)
         values ($1, 'brain', '', $2, $3, $4::jsonb, 1, 'reporter') returning id`,
        [brainId, o.edition ?? 1, o.room, JSON.stringify(body)],
      )
    ).rows[0] as { id: string };
    await c.query(
      "insert into report_claim (report_id, brain_id, claim_id, used) values ($1, $2, $3, true)",
      [report.id, brainId, claim.id],
    );
    await c.query("set constraints report_cites_linked immediate");
    if (o.freeze) await c.query("update report set frozen = true where id = $1", [report.id]);
    await c.query("commit");
    return report.id;
  } finally {
    await c.end();
  }
}

const make = (slug: string, body: unknown, extra: Record<string, string> = {}) =>
  h.call(`/api/brains/${slug}/links`, { method: "POST", body, headers: extra });
const made = (reply: { json: unknown }) => linkReply.parse(reply.json);
const rowOf = async (id: string) =>
  (
    await asOwner<{
      token_sha256: string;
      code_sha256: string;
      allow_flags: boolean;
      allow_answers: boolean;
      sections: string[];
      secs: number;
      left: number;
    }>(
      `select token_sha256, code_sha256, allow_flags, allow_answers, sections, 0 as secs,
              extract(epoch from expires_at - now())::float as left
         from share_link where id = $1`,
      [id],
    )
  )[0];
const DAY = 86400;

describe("POST /api/brains/:slug/links", () => {
  it("makes a link: path, six-digit code, hashes only, read only, five days, default sections", async () => {
    const b = await madeBrain();
    const report = await plantReport(b.id);
    const reply = await make(b.slug, { report_id: report });
    expect(reply.status, JSON.stringify(reply.json)).toBe(201);
    expect(reply.headers.get("cache-control")).toBe("no-store");
    const out = made(reply);
    expect(out.path).toMatch(/^\/p\/[A-Za-z0-9_-]{43}$/);
    expect(out.code).toMatch(/^\d{6}$/);
    expect(out.link).toMatchObject({
      report_id: report,
      revoked_at: null,
      locked: false,
      tries: 0,
    });
    const token = out.path.slice(3);
    const row = await rowOf(out.link.id);
    // T4: only the hashes are stored.
    expect(row?.token_sha256).toBe(sha(token));
    expect(row?.code_sha256).toBe(sha(out.code));
    expect(row?.allow_flags).toBe(false);
    expect(row?.allow_answers).toBe(true); // task F5.7: a new link takes questions
    expect(Math.abs((row?.left as number) - 5 * DAY)).toBeLessThan(60);
    const kind = await asOwner<{ code: string }>(
      "select code from section where brain_kind = 'company' and not us_only order by pos",
    );
    expect(out.link.sections).toEqual(kind.map((k) => k.code));
    expect(out.link.sections).not.toContain("H");
    // T4: nowhere in the row, the audit line or the logs.
    const audit = await asOwner<{
      action: string;
      object: string;
      detail: Record<string, unknown>;
    }>("select action, object, detail from audit where object = $1", [`share_link:${out.link.id}`]);
    expect(audit).toHaveLength(1);
    expect(audit[0]?.action).toBe("share_link.make");
    expect(audit[0]?.detail).toEqual({ report_id: report, days: 5, sections: kind.length });
    const everything = JSON.stringify(audit) + h.logs.join("\n");
    expect(everything).not.toContain(token);
    expect(everything).not.toContain(`"${out.code}"`);
    expect(everything).not.toContain(sha(out.code));
  });

  it("T4 after use: once made, unlocked and read, the code, the token and their hashes are in no log line, no audit row and no step row", async () => {
    const b = await madeBrain();
    const report = await plantReport(b.id);
    const out = made(await make(b.slug, { report_id: report }));
    const token = out.path.slice(3);
    // The guest uses the link: a wrong code, the right one, then the page.
    expect(
      (
        await h.call(`/api/p/${token}/unlock`, {
          method: "POST",
          body: { code: "000000" === out.code ? "111111" : "000000" },
        })
      ).status,
    ).toBe(403);
    expect(
      (await h.call(`/api/p/${token}/unlock`, { method: "POST", body: { code: out.code } })).status,
    ).toBe(200);
    expect(
      (await h.call(`/api/p/${token}/page`, { headers: { "x-share-code": out.code } })).status,
    ).toBe(200);
    // And the founder extends it, which writes the database's own audit line.
    expect((await h.call(`/api/links/${out.link.id}/extend`, { method: "POST" })).status).toBe(200);

    // Every audit row and every step row the database holds, whole, and every log line captured.
    const audit = await asOwner<{ row: unknown }>("select row_to_json(a) as row from audit a");
    const steps = await asOwner<{ row: unknown }>("select row_to_json(s) as row from run_step s");
    expect(audit.length).toBeGreaterThan(0);
    const places: [string, string][] = [
      ["log", h.logs.join("\n")],
      ["audit", JSON.stringify(audit)],
      ["step", JSON.stringify(steps)],
    ];
    // The bare code, also grouped as the screen shows it ("123 456"), standing alone: a six-digit run
    // inside a longer run of letters or digits (an id), or in a decimal number (after a "." as the
    // microseconds of a stored time, "10:15:42.123456+00:00", or before ".5"), is not the code. A plain
    // full stop after it ("kod 123 456.") still counts.
    const bare = new RegExp(
      `(?<![0-9A-Za-z.])(${out.code}|${out.code.slice(0, 3)} ${out.code.slice(3)})(?![0-9A-Za-z]|\\.[0-9])`,
    );
    // The match itself: a stored time whose microseconds are the code is not a leak; the code alone is.
    expect(`"2026-12-08T10:15:42.${out.code}+00:00"`).not.toMatch(bare);
    expect(`${out.code}.5`).not.toMatch(bare);
    expect(`"code": "${out.code}"`).toMatch(bare);
    expect(`kod ${out.code.slice(0, 3)} ${out.code.slice(3)}.`).toMatch(bare);
    for (const [where, text] of places) {
      expect(text, where).not.toMatch(bare);
      expect(text, where).not.toContain(token);
      expect(text, where).not.toContain(sha(token));
      expect(text, where).not.toContain(sha(out.code));
      // Nor a shortened hash (its first 16 letters), in either case.
      expect(text.toLowerCase(), where).not.toContain(sha(token).slice(0, 16));
      expect(text.toLowerCase(), where).not.toContain(sha(out.code).slice(0, 16));
    }
  });

  it("days: 1 is one day; two links for one edition differ in token and code", async () => {
    const b = await madeBrain();
    const report = await plantReport(b.id);
    const one = made(await make(b.slug, { report_id: report, days: 1 }));
    expect(Math.abs(((await rowOf(one.link.id))?.left as number) - DAY)).toBeLessThan(60);
    const two = made(await make(b.slug, { report_id: report }));
    expect(two.path).not.toBe(one.path);
    expect(one.link.id).not.toBe(two.link.id);
    // The codes are six digits and drawn apart; a clash of two is possible (1 in 10^6), so only the hashes' rows differ.
    const a = await rowOf(one.link.id);
    const c = await rowOf(two.link.id);
    expect(a?.token_sha256).not.toBe(c?.token_sha256);
  });

  it("sections given: kept in order; one of ours only, an unknown letter or none is 400", async () => {
    const b = await madeBrain();
    const report = await plantReport(b.id);
    const ok = await make(b.slug, { report_id: report, sections: ["P", "B", "B"] });
    expect(made(ok).link.sections).toEqual(["P", "B"]);
    for (const sections of [["H"], ["Q"], ["B", "F"], []]) {
      const r = await make(b.slug, { report_id: report, sections });
      expect(r.status, JSON.stringify(sections)).toBe(400);
    }
    expect((await make(b.slug, { report_id: report, days: 31 })).status).toBe(400);
    expect((await make(b.slug, { report_id: report, days: 0 })).status).toBe(400);
    expect((await make(b.slug, { nothing: 1 })).status).toBe(400);
  });

  it("T17: a draft room edition, an ordinary edition and another Brain's report are refused", async () => {
    const b = await madeBrain();
    const other = await madeBrain();
    const draft = await plantReport(b.id, { room: true, freeze: false, edition: 1 });
    const ordinary = await plantReport(b.id, { room: false, freeze: true, edition: 2 });
    const elsewhere = await plantReport(other.id);
    expect((await make(b.slug, { report_id: draft })).status).toBe(400);
    expect((await make(b.slug, { report_id: ordinary })).status).toBe(400);
    expect((await make(b.slug, { report_id: elsewhere })).status).toBe(404);
    expect((await make(b.slug, { report_id: "00000000-0000-4000-8000-000000000000" })).status).toBe(
      404,
    );
    const count = await asOwner<{ n: number }>(
      "select count(*)::int as n from share_link where brain_id = $1",
      [b.id],
      true,
    );
    expect(count[0]?.n).toBe(0);
  });

  it("an unknown Brain is 404, an archived one is 409 brain_archived", async () => {
    expect(
      (
        await make("ornek-yok-boyle-bir-beyin", {
          report_id: "00000000-0000-4000-8000-000000000000",
        })
      ).status,
    ).toBe(404);
    const b = await madeBrain();
    const report = await plantReport(b.id);
    await asOwner("update brain set life = 'archived' where id = $1", [b.id], true);
    const r = await make(b.slug, { report_id: report });
    expect(r.status).toBe(409);
    expect(r.json).toEqual({ error: "brain_archived" });
  });

  it("not signed in is 401; from another site is 403 cross_site and nothing is made", async () => {
    const b = await madeBrain();
    const report = await plantReport(b.id);
    const none = harness({ env: "development", access: null, devSignInEmail: null, robot: null });
    try {
      const r = await none.call(`/api/brains/${b.slug}/links`, {
        method: "POST",
        body: { report_id: report },
      });
      expect(r.status).toBe(401);
    } finally {
      await none.end();
    }
    const cross = await make(b.slug, { report_id: report }, { "sec-fetch-site": "cross-site" });
    expect(cross.status).toBe(403);
    expect(cross.json).toEqual({ error: "cross_site" });
    const n = await asOwner<{ n: number }>(
      "select count(*)::int as n from share_link where brain_id = $1",
      [b.id],
      true,
    );
    expect(n[0]?.n).toBe(0);
  });
});

describe("POST /api/links/:id/extend", () => {
  const extend = (id: string) => h.call(`/api/links/${id}/extend`, { method: "POST" });

  it("five days further, same address and code, with the database's audit line", async () => {
    const b = await madeBrain();
    const out = made(await make(b.slug, { report_id: await plantReport(b.id) }));
    const before = await rowOf(out.link.id);
    const r = await extend(out.link.id);
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const got = extendReply.parse(r.json);
    expect(
      new Date(got.expires_at).getTime() - new Date(out.link.expires_at).getTime(),
    ).toBeCloseTo(5 * DAY * 1000, -3);
    const after = await rowOf(out.link.id);
    expect(after?.token_sha256).toBe(before?.token_sha256);
    expect(after?.code_sha256).toBe(before?.code_sha256);
    const audit = await asOwner<{ detail: Record<string, string> }>(
      "select detail from audit where action = 'share_link.extend' and object = $1",
      [`share_link:${out.link.id}`],
    );
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit)).not.toContain(sha(out.code));
  });

  it("an expired link is extended to now + 5 days", async () => {
    const b = await madeBrain();
    const out = made(await make(b.slug, { report_id: await plantReport(b.id) }));
    await asOwner(
      "update share_link set expires_at = now() - interval '2 days' where id = $1",
      [out.link.id],
      true,
    );
    const r = await extend(out.link.id);
    expect(r.status).toBe(200);
    expect(Math.abs(((await rowOf(out.link.id))?.left as number) - 5 * DAY)).toBeLessThan(60);
  });

  it("revoked is 409 already_decided; unknown and not a uuid are 404; signed out 401; cross-site 403", async () => {
    const b = await madeBrain();
    const out = made(await make(b.slug, { report_id: await plantReport(b.id) }));
    await asOwner("update share_link set revoked_at = now() where id = $1", [out.link.id], true);
    const r = await extend(out.link.id);
    expect(r.status).toBe(409);
    expect(r.json).toEqual({ error: "already_decided" });
    expect((await extend("00000000-0000-4000-8000-000000000000")).status).toBe(404);
    expect((await extend("not-a-uuid")).status).toBe(404);
    const cross = await h.call(`/api/links/${out.link.id}/extend`, {
      method: "POST",
      headers: { "sec-fetch-site": "cross-site" },
    });
    expect(cross.status).toBe(403);
    const none = harness({ env: "development", access: null, devSignInEmail: null, robot: null });
    try {
      expect((await none.call(`/api/links/${out.link.id}/extend`, { method: "POST" })).status).toBe(
        401,
      );
    } finally {
      await none.end();
    }
  });
});

describe("at scale", () => {
  it("a Brain with 10,000 links and 1,000 editions: makeLink in at most 6 statements, under 50 ms", async () => {
    const b = await madeBrain();
    const report = await plantReport(b.id);
    await asOwner(
      `insert into share_link (brain_id, token_sha256, code_sha256, sections, allow_flags, allow_answers, expires_at, report_id)
       select $1, md5(g::text) || md5(g::text || 'k'), md5(g::text), array['B'], false, false, now() + interval '5 days', $2
         from generate_series(1, 10000) g`,
      [b.id, report],
      true,
    );
    await asOwner(
      `insert into report (brain_id, scope, scope_key, edition, room, body, sensitivity, written_by)
       select $1, 'brain', '', g + 10, false, '{"lead":null}'::jsonb, 1, 'reporter' from generate_series(1, 1000) g`,
      [b.id],
      true,
    );
    let statements = 0;
    const pool: DbPool = {
      connect: async () => {
        const client = await h.platform.db.connect();
        return {
          query: ((...args: Parameters<typeof client.query>) => {
            statements++;
            return client.query(...args);
          }) as typeof client.query,
          release: client.release.bind(client),
        } as Awaited<ReturnType<DbPool["connect"]>>;
      },
    } as DbPool;
    const started = performance.now();
    const out = await makeLink(pool, b.slug, {
      reportId: report,
      sections: null,
      days: 5,
      personId,
      tokenHash: sha("t-scale"),
      codeHash: sha("c-scale"),
      madeFor: null,
    });
    const ms = performance.now() - started;
    console.log(
      `makeLink at scale: ${statements} statements (incl. begin, role, commit), ${ms.toFixed(1)} ms`,
    );
    expect("link" in out).toBe(true);
    // begin, set role, brain, name brain, report+sections, insert, audit, reset brain, commit: 4 are the frame.
    expect(statements - 4).toBeLessThanOrEqual(6);
    expect(ms).toBeLessThan(50);
  });
});
