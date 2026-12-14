// T6 lane A: POST /api/brains/:slug/archive (api.md C12), against the real database. Only the
// Brains this file makes are touched. Örnek data only.

import { randomInt } from "node:crypto";
import { apiError, archiveReply } from "@hq/contracts";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { nodeCrypto } from "../../src/platform/node.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, OWNER_URL, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
const engineerEmail = `${unique("engineer")}@example.com`;
const guestEmail = `${unique("guest")}@example.com`;
const customerEmail = `${unique("customer")}@example.com`;
let h: ReturnType<typeof harness>;
let eng: ReturnType<typeof harness>;
let guest: ReturnType<typeof harness>;
let customer: ReturnType<typeof harness>;

beforeAll(async () => {
  h = harness(devSettings(email));
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
  eng = harness(devSettings(engineerEmail));
  await addPerson(eng.data, { email: engineerEmail, name: "Örnek Mühendis", role: "engineer" });
  guest = harness(devSettings(guestEmail));
  await addPerson(guest.data, { email: guestEmail, name: "Örnek Misafir", role: "guest" });
  customer = harness(devSettings(customerEmail));
  await customer.data.addPerson({ email: customerEmail, name: "Örnek Müşteri", role: "customer" });
});
afterAll(async () => {
  await Promise.all([h.end(), eng.end(), guest.end(), customer.end()]);
});

const archive = (slug: string, headers: Record<string, string> = {}) =>
  h.call(`/api/brains/${slug}/archive`, { method: "POST", headers });

async function brainWithTasks(name: string) {
  const slug = unique("ornek-zeytin");
  const id = (
    await asOwner<{ id: string }>(
      "insert into brain (kind, slug, name, state, phase) values ('company', $1, $2, 'prospect', 'P1') returning id::text",
      [slug, name],
      true,
    )
  )[0]?.id as string;
  const plant = (state: string, n: number) =>
    asOwner(
      `insert into task (brain_id, worker, kind, trigger, state, lease_until)
       select $1, 'reader', 'research', 'hand', $2,
              case when $2 = 'running' then now() + interval '5 minutes' end
         from generate_series(1, $3)`,
      [id, state, n],
    );
  await plant("queued", 3);
  await plant("waiting", 2);
  await plant("running", 1);
  await plant("done", 4);
  return { id, slug };
}
const tasksOf = (brainId: string) =>
  asOwner<{ state: string; handover: string | null; lease: boolean; n: number }>(
    `select state, handover, lease_until is not null as lease, count(*)::int as n
       from task where brain_id = $1 group by 1, 2, 3 order by 1, 2`,
    [brainId],
  );
const auditOf = (brainId: string) =>
  asOwner<{ detail: Record<string, unknown> }>(
    "select detail from audit where action = 'brain.archive' and object = $1 order by id",
    [`brain:${brainId}`],
  );

/** A share link of the Brain with one frozen room edition over one checked fact, as share.test.ts plants it. */
async function shareLink(brainId: string) {
  const c = new pg.Client({ connectionString: OWNER_URL });
  await c.connect();
  let reportId: string;
  try {
    await c.query("begin");
    await c.query("set local hq.all_brains = 'on'");
    const t = (
      await c.query<{ id: string }>(
        "insert into thing (brain_id, name, section_code, kind) values ($1, 'Örnek Birim', 'B', 'org') returning id",
        [brainId],
      )
    ).rows[0]?.id as string;
    const f = (
      await c.query<{ id: string }>(
        `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, seen_by, state, trust,
                            check_verdict, checked_by_worker, checked_at)
         values ($1, 'fact', $2, 'B', 'Örnek açık bilgi', 'Örnek cümle.', 'hand', 'room', 'live', 'checked',
                 'holds', 'checker', now())
         returning id`,
        [brainId, t],
      )
    ).rows[0]?.id as string;
    const line = { text: "Örnek özet.", claims: [f] };
    const body = { lead: line, notable: [line], people: [], changed: [], gaps: [line], next: [] };
    reportId = (
      await c.query<{ id: string }>(
        `insert into report (brain_id, scope, scope_key, edition, room, body, sensitivity, written_by)
         values ($1, 'brain', '', 1, true, $2::jsonb, 1, 'reporter') returning id`,
        [brainId, JSON.stringify(body)],
      )
    ).rows[0]?.id as string;
    await c.query(
      "insert into report_claim (report_id, brain_id, claim_id, used) values ($1, $2, $3, true)",
      [reportId, brainId, f],
    );
    await c.query("set constraints report_cites_linked immediate");
    await c.query("update report set frozen = true where id = $1", [reportId]);
    await c.query("commit");
  } finally {
    await c.end();
  }
  const token = nodeCrypto.randomToken();
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await asOwner(
    `insert into share_link (brain_id, token_sha256, code_sha256, sections, allow_flags, allow_answers,
                             expires_at, report_id)
     values ($1, $2, $3, $4, false, false, now() + interval '5 days', $5)`,
    [
      brainId,
      await nodeCrypto.sha256Hex(token),
      await nodeCrypto.sha256Hex(code),
      ["I", "B", "D", "N", "P", "Y", "H", "F"],
      reportId,
    ],
    true,
  );
  return { token, code };
}
const unlock = (l: { token: string; code: string }) =>
  h.call(`/api/p/${l.token}/unlock`, { method: "POST", body: { code: l.code } });
