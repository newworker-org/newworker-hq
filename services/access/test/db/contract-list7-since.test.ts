// Contract list 7, line 1 (Dünden beri, GET /api/live/since-yesterday), signed in to the database as hq_access. The
// test clock stands on 27 Nov 2026 09:00 UTC, 12:00 in Istanbul, so "since yesterday" starts 26 Nov 00:00 Istanbul,
// which is 25 Nov 21:00 UTC. Lines are written as the owner, the way the database's own writers write them. Örnek data.

import { sinceYesterdayReply } from "@hq/contracts";
import { Hono, type MiddlewareHandler } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SignedIn } from "../../src/auth/sign-in.js";
import { createData } from "../../src/data/index.js";
import { memberPool } from "../../src/data/tx.js";
import { nodePool } from "../../src/platform/node.js";
import { apiRoutes } from "../../src/routes/api.js";
import { devSettings, ORIGIN } from "../support/platform.js";
import { ACCESS_URL, addPerson, asOwner, harness, unique } from "./support.js";

const owner = <R extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  values: unknown[] = [],
) => asOwner<R>(sql, values, true);

const founder = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;
let founderId: string;

async function brain() {
  const slug = unique("ornek-dun");
  const rows = await owner<{ id: string }>(
    `insert into brain (kind, slug, name, state) values ('company', $1, $2, 'prospect') returning id::text`,
    [slug, `Örnek Dün ${slug}`],
  );
  return { id: rows[0]?.id ?? "", slug, name: `Örnek Dün ${slug}` };
}

async function line(
  brainId: string,
  at: string,
  kind: string,
  act: string,
  who: { person?: string; worker?: string } = {},
) {
  await owner(
    `insert into history_line (brain_id, at, kind, act, person_id, worker, target, source, cost_usd)
     values ($1, $2, $3, $4, $5, $6, 'Örnek hedef', 'brain', 0.25)`,
    [brainId, at, kind, act, who.person ?? null, who.worker ?? null],
  );
}

beforeAll(async () => {
  h = harness(devSettings(founder));
  founderId = (await addPerson(h.data, { email: founder, name: "Örnek Kurucu", role: "founder" }))
    .id;
});
afterAll(() => h.end());

