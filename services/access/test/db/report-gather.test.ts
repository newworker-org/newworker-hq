// Reports build R3: the gather of a topic's sheet (src/data/report-gather.ts), against a real database, as the access
// service reads it (through the seal). Made-up "Örnek" data only. Shares the scratch database: every Brain is its own.

import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createData, type Data } from "../../src/data/index.js";
import { GATHER_MAX, type ReportMaterial } from "../../src/data/report-gather.js";
import { nodePool } from "../../src/platform/node.js";
import { loadReportTopics } from "../../src/work/report-topics.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

let pool: ReturnType<typeof nodePool>;
let data: Data;
const owner = <R extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  values: unknown[] = [],
) => asOwner<R>(sql, values, true);

beforeAll(() => {
  pool = nodePool(ACCESS_URL, () => {});
  data = createData(pool);
});
afterAll(() => pool.end());

let n = 0;
async function newBrain() {
  const rows = await owner<{ id: string }>(
    `insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text`,
    [unique("ornek-topla")],
  );
  return rows[0]?.id ?? "";
}
async function newRecord(brain: string, kind = "note", o: { batch?: string; title?: string } = {}) {
  n += 1;
  const rows = await owner<{ id: string }>(
    `insert into record (brain_id, kind, origin, title, sensitivity, state, batch_id)
     values ($1, $2, 'typed', $3, 2, 'read', $4) returning id::text`,
    [brain, kind, o.title ?? `Örnek kaynak ${n}`, o.batch ?? null],
  );
  return rows[0]?.id ?? "";
}
async function newThing(brain: string, name: string, o: { kind?: string; section?: string } = {}) {
  const rows = await owner<{ id: string }>(
    `insert into thing (brain_id, name, section_code, kind) values ($1, $2, $3, $4) returning id::text`,
    [brain, name, o.section ?? "B", o.kind ?? "other"],
  );
  return rows[0]?.id ?? "";
}
type Fact = {
  section?: string;
  body?: string;
  kind?: string;
  about?: string | null;
  to?: string | null;
  sens?: number;
  room?: boolean;
  trust?: "draft" | "checked";
  state?: string;
  rec?: string | null;
  from?: string | null;
  basis?: string | null;
  quote?: string | null;
};
async function newFact(brain: string, f: Fact = {}) {
  n += 1;
  const checked = f.trust === "checked" || f.room === true;
  let passage: string | null = null;
  const rec = f.rec === undefined ? await newRecord(brain) : f.rec;
  if (f.quote && rec) {
    const p = await owner<{ id: string }>(
      "insert into passage (record_id, body) values ($1, $2) returning id::text",
      [rec, f.quote],
    );
    passage = p[0]?.id ?? null;
  }
  const rows = await owner<{ id: string }>(
    `insert into claim (brain_id, kind, about_id, to_id, relation, section_code, short, body, origin, record_id,
                        passage_id, quote, state, sensitivity, sensitivity_stated, seen_by, trust, check_verdict,
                        checked_by_worker, checked_at, true_from, date_basis)
     values ($1, $2, $3, $4, case when $2 = 'relation' then 'owns' end, $5, $6, $7, 'hand', $8, $9, $10, $11, $12, $12,
             $13, $14, case when $15 then 'holds' end, case when $15 then 'checker' end,
             case when $15 then now() end, $16::date, $17)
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
      f.state ?? "live",
      f.sens ?? 2,
      f.room ? "room" : "us",
      checked ? "checked" : "draft",
      checked,
      f.from ?? null,
      f.basis ?? null,
    ],
  );
  return rows[0]?.id ?? "";
}
const TOPICS = loadReportTopics();
const topicNamed = (key: string) => {
  const found = TOPICS.find((t) => t.key === key);
  if (!found) throw new Error(`no topic ${key}`);
  return found;
};
const gather = (
  brain: string,
  topic: string,
  scope: "brain" | "group" | "thing" | "batch" = "brain",
  key = "",
  room = false,
) =>
  data.reports.gather(brain, {
    topic: topicNamed(topic),
    scope,
    key,
    room,
  });
const idsOf = (m: ReportMaterial) => JSON.stringify(m);
// The areas block counts every live fact and carries sample ids of them, so a fact that is only
// left out of the parts (not live-excluded) may show there. Used only where that is meant.
const partsOf = (m: ReportMaterial) => JSON.stringify({ ...m, counts: { total: m.counts.total } });

describe("gather: the scope", () => {
  it("an area topic sees only its area, and the counts match", async () => {
    const b = await newBrain();
    const pazar = [await newFact(b), await newFact(b), await newFact(b)];
    const other = [
      await newFact(b, { section: "D" }),
      await newFact(b, { section: "D" }),
      await newFact(b, { section: "I" }),
    ];
    await newFact(b, { kind: "gap" });
    await newFact(b, { state: "proposed" });
    const area = await gather(b, "pazar");
    expect(area.area).toBe("Pazar");
    expect(area.counts.total).toBe(3);
    expect(area.counts.areas.map((a) => [a.name, a.count])).toEqual([["Pazar", 3]]);
    expect(area.counts.areas[0]?.claims.sort()).toEqual([...pazar].sort());
    for (const id of other) expect(idsOf(area)).not.toContain(id);
    const whole = await gather(b, "sirket-ozeti");
    expect(whole.counts.total).toBe(6);
    expect(whole.counts.areas.map((a) => [a.name, a.count])).toEqual([
      ["Pazar", 3],
      ["Operasyon", 2],
      ["Kimlik", 1],
    ]);
    expect(whole.read).toEqual([
      "counts",
      "sources",
      "events",
      "things",
      "links",
      "quotes",
      "people",
    ]);
    expect(area.read).not.toContain("links");
  });

  it("never shows a fact of another Brain", async () => {
    const a = await newBrain();
    const c = await newBrain();
    const mine = await newFact(a, { body: "Örnek aynı cümle." });
    const theirs = await newFact(c, {
      body: "Örnek aynı cümle.",
      from: "2020-01-01",
      basis: "stated",
    });
    const m = await gather(a, "sirket-ozeti");
    expect(idsOf(m)).toContain(mine);
    expect(idsOf(m)).not.toContain(theirs);
    expect(m.counts.total).toBe(1);
    expect(m.events).toEqual([]);
  });

  it("counts the sources by the sheet foot's kinds", async () => {
    const b = await newBrain();
    await newFact(b, { rec: await newRecord(b, "web") });
    await newFact(b, { rec: await newRecord(b, "web") });
    await newFact(b, { rec: await newRecord(b, "notice") });
    await newFact(b, { rec: await newRecord(b, "registry") });
    const file = await newRecord(b, "file");
    await newFact(b, { rec: file });
    await newFact(b, { rec: file });
    await newFact(b, { rec: null });
    const m = await gather(b, "sirket-ozeti");
    expect(m.sources).toEqual([
      { kind: "site", count: 2 },
      { kind: "haber", count: 1 },
      { kind: "kayıt", count: 1 },
      { kind: "dosya", count: 1 },
    ]);
  });
});

describe("gather: the guest edition", () => {
  it("drops a fact that fails the room rule, names no person and counts them", async () => {
    const b = await newBrain();
    const org = await newThing(b, "Örnek Market");
    const person = await newThing(b, "Örnek Kişi", { kind: "role", section: "P" });
    const ok = await newFact(b, {
      room: true,
      about: org,
      body: "Örnek Market 40 mağaza işletiyor.",
    });
    const notRoom = await newFact(b, { about: org, trust: "checked" });
    const draft = await newFact(b, { about: org, room: true, trust: "draft" });
    const tooHigh = await newFact(b, { about: org, room: true, sens: 3 });
    const aboutPerson = await newFact(b, { room: true, about: person, body: "Örnek Kişi müdür." });
    const personArea = await newFact(b, { section: "P", sens: 3, about: person, room: true });
    await owner(
      "update claim set trust = 'draft', check_verdict = null, checked_by_worker = null, checked_at = null where id = $1",
      [draft],
    );

    const ours = await gather(b, "sirket-ozeti");
    expect(ours.people?.count).toBe(1);
    expect(ours.people?.named?.map((p) => p.name)).toEqual(["Örnek Kişi"]);

    const room = await gather(b, "sirket-ozeti", "brain", "", true);
    expect(room.room).toBe(true);
    expect(room.counts.total).toBe(1);
    expect(room.things.map((t) => t.claims)).toEqual([[ok]]);
    for (const id of [notRoom, draft, tooHigh, aboutPerson, personArea]) {
      expect(idsOf(room)).not.toContain(id);
    }
    expect(room.people).toEqual({ count: 1, named: null });
    expect(idsOf(room)).not.toContain("Örnek Kişi");
  });

  it("refuses a guest edition of a topic that is ours only", async () => {
    const b = await newBrain();
    await expect(gather(b, "bizim-gorusumuz", "brain", "", true)).rejects.toThrow(/guest edition/);
  });
});

describe("gather: events, things, links, quotes", () => {
  it("keeps the oldest and the newest of many dated facts, and only the date a fact states", async () => {
    const b = await newBrain();
    const stated = [];
    for (let i = 0; i < 50; i++) {
      const day = new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10);
      stated.push(await newFact(b, { section: "I", from: day, basis: "stated" }));
    }
    const filed = await newFact(b, { section: "I", from: "2019-01-01", basis: "file" });
    const elsewhere = await newFact(b, { section: "B", from: "2018-01-01", basis: "stated" });
    const m = await gather(b, "kimlik");
    expect(m.events).toHaveLength(GATHER_MAX.events);
    expect(m.events[0]).toMatchObject({ date: "2020-01-01", claim: stated[0] });
    expect(m.events[39]).toMatchObject({ date: "2020-02-19", claim: stated[49] });
    expect(m.events.map((e) => e.date)).toEqual([...m.events.map((e) => e.date)].sort());
    expect(partsOf(m)).not.toContain(stated[25]);
    expect(partsOf(m)).not.toContain(filed);
    expect(idsOf(m)).not.toContain(elsewhere);
    const few = await gather(
      await (async () => {
        const c = await newBrain();
        await newFact(c, { section: "I", from: "2021-05-01", basis: "stated" });
        return c;
      })(),
      "kimlik",
    );
    expect(few.events).toHaveLength(1);
  });

  it("caps the things at 50 and their facts at 10, most facts first, and keeps a fact's own words", async () => {
    const b = await newBrain();
    const big = await newThing(b, "Örnek Büyük");
    const ids = [];
    for (let i = 0; i < 12; i++) {
      ids.push(await newFact(b, { about: big, body: `Örnek ${i + 1}. mağaza, ciro 2.500 TL.` }));
    }
    for (let i = 0; i < 54; i++) await newFact(b, { about: await newThing(b, `Örnek Konu ${i}`) });
    const m = await gather(b, "pazar");
    expect(m.things).toHaveLength(GATHER_MAX.things);
    expect(m.things[0]).toMatchObject({ id: big, count: 12 });
    expect(m.things[0]?.facts).toHaveLength(GATHER_MAX.factsPerThing);
    expect(m.things[0]?.facts[0]?.text).toContain("2.500");
    expect(m.things.every((t) => t.facts.length <= GATHER_MAX.factsPerThing)).toBe(true);
    expect(m.kinds[0]).toMatchObject({ kind: "other", things: 55, facts: 66 });
    expect(m.kinds[0]?.claims.length).toBeLessThanOrEqual(GATHER_MAX.claimsPerLine);
  });

  it("reads the real links of a thing, grouped, at most 40", async () => {
    const b = await newBrain();
    const hub = await newThing(b, "Örnek Merkez");
    const first = await newThing(b, "Örnek Ortak");
    const twice = [
      await newFact(b, { kind: "relation", about: hub, to: first, section: "N" }),
      await newFact(b, { kind: "relation", about: hub, to: first, section: "N" }),
    ];
    for (let i = 0; i < 44; i++) {
      await newFact(b, {
        kind: "relation",
        about: hub,
        to: await newThing(b, `Örnek Uç ${i}`),
        section: "N",
      });
    }
    const m = await gather(b, "grup-ya-da-sey", "thing", hub);
    expect(m.links).toHaveLength(GATHER_MAX.links);
    expect(m.links[0]).toMatchObject({ relation: "owns", count: 2 });
    expect(m.links[0]?.from).toMatchObject({ id: hub, name: "Örnek Merkez" });
    expect(m.links[0]?.to).toMatchObject({ id: first });
    expect([...(m.links[0]?.claims ?? [])].sort()).toEqual([...twice].sort());
    const none = await gather(b, "pazar");
    expect(none.links).toEqual([]);
  });

  it("keeps passages that can stand as a quote, at most 10, and names the source", async () => {
    const b = await newBrain();
    const words = "Örnek müşteri teslimatın yarım günde yapıldığını söyledi.";
    const rec = await newRecord(b, "web", { title: "Örnek Haber Sitesi" });
    const quoted = [];
    for (let i = 0; i < 12; i++) {
      quoted.push(await newFact(b, { rec, quote: `${words} ${i}`, trust: "checked" }));
    }
    const long = await newFact(b, { rec, quote: "Örnek uzun söz. ".repeat(60), trust: "checked" });
    const draft = await newFact(b, { rec, quote: `${words} taslak` });
    const m = await gather(b, "pazar");
    expect(m.quotes).toHaveLength(GATHER_MAX.quotes);
    expect(m.quotes[0]?.text.startsWith(words)).toBe(true);
    expect(m.quotes[0]?.who).toBe("Örnek Haber Sitesi");
    expect(partsOf(m)).not.toContain(long);
    expect(partsOf(m)).not.toContain(draft);
    const room = await gather(b, "pazar", "brain", "", true);
    expect(room.quotes).toEqual([]);
  });
});

describe("gather: a drop", () => {
  it("reads the drop's files, their facts and the counts of its report", async () => {
    const b = await newBrain();
    const batch = randomUUID();
    const f1 = await newRecord(b, "file", { batch, title: "Örnek dosya bir" });
    const f2 = await newRecord(b, "file", { batch, title: "Örnek dosya iki" });
    await newFact(b, { rec: f1 });
    await newFact(b, { rec: f1 });
    await newFact(b, { rec: f2 });
    await newFact(b);
    const m = await gather(b, "yukleme", "batch", batch);
    expect(m.counts.total).toBe(3);
    expect(m.batch).toMatchObject({
      files: 2,
      read: 2,
      added: 3,
      changed: 0,
      clashing: 0,
      waiting: 0,
    });
    expect(m.batch?.list.map((f) => [f.title, f.claims])).toEqual([
      ["Örnek dosya bir", 2],
      ["Örnek dosya iki", 1],
    ]);
    expect(m.sources).toEqual([{ kind: "dosya", count: 2 }]);
    expect(m.people).toBeNull();
  });
});
