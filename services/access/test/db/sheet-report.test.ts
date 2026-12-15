// Reports build R4: the reporter writes a topic's sheet (src/work/sheet-report.ts, src/data/reports.ts writeScopeEdition),
// against a real database with the fake model. Made-up "Örnek" data only. Runs in a database of its own.

import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { reportSheet } from "@hq/contracts";
import { CORE_SCHEMA, load } from "js-yaml";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createData, type Data } from "../../src/data/index.js";
import { reportDedupe } from "../../src/data/reports.js";
import { nodePool } from "../../src/platform/node.js";
import type { ModelRequest } from "../../src/platform/types.js";
import { reporterHandler } from "../../src/work/batch-report.js";
import { readReportConfig } from "../../src/work/report-config.js";
import { readReviewConfig } from "../../src/work/review-config.js";
import { type LoopDeps, tick } from "../../src/work/run.js";
import { claimsIn } from "../../src/work/sheet-rules.js";
import { FakeModel } from "../support/model.js";
import { devSettings, TestClock } from "../support/platform.js";
import { ACCESS_URL, addPerson, asOwner, harness, unique } from "./support.js";

const CARD = load(
  readFileSync(
    join(import.meta.dirname, "..", "..", "..", "..", "workers", "reporter.yaml"),
    "utf8",
  ),
  { schema: CORE_SCHEMA },
) as Record<string, unknown>;

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;
let pool: ReturnType<typeof nodePool>;
let data: Data;
const clock = new TestClock(Date.now());
const fake = new FakeModel(clock);
const config = readReportConfig();
const owner = <R extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  values: unknown[] = [],
) => asOwner<R>(sql, values, true);

// ---------- the fake model ----------

const dataOf = (request: ModelRequest) => {
  const text = String(request.messages[0]?.content ?? "");
  const m = /\n=== DATA (\w+) ===\n([\s\S]*?)\n=== END DATA \1 ===/.exec(text);
  return { text, body: m?.[2] ?? "" };
};
const mode = { headline: "ok" as "ok" | "long" | "firstLong" | "adjective", writes: 0 };
fake.script = (request) => {
  const { text, body } = dataOf(request);
  const refs = [...body.matchAll(/\bF\d+\b/g)].map((m) => m[0]);
  const first = refs[0] ?? "F1";
  if (text.startsWith("STEP pick")) {
    const things = [...body.matchAll(/^THING .*\n(F\d+) /gm)].map((m) => m[1] as string);
    const passage = /^PASSAGE (F\d+) /m.exec(body)?.[1] ?? null;
    return JSON.stringify({
      figures: [],
      share: null,
      ranked: {
        columns: ["Konu", "Bilgi"],
        rows: things
          .slice(0, 5)
          .map((r, i) => ({ cells: [`Örnek konu ${LETTERS[i]}`, null], refs: [r] })),
      },
      quote: passage,
    });
  }
  if (text.startsWith("STEP write")) {
    mode.writes += 1;
    const blocks = Number(/^BLOCKS (\d+)/m.exec(text)?.[1] ?? 0);
    const bad =
      mode.headline === "long" || (mode.headline === "firstLong" && !text.includes("RETRY"));
    const headline = bad
      ? { text: "Örnek ".repeat(30), refs: [first] }
      : mode.headline === "adjective"
        ? { text: "Örnek şirket lider konumda.", refs: [first] }
        : { text: "Örnek şirket kayıtlı.", refs: [first] };
    const titles: Record<string, unknown> = {};
    for (let i = 1; i <= blocks; i++)
      titles[String(i)] = { text: `Örnek başlık ${LETTERS[i]}`, refs: [first] };
    return JSON.stringify({
      headline,
      under: [{ text: "Örnek alt satır.", refs: [first] }],
      titles,
      readings: [],
      view: text.includes("VIEW asked")
        ? {
            lines: [{ text: "Örnek görüş satırı.", refs: [first] }],
            next: [{ text: "Örnek adım.", refs: [first] }],
          }
        : null,
    });
  }
  // The old form (a task with no topic): the scope-report calls.
  if (text.startsWith("STEP group")) {
    return JSON.stringify({
      sentences: [
        { text: "Örnek grup cümlesi.", refs: [first] },
        { text: "Örnek grup cümlesi iki.", refs: [refs[1] ?? first] },
      ],
    });
  }
  const sums = [...body.matchAll(/\[((?:F\d+(?:, )?)+)\]/g)].flatMap((m) =>
    (m[1] as string).split(", "),
  );
  return JSON.stringify({
    sentences: ["bir", "iki", "üç", "dört"].map((w, i) => ({
      text: `Örnek rapor cümlesi ${w}.`,
      refs: [sums[i % sums.length] as string],
    })),
    next: [],
  });
};
const LETTERS = "abcdefgh";
const sentTexts = () => fake.sent.map((r) => dataOf(r).text);

