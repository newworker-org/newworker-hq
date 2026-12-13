// Contract line F3.2: a Brain's share state on its card, and a link's opens, against the real database.
// Names start with "Örnek".

import { createHash } from "node:crypto";
import { brainReply, brainsReply, linksReply } from "@hq/contracts";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BRAIN_COLUMNS, type BrainRow, listExtras } from "../../src/data/brains.js";
import { inBrain, type Tx, work } from "../../src/data/tx.js";
import { nodePool } from "../../src/platform/node.js";
import { devSettings } from "../support/platform.js";
import { ACCESS_URL, addPerson, asOwner, harness, OWNER_URL, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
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
async function madeBrain(phase = "P0"): Promise<Brain> {
  const reply = await h.call("/api/brains", {
    method: "POST",
    body: { name: `Örnek Paylaşım ${unique("x")}`, kind: "company" },
  });
  expect(reply.status).toBe(201);
  const brain = (reply.json as { brain: Brain }).brain;
  await asOwner("update brain set phase = $2 where id = $1", [brain.id, phase]);
  return brain;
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

/** A link of the report, made straight in the table; the code and token are fake. */
async function plantLink(brainId: string, reportId: string, set = ""): Promise<string> {
  const t = unique("tok");
  const row = (
    await asOwner<{ id: string }>(
      `insert into share_link (brain_id, token_sha256, code_sha256, sections, allow_flags, allow_answers,
                               expires_at, created_by, report_id)
       values ($1, $2, $3, '{B}', false, false, now() + interval '3 days', $4, $5) returning id::text`,
      [
        brainId,
        createHash("sha256").update(t).digest("hex"),
        createHash("sha256").update(`c${t}`).digest("hex"),
        personId,
        reportId,
      ],
      true,
    )
  )[0] as { id: string };
  if (set) await asOwner(`update share_link set ${set} where id = $1`, [row.id]);
  return row.id;
}
const opened = (linkId: string, at: string) =>
  asOwner("insert into share_open (link_id, at) values ($1, $2::timestamptz)", [linkId, at]);

const cardOf = async (slug: string) =>
  brainReply.parse((await h.call(`/api/brains/${slug}`)).json).brain;
const listCard = async (id: string) =>
  brainsReply.parse((await h.call("/api/brains")).json).brains.find((x) => x.id === id);

describe("the Brain card: share", () => {
  it("is null for a Dış Beyin with no room edition and no link", async () => {
    const b = await madeBrain();
    expect((await cardOf(b.slug)).share).toBeNull();
    expect((await listCard(b.id))?.share).toBeNull();
  });

  it("is draft with a room edition and no link, on the page and in the list", async () => {
    const b = await madeBrain("P1");
    await plantReport(b.id, { room: true, freeze: false });
    const want = {
      state: "draft",
      link_id: null,
      expires_at: null,
      opens: 0,
      last_opened_at: null,
    };
    expect((await cardOf(b.slug)).share).toEqual(want);
    expect((await listCard(b.id))?.share).toEqual(want);
  });

  it("is open with a link that reads: its id, its expiry, its opens and the newest", async () => {
    const b = await madeBrain();
    const report = await plantReport(b.id);
    const link = await plantLink(b.id, report);
    await opened(link, "2026-12-10T15:00:00Z");
    await opened(link, "2026-12-12T18:40:00Z");
    for (const share of [(await cardOf(b.slug)).share, (await listCard(b.id))?.share]) {
      expect(share).toMatchObject({
        state: "open",
        link_id: link,
        opens: 2,
        last_opened_at: "2026-12-12T18:40:00.000000Z",
      });
      expect(share?.expires_at).toBeTruthy();
    }
  });

  it("is ended when every link is revoked, locked or run out, and the newest one's fields show", async () => {
    const b = await madeBrain();
    const report = await plantReport(b.id);
    const old = await plantLink(b.id, report, "revoked_at = now()");
    const locked = await plantLink(b.id, report, "locked_at = now()");
    const share = (await cardOf(b.slug)).share;
    expect(share?.state).toBe("ended");
    expect(share?.link_id).toBe(locked);
    expect(share?.opens).toBe(0);
    // A later link that reads makes it open again, and it is that link.
    const fresh = await plantLink(b.id, report);
    expect((await cardOf(b.slug)).share).toMatchObject({ state: "open", link_id: fresh });
    await asOwner("update share_link set expires_at = now() - interval '1 hour' where id = $1", [
      fresh,
    ]);
    expect((await cardOf(b.slug)).share?.state).toBe("ended");
    expect(old).not.toBe(locked);
  });

  it("is null for a customer's Brain (P2) and for our own Brain, even with a link", async () => {
    const b = await madeBrain("P2");
    await plantLink(b.id, await plantReport(b.id));
    expect((await cardOf(b.slug)).share).toBeNull();
    expect((await listCard(b.id))?.share).toBeNull();
    const own = brainsReply
      .parse((await h.call("/api/brains")).json)
      .brains.find((x) => x.kind === "own");
    expect(own?.share ?? null).toBeNull();
  });

  it("is null for a sector Brain in P0, even with a room edition and a link", async () => {
    // A sector Brain's sections hold no B, so the report and link are planted as a company's, then the kind is turned.
    const b = await madeBrain("P0");
    await plantLink(b.id, await plantReport(b.id));
    expect((await cardOf(b.slug)).share?.state).toBe("open");
    await asOwner("update brain set kind = 'sector' where id = $1", [b.id]);
    expect((await cardOf(b.slug)).share).toBeNull();
    expect((await listCard(b.id))?.share).toBeNull();
  });

  it("adds no statement per Brain: the list reads a Brain's share in its one statement, with links and opens or not", async () => {
    // Counted on one named Brain, not by the whole list, so Brains other test files make or remove at the same
    // time do not change the count.
    const pool = nodePool(ACCESS_URL, () => {});
    const cost = async (id: string) => {
      let n = 0;
      await work(pool, async (tx) => {
        const [row] = await tx.query<BrainRow>(`select ${BRAIN_COLUMNS} from brain where id = $1`, [
          id,
        ]);
        if (!row) throw new Error("no Brain");
        const counting: Tx = {
          query: (sql, values) => {
            n += 1;
            return tx.query(sql, values);
          },
        };
        await inBrain(tx, id, () => listExtras(counting, row));
      });
      return n;
    };
    const plain = await madeBrain();
    const shared = await madeBrain();
    const link = await plantLink(shared.id, await plantReport(shared.id));
    await opened(link, "2026-12-01T10:00:00Z");
    await opened(link, "2026-12-02T10:00:00Z");
    const plainCost = await cost(plain.id);
    const sharedCost = await cost(shared.id);
    await pool.end();
    expect(plainCost).toBe(1);
    expect(sharedCost).toBe(1);
    expect((await listCard(shared.id))?.share?.opens).toBe(2);
  });
});

describe("GET /api/brains/:slug/links", () => {
  it("lists the links newest first with opens in one read, and 'never opened' as 0 and null", async () => {
    const b = await madeBrain();
    const report = await plantReport(b.id);
    const first = await plantLink(b.id, report);
    const second = await plantLink(b.id, report);
    await opened(first, "2026-12-11T09:00:00Z");
    await opened(first, "2026-12-12T18:40:00Z");
    const reply = await h.call(`/api/brains/${b.slug}/links`);
    expect(reply.status, JSON.stringify(reply.json)).toBe(200);
    const { links } = linksReply.parse(reply.json);
    expect(links.map((l) => l.id)).toEqual([second, first]);
    expect(links[0]).toMatchObject({ opens: 0, last_opened_at: null });
    expect(links[1]).toMatchObject({ opens: 2, last_opened_at: "2026-12-12T18:40:00.000Z" });
    expect((await h.call("/api/brains/yok-boyle-bir/links")).status).toBe(404);
  });
});
