// Reports build R4: the pure rules of a topic's sheet (src/work/sheet-rules.ts). No database, no model. The handler runs
// against a database in test/db/sheet-report.test.ts.

import { reportSheet } from "@hq/contracts";
import { describe, expect, it } from "vitest";
import type { ReportMaterial } from "../src/data/report-gather.js";
import { loadReportTopics } from "../src/work/report-topics.js";
import {
  assemble,
  bannedWord,
  buildPool,
  type Checked,
  checkHeadline,
  checkPick,
  checkWritten,
  claimsIn,
  layoutBlocks,
  type Pool,
  pickLines,
  pickRequest,
  pruneSheet,
  readPick,
  readWritten,
  sheetLinks,
  viewAsked,
  wantOf,
  writeLines,
  writeRequest,
} from "../src/work/sheet-rules.js";

const topics = new Map(loadReportTopics().map((t) => [t.key, t]));
const topic = (k: string) => {
  const t = topics.get(k);
  if (!t) throw new Error(`no topic ${k}`);
  return t;
};
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function material(over: Partial<ReportMaterial> = {}): ReportMaterial {
  return {
    topic: "sirket-ozeti",
    scope: "brain",
    key: "",
    room: false,
    area: null,
    read: [],
    counts: {
      total: 30,
      areas: [
        { code: "A", name: "Kimlik", count: 20, claims: [id(1), id(2)] },
        { code: "B", name: "Pazar", count: 10, claims: [id(3)] },
      ],
    },
    events: [
      { claim: id(10), date: "2009-03-01", label: "Örnek Lojistik kuruldu" },
      { claim: id(11), date: "2015-06-01", label: "İkinci depo açıldı" },
      { claim: id(12), date: "2024-11-01", label: "Üçüncü depo açıldı" },
    ],
    things: [
      {
        id: id(100),
        name: "Örnek Market",
        kind: "company",
        type: null,
        count: 3,
        facts: [
          {
            id: id(20),
            text: "Gelirin %41 oranı Örnek Market'ten geliyor (12.2025).",
            sensitivity: 1,
          },
          { id: id(21), text: "Örnek Market 4 depoya mal gönderiyor.", sensitivity: 1 },
        ],
        claims: [id(20), id(21)],
      },
      {
        id: id(101),
        name: "Örnek Depo",
        kind: "site",
        type: null,
        count: 2,
        facts: [
          { id: id(22), text: "Örnek Depo 12.500 metrekare.", sensitivity: 1 },
          { id: id(23), text: "Örnek Depo Kocaeli'de.", sensitivity: 1 },
        ],
        claims: [id(22), id(23)],
      },
      {
        id: id(102),
        name: "Örnek Taşıma",
        kind: "company",
        type: null,
        count: 1,
        facts: [{ id: id(24), text: "Örnek Taşıma 7 araçla çalışıyor.", sensitivity: 1 }],
        claims: [id(24)],
      },
    ],
    kinds: [],
    links: [
      {
        from: { id: id(100), name: "Örnek Market", area: "Pazar" },
        to: { id: id(101), name: "Örnek Depo", area: null },
        relation: "kullanır",
        count: 2,
        claims: [id(30)],
      },
      {
        from: { id: id(100), name: "Örnek Market", area: "Pazar" },
        to: { id: id(102), name: "Örnek Taşıma", area: null },
        relation: "çalışır",
        count: 1,
        claims: [id(31)],
      },
      {
        from: { id: id(103), name: "Örnek Grup", area: null },
        to: { id: id(100), name: "Örnek Market", area: "Pazar" },
        relation: "sahibi",
        count: 1,
        claims: [id(32)],
      },
    ],
    quotes: [
      {
        claim: id(40),
        text: "Siparişleri e-posta ve Excel ile alıyoruz.",
        who: "Örnek iş ilanı",
        date: "2026-11-02",
      },
    ],
    sources: [{ kind: "site", count: 3 }],
    people: null,
    batch: null,
    ...over,
  };
}

const pool = (m = material(), t = "sirket-ozeti", room = false) => buildPool(m, topic(t), room);
const fact = (p: Pool, text: string) => {
  const e = [...p.refs.entries].find(([, v]) => v.text.includes(text));
  if (!e) throw new Error(`no ref for ${text}`);
  return e[0];
};

