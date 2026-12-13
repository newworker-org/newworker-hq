// Contract line F5.5, Paylaşım's "Kimin için" (migration 0080): a link made for someone, against the real database.
// The "for whom" is a prospect's name, Brain data: it is in the list and the reply to making a link, and never in the
// guest's page, an audit line or a log line. Names start with "Örnek".

import { linkReply, linksReply } from "@hq/contracts";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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

const make = (slug: string, body: unknown) =>
  h.call(`/api/brains/${slug}/links`, { method: "POST", body });
const list = async (slug: string) => {
  const reply = await h.call(`/api/brains/${slug}/links`);
  expect(reply.status).toBe(200);
  return linksReply.parse(reply.json).links;
};
const stored = async (id: string) =>
  (
    await asOwner<{ made_for: string | null }>("select made_for from share_link where id = $1", [
      id,
    ])
  )[0]?.made_for;

describe("contract line F5.5: who a share link was made for", () => {
  it("made with a name: trimmed, in the reply, stored, and in the list; made without one: null", async () => {
    const b = await madeBrain();
    const report = await plantReport(b.id);
    const withName = await make(b.slug, {
      report_id: report,
      made_for: "  Örnek Alıcı A.Ş.  ",
      days: 3,
    });
    expect(withName.status, JSON.stringify(withName.json)).toBe(201);
    const one = linkReply.parse(withName.json);
    expect(one.link.made_for).toBe("Örnek Alıcı A.Ş.");
    expect(await stored(one.link.id)).toBe("Örnek Alıcı A.Ş.");

    const without = await make(b.slug, { report_id: report });
    expect(without.status).toBe(201);
    const two = linkReply.parse(without.json);
    expect(two.link.made_for).toBeNull();
    expect(await stored(two.link.id)).toBeNull();

    const links = await list(b.slug);
    expect(links.map((l) => [l.id, l.made_for])).toEqual([
      [two.link.id, null],
      [one.link.id, "Örnek Alıcı A.Ş."],
    ]);
  });

  it("80 characters is taken; empty, blank, 81 characters, a control character or not a string is 400 and nothing is made", async () => {
    const b = await madeBrain();
    const report = await plantReport(b.id);
    const longest = `Örnek ${"x".repeat(74)}`;
    expect(longest).toHaveLength(80);
    const ok = await make(b.slug, { report_id: report, made_for: longest });
    expect(ok.status).toBe(201);
    for (const made_for of ["", "   ", `${longest}y`, "Örnek\nAlıcı", "Örnek\u0007", 12, null]) {
      const reply = await make(b.slug, { report_id: report, made_for });
      expect(reply.status, JSON.stringify(made_for)).toBe(400);
      expect(reply.json).toEqual({ error: "bad_request" });
    }
    expect(await list(b.slug)).toHaveLength(1);
  });

  it("the guest's page does not carry it, and no audit line or log line names it", async () => {
    const b = await madeBrain();
    const report = await plantReport(b.id);
    const name = `Örnek Gizli Alıcı ${unique("p")}`;
    const out = linkReply.parse((await make(b.slug, { report_id: report, made_for: name })).json);
    const token = out.path.slice(3);
    expect(
      (await h.call(`/api/p/${token}/unlock`, { method: "POST", body: { code: out.code } })).status,
    ).toBe(200);
    const page = await h.call(`/api/p/${token}/page`, { headers: { "x-share-code": out.code } });
    expect(page.status).toBe(200);
    expect(JSON.stringify(page.json)).not.toContain(name);
    expect(JSON.stringify(page.json)).not.toContain("made_for");
    const audit = await asOwner<{ row: unknown }>(
      "select row_to_json(a) as row from audit a where object = $1",
      [`share_link:${out.link.id}`],
    );
    expect(audit.length).toBeGreaterThan(0);
    expect(JSON.stringify(audit)).not.toContain(name);
    expect(h.logs.join("\n")).not.toContain(name);
  });
});
