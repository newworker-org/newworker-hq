// The report sheet (contract line D-R1, migration 0090): the shape of Örnek Lojistik's whole-Brain sheet, each
// minimum, the share's sum, and the forms told apart.

import { describe, expect, it } from "vitest";
import {
  isReportSheet,
  REPORT_BLOCK_KINDS,
  REPORT_BLOCK_MIN,
  REPORT_SHEET_MAX,
  reportBlock,
  reportListLine,
  reportSheet,
  reportView,
} from "../src/index.js";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const line = (text: string, n = 1) => ({ text, claims: [id(n)] });
const events = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    date: `201${i}`,
    label: `Örnek olay ${i + 1}`,
    claims: [id(10 + i)],
  }));
const rows = (n: number, cells = 2) =>
  Array.from({ length: n }, (_, i) => ({
    cells: Array.from({ length: cells }, (_, c) => (c === 1 && i === 0 ? null : `Örnek ${i}`)),
    bar: i / n,
    claims: [id(20 + i)],
  }));
const around = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: id(40 + i),
    name: `Örnek ortak ${i + 1}`,
    area: "B",
    rel: "müşterisi",
  }));

/** Örnek Lojistik's whole-Brain sheet, as the 13 Dec preview draws it: every block once. */
function sheet() {
  return {
    form: "sheet",
    style: "profil",
    topic: "sirket-ozeti",
    headline: line("Örnek Lojistik soğuk zincirde üç bölgeye büyüyor"),
    under: [line("Örnek alt satır bir", 2), line("Örnek alt satır iki", 3)],
    figures: [
      { key: "kurulus", label: "Kuruluş", value: "2009", claims: [id(4)] },
      {
        key: "calisan",
        label: "Çalışan",
        value: "420",
        unit: "kişi",
        date: "2026",
        claims: [id(5)],
      },
      { key: "ciro", label: "Ciro", value: null, claims: [] },
    ],
    readings: [
      {
        text: "Örnek okuma",
        chain: [
          { kind: "org", label: "Örnek Lojistik" },
          { kind: "org", label: "Örnek Gıda" },
        ],
        claims: [id(6)],
      },
    ],
    blocks: [
      { kind: "timeline", title: line("Örnek zaman"), data: { events: events(3) } },
      {
        kind: "share",
        title: line("Örnek pay"),
        data: {
          of: "gelir",
          parts: [
            { label: "Gıda", pct: 55.5, area: "B", claims: [id(30)] },
            { label: "İlaç", pct: 30, claims: [id(31)] },
          ],
        },
      },
      {
        kind: "ranked",
        title: line("Örnek sıra"),
        data: { columns: ["Ad", "Şehir"], rows: rows(3) },
      },
      {
        kind: "links",
        title: line("Örnek bağ"),
        data: {
          center: { id: id(39), name: "Örnek Lojistik", area: "B" },
          around: around(3),
          total: 7,
        },
      },
      {
        kind: "quote",
        title: line("Örnek söz"),
        data: { text: "Örnek alıntı.", who: "Örnek Kişi", date: "2025", claims: [id(50)] },
      },
      {
        kind: "areas",
        title: line("Örnek alanlar"),
        data: {
          rows: [
            { area: "B", count: 12 },
            { area: "D", count: 0 },
          ],
          total: 12,
        },
      },
    ],
    changed: [line("Örnek değişen")],
    view: { lines: [line("Örnek görüş")], next: [line("Örnek sonraki adım")] },
    sources: [
      { kind: "web", count: 14 },
      { kind: "file", count: 3 },
    ],
  };
}
type Sheet = ReturnType<typeof sheet>;
const blockOf = (s: Sheet, kind: string) => {
  const b = s.blocks.find((x) => x.kind === kind);
  if (!b) throw new Error(kind);
  return b as { kind: string; title: unknown; data: Record<string, unknown> };
};
const refused = (s: unknown) => expect(reportSheet.safeParse(s).success).toBe(false);