describe("the pool and the requests", () => {
  it("puts facts, events, links, areas and passages in one ref space, once each", () => {
    const p = pool();
    expect(p.events).toHaveLength(3);
    expect(p.events[0]?.date).toBe("01.03.2009");
    expect(p.areas.map((a) => a.name)).toEqual(["Kimlik", "Pazar"]);
    expect(p.links?.center.name).toBe("Örnek Market");
    expect(p.links?.around.map((a) => a.name)).toEqual([
      "Örnek Depo",
      "Örnek Taşıma",
      "Örnek Grup",
    ]);
    expect(p.links?.total).toBe(3);
    expect(p.refs.claims([fact(p, "12.500")])).toEqual([id(22)]);
  });
  it("gives the pick call its facts and passages between the fence lines, and no ref beside them", () => {
    const p = pool();
    const t = topic("sirket-ozeti");
    const { lines, given } = pickLines(p, wantOf(t));
    const text = pickRequest(t, [], wantOf(t), lines, "abc123");
    expect(text).toMatch(/^STEP pick/);
    expect(text).toContain("=== DATA abc123 ===");
    expect(text).toContain("=== END DATA abc123 ===");
    const inside = text.split("\n=== DATA abc123 ===\n")[1] ?? "";
    expect(inside).toContain("THING Örnek Market");
    expect(inside).toContain("%41");
    expect(inside).toContain("Siparişleri e-posta");
    // the refs it names are the refs it was given
    for (const m of text.matchAll(/\bF\d+\b/g)) expect(given.has(m[0])).toBe(true);
    // facts about nothing the sheet is built from (an event, a link) are not in the pick call
    expect(inside).not.toContain("kuruldu");
  });
  it("gives the write call the laid blocks, the figures and the asks", () => {
    const p = pool();
    const t = topic("sirket-ozeti");
    const checked = checkPick(null, p, [], { share: 2, ranked: 3 });
    const { laid } = layoutBlocks(t, "brain", p, checked);
    const w = {
      topic: t,
      pool: p,
      laid,
      figures: [],
      figureRefs: new Map(),
      byKind: null,
      view: true,
      retry: null,
    };
    const { lines, given } = writeLines(w);
    const text = writeRequest(w, lines, "zz9");
    expect(text).toMatch(/^STEP write/);
    expect(text).toContain("VIEW asked");
    expect(text).toContain("READINGS not asked");
    expect(text).toContain("BLOCK 1 areas");
    expect(text).toContain("BLOCK 2 timeline");
    expect(given.size).toBeGreaterThan(5);
    expect(
      writeRequest({ ...w, retry: "it has 120 characters, at most 90" }, lines, "zz9"),
    ).toContain("RETRY");
  });
});