const page = (l: { token: string; code: string }) =>
  h.call(`/api/p/${l.token}/page`, { headers: { "x-share-code": l.code } });

describe("archive a Brain", () => {
  it("sets it archived, keeps its phase, stops its queued and waiting tasks and leaves the rest", async () => {
    const b = await brainWithTasks("Örnek Zeytin A.Ş.");
    const other = await brainWithTasks("Örnek Fındık A.Ş.");
    const otherBefore = await tasksOf(other.id);

    const r = await archive(b.slug);
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const card = archiveReply.parse(r.json).brain;
    expect(card.life).toBe("archived");
    expect(card.state).toBe("prospect");
    expect(card.phase).toBe("P1");
    expect(card.name).toBe("Örnek Zeytin A.Ş.");

    expect(await tasksOf(b.id)).toEqual([
      { state: "done", handover: null, lease: false, n: 4 },
      { state: "running", handover: null, lease: true, n: 1 },
      { state: "stopped", handover: "brain archived", lease: false, n: 5 },
    ]);
    expect(await auditOf(b.id)).toEqual([{ detail: { stopped: 5 } }]);
    // Another Brain's tasks are never touched.
    expect(await tasksOf(other.id)).toEqual(otherBefore);

    const again = await archive(b.slug);
    expect(again.status).toBe(200);
    expect(archiveReply.parse(again.json).brain).toEqual(card);
    expect(await auditOf(b.id)).toHaveLength(1);
  });

  it("mid-task (S2.3): the running step goes on; the stop is one Geçmiş line, not one for each task", async () => {
    const b = await brainWithTasks("Örnek Zeytin A.Ş.");
    expect((await archive(b.slug)).status).toBe(200);
    const running = await asOwner<{ n: number }>(
      "select count(*)::int as n from task where brain_id = $1 and state = 'running'",
      [b.id],
    );
    expect(running[0]?.n).toBe(1);
    expect(await asOwner("select 1 from run_step where brain_id = $1", [b.id])).toEqual([]);
    const history = await asOwner<{ source: string; n: number }>(
      "select source, count(*)::int as n from history_line where brain_id = $1 group by 1 order by 1",
      [b.id],
      true,
    );
    expect(history).toEqual([{ source: "brain", n: 1 }]); // the life move, with stopped: 5
  });

  it("mid-wait (S2.3): the card a stopped task waited on closes with it", async () => {
    const b = await brainWithTasks("Örnek Zeytin A.Ş.");
    const card = (
      await asOwner<{ id: string }>(
        `insert into queue_item (brain_id, kind, title, payload)
         values ($1, 'spend', 'Örnek sınır', '{"cap": "run"}'::jsonb) returning id::text`,
        [b.id],
      )
    )[0]?.id as string;
    await asOwner(
      `insert into task (brain_id, worker, kind, trigger, state, wait_reason, wait_since, wait_until, wait_item)
       values ($1, 'reader', 'research', 'hand', 'person', 'cap', now(), now() + interval '3 days', $2)`,
      [b.id, card],
    );
    expect((await archive(b.slug)).status).toBe(200);
    const after = await asOwner<{ state: string; decision: string }>(
      "select state, decision from queue_item where id = $1",
      [card],
    );
    expect(after[0]).toEqual({ state: "dismissed", decision: "archived" });
  });

  it("after the archive a write answers 409 brain_archived", async () => {
    const b = await brainWithTasks("Örnek Zeytin A.Ş.");
    expect((await archive(b.slug)).status).toBe(200);
    const r = await h.call(`/api/brains/${b.slug}/research`, {
      method: "POST",
      body: { depth: "light" },
    });
    expect(r.status).toBe(409);
    expect(apiError.parse(r.json).error).toBe("brain_archived");
  });

  // Task F11.3 (gap 4 of the F10 card; api.md "a closed link told apart", migration 0087): a link of an archived Brain
  // is closed, so with the right code it answers 410 link_closed ("Bu bağlantı artık açık değil."). A wrong code still
  // answers 404 and learns nothing.
  it("a share link of the Brain, unlocked before, answers 410 link_closed after, and 404 to a wrong code", async () => {
    const b = await brainWithTasks("Örnek Zeytin A.Ş.");
    const l = await shareLink(b.id);
    expect((await unlock(l)).status).toBe(200);
    expect((await page(l)).status).toBe(200);

    expect((await archive(b.slug)).status).toBe(200);
    const u = await unlock(l);
    expect(u.status).toBe(410);
    expect(apiError.parse(u.json).error).toBe("link_closed");
    const p = await page(l);
    expect(p.status).toBe(410);
    expect(apiError.parse(p.json).error).toBe("link_closed");
    const wrong = { ...l, code: l.code === "000000" ? "111111" : "000000" };
    const w = await unlock(wrong);
    expect(w.status).toBe(404);
    expect(apiError.parse(w.json).error).toBe("not_found");
  });

  it("our own Brain is 403 not_allowed and nothing changes", async () => {
    const own = (
      await asOwner<{ slug: string; state: string; id: string }>(
        "select slug, state, id::text from brain where kind = 'own'",
      )
    )[0];
    expect(own).toBeDefined();
    if (!own) return;
    const r = await archive(own.slug);
    expect(r.status).toBe(403);
    expect(apiError.parse(r.json).error).toBe("not_allowed");
    const after = await asOwner<{ state: string }>("select state from brain where id = $1", [
      own.id,
    ]);
    expect(after[0]?.state).toBe(own.state);
    expect(await auditOf(own.id)).toEqual([]);
  });

  it("an unknown slug, and a slug that is not a slug, are 404", async () => {
    const r = await archive("ornek-yok-boyle-bir-beyin");
    expect(r.status).toBe(404);
    expect(apiError.parse(r.json).error).toBe("not_found");
    expect((await archive("ORNEK_Yok")).status).toBe(404);
  });

  it("a write from another site is 403 cross_site and nothing changes", async () => {
    const b = await brainWithTasks("Örnek Zeytin A.Ş.");
    const r = await archive(b.slug, { "sec-fetch-site": "cross-site" });
    expect(r.status).toBe(403);
    expect(apiError.parse(r.json).error).toBe("cross_site");
    const row = await asOwner<{ state: string }>("select state from brain where id = $1", [b.id]);
    expect(row[0]?.state).toBe("prospect");
  });

  it("not signed in is 401", async () => {
    const none = harness({ env: "development", access: null, devSignInEmail: null } as never);
    try {
      const r = await none.call("/api/brains/ornek-zeytin/archive", { method: "POST" });
      expect(r.status).toBe(401);
    } finally {
      await none.end();
    }
  });
});