// ---------- the world of a test ----------

let n = 0;
async function newBrain() {
  const rows = await owner<{ id: string }>(
    `insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text`,
    [unique("ornek-sayfa")],
  );
  return rows[0]?.id ?? "";
}
async function newRecord(brain: string, kind = "note") {
  n += 1;
  const rows = await owner<{ id: string }>(
    `insert into record (brain_id, kind, origin, title, sensitivity, state)
     values ($1, $2, 'typed', $3, 2, 'read') returning id::text`,
    [brain, kind, `Örnek kaynak ${n}`],
  );
  return rows[0]?.id ?? "";
}
async function newThing(brain: string, name: string, kind = "other") {
  const rows = await owner<{ id: string }>(
    `insert into thing (brain_id, name, section_code, kind) values ($1, $2, 'B', $3) returning id::text`,
    [brain, name, kind],
  );
  return rows[0]?.id ?? "";
}
type Fact = {
  section?: string;
  body?: string;
  kind?: string;
  about?: string | null;
  to?: string | null;
  room?: boolean;
  from?: string | null;
  quote?: string | null;
  rec?: string;
};
async function newFact(brain: string, f: Fact = {}) {
  n += 1;
  const rec = f.rec ?? (await newRecord(brain, f.room ? "web" : "note"));
  let passage: string | null = null;
  if (f.quote) {
    const p = await owner<{ id: string }>(
      "insert into passage (record_id, body) values ($1, $2) returning id::text",
      [rec, f.quote],
    );
    passage = p[0]?.id ?? null;
  }
  const checked = f.room === true || f.quote !== undefined;
  const rows = await owner<{ id: string }>(
    `insert into claim (brain_id, kind, about_id, to_id, relation, section_code, short, body, origin, record_id,
                        passage_id, quote, state, sensitivity, sensitivity_stated, seen_by, trust, check_verdict,
                        checked_by_worker, checked_at, true_from, date_basis)
     values ($1, $2, $3, $4, case when $2 = 'relation' then 'owns' end, $5, $6, $7, 'hand', $8, $9, $10, 'live', 2, 2,
             $11, $12, case when $13 then 'holds' end, case when $13 then 'checker' end,
             case when $13 then now() end, $14::date, $15)
     returning id::text`,
    [
      brain,
      f.kind ?? "fact",
      f.about ?? null,
      f.to ?? null,
      f.section ?? "B",
      `Örnek kısa ${n}`,
      f.body ?? `Örnek bilgi ${n}`,
      rec,
      passage,
      f.quote ?? null,
      f.room ? "room" : "us",
      checked ? "checked" : "draft",
      checked,
      f.from ?? null,
      f.from ? "stated" : null,
    ],
  );
  return rows[0]?.id ?? "";
}
/** A Brain with things in three areas, dated events, a hub with four links, a quote: the ground of a whole-company sheet. */
async function newCompany(o: { room?: boolean; person?: string } = {}) {
  const b = await newBrain();
  const room = o.room === true;
  const ids: Record<string, string[]> = { B: [], D: [], I: [] };
  const things: string[] = [];
  for (let i = 0; i < 4; i++) {
    const t = await newThing(b, `Örnek Konu ${i + 1}`);
    things.push(t);
    for (const [section, list] of Object.entries(ids)) {
      list.push(
        await newFact(b, {
          about: t,
          section,
          room,
          body: `Örnek ${section} bilgisi ${i + 1} metni.`,
          from: section === "I" && i < 3 ? `201${i}-03-01` : null,
        }),
      );
    }
  }
  for (const t of things.slice(1)) {
    ids.B?.push(
      await newFact(b, { kind: "relation", about: things[0], to: t, section: "N", room }),
    );
  }
  ids.B?.push(
    await newFact(b, {
      section: "B",
      room,
      quote: "Örnek söz: siparişler e-posta ile alınıyor.",
      rec: await newRecord(b, "web"),
    }),
  );
  if (o.person) {
    const role = await newThing(b, o.person, "role");
    await newFact(b, {
      about: role,
      section: "D",
      room,
      body: `${o.person} Örnek Depo müdürüdür.`,
    });
  }
  return { b, ids, things };
}

