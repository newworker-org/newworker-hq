// Contract line F5.6, Paylaşım's "Kim ne gördü" (migration 0081): a visitor's page notes which part stood in view, and
// the founder reads the Brain's last five openings. Against the real database, through the real guest pool.
// Names start with "Örnek".

import { randomInt } from "node:crypto";
import { linksReply, linksSeenReply } from "@hq/contracts";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { nodeCrypto } from "../../src/platform/node.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, OWNER_URL, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;

beforeAll(async () => {
  h = harness(devSettings(email));
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
});
afterAll(() => h.end());

type Brain = { id: string; slug: string };
async function madeBrain(): Promise<Brain> {
  const reply = await h.call("/api/brains", {
    method: "POST",
    body: { name: `Örnek Gören ${unique("x")}`, kind: "company" },
  });
  expect(reply.status, JSON.stringify(reply.json)).toBe(201);
  return (reply.json as { brain: Brain }).brain;
}

/** A frozen room edition citing one live room fact, and a card, as the owner. */
async function plant(brainId: string, o: { card: boolean }): Promise<string> {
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
    const body = { lead: line, notable: [], people: [], changed: [], gaps: [], next: [] };
    const report = (
      await c.query<{ id: string }>(
        `insert into report (brain_id, scope, scope_key, edition, room, body, sensitivity, written_by)
         values ($1, 'brain', '', 1, true, $2::jsonb, 1, 'reporter') returning id`,
        [brainId, JSON.stringify(body)],
      )
    ).rows[0] as { id: string };
    await c.query(
      "insert into report_claim (report_id, brain_id, claim_id, used) values ($1, $2, $3, true)",
      [report.id, brainId, claim.id],
    );
    await c.query("set constraints report_cites_linked immediate");
    await c.query("update report set frozen = true where id = $1", [report.id]);
    if (o.card) {
      await c.query("update brain set card = $2::jsonb where id = $1", [
        brainId,
        JSON.stringify({
          title: "Örnek Başlık",
          tags: ["Örnek"],
          groups: [
            {
              key: "shape",
              fields: [{ label: "Biçim", value: "Örnek biçim", state: "found" }],
            },
          ],
        }),
      ]);
    }
    await c.query("commit");
    return report.id;
  } finally {
    await c.end();
  }
}

type Made = { id: string; token: string; code: string };
async function link(
  brainId: string,
  reportId: string | null,
  o: { madeFor?: string; locked?: boolean } = {},
): Promise<Made> {
  const token = nodeCrypto.randomToken();
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const rows = await asOwner<{ id: string }>(
    `insert into share_link (brain_id, token_sha256, code_sha256, sections, expires_at, report_id, made_for, locked_at)
     values ($1, $2, $3, array['B'], now() + interval '5 days', $4, $5, case when $6 then now() end)
     returning id`,
    [
      brainId,
      await nodeCrypto.sha256Hex(token),
      await nodeCrypto.sha256Hex(code),
      reportId,
      o.madeFor ?? null,
      o.locked ?? false,
    ],
    true,
  );
  return { id: (rows[0] as { id: string }).id, token, code };
}

const seen = (l: { token: string }, code: string | null, body: unknown) =>
  h.call(`/api/p/${l.token}/seen`, {
    method: "POST",
    body,
    headers: code === null ? {} : { "x-share-code": code },
  });
const rows = (linkId: string) =>
  asOwner<{ part: string | null; seconds: number | null }>(
    "select part, seconds from share_open where link_id = $1 order by at",
    [linkId],
    true,
  );
/** The moment of a link's newest row of a part, in ms. */
const at = async (linkId: string, part: string) =>
  Number(
    (
      await asOwner<{ ms: string }>(
        "select (extract(epoch from max(at)) * 1000)::text as ms from share_open where link_id = $1 and part = $2",
        [linkId, part],
        true,
      )
    )[0]?.ms,
  );
/**
 * clearOfMinuteEnd may wait up to 6 s (from second 55 to the next minute) before the test's own work starts, past the
 * 5 s default: one run in twelve timed out in CI. The tests that wait get this much.
 */
const MINUTE_WAIT = 20_000;
/** Waits until the database's clock is clear of the last 5 s of its minute, so two quick notes fall in one minute. */
async function clearOfMinuteEnd() {
  for (;;) {
    const r = await asOwner<{ s: string }>("select extract(second from now())::text as s");
    if (Number(r[0]?.s) < 55) return;
    await new Promise((done) => setTimeout(done, 1000));
  }
}
const tries = async (linkId: string) =>
  (
    await asOwner<{ tries: number }>("select tries from share_link where id = $1", [linkId], true)
  )[0]?.tries;