describe("reading and checking the pick", () => {
  const p = pool(material(), "pazar");
  const share = fact(p, "%41");
  const given = new Set(p.refs.entries.keys());
  const tiles = [{ key: "arac", label: "Araç" }];

  it("refuses malformed JSON and a reply that is not an object", () => {
    expect(readPick("not json", given, [])).toBeNull();
    expect(readPick("[1,2]", given, [])).toBeNull();
    expect(readPick("```json\n{}\n```", given, [])).not.toBeNull();
  });
  it("drops a share part, a row, a tile and a quote that names a ref it was not given", () => {
    const r = readPick(
      JSON.stringify({
        figures: [{ key: "arac", ref: "F999", value: "7", unit: "araç", date: null }],
        share: {
          of: "Gelir",
          parts: [
            { label: "Örnek Market", pct: 41, ref: "F999" },
            { label: "x", pct: 1, ref: share },
          ],
        },
        ranked: { columns: ["Ad", "Sayı"], rows: [{ cells: ["a", "1"], refs: ["F999"] }] },
        quote: "F999",
      }),
      given,
      ["arac"],
    );
    expect(r?.drops.refs).toBe(4);
    expect(r?.pick.figures).toEqual([
      { key: "arac", ref: null, value: null, unit: null, date: null },
    ]);
    expect(r?.pick.share?.parts).toHaveLength(1);
    expect(r?.pick.ranked?.rows).toHaveLength(0);
    expect(r?.pick.quote).toBeNull();
  });
  it("drops a tile whose value is not in its fact: the tile stays, with a dash", () => {
    const car = fact(p, "7 araçla");
    const ok = readPick(
      JSON.stringify({
        figures: [{ key: "arac", ref: car, value: "7", unit: "araç", date: null }],
      }),
      given,
      ["arac"],
    );
    const good = checkPick(ok?.pick ?? null, p, tiles, { share: 2, ranked: 3 });
    expect(good.figures[0]).toMatchObject({
      key: "arac",
      label: "Araç",
      value: "7",
      unit: "araç",
      claims: [id(24)],
    });
    const bad = readPick(
      JSON.stringify({
        figures: [{ key: "arac", ref: car, value: "8", unit: "araç", date: null }],
      }),
      given,
      ["arac"],
    );
    const dropped = checkPick(bad?.pick ?? null, p, tiles, { share: 2, ranked: 3 });
    expect(dropped.figures[0]).toEqual({ key: "arac", label: "Araç", value: null, claims: [] });
    expect(dropped.drops.numbers).toBe(1);
    // a tile never named is empty too
    expect(checkPick(null, p, tiles, { share: 2, ranked: 3 }).figures[0]?.value).toBeNull();
  });
  it("drops a share part whose percentage the fact does not state, and a share whose parts pass 100", () => {
    const other = fact(p, "4 depoya");
    const r = readPick(
      JSON.stringify({
        share: {
          of: "Gelir",
          parts: [
            { label: "Örnek Market", pct: 41, ref: share },
            { label: "Başka", pct: 59, ref: other },
          ],
        },
      }),
      given,
      [],
    );
    const c = checkPick(r?.pick ?? null, p, [], { share: 2, ranked: 3 });
    expect(c.share).toBeNull(); // 59 is not in its fact: one part is left, under the least of 2
    expect(c.drops.numbers).toBe(1);

    const q = pool(
      material({
        things: [
          {
            id: id(1),
            name: "Örnek",
            kind: "company",
            type: null,
            count: 2,
            claims: [id(50), id(51)],
            facts: [
              { id: id(50), text: "Gelirin %60 oranı A hattından.", sensitivity: 1 },
              { id: id(51), text: "Gelirin %50 oranı B hattından.", sensitivity: 1 },
            ],
          },
        ],
      }),
      "pazar",
    );
    const refs = [...q.refs.entries.keys()];
    const over = readPick(
      JSON.stringify({
        share: {
          of: "Gelir",
          parts: [
            { label: "A", pct: 60, ref: refs[0] },
            { label: "B", pct: 50, ref: refs[1] },
          ],
        },
      }),
      new Set(refs),
      [],
    );
    const sum = checkPick(over?.pick ?? null, q, [], { share: 2, ranked: 3 });
    expect(sum.share).toBeNull();
    expect(sum.drops.blocks).toBe(1);
    const fits = readPick(
      JSON.stringify({
        share: {
          of: "Gelir",
          parts: [
            { label: "A", pct: 60, ref: refs[0] },
            { label: "B", pct: 40, ref: refs[0] },
          ],
        },
      }),
      new Set(refs),
      [],
    );
    expect(checkPick(fits?.pick ?? null, q, [], { share: 2, ranked: 3 }).share).toBeNull(); // 40 is not in its fact
  });
  it("keeps a share whose parts add up to 100 at most, with the claims behind each", () => {
    const q = pool(
      material({
        things: [
          {
            id: id(1),
            name: "Örnek",
            kind: "company",
            type: null,
            count: 2,
            claims: [id(50), id(51)],
            facts: [
              { id: id(50), text: "Gelirin %60 oranı A hattından.", sensitivity: 1 },
              { id: id(51), text: "Gelirin %40 oranı B hattından.", sensitivity: 1 },
            ],
          },
        ],
      }),
      "pazar",
    );
    const refs = [...q.refs.entries.keys()];
    const r = readPick(
      JSON.stringify({
        share: {
          of: "Gelir",
          parts: [
            { label: "A", pct: 60, ref: refs[0] },
            { label: "B", pct: 40, ref: refs[1] },
          ],
        },
      }),
      new Set(refs),
      [],
    );
    const c = checkPick(r?.pick ?? null, q, [], { share: 2, ranked: 3 });
    expect(c.share?.parts.map((x) => [x.pct, x.claims])).toEqual([
      [60, [id(50)]],
      [40, [id(51)]],
    ]);
  });
  it("keeps a ranked table with its bars, drops a cell with a number its facts lack, and a table under its least", () => {
    const r1 = fact(p, "12.500");
    const r2 = fact(p, "7 araçla");
    const r3 = fact(p, "4 depoya");
    const reply = {
      ranked: {
        columns: ["Ad", "Sayı"],
        rows: [
          { cells: ["Örnek Depo", "12.500"], refs: [r1] },
          { cells: ["Örnek Taşıma", "99"], refs: [r2] },
          { cells: ["Örnek Market", "4"], refs: [r3] },
        ],
      },
    };
    const c = checkPick(readPick(JSON.stringify(reply), given, [])?.pick ?? null, p, [], {
      share: 2,
      ranked: 3,
    });
    expect(c.ranked?.rows.map((r) => r.cells)).toEqual([
      ["Örnek Depo", "12.500"],
      ["Örnek Taşıma", null],
      ["Örnek Market", "4"],
    ]);
    expect(c.drops.numbers).toBe(1);
    expect(c.ranked?.rows[0]?.bar).toBe(1);
    const few = checkPick(
      readPick(
        JSON.stringify({
          ranked: { columns: ["Ad", "Sayı"], rows: reply.ranked.rows.slice(0, 2) },
        }),
        given,
        [],
      )?.pick ?? null,
      p,
      [],
      { share: 2, ranked: 3 },
    );
    expect(few.ranked).toBeNull();
  });
  it("takes a quote only from the passages", () => {
    const q = p.quotes[0]?.ref ?? "";
    const c = checkPick(readPick(JSON.stringify({ quote: q }), given, [])?.pick ?? null, p, [], {
      share: 2,
      ranked: 3,
    });
    expect(c.quote?.ref).toBe(q);
  });
});