const sheetsOf = (brain: string, room = false) =>
  owner<{
    id: string;
    edition: number;
    frozen: boolean;
    topic: string | null;
    body: Record<string, unknown>;
  }>(
    `select id::text, edition, frozen, topic, body from report where brain_id = $1 and scope = 'brain' and room = $2 order by edition`,
    [brain, room],
  );
const linksOf = (id: string) =>
  owner<{ claim_id: string }>("select claim_id::text from report_claim where report_id = $1", [id]);
const handoverOf = async (task: string) =>
  (await owner<{ handover: string | null }>("select handover from task where id = $1", [task]))[0]
    ?.handover ?? "";
const deps = (): LoopDeps => ({
  data,
  provider: fake,
  clock,
  log: () => {},
  handlers: { reporter: reporterHandler(data, readReviewConfig(), config) },
  settleMs: 2_000,
  stepRetryMs: [0, 0],
});
const run = async (id: string) => {
  for (let tries = 0; ; tries += 1) {
    const r = await tick(deps(), id, { rounds: false });
    const out =
      r.kind === "ran"
        ? { state: r.state as string, why: r.why }
        : { state: "idle", why: r.why ?? "" };
    if (out.state !== "stopped" || !/month/i.test(out.why) || tries >= 20) return out;
    await owner(
      "update task set state = 'queued', wake_at = now(), lease_until = null where id = $1",
      [id],
    );
    await new Promise((done) => setTimeout(done, 250));
  }
};
async function queue(brain: string, input: Record<string, unknown>, edition = 1, k = 1) {
  const budget = (CARD.budget as { usd: number }).usd;
  const rows = await owner<{ id: string }>(
    `insert into task (brain_id, worker, kind, trigger, input, budget_usd, state, dedupe)
     values ($1, 'reporter', 'summary', 'ask', $2::jsonb, $3, 'queued', $4) returning id::text`,
    [
      brain,
      JSON.stringify({ scope: "brain", key: "", edition, ...input }),
      budget,
      reportDedupe(brain, { scope: "brain", key: "", room: input.room === true }, edition, k),
    ],
  );
  return rows[0]?.id ?? "";
}

beforeAll(async () => {
  h = harness(devSettings(email));
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
  pool = nodePool(ACCESS_URL, () => {});
  data = createData(pool);
  await owner(
    "update worker_card set status = 'retired' where worker = 'reporter' and status = 'current'",
  );
  await owner(
    `insert into worker_card (worker, n, card, status)
     values ('reporter', (select coalesce(max(n), 0) + 1 from worker_card where worker = 'reporter'), $1::jsonb, 'current')`,
    [JSON.stringify(CARD)],
  );
});
afterAll(async () => {
  await h.end();
  await pool.end();
});

