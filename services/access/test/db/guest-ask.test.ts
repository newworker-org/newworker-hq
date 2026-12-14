// Task F5.7: a prospect asks their Brain one question through a share link. Against the real database:
// 1. what a guest's answer may read (every reader of the Answerer's packet, with the link in the asker's view) is inside
//    what the guest account itself reads for that link (hq_share through guestWork, same token, same code);
// 2. two questions at once cannot pass the link's cap (share_ask locks the link row);
// 3. the two guest calls, the caps per Brain, and the record of questions (GET links, GET links/seen).
// Counts are taken on one named Brain or one named link only. Sample names start with "Örnek".

import { randomInt } from "node:crypto";
import {
  guestCapsReply,
  linksReply,
  linksSeenReply,
  prospectPage,
  SHARE_CODE_HEADER,
  shareAnswerReply,
  shareAskReply,
  sharedClaimReply,
} from "@hq/contracts";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { workersSync } from "../../src/cli/workers-sync.js";
import type { AskerView } from "../../src/data/answer.js";
import { type AskRoom, createGuestData, guestWork } from "../../src/data/guest.js";
import { nodeCrypto } from "../../src/platform/node.js";
import type { AskRunner, DbPool } from "../../src/platform/types.js";
import { devSettings, TestClock } from "../support/platform.js";
import { ACCESS_URL, addPerson, asOwner, harness, OWNER_URL, unique } from "./support.js";

const email = `${unique("ornek-kurucu")}@example.com`;
const started: string[] = [];
const asks: AskRunner = {
  start: async (id) => {
    started.push(id);
  },
};
let h: ReturnType<typeof harness>;

beforeAll(async () => {
  h = harness(devSettings(email), { clock: new TestClock(Date.now()), asks });
  await addPerson(h.data, { email, name: "Örnek Kurucu", role: "founder" });
  // The Answerer's card: a question's budget is read from it.
  expect(await workersSync({ ACCESS_DATABASE_URL: ACCESS_URL }, () => {})).toBe(0);
});
/** The Brains this file made: removed at the end, so the shared database's Brain list does not grow (each round of the
 * print loop in customer-face.test.ts walks every Brain). */
const made: string[] = [];
afterAll(async () => {
  try {
    if (made.length > 0) await removeBrains(made);
  } finally {
    await h.end();
  }
});

/**
 * Removes Brains this file made, with every row that names them: each table with a brain_id, again and again until a
 * pass deletes nothing (as the erase path, hq.danger_clear, so frozen reports may go), so the order of the keys between them does not matter. A table that refuses a delete (a key
 * not yet free, a trigger that keeps rows) is tried again on the next pass. Table names come from the catalogue; the
 * ids are a parameter.
 */
async function removeBrains(ids: string[]): Promise<void> {
  const c = new pg.Client({ connectionString: OWNER_URL });
  await c.connect();
  try {
    await c.query("begin");
    await c.query("set local hq.all_brains = 'on'");
    await c.query(`create function pg_temp.remove_brains(ids uuid[]) returns void language plpgsql as $f$
      declare t text; n int; total int; one uuid;
      begin
        foreach one in array ids loop
        -- A frozen report's links may go only on the erase path (0067), which names the Brain it clears.
        perform set_config('hq.danger_clear', one::text, true);
        for pass in 1..20 loop
          total := 0;
          for t in select c.table_name from information_schema.columns c
                     join information_schema.tables x on x.table_schema = c.table_schema and x.table_name = c.table_name
                    where c.table_schema = 'public' and c.column_name = 'brain_id' and x.table_type = 'BASE TABLE' loop
            begin
              execute format('delete from public.%I where brain_id = $1', t) using one;
              get diagnostics n = row_count;
              total := total + n;
            exception when others then null;
            end;
          end loop;
          begin
            delete from public.brain where id = one;
            get diagnostics n = row_count;
            total := total + n;
          exception when others then null;
          end;
          exit when total = 0;
        end loop;
        end loop;
      end $f$`);
    await c.query("select pg_temp.remove_brains($1::uuid[])", [ids]);
    await c.query("commit");
  } finally {
    await c.end();
  }
}

// ---------- planting, as the owner ----------