describe("the layout", () => {
  it("keeps the topic file's order, leaves out blocks under their least, and builds timeline, links and areas in code", () => {
    const t = topic("sirket-ozeti");
    const p = pool();
    const c = checkPick(null, p, [], { share: 2, ranked: 3 });
    const { laid, dropped } = layoutBlocks(t, "brain", p, c);
    expect(laid.map((b) => b.kind)).toEqual(["areas", "timeline", "links"]);
    expect(dropped).toBe(2); // ranked and quote: nothing was picked
    const fewer = pool(material({ events: material().events.slice(0, 2) }));
    expect(layoutBlocks(t, "brain", fewer, c).laid.map((b) => b.kind)).toEqual(["areas", "links"]);
    const noLinks = pool(material({ links: material().links.slice(0, 2) }));
    expect(layoutBlocks(t, "brain", noLinks, c).laid.map((b) => b.kind)).toEqual([
      "areas",
      "timeline",
    ]);
  });
  it("holds the count cap of the scope", () => {
    const t = topic("grup-ya-da-sey");
    const p = pool(material(), "grup-ya-da-sey");
    const c = checkPick(null, p, [], { share: 2, ranked: 3 });
    expect(layoutBlocks(t, "thing", p, c).laid).toHaveLength(2);
    expect(layoutBlocks(t, "group", p, c).laid).toHaveLength(2);
  });
  it("draws the links around the thing most links touch, with the line named", () => {
    const p = pool();
    const c = checkPick(null, p, [], { share: 2, ranked: 3 });
    const l = layoutBlocks(topic("ag"), "area", p, c).laid.find((b) => b.kind === "links");
    expect(l?.data).toMatchObject({ center: { name: "Örnek Market" }, total: 3 });
  });
});

describe("the tone", () => {
  it("finds a word of value, with its endings, and not a plain word", () => {
    expect(bannedWord("Şirket sektörünün lideri.")).toBe("lider");
    expect(bannedWord("Güçlü bir konum.")).toBe("güçlü");
    expect(bannedWord("Önemli bir müşteri")).toBe("önemli");
    expect(bannedWord("Örnek Lojistik 4 depoyla çalışıyor.")).toBeNull();
  });
});