describe("contract line F5.6: POST /api/p/:token/seen", () => {
  it("a right code writes one row with the part and its seconds, and answers ok", async () => {
    const b = await madeBrain();
    const report = await plant(b.id, { card: true });
    const l = await link(b.id, report);
    for (const [part, seconds] of [
      ["map", 42],
      ["report", undefined],
      ["card", 0],
    ] as const) {
      const r = await seen(l, l.code, seconds === undefined ? { part } : { part, seconds });
      expect(r.status, `${part}: ${JSON.stringify(r.json)}`).toBe(200);
      expect(r.json).toEqual({ ok: true });
    }
    expect(await rows(l.id)).toEqual([
      { part: "map", seconds: 42 },
      { part: "report", seconds: null },
      { part: "card", seconds: 0 },
    ]);
  });

  it(
    "F7.6 (0084): the same part a second time in the minute keeps one row, moved to the newest note and its seconds",
    async () => {
      const b = await madeBrain();
      const report = await plant(b.id, { card: false });
      const l = await link(b.id, report);
      await clearOfMinuteEnd();
      expect((await seen(l, l.code, { part: "map" })).status).toBe(200);
      const first = await at(l.id, "map");
      expect((await seen(l, l.code, { part: "map", seconds: 9 })).status).toBe(200);
      expect((await seen(l, l.code, { part: "report" })).status).toBe(200);
      expect(await rows(l.id)).toEqual([
        { part: "map", seconds: 9 },
        { part: "report", seconds: null },
      ]);
      expect(await at(l.id, "map")).toBeGreaterThan(first);
      // A note with no seconds keeps the ones the minute's row has.
      expect((await seen(l, l.code, { part: "map" })).status).toBe(200);
      expect((await rows(l.id)).filter((r) => r.part === "map")).toEqual([
        { part: "map", seconds: 9 },
      ]);
    },
    MINUTE_WAIT,
  );

  it(
    "F7.6 (0084): a note in the next minute adds a row of its own; the earlier minute keeps its newest",
    async () => {
      const b = await madeBrain();
      const report = await plant(b.id, { card: false });
      const l = await link(b.id, report);
      await clearOfMinuteEnd();
      expect((await seen(l, l.code, { part: "map", seconds: 20 })).status).toBe(200);
      // That note was in the minute before.
      await asOwner(
        "update share_open set at = at - interval '1 minute' where link_id = $1",
        [l.id],
        true,
      );
      expect((await seen(l, l.code, { part: "map", seconds: 4 })).status).toBe(200);
      expect(await rows(l.id)).toEqual([
        { part: "map", seconds: 20 },
        { part: "map", seconds: 4 },
      ]);
    },
    MINUTE_WAIT,
  );

  it("a wrong code counts one try and writes nothing; no code counts as a wrong one", async () => {
    const b = await madeBrain();
    const report = await plant(b.id, { card: false });
    const l = await link(b.id, report);
    const wrong = l.code === "000000" ? "111111" : "000000";
    const r = await seen(l, wrong, { part: "map" });
    expect(r.status).toBe(403);
    expect(r.json).toEqual({ error: "wrong_code" });
    const none = await seen(l, null, { part: "map" });
    expect(none.status).toBe(403);
    expect(await tries(l.id)).toBe(2);
    expect(await rows(l.id)).toEqual([]);
  });

  it("a locked link is 423 and a token nobody holds is 404; neither writes", async () => {
    const b = await madeBrain();
    const report = await plant(b.id, { card: false });
    const l = await link(b.id, report, { locked: true });
    const r = await seen(l, l.code, { part: "map" });
    expect(r.status).toBe(423);
    expect(r.json).toEqual({ error: "locked" });
    const stranger = await seen({ token: nodeCrypto.randomToken() }, l.code, { part: "map" });
    expect(stranger.status).toBe(404);
    expect(await rows(l.id)).toEqual([]);
  });

  it("a part the link does not show is 400: no report on the link, no card on the Brain, questions (not built)", async () => {
    const b = await madeBrain();
    await plant(b.id, { card: false });
    const l = await link(b.id, null);
    for (const part of ["report", "card", "questions"]) {
      const r = await seen(l, l.code, { part });
      expect(r.status, part).toBe(400);
      expect(r.json).toEqual({ error: "bad_request" });
    }
    expect(await rows(l.id)).toEqual([]);
  });

  it("a bad body is 400 before any try is counted: unknown part, seconds out of a day, a fraction, another key, no JSON", async () => {
    const b = await madeBrain();
    const report = await plant(b.id, { card: false });
    const l = await link(b.id, report);
    for (const body of [
      { part: "people" },
      { part: "map", seconds: -1 },
      { part: "map", seconds: 86401 },
      { part: "map", seconds: 1.5 },
      { part: "map", note: "Örnek" },
      {},
    ]) {
      const r = await seen(l, "000000", body);
      expect(r.status, JSON.stringify(body)).toBe(400);
    }
    const raw = await h.call(`/api/p/${l.token}/seen`, {
      method: "POST",
      rawBody: "{",
      headers: { "x-share-code": l.code },
    });
    expect(raw.status).toBe(400);
    const big = await seen(l, l.code, { part: "map", pad: "x".repeat(2000) });
    expect(big.status).toBe(400);
    expect(await tries(l.id)).toBe(0);
    expect(await rows(l.id)).toEqual([]);
  });

  it("a part noted in a minute does not hold back the page open of that minute, nor another part", async () => {
    const b = await madeBrain();
    const report = await plant(b.id, { card: false });
    const l = await link(b.id, report);
    expect((await seen(l, l.code, { part: "map", seconds: 3 })).status).toBe(200);
    const page = await h.call(`/api/p/${l.token}/page`, { headers: { "x-share-code": l.code } });
    expect(page.status).toBe(200);
    expect((await seen(l, l.code, { part: "report", seconds: 4 })).status).toBe(200);
    expect(await rows(l.id)).toEqual([
      { part: "map", seconds: 3 },
      { part: null, seconds: null },
      { part: "report", seconds: 4 },
    ]);
  });
});