async function ownerTx<T>(run: (c: pg.Client) => Promise<T>): Promise<T> {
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

async function madeBrain() {
  const reply = await h.call("/api/brains", {
    method: "POST",
    body: { name: `Örnek Soran ${unique("x")}`, kind: "company" },
  });
  expect(reply.status, reply.text).toBe(201);
  const brain = (reply.json as { brain: { id: string; slug: string } }).brain;
  made.push(brain.id);
  return brain;
}

const one = async (c: pg.Client, sql: string, values: unknown[]) =>
  ((await c.query<{ id: string }>(sql, values)).rows[0] as { id: string }).id;

async function record(c: pg.Client, brainId: string, title: string): Promise<string> {
  return one(
    c,
    `insert into record (brain_id, kind, origin, title, state, sensitivity, fetched_at)
     values ($1, 'note', 'typed', $2, 'parsed', 1, now()) returning id::text`,
    [brainId, title],
  );
}

async function passage(c: pg.Client, brainId: string, recordId: string, at: number, body: string) {
  return one(
    c,
    `insert into passage (record_id, brain_id, page, start_char, end_char, body, sensitivity)
     values ($1, $2, 1, $3, $4, $5, 1) returning id::text`,
    [recordId, brainId, at, at + body.length, body],
  );
}

async function thing(c: pg.Client, brainId: string, name: string, kind = "org", section = "B") {
  return one(
    c,
    "insert into thing (brain_id, kind, name, section_code) values ($1, $2, $3, $4) returning id::text",
    [brainId, kind, name, section],
  );
}

type Fact = {
  about: string;
  section?: string;
  text: string;
  seen?: "room" | "us";
  stated?: number | null;
  src?: { record: string; passage: string } | null;
};
async function fact(c: pg.Client, brainId: string, f: Fact): Promise<string> {
  return one(
    c,
    `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, record_id, passage_id, worker,
                        worker_version, quote, seen_by, sensitivity_stated, trust, state, check_verdict,
                        checked_by_worker, checked_by_version, checked_at)
     values ($1, 'fact', $2, $3, $4, $4, case when $5::uuid is null then 'hand' else 'worker' end, $5, $6,
             case when $5::uuid is null then null else 'ornek-reader' end, case when $5::uuid is null then null else 1 end,
             case when $5::uuid is null then null else $4 end, $7, $8, 'checked', 'live', 'holds', 'ornek-checker', 1,
             now())
     returning id::text`,
    [
      brainId,
      f.about,
      f.section ?? "B",
      f.text,
      f.src?.record ?? null,
      f.src?.passage ?? null,
      f.seen ?? "room",
      f.stated ?? null,
    ],
  );
}

/** A frozen room edition whose one line cites `claims`. */
async function room(c: pg.Client, brainId: string, claims: string[]): Promise<string> {
  const line = { text: "Örnek özet.", claims };
  const body = { lead: line, notable: [], people: [], changed: [], gaps: [], next: [] };
  const id = await one(
    c,
    `insert into report (brain_id, scope, scope_key, edition, room, body, sensitivity, written_by)
     values ($1, 'brain', '', 1, true, $2::jsonb, 1, 'reporter') returning id::text`,
    [brainId, JSON.stringify(body)],
  );
  await c.query(
    "insert into report_claim (report_id, brain_id, claim_id, used) select $1, $2, x, true from unnest($3::uuid[]) x",
    [id, brainId, claims],
  );
  await c.query("set constraints report_cites_linked immediate");
  await c.query("update report set frozen = true where id = $1", [id]);
  return id;
}

const SHOWN = ["I", "B", "D", "N", "Y"];
const randomCode = () => String(randomInt(0, 1_000_000)).padStart(6, "0");

type Link = { id: string; token: string; code: string };
async function link(
  brainId: string,
  reportId: string | null,
  o: { answers?: boolean; sections?: string[] } = {},
): Promise<Link> {
  const token = nodeCrypto.randomToken();
  const code = randomCode();
  const rows = await asOwner<{ id: string }>(
    `insert into share_link (brain_id, token_sha256, code_sha256, sections, allow_flags, allow_answers, expires_at,
                             report_id)
     values ($1, $2, $3, $4, false, $5, now() + interval '5 days', $6) returning id::text`,
    [
      brainId,
      await nodeCrypto.sha256Hex(token),
      await nodeCrypto.sha256Hex(code),
      o.sections ?? ["I", "B", "D", "N", "P", "Y", "H", "F"],
      o.answers ?? true,
      reportId,
    ],
    true,
  );
  return { id: rows[0]?.id as string, token, code };
}

/**
 * One Brain, seeded so that each way a guest could read too much has its marker. Every fact and passage holds the
 * word "kazan", and the name road reaches "Örnek Kazan Birimi".
 */
async function world() {
  const brain = await madeBrain();
  const w = await ownerTx(async (c) => {
    const unit = await thing(c, brain.id, "Örnek Kazan Birimi");
    const person = await thing(c, brain.id, "Örnek Kazan Sorumlusu", "role");
    // Record 1: a cited fact on passage 1; an uncited fact on its neighbour, passage 2.
    const r1 = await record(c, brain.id, "Örnek Kazan Defteri");
    const p1 = await passage(c, brain.id, r1, 0, "Örnek kazan basıncı yüksek okundu.");
    const p2 = await passage(c, brain.id, r1, 100, "Örnek kazan gizli bakım notu ÖRNEK-GİZLİ-2.");
    const cited = await fact(c, brain.id, {
      about: unit,
      text: "Örnek kazan basıncı yüksek.",
      src: { record: r1, passage: p1 },
    });
    const uncited = await fact(c, brain.id, {
      about: unit,
      text: "Örnek kazan bakımı ÖRNEK-GİZLİ-1.",
      src: { record: r1, passage: p2 },
    });
    // Record 2: a cited fact that turns for us only (seen_by us) after the edition is frozen.
    const r2 = await record(c, brain.id, "Örnek Kazan Notu");
    const p3 = await passage(c, brain.id, r2, 0, "Örnek kazan iç not ÖRNEK-GİZLİ-3.");
    const ours = await fact(c, brain.id, {
      about: unit,
      text: "Örnek kazan iç bilgi ÖRNEK-GİZLİ-3.",
      src: { record: r2, passage: p3 },
    });
    // Record 3: a cited fact beside a level 3 fact of the same record: the record is level 3 for the room.
    const r3 = await record(c, brain.id, "Örnek Kazan Raporu");
    const p4 = await passage(c, brain.id, r3, 0, "Örnek kazan arıza kaydı.");
    const p5 = await passage(c, brain.id, r3, 100, "Örnek kazan maaş ÖRNEK-GİZLİ-4.");
    const beside = await fact(c, brain.id, {
      about: unit,
      text: "Örnek kazan arıza verdi.",
      src: { record: r3, passage: p4 },
    });
    const high = await fact(c, brain.id, {
      about: unit,
      text: "Örnek kazan maaş ÖRNEK-GİZLİ-4.",
      stated: 3,
      src: { record: r3, passage: p5 },
    });
    // A fact about a person (kind role): a person is level 3, so no room edition cites it, and the name never shows.
    const aboutPerson = await fact(c, brain.id, {
      about: person,
      text: "Örnek kazan sorumlusu atandı.",
    });
    // A fact of an area that is ours only (H): no room edition may cite it.
    const usOnly = await fact(c, brain.id, {
      about: unit,
      section: "H",
      text: "Örnek kazan sorunu ÖRNEK-GİZLİ-5.",
    });
    const report = await room(c, brain.id, [cited, ours, beside]);
    await c.query("update claim set seen_by = 'us' where id = $1", [ours]);
    return {
      unit,
      person,
      records: { r1, r2, r3 },
      passages: { p1, p2, p3, p4, p5 },
      facts: { cited, uncited, ours, beside, high, aboutPerson, usOnly },
      report,
    };
  });
  const l = await link(brain.id, w.report);
  return { brain, l, ...w };
}

/** What the guest account reads for this link: the ids of claim, passage and record, the things. */
async function guestReads(l: Link) {
  const pool = h.platform.guestDb as DbPool;
  const th = await nodeCrypto.sha256Hex(l.token);
  const ch = await nodeCrypto.sha256Hex(l.code);
  return guestWork(pool, th, ch, async (tx) => ({
    claims: new Set(
      (await tx.query<{ id: string }>("select id::text from claim")).map((r) => r.id),
    ),
    passages: new Set(
      (await tx.query<{ id: string }>("select id::text from passage")).map((r) => r.id),
    ),
    records: new Set(
      (await tx.query<{ id: string }>("select id::text from record")).map((r) => r.id),
    ),
    things: await tx.query<{ name: string; kind: string }>("select name, kind from thing"),
  }));
}

/** Everything the Answerer's readers give for one view, by id. */
async function packetOf(brainId: string, view: AskerView, w: Awaited<ReturnType<typeof world>>) {
  const d = h.data;
  const allPassages = Object.values(w.passages);
  const allRecords = Object.values(w.records);
  const search = { names: ["Örnek Kazan Birimi", "Örnek Kazan Sorumlusu"], words: ["kazan"] };
  const found = await d.findFacts(brainId, view, search);
  const lists = await d.factLists(brainId, view, { ...search, cutTo: 4 });
  const passages = await d.findPassages(brainId, view, { words: ["kazan"] });
  const pLists = await d.passageLists(brainId, view, { words: ["kazan"], cutTo: 4 });
  const pieces = await d.tablePieces(brainId, view, allPassages, 50);
  const near = await d.passageNeighbours(brainId, view, allPassages);
  const extra = await d.extraPassages(brainId, view, { ids: allPassages, recordIds: allRecords });
  const ofPassages = await d.factsOfPassages(brainId, allPassages, view.link ?? null);
  const replaced = await d.replacedFacts(brainId, view, allPassages);
  const seen = await d.linksSeenBy(brainId, view, allRecords);
  const counts = await d.countPassages(brainId, view);
  const factRows = [
    ...found.facts,
    ...lists.words,
    ...lists.also.flat(),
    ...lists.cut,
    ...lists.meanings.flat().map((id) => ({ id, thing: null })),
  ];
  const passageRows = [
    ...passages.passages,
    ...pLists.words,
    ...pLists.also.flat(),
    ...pLists.cut,
    ...pieces,
    ...near.map((n) => n.passage),
  ];
  return {
    facts: new Set([...factRows.map((f) => f.id), ...ofPassages.map((f) => f.id)]),
    things: factRows.map((f) => f.thing).filter((t): t is string => t !== null),
    passages: new Set([...passageRows.map((p) => p.id), ...extra.map((p) => p.id)]),
    records: new Set([...passageRows.map((p) => p.recordId), ...extra.map((p) => p.recordId)]),
    replaced,
    seen,
    counts,
  };
}

describe("what a guest's answer reads (contract line F5.7)", () => {
  it("every reader of the packet stays inside what hq_share reads for the link", async () => {
    const w = await world();
    const reads = await guestReads(w.l);
    const view: AskerView = { level: 2, sections: SHOWN, link: w.l.id };
    const packet = await packetOf(w.brain.id, view, w);

    for (const id of packet.facts) expect(reads.claims.has(id), `fact ${id}`).toBe(true);
    for (const id of packet.passages) expect(reads.passages.has(id), `passage ${id}`).toBe(true);
    for (const id of packet.records) expect(reads.records.has(id), `record ${id}`).toBe(true);
    const shownThings = reads.things.filter((t) => t.kind !== "role").map((t) => t.name);
    for (const name of packet.things) expect(shownThings, `thing ${name}`).toContain(name);
    expect(packet.replaced).toEqual([]);
    expect(packet.seen).toEqual([]);

    // What it does read: the cited facts, the passage of the first, the unit's name.
    expect(packet.facts).toContain(w.facts.cited);
    expect(packet.facts).toContain(w.facts.beside);
    expect(packet.passages).toContain(w.passages.p1);
    expect(packet.things).toContain("Örnek Kazan Birimi");
    expect(packet.things).not.toContain("Örnek Kazan Sorumlusu");
    // What it never reads: the uncited fact and its passage (the neighbour of p1), the fact for us, its passage, the
    // level 3 fact, the record it lifts to level 3, the area that is ours only.
    for (const id of [
      w.facts.uncited,
      w.facts.ours,
      w.facts.high,
      w.facts.usOnly,
      w.facts.aboutPerson,
    ])
      expect(packet.facts.has(id), id).toBe(false);
    for (const id of [w.passages.p2, w.passages.p3, w.passages.p4, w.passages.p5])
      expect(packet.passages.has(id), id).toBe(false);
    expect(packet.counts.visible).toBe(1);
  });

  it("the same readers without the link read more: the narrowing is the link's", async () => {
    const w = await world();
    const reads = await guestReads(w.l);
    const view: AskerView = { level: 2, sections: SHOWN };
    const packet = await packetOf(w.brain.id, view, w);
    expect(packet.facts).toContain(w.facts.uncited);
    expect(reads.claims.has(w.facts.uncited)).toBe(false);
    expect(packet.passages).toContain(w.passages.p2);
    expect(reads.passages.has(w.passages.p2)).toBe(false);
    expect(packet.facts).toContain(w.facts.ours);
    expect(reads.claims.has(w.facts.ours)).toBe(false);
  });

  it("a link that has closed reads nothing through the readers", async () => {
    const w = await world();
    await asOwner("update share_link set revoked_at = now() where id = $1", [w.l.id], true);
    const view: AskerView = { level: 2, sections: SHOWN, link: w.l.id };
    const packet = await packetOf(w.brain.id, view, w);
    expect([...packet.facts]).toEqual([]);
    expect([...packet.passages]).toEqual([]);
  });

  it("the Answerer takes the fence from the answer row: share_ask writes the link and the shown areas", async () => {
    const w = await world();
    const guest = createGuestData(h.platform.guestDb as DbPool, nodeCrypto);
    const asked = await guest.ask(w.l.token, w.l.code, "Örnek kazan ne durumda?", roomOf("0.10"));
    expect(asked.answer).toBe("ok");
    if (asked.answer !== "ok") return;
    const fence = await h.data.guestAskerOf(w.brain.id, asked.task);
    expect(fence).toEqual({ link: w.l.id, sections: SHOWN });
    const row = (
      await asOwner<{ input: unknown; budget: string; asked_by: string | null; level: number }>(
        `select t.input, t.budget_usd::text as budget, a.asked_by::text, a.asked_as_level as level
           from answer a join task t on t.id = a.task_id where a.id = $1`,
        [asked.id],
        true,
      )
    )[0];
    expect(row?.input).toEqual({
      answer_id: asked.id,
      asked_by: null,
      asked_as: { level: 2, sections: SHOWN, link: w.l.id },
    });
    expect(row?.asked_by).toBeNull();
    expect(row?.level).toBe(2);
    expect(Number(row?.budget)).toBeCloseTo(0.1);
  });
});

/** A weighing that always allows, with this budget and the month around now. */
function roomOf(budgetUsd: string): () => Promise<AskRoom> {
  return async () => {
    const now = new Date();
    const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    return { budgetUsd, month: { from, to, today: now.toISOString().slice(0, 10) } };
  };
}

const answersOf = async (linkId: string) =>
  Number(
    (
      await asOwner<{ n: string }>(
        "select count(*) as n from answer where link_id = $1",
        [linkId],
        true,
      )
    )[0]?.n,
  );

describe("the link's cap holds under a race", () => {
  it("two questions at once with one left: exactly one is written", async () => {
    const w = await world();
    await asOwner("update brain set guest_questions = 1 where id = $1", [w.brain.id], true);
    const pool = h.platform.guestDb as DbPool;
    // Two guest pools' worth of connections: each ask runs in its own transaction.
    const a = createGuestData(pool, nodeCrypto);
    const b = createGuestData(pool, nodeCrypto);
    const both = await Promise.all([
      a.ask(w.l.token, w.l.code, "Örnek soru bir?", roomOf("0.10")),
      b.ask(w.l.token, w.l.code, "Örnek soru iki?", roomOf("0.10")),
    ]);
    expect(both.map((x) => x.answer).sort()).toEqual(["link_cap", "ok"]);
    expect(await answersOf(w.l.id)).toBe(1);
  });

  it("ten at once with three left: three are written", async () => {
    const w = await world();
    await asOwner("update brain set guest_questions = 3 where id = $1", [w.brain.id], true);
    const guest = createGuestData(h.platform.guestDb as DbPool, nodeCrypto);
    const all = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        guest.ask(w.l.token, w.l.code, `Örnek soru ${i}?`, roomOf("0.10")),
      ),
    );
    expect(all.filter((x) => x.answer === "ok")).toHaveLength(3);
    expect(all.filter((x) => x.answer === "link_cap")).toHaveLength(7);
    expect(await answersOf(w.l.id)).toBe(3);
  });

  it("money: the budget is held to what the link has left, and a spent link is refused", async () => {
    const w = await world();
    await asOwner("update brain set guest_usd = 0.25 where id = $1", [w.brain.id], true);
    const guest = createGuestData(h.platform.guestDb as DbPool, nodeCrypto);
    const first = await guest.ask(w.l.token, w.l.code, "Örnek soru?", roomOf("0.20"));
    const second = await guest.ask(w.l.token, w.l.code, "Örnek soru?", roomOf("0.20"));
    const third = await guest.ask(w.l.token, w.l.code, "Örnek soru?", roomOf("0.20"));
    expect([first.answer, second.answer, third.answer]).toEqual(["ok", "ok", "link_cap"]);
    const budgets = await asOwner<{ b: string }>(
      `select t.budget_usd::text as b from answer a join task t on t.id = a.task_id
        where a.link_id = $1 order by t.budget_usd desc`,
      [w.l.id],
      true,
    );
    expect(budgets.map((r) => Number(r.b))).toEqual([0.2, 0.05]);
  });

  it("the Brain's guest month holds every link of a Brain with no package: two links at once, one fits", async () => {
    const w = await world();
    const second = await link(w.brain.id, w.report);
    await asOwner("update brain set guest_month_usd = 0.15 where id = $1", [w.brain.id], true);
    const guest = createGuestData(h.platform.guestDb as DbPool, nodeCrypto);
    const both = await Promise.all([
      guest.ask(w.l.token, w.l.code, "Örnek soru bir?", roomOf("0.10")),
      guest.ask(second.token, second.code, "Örnek soru iki?", roomOf("0.10")),
    ]);
    expect(both.map((x) => x.answer).sort()).toEqual(["ok", "ok"]);
    // 0.10 and then what was left, 0.05: the month is spent, and a third question through either link is refused.
    const budgets = await asOwner<{ b: string }>(
      `select t.budget_usd::text as b from answer a join task t on t.id = a.task_id
        where a.brain_id = $1 and a.link_id is not null order by t.budget_usd desc`,
      [w.brain.id],
      true,
    );
    expect(budgets.map((r) => Number(r.b))).toEqual([0.1, 0.05]);
    const third = await guest.ask(w.l.token, w.l.code, "Örnek soru üç?", roomOf("0.10"));
    expect(third.answer).toBe("brain_cap");
    const reply = await askCall(second, "Örnek soru dört?");
    expect(reply.status).toBe(409);
    expect(reply.json).toEqual({ error: "brain_cap" });
  });

  it("two links of one Brain at once with room for one: the Brain's Ask lock counts them one after the other", async () => {
    const w = await world();
    const links = [w.l, ...(await Promise.all([1, 2, 3].map(() => link(w.brain.id, w.report))))];
    await asOwner("update brain set guest_month_usd = 0.10 where id = $1", [w.brain.id], true);
    const guest = createGuestData(h.platform.guestDb as DbPool, nodeCrypto);
    const all = await Promise.all(
      links.map((l, i) => guest.ask(l.token, l.code, `Örnek soru ${i}?`, roomOf("0.10"))),
    );
    expect(all.filter((x) => x.answer === "ok")).toHaveLength(1);
    expect(all.filter((x) => x.answer === "brain_cap")).toHaveLength(3);
  });
});