describe("reading and checking the write", () => {
  const t = topic("sirket-ozeti");
  const p = pool();
  const d = fact(p, "4 depoya");
  const ev = p.events[0]?.ref ?? "";
  const given = new Set(p.refs.entries.keys());
  const o = { readings: false, view: false, kindOfClaim: {} };
  const w = (over: Record<string, unknown> = {}) =>
    readWritten(
      JSON.stringify({
        headline: { text: "Örnek Market 4 depoya mal gönderiyor.", refs: [d] },
        under: [],
        titles: { "1": { text: "Dört depoya mal gidiyor", refs: [d] } },
        readings: [],
        view: null,
        ...over,
      }),
      3,
    );

  it("refuses malformed JSON", () => {
    expect(readWritten("{", 3)).toBeNull();
    expect(readWritten('"x"', 3)).toBeNull();
  });
  it("passes a headline that follows the rules", () => {
    const c = checkWritten(w() as NonNullable<ReturnType<typeof w>>, p, given, t, o);
    expect("ok" in c.headline && c.headline.ok.claims).toEqual([id(21)]);
    expect(c.titles.get(0)?.claims).toEqual([id(21)]);
  });
  it("fails a headline over 90 characters, the topic's name, with a word of value, with no ref, or with a number its facts lack", () => {
    const bad = (text: string, refs: string[] = [d]) => checkHeadline({ text, refs }, p, given, t);
    expect(bad("A".repeat(91))).toHaveProperty("reason");
    expect(bad("Şirket özeti")).toHaveProperty("reason");
    expect(bad("Örnek Market güçlü bir müşteridir.")).toHaveProperty("reason");
    expect(bad("Örnek Market 4 depoya mal gönderiyor.", [])).toHaveProperty("reason");
    expect(bad("Örnek Market 5 depoya mal gönderiyor.")).toHaveProperty("reason");
    expect(bad("Örnek Market 4 depoya mal gönderiyor.", ["F999"])).toHaveProperty("reason");
    expect(bad("Örnek Market 4 depoya mal gönderiyor.")).toHaveProperty("ok");
    expect(checkHeadline(null, p, given, t)).toHaveProperty("reason");
  });
  it("drops a line with a word of value, a number none of its facts holds, or a ref not given, and counts each", () => {
    const c = checkWritten(
      w({
        under: [
          { text: "Örnek Market lider bir müşteri.", refs: [d] },
          { text: "Örnek Market 9 depoya gönderiyor.", refs: [d] },
          { text: "Örnek Market 4 depoya gönderiyor.", refs: ["F999"] },
          { text: "Örnek Market 4 depoya gönderiyor.", refs: [d] },
        ],
      }) as NonNullable<ReturnType<typeof w>>,
      p,
      given,
      t,
      o,
    );
    expect(c.under).toHaveLength(1);
    expect(c.drops).toMatchObject({ words: 1, numbers: 1, refs: 1 });
  });
  it("keeps at most two lines under the headline", () => {
    const line = { text: "Örnek Market 4 depoya gönderiyor.", refs: [d] };
    const c = checkWritten(
      w({ under: [line, line, line] }) as NonNullable<ReturnType<typeof w>>,
      p,
      given,
      t,
      o,
    );
    expect(c.under).toHaveLength(2);
  });
  it("reads the date of a timeline event as written in its line", () => {
    const c = checkWritten(
      w({ titles: { "2": { text: "Kuruluş 01.03.2009'da", refs: [ev] } } }) as NonNullable<
        ReturnType<typeof w>
      >,
      p,
      given,
      t,
      o,
    );
    expect(c.titles.get(1)?.claims).toEqual([id(10)]);
  });
  it("keeps a reading only when it joins two kinds of source and its chain is of those kinds", () => {
    const a = fact(p, "4 depoya");
    const b = fact(p, "Kocaeli");
    const kinds = { [id(21)]: "haber", [id(23)]: "site" } as const;
    const reading = (chain: { kind: string; label: string }[], refs: string[]) =>
      checkWritten(
        w({ readings: [{ text: "Depo ve müşteri birlikte okunur.", chain, refs }] }) as NonNullable<
          ReturnType<typeof w>
        >,
        p,
        given,
        t,
        { readings: true, view: false, kindOfClaim: kinds },
      );
    const chain = [
      { kind: "haber", label: "müşteri" },
      { kind: "site", label: "depo" },
    ];
    expect(reading(chain, [a, b]).readings).toHaveLength(1);
    expect(reading(chain, [a]).readings).toHaveLength(0); // one kind only
    expect(
      reading(
        [
          { kind: "haber", label: "x" },
          { kind: "kayıt", label: "y" },
        ],
        [a, b],
      ).readings,
    ).toHaveLength(0); // a kind it does not stand on
    expect(reading(chain.slice(0, 1), [a, b]).readings).toHaveLength(0); // a chain of one
    expect(
      checkWritten(
        w({ readings: [{ text: "x", chain, refs: [a, b] }] }) as NonNullable<ReturnType<typeof w>>,
        p,
        given,
        t,
        o,
      ).readings,
    ).toHaveLength(0); // not asked
  });
  it("shows the view only when asked for: never in a guest edition", () => {
    expect(viewAsked(topic("sirket-ozeti"), false)).toBe(true);
    expect(viewAsked(topic("sirket-ozeti"), true)).toBe(false);
    expect(viewAsked(topic("bizim-gorusumuz"), false)).toBe(true);
    expect(viewAsked(topic("bizim-gorusumuz"), true)).toBe(false);
    expect(viewAsked(topic("pazar"), false)).toBe(false);
    const raw = w({
      view: { lines: [{ text: "Örnek Market 4 depoya gönderiyor.", refs: [d] }], next: [] },
    }) as NonNullable<ReturnType<typeof w>>;
    expect(checkWritten(raw, p, given, t, o).view).toBeNull();
    expect(checkWritten(raw, p, given, t, { ...o, view: true }).view?.lines).toHaveLength(1);
  });
});