describe("contract line F5.6: the opens count only page opens; GET links/seen", () => {
  it("GET links counts only rows with no part", async () => {
    const b = await madeBrain();
    const report = await plant(b.id, { card: false });
    const l = await link(b.id, report);
    const page = await h.call(`/api/p/${l.token}/page`, { headers: { "x-share-code": l.code } });
    expect(page.status).toBe(200);
    expect((await seen(l, l.code, { part: "map", seconds: 30 })).status).toBe(200);
    expect((await seen(l, l.code, { part: "report", seconds: 12 })).status).toBe(200);
    const listed = await h.call(`/api/brains/${b.slug}/links`);
    const one = linksReply.parse(listed.json).links.find((x) => x.id === l.id);
    expect(one?.opens).toBe(1);
    expect(one?.last_opened_at).not.toBeNull();
  });

  it("gives the Brain's last five, newest first, across its links, with who each link was made for", async () => {
    const b = await madeBrain();
    const report = await plant(b.id, { card: true });
    const a = await link(b.id, report, { madeFor: "Örnek Alıcı" });
    const c = await link(b.id, report);
    const other = await madeBrain();
    const elsewhere = await link(other.id, await plant(other.id, { card: false }));
    // Seven rows with times one minute apart, written as the owner so their order is known.
    const plan: [string, string | null, number | null][] = [
      [a.id, null, null],
      [a.id, "map", 60],
      [c.id, null, null],
      [a.id, "report", 20],
      [c.id, "map", 5],
      [a.id, "card", 7],
      [c.id, null, null],
    ];
    for (const [i, [id, part, seconds]] of plan.entries()) {
      await asOwner(
        "insert into share_open (link_id, at, part, seconds) values ($1, now() - ($2 || ' minutes')::interval, $3, $4)",
        [id, String(plan.length - i), part, seconds],
        true,
      );
    }
    await asOwner("insert into share_open (link_id) values ($1)", [elsewhere.id], true);

    const reply = await h.call(`/api/brains/${b.slug}/links/seen`);
    expect(reply.status, JSON.stringify(reply.json)).toBe(200);
    const got = linksSeenReply.parse(reply.json).seen;
    expect(got.map((s) => [s.link_id, s.made_for, s.kind, s.part, s.seconds])).toEqual([
      [c.id, null, "open", null, null],
      [a.id, "Örnek Alıcı", "part", "card", 7],
      [c.id, null, "part", "map", 5],
      [a.id, "Örnek Alıcı", "part", "report", 20],
      [c.id, null, "open", null, null],
    ]);
    const times = got.map((s) => Date.parse(s.at));
    expect([...times].sort((x, y) => y - x)).toEqual(times);
  });

  it("two openings of the same moment come in the same order on every read", async () => {
    const b = await madeBrain();
    const report = await plant(b.id, { card: false });
    const made = [];
    for (let i = 0; i < 6; i++) made.push(await link(b.id, report));
    const at = "2026-12-13T12:00:00Z";
    for (const l of made) {
      await asOwner("insert into share_open (link_id, at) values ($1, $2)", [l.id, at], true);
    }
    const read = async () =>
      linksSeenReply
        .parse((await h.call(`/api/brains/${b.slug}/links/seen`)).json)
        .seen.map((s) => s.link_id);
    const first = await read();
    expect(first).toHaveLength(5);
    expect(first).toEqual([...first].sort());
    expect(await read()).toEqual(first);
  });

  it("our Onlar view (a customer's face) cannot read it", async () => {
    const b = await madeBrain();
    const r = await h.call(`/api/brains/${b.slug}/links/seen`, {
      headers: { "x-hq-view": "owner" },
    });
    expect(r.status).toBe(403);
  });

  it("a Brain with no openings gives none; no such Brain is 404", async () => {
    const b = await madeBrain();
    const empty = await h.call(`/api/brains/${b.slug}/links/seen`);
    expect(empty.status).toBe(200);
    expect(empty.json).toEqual({ seen: [] });
    const missing = await h.call(`/api/brains/${unique("ornek-yok")}/links/seen`);
    expect(missing.status).toBe(404);
  });
});