// 0037: a Brain's life. Pause, resume and unarchive, each one audit line; a move that is not allowed is 409.
describe("a Brain's life", () => {
  const move = (slug: string, to: "pause" | "resume" | "unarchive") =>
    h.call(`/api/brains/${slug}/${to}`, { method: "POST" });
  const lifeOf = async (id: string) =>
    (await asOwner<{ life: string }>("select life from brain where id = $1", [id]))[0]?.life;
  const lines = (id: string) =>
    asOwner<{ action: string }>(
      "select action from audit where object = $1 and action like 'brain.%' order by id",
      [`brain:${id}`],
    );

  it("pauses: the tasks stay queued, the loop takes none, resume brings it back", async () => {
    const b = await brainWithTasks("Örnek Zeytin A.Ş.");
    const r = await move(b.slug, "pause");
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(archiveReply.parse(r.json).brain.life).toBe("paused");
    expect(await tasksOf(b.id)).toContainEqual({
      state: "queued",
      handover: null,
      lease: false,
      n: 3,
    });
    expect((await move(b.slug, "pause")).status).toBe(200); // again: the same card, no second line
    expect((await move(b.slug, "resume")).status).toBe(200);
    expect(await lifeOf(b.id)).toBe("active");
    expect((await lines(b.id)).map((l) => l.action)).toEqual(["brain.pause", "brain.resume"]);
  });

  it("archives a paused Brain, refuses to pause an archived one, and unarchives it", async () => {
    const b = await brainWithTasks("Örnek Fındık A.Ş.");
    expect((await move(b.slug, "pause")).status).toBe(200);
    expect((await archive(b.slug)).status).toBe(200);
    const refused = await move(b.slug, "pause");
    expect(refused.status).toBe(409);
    expect(apiError.parse(refused.json).error).toBe("not_allowed");
    expect((await move(b.slug, "resume")).status).toBe(409);
    const back = await move(b.slug, "unarchive");
    expect(back.status).toBe(200);
    const card = archiveReply.parse(back.json).brain;
    expect(card.life).toBe("active");
    expect(card.state).toBe("prospect");
    expect(card.phase).toBe("P1");
  });
});