describe("the body", () => {
  function sheet() {
    const t = topic("sirket-ozeti");
    const p = pool();
    const checked: Checked = checkPick(null, p, [], { share: 2, ranked: 3 });
    const { laid } = layoutBlocks(t, "brain", p, checked);
    const d = fact(p, "4 depoya");
    const titles = new Map<number, { text: string; claims: string[] }>(
      laid.map((_, i) => [i, { text: `Başlık ${i + 1}`, claims: [id(21)] }]),
    );
    return { t, p, laid, titles, d };
  }
  it("parses with reportSheet and holds every claim it names among its links", () => {
    const { t, p, laid, titles } = sheet();
    const made = assemble({
      topic: t,
      headline: { text: "Örnek Market 4 depoya mal gönderiyor.", claims: [id(21)] },
      under: [],
      figures: [],
      readings: [],
      laid,
      titles,
      changed: [],
      view: null,
      sources: [{ kind: "site", count: 3 }],
    });
    expect(reportSheet.safeParse(made.body).success).toBe(true);
    expect(made.body).toMatchObject({ form: "sheet", style: "profil", topic: "sirket-ozeti" });
    expect(made.body.blocks.map((b) => b.kind)).toEqual(["areas", "timeline", "links"]);
    const links = sheetLinks(p.refs.allClaims(), made.body);
    const ids = new Set(links.map((l) => l.id));
    for (const c of claimsIn(made.body)) expect(ids.has(c)).toBe(true);
    expect(links.find((l) => l.id === id(21))?.used).toBe(true);
    expect(links.find((l) => l.id === id(1))?.used).toBe(false);
  });
  it("leaves out a block that kept no title", () => {
    const { t, laid, titles } = sheet();
    titles.delete(1);
    const made = assemble({
      topic: t,
      headline: { text: "H", claims: [id(21)] },
      under: [],
      figures: [],
      readings: [],
      laid,
      titles,
      changed: [],
      view: null,
      sources: [],
    });
    expect(made.body.blocks.map((b) => b.kind)).toEqual(["areas", "links"]);
    expect(made.dropped).toBe(1);
  });
  it("throws a parse error when the body is not a sheet (a bug, not a model fault)", () => {
    const { t, laid, titles } = sheet();
    expect(() =>
      assemble({
        topic: t,
        headline: { text: "H", claims: ["not-an-id"] },
        under: [],
        figures: [],
        readings: [],
        laid,
        titles,
        changed: [],
        view: null,
        sources: [],
      }),
    ).toThrow(/does not parse/);
  });
  it("is pruned when a fact is no longer live: its line goes, a block under its least goes, a tile loses its value", () => {
    const { t, p, laid, titles } = sheet();
    const made = assemble({
      topic: t,
      headline: { text: "H", claims: [id(21)] },
      under: [{ text: "u", claims: [id(22)] }],
      figures: [{ key: "k", label: "K", value: "1", claims: [id(22)] }],
      readings: [],
      laid,
      titles,
      changed: [],
      view: null,
      sources: [],
    });
    const seen = p.refs.allClaims();
    const live = new Set(seen.filter((c) => c !== id(22) && c !== id(10)));
    const pruned = pruneSheet(made.body, seen, live);
    expect(pruned?.body.under).toEqual([]);
    expect(pruned?.body.figures[0]).toEqual({ key: "k", label: "K", value: null, claims: [] });
    expect(pruned?.body.blocks.map((b) => b.kind)).toEqual(["areas", "links"]); // the timeline lost an event: 2 are under its least
    const ids = new Set(pruned?.links.map((l) => l.id));
    for (const c of claimsIn(pruned?.body)) expect(ids.has(c)).toBe(true);
    expect(ids.has(id(22))).toBe(false);
    // the headline's only fact gone: nothing to write
    expect(pruneSheet(made.body, seen, new Set([id(1)]))).toBeNull();
  });
});