describe("an upload's sheet", () => {
  it("yukleme writes the figures and the steps from the drop's counts, a share by area, and a body that parses", async () => {
    mode.headline = "ok";
    const b = await newBrain();
    const batch = randomUUID();
    await owner("insert into batch (id, brain_id) values ($1, $2)", [batch, b]);
    for (const section of ["B", "B", "D"]) {
      const rec = await owner<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, sensitivity, state, batch_id)
         values ($1, 'file', 'typed', 'Örnek dosya', 2, 'read', $2) returning id::text`,
        [b, batch],
      );
      await newFact(b, { section, rec: rec[0]?.id });
    }
    const budget = (CARD.budget as { usd: number }).usd;
    const t = await owner<{ id: string }>(
      `insert into task (brain_id, worker, kind, trigger, input, budget_usd, state, dedupe)
       values ($1, 'reporter', 'summary', 'ask', $2::jsonb, $3, 'queued', $4) returning id::text`,
      [
        b,
        JSON.stringify({ scope: "batch", batch_id: batch, topic: "yukleme" }),
        budget,
        `review:${batch}:topic`,
      ],
    );
    const sent = fake.sent.length;
    expect((await run(t[0]?.id ?? "")).state).toBe("done");
    const rows = await owner<{
      topic: string | null;
      frozen: boolean;
      body: Record<string, unknown>;
    }>(
      "select topic, frozen, body from report where brain_id = $1 and scope = 'batch' and scope_key = $2",
      [b, batch],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.topic).toBe("yukleme");
    expect(rows[0]?.frozen).toBe(false);
    const parsed = reportSheet.safeParse(rows[0]?.body);
    expect(parsed.success).toBe(true);
    expect(parsed.data?.style).toBe("is");
    expect(parsed.data?.figures.map((f) => [f.key, f.value])).toEqual([
      ["read", "3"],
      ["added", "3"],
      ["changed", "0"],
      ["clashing", "0"],
      ["waiting_for_you", "0"],
      ["unreadable", "0"],
    ]);
    expect(parsed.data?.steps?.map((x) => x.label)).toEqual([
      "Geldi",
      "Okundu",
      "Ayrıldı",
      "Anlaşıldı",
    ]);
    expect(parsed.data?.blocks.map((x) => x.kind)).toEqual(["share"]);
    // the pick call is not made for an upload: its numbers are counts code read
    expect(
      sentTexts()
        .slice(sent)
        .map((x) => x.split("\n")[0]),
    ).toEqual(["STEP write"]);
  }, 30_000);
});

describe("a topic's sheet", () => {
  it("sirket-ozeti writes one unfrozen edition with its topic, a body that parses and every cited fact linked, and our view", async () => {
    mode.headline = "ok";
    const { b } = await newCompany();
    const task = await queue(b, { topic: "sirket-ozeti" });
    const sent = fake.sent.length;
    expect((await run(task)).state).toBe("done");
    const rows = await sheetsOf(b);
    expect(await handoverOf(task)).toMatch(/^edition 1 written/);
    expect(rows).toHaveLength(1);
    const [r] = rows;
    expect(r?.topic).toBe("sirket-ozeti");
    expect(r?.frozen).toBe(false);
    const parsed = reportSheet.safeParse(r?.body);
    expect(parsed.success).toBe(true);
    const body = parsed.data;
    expect(body?.form).toBe("sheet");
    expect(body?.headline.text).toBe("Örnek şirket kayıtlı.");
    expect(body?.blocks.map((x) => x.kind)).toEqual([
      "areas",
      "timeline",
      "ranked",
      "links",
      "quote",
    ]);
    expect(body?.view?.lines).toHaveLength(1);
    expect(body?.sources.length).toBeGreaterThan(0);
    const linked = new Set((await linksOf(r?.id as string)).map((l) => l.claim_id));
    for (const c of claimsIn(body)) expect(linked.has(c)).toBe(true);
    // two calls: the pick, then the write; the dropped lines are counted in the handover only when there were any
    const asked = sentTexts().slice(sent);
    expect(asked.map((t) => t.split("\n")[0])).toEqual(["STEP pick", "STEP write"]);
    expect(await handoverOf(task)).toMatch(/^edition 1 written \(report /);
  }, 30_000);

  it("kimlik writes only facts of its area", async () => {
    const { b, ids } = await newCompany();
    expect((await run(await queue(b, { topic: "kimlik" }))).state).toBe("done");
    const [r] = await sheetsOf(b);
    expect(r?.topic).toBe("kimlik");
    expect(reportSheet.safeParse(r?.body).success).toBe(true);
    const mine = new Set(ids.I);
    const cited = claimsIn(r?.body);
    expect(cited.length).toBeGreaterThan(0);
    for (const c of cited) expect(mine.has(c)).toBe(true);
    for (const l of await linksOf(r?.id as string)) expect(mine.has(l.claim_id)).toBe(true);
    expect(r?.body).not.toHaveProperty("view");
  }, 30_000);

  it("a guest edition has no view and no person's name, anywhere: in the body or in what the model was sent", async () => {
    mode.headline = "ok";
    const { b } = await newCompany({ room: true, person: "ÖRNEK-KISI-ADI" });
    const sent = fake.sent.length;
    expect((await run(await queue(b, { topic: "sirket-ozeti", room: true }))).state).toBe("done");
    const [r] = await sheetsOf(b, true);
    expect(r?.topic).toBe("sirket-ozeti");
    expect(reportSheet.safeParse(r?.body).success).toBe(true);
    expect(r?.body).not.toHaveProperty("view");
    expect(JSON.stringify(r?.body)).not.toContain("ÖRNEK-KISI-ADI");
    const asked = sentTexts().slice(sent);
    expect(asked.length).toBeGreaterThan(0);
    for (const t of asked) {
      expect(t).not.toContain("ÖRNEK-KISI-ADI");
      if (t.startsWith("STEP write")) expect(t).toContain("VIEW not asked");
    }
  }, 30_000);

  it("a headline over 90 characters twice writes no edition, and the task ends done with the reason", async () => {
    mode.headline = "long";
    mode.writes = 0;
    const { b } = await newCompany();
    const task = await queue(b, { topic: "sirket-ozeti" });
    expect((await run(task)).state).toBe("done");
    expect(await sheetsOf(b)).toHaveLength(0);
    expect(mode.writes).toBe(2);
    expect(await handoverOf(task)).toMatch(/no edition written: the headline failed twice/);
    mode.headline = "ok";
  }, 30_000);

  it("a headline that fails once is asked again with the reason, and the second one is written", async () => {
    mode.headline = "firstLong";
    mode.writes = 0;
    const { b } = await newCompany();
    const sent = fake.sent.length;
    expect((await run(await queue(b, { topic: "sirket-ozeti" }))).state).toBe("done");
    expect(mode.writes).toBe(2);
    expect(await sheetsOf(b)).toHaveLength(1);
    expect(
      sentTexts()
        .slice(sent)
        .filter((t) => t.includes("RETRY")),
    ).toHaveLength(1);
    mode.headline = "ok";
  }, 30_000);

  it("a headline with a word of value never gets written", async () => {
    mode.headline = "adjective";
    const { b } = await newCompany();
    expect((await run(await queue(b, { topic: "sirket-ozeti" }))).state).toBe("done");
    expect(await sheetsOf(b)).toHaveLength(0);
    mode.headline = "ok";
  }, 30_000);

  it("an unknown topic and a topic that does not serve the scope fail the task with a reason", async () => {
    const { b } = await newCompany();
    const unknown = await queue(b, { topic: "yok-boyle-bir-konu" });
    expect((await run(unknown)).state).toBe("failed");
    const wrong = await queue(b, { topic: "grup-ya-da-sey" }, 1, 2);
    expect((await run(wrong)).state).toBe("failed");
    const ours = await queue(b, { topic: "bizim-gorusumuz", room: true }, 1, 3);
    expect((await run(ours)).state).toBe("failed");
    expect(await sheetsOf(b)).toHaveLength(0);
  }, 30_000);

  it("a task without a topic still writes the old form, frozen, with no topic", async () => {
    const { b } = await newCompany();
    expect((await run(await queue(b, {}))).state).toBe("done");
    const [r] = await sheetsOf(b);
    expect(r?.topic).toBeNull();
    expect(r?.frozen).toBe(true);
    expect(r?.body).toHaveProperty("lead");
    expect(r?.body).not.toHaveProperty("form");
  }, 30_000);

  it("the second edition of a topic carries what changed since the first", async () => {
    mode.headline = "ok";
    const { b } = await newCompany();
    expect((await run(await queue(b, { topic: "sirket-ozeti" }))).state).toBe("done");
    await newFact(b, { section: "B", body: "Örnek yeni bilgi sonradan eklendi." });
    expect((await run(await queue(b, { topic: "sirket-ozeti" }, 2, 1))).state).toBe("done");
    const rows = await sheetsOf(b);
    expect(rows.map((r) => r.edition)).toEqual([1, 2]);
    expect(reportSheet.safeParse(rows[1]?.body).success).toBe(true);
  }, 60_000);
});