describe("the report sheet (D-R1)", () => {
  it("reads Örnek Lojistik's whole sheet, every block kind once", () => {
    const got = reportSheet.parse(sheet());
    expect(got.blocks.map((b) => b.kind)).toEqual([...REPORT_BLOCK_KINDS]);
    expect(isReportSheet(got)).toBe(true);
  });

  it("the parts that are optional may be left out: changed, view, steps", () => {
    const { changed: _c, view: _v, ...rest } = sheet();
    expect(reportSheet.safeParse(rest).success).toBe(true);
    expect(
      reportSheet.safeParse({
        ...rest,
        style: "is",
        steps: [
          { label: "Ara", count: 40 },
          { label: "Oku", count: 12 },
        ],
      }).success,
    ).toBe(true);
  });

  it("refuses a block under its minimum, one kind at a time", () => {
    expect(REPORT_BLOCK_MIN).toMatchObject({ timeline: 3, share: 2, ranked: 3, links: 3 });
    let s = sheet();
    blockOf(s, "timeline").data.events = events(REPORT_BLOCK_MIN.timeline - 1);
    refused(s);
    s = sheet();
    const share = blockOf(s, "share").data as { parts: unknown[] };
    share.parts = share.parts.slice(0, REPORT_BLOCK_MIN.share - 1);
    refused(s);
    s = sheet();
    blockOf(s, "ranked").data.rows = rows(REPORT_BLOCK_MIN.ranked - 1);
    refused(s);
    s = sheet();
    const links = blockOf(s, "links").data;
    links.around = around(REPORT_BLOCK_MIN.links - 1);
    links.total = 2;
    refused(s);
  });

  it("refuses more than the sheet holds: lines under, figures, readings, blocks", () => {
    const s = sheet();
    refused({ ...s, under: [...s.under, line("Örnek üçüncü")] });
    refused({
      ...s,
      figures: Array.from({ length: REPORT_SHEET_MAX.figures + 1 }, () => s.figures[0]),
    });
    refused({
      ...s,
      readings: Array.from({ length: REPORT_SHEET_MAX.readings + 1 }, () => s.readings[0]),
    });
    refused({ ...s, blocks: [...s.blocks, s.blocks[0]] });
  });

  it("refuses a share whose parts add up past 100, and a pct out of 0 to 100", () => {
    let s = sheet();
    const parts = (blockOf(s, "share").data as { parts: { pct: number }[] }).parts;
    (parts[1] as { pct: number }).pct = 44.6;
    refused(s);
    (parts[1] as { pct: number }).pct = 44.5;
    expect(reportSheet.safeParse(s).success).toBe(true);
    s = sheet();
    ((blockOf(s, "share").data as { parts: { pct: number }[] }).parts[0] as { pct: number }).pct =
      -1;
    refused(s);
  });

  it("refuses a ranked row with a cell too many or too few, and a bar past 1", () => {
    let s = sheet();
    blockOf(s, "ranked").data.rows = [...rows(2), ...rows(1, 3)];
    refused(s);
    s = sheet();
    blockOf(s, "ranked").data.rows = [...rows(2), ...rows(1, 1)];
    refused(s);
    s = sheet();
    blockOf(s, "ranked").data.rows = [...rows(2), { cells: ["a", "b"], bar: 1.5, claims: [] }];
    refused(s);
  });

  it("refuses a links block whose total is under the things drawn", () => {
    const s = sheet();
    blockOf(s, "links").data.total = 2;
    refused(s);
  });

  it("refuses an unknown block kind, an unknown key, a bad topic, a bad style and a line without claims", () => {
    expect(reportBlock.safeParse({ kind: "compare", title: line("Örnek"), data: {} }).success).toBe(
      false,
    );
    const s = sheet();
    refused({ ...s, blocks: [{ kind: "compare", title: line("Örnek"), data: {} }] });
    refused({ ...s, extra: 1 });
    refused({ ...s, topic: "Şirket özeti" });
    refused({ ...s, topic: "x".repeat(41) });
    refused({ ...s, style: "misafir" });
    refused({ ...s, form: "old" });
    refused({ ...s, headline: { text: "Örnek" } });
    refused({ ...s, sources: undefined });
  });

  it("a report's body is either form; the list line and the view carry the topic", () => {
    const old = {
      lead: line("Örnek özet"),
      notable: [],
      people: [],
      changed: [],
      gaps: [],
      next: [],
    };
    const view = {
      id: id(1),
      scope: "brain",
      scope_key: "",
      edition: 1,
      room: false,
      frozen: true,
      written_at: "2026-12-15T10:00:00.000Z",
      written_by: "reporter",
      number: 1,
      kind: "first",
      topic: "sirket-ozeti",
      body: sheet(),
    };
    const read = reportView.parse(view);
    expect(isReportSheet(read.body) ? read.body.headline.text : null).toBe(
      "Örnek Lojistik soğuk zincirde üç bölgeye büyüyor",
    );
    const before = reportView.parse({ ...view, topic: undefined, body: old });
    expect(isReportSheet(before.body)).toBe(false);
    expect(before.topic).toBeUndefined();
    expect(reportView.safeParse({ ...view, body: { ...sheet(), blocks: [{}] } }).success).toBe(
      false,
    );
    const listLine = {
      id: id(1),
      number: 1,
      kind: "first",
      written_at: "2026-12-15T10:00:00.000Z",
      title: "",
      frozen: true,
      pdf: null,
      printing: true,
      topic: "sirket-ozeti",
      headline: "Örnek Lojistik soğuk zincirde üç bölgeye büyüyor",
    };
    expect(reportListLine.parse(listLine).topic).toBe("sirket-ozeti");
    expect(reportListLine.safeParse({ ...listLine, headline: "ö".repeat(161) }).success).toBe(
      false,
    );
    expect(reportListLine.safeParse({ ...listLine, topic: "Bad Topic" }).success).toBe(false);
  });
});