// ---------- the two guest calls ----------

const askCall = (l: Link, question: unknown, code: string | null = l.code) =>
  h.call(`/api/p/${l.token}/ask`, {
    method: "POST",
    body: { question },
    headers: code === null ? {} : { [SHARE_CODE_HEADER]: code },
  });
const answerCall = (l: Link, id: string, code = l.code) =>
  h.call(`/api/p/${l.token}/ask/${id}`, { headers: { [SHARE_CODE_HEADER]: code } });

/** Writes an answer as the Answerer would have (its Known sentences and used facts), and ends its task. */
async function writeAnswer(
  brainId: string,
  id: string,
  taskId: string,
  known: { sentence: string; facts: string[] }[],
) {
  await ownerTx(async (c) => {
    await c.query("update answer set known = $2::jsonb, found = $3, ms_total = 10 where id = $1", [
      id,
      JSON.stringify(known.map((k, n) => ({ n, ...k }))),
      known.length > 0,
    ]);
    for (const [n, k] of known.entries()) {
      for (const f of k.facts) {
        await c.query(
          `insert into answer_fact (brain_id, answer_id, claim_id, use, sentence)
           values ($1, $2, $3, 'used', $4)`,
          [brainId, id, f, n],
        );
      }
    }
    await c.query("update task set state = 'done' where id = $1", [taskId]);
  });
}