describe("line 1: Dünden beri", () => {
  it("counts each Brain's lines by kind since yesterday 00:00 Istanbul, with its three newest", async () => {
    const a = await brain();
    const b = await brain();
    const quiet = await brain();
    await line(a.id, "2026-11-25T20:59:59Z", "step", "eski"); // before the start: not counted
    await line(a.id, "2026-11-25T21:00:00Z", "step", "ilk", { worker: "reader" });
    await line(a.id, "2026-11-26T10:00:00Z", "decision", "onayladı", { person: founderId });
    await line(a.id, "2026-11-27T07:00:00Z", "step", "okudu", { worker: "reader" });
    await line(a.id, "2026-11-27T08:00:00Z", "setting", "değiştirdi", { person: founderId });
    await line(b.id, "2026-11-27T08:30:00Z", "fact", "onayladı", { person: founderId });
    await line(quiet.id, "2026-11-20T08:00:00Z", "step", "eski");

    const r = await h.call("/api/live/since-yesterday");
    expect(r.status).toBe(200);
    const reply = sinceYesterdayReply.parse(r.json);
    expect(reply.from).toBe("2026-11-25T21:00:00.000Z");
    const mine = reply.brains.filter((x) => [a.id, b.id, quiet.id].includes(x.brain?.id ?? ""));
    // Newest activity first; the quiet Brain is left out.
    expect(mine.map((x) => x.brain?.id)).toEqual([b.id, a.id]);
    const ofA = mine[1];
    expect(ofA?.brain).toEqual({ id: a.id, slug: a.slug, name: a.name });
    expect(ofA?.lines).toBe(4);
    expect(ofA?.kinds).toEqual({ step: 2, decision: 1, setting: 1 });
    expect(ofA?.newest).toEqual([
      {
        at: "2026-11-27T08:00:00.000000Z",
        kind: "setting",
        act: "değiştirdi",
        person: { id: founderId, name: "Örnek Kurucu" },
        worker: null,
        target: "Örnek hedef",
        target_name: null,
        result: "ok",
      },
      expect.objectContaining({ act: "okudu", worker: "reader", person: null }),
      expect.objectContaining({ act: "onayladı", kind: "decision" }),
    ]);
    // No money in it: the lines' cost is never read.
    expect(JSON.stringify(r.json)).not.toContain("cost");
    // Only this test's Brains: other tests' lines carry times like 12:21:00.25, which hold "0.25" too.
    expect(JSON.stringify(mine)).not.toContain("0.25");
  });

  it("F11.3: a Brain's share links since: page opens (not parts) and guest questions, listed with no Geçmiş line", async () => {
    const c = await brain();
    const [l] = await owner<{ id: string }>(
      `insert into share_link (brain_id, token_sha256, sections, expires_at, code_sha256)
       values ($1, $2, array['B'], now() + interval '5 days', 'x') returning id::text`,
      [c.id, unique("tok")],
    );
    const link = l?.id as string;
    await owner(
      `insert into share_open (link_id, at, part) values ($1, '2026-11-25T20:00:00Z', null),
         ($1, '2026-11-26T09:00:00Z', null), ($1, '2026-11-26T09:05:00Z', 'map'), ($1, '2026-11-27T06:00:00Z', null)`,
      [link],
    );
    const [t] = await owner<{ id: string }>(
      `insert into task (brain_id, worker, kind, trigger, input, budget_usd, state)
       values ($1, 'answerer', 'ask', 'hand', '{}', 1, 'done') returning id::text`,
      [c.id],
    );
    await owner(
      `insert into answer (brain_id, task_id, question, found, sensitivity, link_id, created_at)
       values ($1, $2, 'Örnek soru?', false, 2, $3, '2026-11-27T07:30:00Z')`,
      [c.id, t?.id, link],
    );
    const reply = sinceYesterdayReply.parse((await h.call("/api/live/since-yesterday")).json);
    const mine = reply.brains.find((x) => x.brain?.id === c.id);
    expect(mine?.lines).toBe(0);
    expect(mine?.share).toEqual({ opens: 2, questions: 1, last_at: "2026-11-27T07:30:00.000000Z" });
    expect(JSON.stringify(mine)).not.toContain("Örnek soru");
  });

  it("E4: a file read since with live facts and no open question is a line; one with a question is not", async () => {
    const c = await brain();
    const file = async (title: string, state = "read") =>
      (
        await owner<{ id: string }>(
          `insert into record (brain_id, kind, origin, title, state, sensitivity)
           values ($1, 'file', 'upload', $2, $3, 3) returning id::text`,
          [c.id, title, state],
        )
      )[0]?.id as string;
    const fact = async (record: string, at: string, state = "live") =>
      (
        await owner<{ id: string }>(
          `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, state, created_at)
           values ($1, 'fact', 'B', 'Örnek', 'Örnek bilgi', 'hand', $2, $3, $4) returning id::text`,
          [c.id, record, state, at],
        )
      )[0]?.id as string;
    const quiet = await file("Örnek protokol 2.pdf");
    for (const n of [1, 2, 3]) await fact(quiet, `2026-11-27T0${n}:00:00Z`);
    await fact(quiet, "2026-11-27T04:00:00Z", "proposed"); // not live: not counted
    const asked = await file("Örnek protokol 3.pdf");
    const askedFact = await fact(asked, "2026-11-27T05:00:00Z", "proposed");
    await fact(asked, "2026-11-27T05:01:00Z");
    await owner(
      `insert into queue_item (brain_id, kind, title, claim_id, record_id, payload)
       values ($1, 'approve', 'Örnek', $2, $3, $4::jsonb)`,
      [c.id, askedFact, asked, JSON.stringify({ reasons: ["low_confidence"] })],
    );
    const old = await file("Örnek eski.pdf");
    await fact(old, "2026-11-20T05:00:00Z"); // read before yesterday
    await file("Örnek boş.pdf"); // no facts

    const reply = sinceYesterdayReply.parse((await h.call("/api/live/since-yesterday")).json);
    const mine = reply.brains.find((x) => x.brain?.id === c.id);
    expect(mine?.lines).toBe(0);
    expect(mine?.files).toEqual([
      {
        record_id: quiet,
        title: "Örnek protokol 2.pdf",
        live: 3,
        at: "2026-11-27T01:00:00.000000Z",
      },
    ]);
  });

  it("names a changed section by the name the Brain gives it now, its kind's until it has its own", async () => {
    const a = await brain();
    const [sec] = await owner<{ code: string; name: string }>(
      "select code, name from section where brain_kind = 'company' order by pos, code limit 1",
    );
    await owner(
      `insert into history_line (brain_id, at, kind, act, person_id, target, source)
       values ($1, '2026-11-27T08:00:00Z', 'setting', 'section', $2, $3, 'brain_section')`,
      [a.id, founderId, sec?.code],
    );
    const read = async () =>
      sinceYesterdayReply
        .parse((await h.call("/api/live/since-yesterday")).json)
        .brains.find((x) => x.brain?.id === a.id)?.newest[0];
    expect(await read()).toMatchObject({ target: sec?.code, target_name: sec?.name });
    await owner(
      "insert into brain_section (brain_id, code, name) values ($1, $2, 'Örnek alan adı')",
      [a.id, sec?.code],
    );
    expect((await read())?.target_name).toBe("Örnek alan adı");
  });

  it("is not on a customer's face: a customer of a Brain gets 403 and nothing of any Brain", async () => {
    const a = await brain();
    await line(a.id, "2026-11-27T08:00:00Z", "step", "okudu", { worker: "reader" });
    const pool = nodePool(ACCESS_URL, () => {});
    const ours = createData(pool);
    const app2 = harness(devSettings(founder));
    try {
      const { person } = await ours.addPerson({
        email: `${unique("ornek-musteri")}@example.com`,
        name: "Örnek Müşteri",
        role: "customer",
      });
      const now = new Date();
      await ours.addMember({
        brainId: a.id,
        personId: person.id,
        role: "owner",
        addedBy: founderId,
        now,
      });
      const session = await ours.startSession({
        personId: person.id,
        tokenSha256: unique("token"),
        now,
        expiresAt: new Date(now.getTime() + 60 * 60 * 1000),
        ip: null,
        agent: null,
      });
      const door: MiddlewareHandler<SignedIn> = async (c, next) => {
        c.set("person", person);
        c.set("session", session);
        return next();
      };
      const app = new Hono();
      app.route("/api", apiRoutes(app2.platform, createData(memberPool(pool, session)), door));
      const reply = await app.request(`${ORIGIN}/api/live/since-yesterday`, {
        headers: { accept: "application/json", "sec-fetch-site": "same-origin" },
      });
      expect(reply.status).toBe(403);
      const text = await reply.text();
      expect(text).not.toContain(a.slug);
      expect(text).not.toContain("okudu");
    } finally {
      await app2.end();
      await pool.end();
    }
  });
});