// Lead ruling of 11 Dec 2026: pause and resume, founders and engineers; archive and unarchive, founders
// only; a guest or a customer's person never. A refused call is 403, changes nothing and writes no audit
// line. A guest and a customer's person (0052) are already stopped at the door (sign-in answers 403
// not_on_the_list); the route's own check is 403 not_allowed.
describe("who may move a Brain's life", () => {
  type Move = "archive" | "pause" | "resume" | "unarchive";
  // The life each move starts from, so an allowed move really moves.
  const from: Record<Move, string> = {
    archive: "active",
    pause: "active",
    resume: "paused",
    unarchive: "archived",
  };
  const to: Record<Move, string> = {
    archive: "archived",
    pause: "paused",
    resume: "active",
    unarchive: "active",
  };
  const allowed: Record<"founder" | "engineer" | "guest" | "customer", Move[]> = {
    founder: ["archive", "pause", "resume", "unarchive"],
    engineer: ["pause", "resume"],
    guest: [],
    customer: [],
  };
  const who = () => ({ founder: h, engineer: eng, guest, customer });

  async function brainIn(life: string) {
    const b = await brainWithTasks("Örnek Kayısı A.Ş.");
    if (life !== "active") {
      await asOwner("update brain set life = $2 where id = $1", [b.id, life], true);
    }
    return b;
  }
  const rowOf = async (id: string) =>
    (
      await asOwner<{ life: string; state: string }>(
        "select life, state from brain where id = $1",
        [id],
      )
    )[0];
  const linesOf = (id: string) =>
    asOwner<{ action: string }>(
      "select action from audit where object = $1 and action like 'brain.%'",
      [`brain:${id}`],
    );

  for (const role of ["founder", "engineer", "guest", "customer"] as const) {
    for (const move of ["archive", "pause", "resume", "unarchive"] as const) {
      const ok = allowed[role].includes(move);
      it(`${role} ${move}: ${ok ? "200" : "403, nothing changes"}`, async () => {
        const b = await brainIn(from[move]);
        const before = await rowOf(b.id);
        const tasksBefore = await tasksOf(b.id);
        const r = await who()[role].call(`/api/brains/${b.slug}/${move}`, { method: "POST" });
        if (ok) {
          expect(r.status, JSON.stringify(r.json)).toBe(200);
          expect(archiveReply.parse(r.json).brain.life).toBe(to[move]);
          expect((await linesOf(b.id)).map((l) => l.action)).toEqual([`brain.${move}`]);
        } else {
          expect(r.status).toBe(403);
          expect(apiError.parse(r.json).error).toBe(
            role === "guest" || role === "customer" ? "not_on_the_list" : "not_allowed",
          );
          expect(await rowOf(b.id)).toEqual(before);
          expect(await tasksOf(b.id)).toEqual(tasksBefore);
          expect(await linesOf(b.id)).toEqual([]);
        }
      });
    }
  }

  it("an engineer is refused archive even on a slug that does not exist, so the answer tells nothing", async () => {
    const r = await eng.call("/api/brains/ornek-yok-boyle/archive", { method: "POST" });
    expect(r.status).toBe(403);
    expect(apiError.parse(r.json).error).toBe("not_allowed");
  });
});