describe("POST /api/p/:token/ask and GET /api/p/:token/ask/:id", () => {
  it("202 with the id, the runner started, and the answer pending; done shows only the link's facts", async () => {
    const w = await world();
    const reply = await askCall(w.l, "  Örnek kazan ne durumda?  ");
    expect(reply.status, reply.text).toBe(202);
    const { id } = shareAskReply.parse(reply.json);
    const task = (
      await asOwner<{ task: string; question: string }>(
        "select task_id::text as task, question from answer where id = $1",
        [id],
        true,
      )
    )[0];
    expect(started).toContain(task?.task);
    expect(task?.question).toBe("Örnek kazan ne durumda?");
    const pending = await answerCall(w.l, id);
    expect(pending.status).toBe(200);
    expect(shareAnswerReply.parse(pending.json)).toEqual({
      id,
      state: "pending",
      found: null,
      known: [],
      sources: [],
    });
    // The answer is written (as the Answerer would): a sentence naming a shown fact, one naming a shown fact and one
    // that is not, and one that names no fact (it quotes passage text alone).
    await writeAnswer(w.brain.id, id, task?.task as string, [
      {
        sentence: "Örnek kazan basıncı yüksek, yazan ornek.kisi@example.com.",
        facts: [w.facts.cited],
      },
      { sentence: "Örnek kazan bakımı ÖRNEK-GİZLİ-1.", facts: [w.facts.cited, w.facts.uncited] },
      { sentence: "Örnek kazan okundu ÖRNEK-GİZLİ-6.", facts: [] },
    ]);
    const done = shareAnswerReply.parse((await answerCall(w.l, id)).json);
    expect(done.state).toBe("done");
    expect(done.found).toBe(true);
    expect(done.known).toHaveLength(1);
    expect(done.known[0]?.n).toBe(0);
    expect(done.known[0]?.facts).toEqual([w.facts.cited]);
    expect(done.known[0]?.sentence).not.toContain("ornek.kisi@example.com");
    expect(done.sources).toEqual([w.facts.cited]);
    expect(JSON.stringify(done)).not.toContain("ÖRNEK-GİZLİ");
  });

  it("a sentence is given only while every fact it names is shared: none left after a retire or an unshare", async () => {
    const w = await world();
    const { id } = shareAskReply.parse((await askCall(w.l, "Örnek kazan?")).json);
    const task = (
      await asOwner<{ task: string }>(
        "select task_id::text as task from answer where id = $1",
        [id],
        true,
      )
    )[0]?.task as string;
    // A sentence that quotes the part of passage 1 no fact holds ("okundu") names no fact: never given.
    await writeAnswer(w.brain.id, id, task, [
      { sentence: "Örnek kazan okundu.", facts: [] },
      { sentence: "Örnek kazan arıza verdi.", facts: [w.facts.beside] },
      { sentence: "Örnek kazan basıncı yüksek.", facts: [w.facts.cited] },
    ]);
    const first = shareAnswerReply.parse((await answerCall(w.l, id)).json);
    expect(first.known.map((k) => [k.n, k.sentence])).toEqual([
      [0, "Örnek kazan arıza verdi."],
      [1, "Örnek kazan basıncı yüksek."],
    ]);
    expect([...first.sources].sort()).toEqual([w.facts.beside, w.facts.cited].sort());
    // The fact of the second sentence is retired; the first is no longer for the room.
    await asOwner("update claim set state = 'superseded' where id = $1", [w.facts.cited], true);
    const second = shareAnswerReply.parse((await answerCall(w.l, id)).json);
    expect(second.known.map((k) => [k.n, k.sentence])).toEqual([[0, "Örnek kazan arıza verdi."]]);
    expect(second.sources).toEqual([w.facts.beside]);
    expect(second.found).toBe(true);
    await asOwner("update claim set seen_by = 'us' where id = $1", [w.facts.beside], true);
    const third = shareAnswerReply.parse((await answerCall(w.l, id)).json);
    expect(third).toEqual({ id, state: "done", found: false, known: [], sources: [] });
  });

  it("a lock not had within the guest's 2 s is 429 too_many_requests, and nothing is written", async () => {
    const w = await world();
    const c = new pg.Client({ connectionString: OWNER_URL });
    await c.connect();
    try {
      await c.query("begin");
      await c.query("select 1 from share_link where id = $1 for update", [w.l.id]);
      const reply = await askCall(w.l, "Örnek soru?");
      expect(reply.status, reply.text).toBe(429);
      expect(reply.json).toEqual({ error: "too_many_requests" });
    } finally {
      await c.query("rollback");
      await c.end();
    }
    expect(await answersOf(w.l.id)).toBe(0);
  }, 15_000);

  it("another link's answer, an unknown id and a word that is not an id are 404", async () => {
    const w = await world();
    const other = await link(w.brain.id, w.report);
    const reply = await askCall(w.l, "Örnek soru?");
    const { id } = shareAskReply.parse(reply.json);
    expect((await answerCall(other, id)).status).toBe(404);
    expect((await answerCall(w.l, "00000000-0000-4000-8000-000000000000")).status).toBe(404);
    expect((await answerCall(w.l, "ornek")).status).toBe(404);
  });

  it("GET claims/:id (task F11.2): a fact the link's edition cites, with its file; any other fact is 404", async () => {
    const w = await world();
    const claimCall = (id: string, code = w.l.code) =>
      h.call(`/api/p/${w.l.token}/claims/${id}`, { headers: { [SHARE_CODE_HEADER]: code } });
    const ok = await claimCall(w.facts.cited);
    expect(ok.status, ok.text).toBe(200);
    expect(ok.headers.get("cache-control")).toContain("no-store");
    const read = sharedClaimReply.parse(ok.json);
    expect(read.body).toBe("Örnek kazan basıncı yüksek.");
    expect(read.record).toEqual({ title: "Örnek Kazan Defteri", url: null, doc_date: null });
    // Not cited, for us only since the freeze, level 3, about a person, ours-only area: never read.
    for (const id of [
      w.facts.uncited,
      w.facts.ours,
      w.facts.high,
      w.facts.aboutPerson,
      w.facts.usOnly,
    ]) {
      expect((await claimCall(id)).status).toBe(404);
    }
    expect((await claimCall("00000000-0000-4000-8000-000000000000")).status).toBe(404);
    expect((await claimCall("ornek")).status).toBe(404);
    // Another Brain's link never reads this fact.
    const other = await world();
    const elsewhere = await h.call(`/api/p/${other.l.token}/claims/${w.facts.cited}`, {
      headers: { [SHARE_CODE_HEADER]: other.l.code },
    });
    expect(elsewhere.status).toBe(404);
    const wrong = w.l.code === "000001" ? "000002" : "000001";
    expect((await claimCall(w.facts.cited, wrong)).status).toBe(403);
  });

  it("F11.3: the page and each question say what is left; a link off has none; a closed link is 410 with its code", async () => {
    const w = await world();
    const page = async (l: Link, code = l.code) =>
      h.call(`/api/p/${l.token}/page`, { headers: { [SHARE_CODE_HEADER]: code } });
    const first = await page(w.l);
    expect(first.status, first.text).toBe(200);
    expect(prospectPage.parse(first.json).ask).toEqual({ on: true, cap: 20, left: 20 });
    const asked = await askCall(w.l, "Örnek soru?");
    expect(shareAskReply.parse(asked.json).left).toBe(19);
    expect(prospectPage.parse((await page(w.l)).json).ask?.left).toBe(19);
    const off = await link(w.brain.id, w.report, { answers: false });
    expect(prospectPage.parse((await page(off)).json).ask).toEqual({ on: false, cap: 20, left: 0 });

    await asOwner("update share_link set revoked_at = now() where id = $1", [w.l.id], true);
    const gone = await askCall(w.l, "Örnek soru?");
    expect(gone.status).toBe(410);
    expect(gone.json).toEqual({ error: "link_closed" });
    expect((await page(w.l)).status).toBe(410);
    expect((await answerCall(w.l, shareAskReply.parse(asked.json).id)).status).toBe(410);
    // Without the right code a closed link is as unknown as any other: 404, and no try is counted on it.
    const wrong = w.l.code === "000001" ? "000002" : "000001";
    expect((await askCall(w.l, "Örnek soru?", wrong)).status).toBe(404);
    expect((await page(w.l, wrong)).status).toBe(404);
    // An expired link reads as closed too.
    await asOwner(
      "update share_link set expires_at = now() - interval '1 minute' where id = $1",
      [off.id],
      true,
    );
    expect((await page(off)).status).toBe(410);
  });

  it("a wrong code is 403 and counts one try; no question is written", async () => {
    const w = await world();
    const wrong = w.l.code === "000001" ? "000002" : "000001";
    const reply = await askCall(w.l, "Örnek soru?", wrong);
    expect(reply.status).toBe(403);
    expect(await answersOf(w.l.id)).toBe(0);
    const tries = await asOwner<{ tries: number }>(
      "select tries from share_link where id = $1",
      [w.l.id],
      true,
    );
    expect(tries[0]?.tries).toBe(1);
  });

  it("a bad body is 400 and counts no try: empty, over 500 characters, a field more", async () => {
    const w = await world();
    expect((await askCall(w.l, "   ")).status).toBe(400);
    expect((await askCall(w.l, "x".repeat(501))).status).toBe(400);
    const extra = await h.call(`/api/p/${w.l.token}/ask`, {
      method: "POST",
      body: { question: "Örnek?", more: 1 },
      headers: { [SHARE_CODE_HEADER]: w.l.code },
    });
    expect(extra.status).toBe(400);
    expect(await answersOf(w.l.id)).toBe(0);
  });

  it("answers_off is 403, the link cap is 429, a second question in the window is 429", async () => {
    const w = await world();
    const off = await link(w.brain.id, w.report, { answers: false });
    const refused = await askCall(off, "Örnek soru?");
    expect(refused.status).toBe(403);
    expect(refused.json).toEqual({ error: "answers_off" });
    await asOwner("update brain set guest_questions = 0 where id = $1", [w.brain.id], true);
    const capped = await askCall(w.l, "Örnek soru?");
    expect(capped.status).toBe(429);
    expect(capped.json).toEqual({ error: "link_cap" });
    await asOwner("update brain set guest_questions = 5 where id = $1", [w.brain.id], true);
    const fresh = await link(w.brain.id, w.report);
    expect((await askCall(fresh, "Örnek soru?")).status).toBe(202);
    const again = await askCall(fresh, "Örnek soru?");
    expect(again.status).toBe(429);
    expect(again.json).toEqual({ error: "too_many_requests" });
  });

  it("a Brain whose Ask reserve is spent is 409 brain_cap", async () => {
    const w = await world();
    const put = await h.call(`/api/brains/${w.brain.slug}/package`, {
      method: "PUT",
      body: { month_usd: 10, ask_reserve_usd: 0, storage_bytes: 1024 ** 3 },
    });
    expect(put.status, put.text).toBe(200);
    const reply = await askCall(w.l, "Örnek soru?");
    expect(reply.status).toBe(409);
    expect(reply.json).toEqual({ error: "brain_cap" });
    expect(await answersOf(w.l.id)).toBe(0);
  });
});

describe("the caps per Brain and the record of questions", () => {
  it("GET and PUT guest-caps: defaults 20, 2.00 and 10.00, a founder sets them, bounds hold", async () => {
    const b = await madeBrain();
    const got = guestCapsReply.parse((await h.call(`/api/brains/${b.slug}/guest-caps`)).json);
    expect(got).toEqual({ questions: 20, usd: 2, month_usd: 10 });
    const put = await h.call(`/api/brains/${b.slug}/guest-caps`, {
      method: "PUT",
      body: { questions: 3, usd: 1.15, month_usd: 0.29 },
    });
    expect(put.status, put.text).toBe(200);
    expect(guestCapsReply.parse(put.json)).toEqual({ questions: 3, usd: 1.15, month_usd: 0.29 });
    for (const body of [
      { questions: 1001, usd: 1, month_usd: 10 },
      { questions: 3, usd: 100.01, month_usd: 10 },
      { questions: -1, usd: 1, month_usd: 10 },
      { questions: 3, usd: 0.501, month_usd: 10 },
      { questions: 3, usd: "1.00", month_usd: 10 },
      { questions: 3, usd: 1, month_usd: 1000.01 },
      { questions: 3, usd: 1 },
      { questions: 3, usd: 1, month_usd: 10, more: true },
    ]) {
      const r = await h.call(`/api/brains/${b.slug}/guest-caps`, { method: "PUT", body });
      expect(r.status, JSON.stringify(body)).toBe(400);
    }
    const audit = await asOwner<{ detail: unknown }>(
      "select detail from audit where action = 'brain.guest_caps' and object = $1",
      [`brain:${b.id}`],
    );
    expect(audit.map((a) => a.detail)).toEqual([{ questions: 3, usd: "1.15", month_usd: "0.29" }]);
  });

  it("GET links counts each link's questions; GET links/seen shows the question, cut to 200", async () => {
    const w = await world();
    const long = `Örnek ${"kazan ".repeat(80)}`.trim();
    expect((await askCall(w.l, long)).status).toBe(202);
    const links = linksReply.parse((await h.call(`/api/brains/${w.brain.slug}/links`)).json);
    expect(links.links.find((x) => x.id === w.l.id)?.questions).toBe(1);
    const seen = linksSeenReply.parse(
      (await h.call(`/api/brains/${w.brain.slug}/links/seen`)).json,
    );
    const q = seen.seen.find((s) => s.kind === "question");
    expect(q?.link_id).toBe(w.l.id);
    expect(q?.question).toBe(long.slice(0, 200));
  });
});
