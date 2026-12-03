// P10: table pieces and the count rule. Pure. Made-up "Örnek" text only. Each test fails when its rule is taken out of
// src/work/passages.ts or src/work/cited-answer.ts.

import { describe, expect, it } from "vitest";
import type { PacketPassage } from "../src/data/passages.js";
import { COUNT_RULE, citedRows, readCited, statedCount } from "../src/work/cited-answer.js";
import {
  type Citation,
  isTablePiece,
  sendPassages,
  sentMessage,
  sourceOf,
} from "../src/work/passages.js";

const ROWS = [
  "Örnek Yapı | Açık | 2026-01-05",
  "Örnek İnşaat | Kapalı | 2026-02-11",
  "Örnek Dağıtım | Açık | 2026-03-20",
];
const packet = (id: string, body: string): PacketPassage => ({
  id,
  recordId: "rec",
  recordTitle: "Örnek liste.xlsx",
  recordDate: null,
  body,
  anchors: ["a1"],
  score: 1,
});
const cite = (p: { index: number; id: string }, from: number, to: number, t: string): Citation => ({
  type: "search_result_location",
  search_result_index: p.index,
  source: sourceOf(p),
  start_block_index: from,
  end_block_index: to,
  cited_text: t,
});

describe("a table piece", () => {
  it("is a passage with cells joined by ' | ' in two or more places", () => {
    expect(isTablePiece(ROWS.join("\n"))).toBe(true);
    expect(isTablePiece("Tek | satır")).toBe(false);
    expect(isTablePiece("Düz metin, hiçbir hücre yok.")).toBe(false);
  });
  it("numbers extras after the sent ones and the sent message keeps them apart", () => {
    const sent = sendPassages([packet("p1", ROWS.join("\n"))]);
    const extra = sendPassages([packet("p2", ROWS.join("\n"))], 5, sent.length);
    expect(extra[0]?.index).toBe(1);
    const m = sentMessage(["p1"], true, {}, ["p2"]);
    expect(m.passages).toEqual(["p1"]);
    expect(m.extras).toEqual(["p2"]);
  });
});

describe("the count rule", () => {
  const HEADER = "Firma | Durum | Tarih";
  const lines = [HEADER, ...ROWS];
  const body = lines.join("\n");
  const sent = sendPassages([packet("p1", body)]);
  const p = sent[0];
  if (!p) throw new Error("no passage");
  p.header = HEADER;
  const on = { countRule: true };
  const whole = (n: number) => lines.slice(0, n).join("\n");
  const reply = (sentence: string, rows: number) => [
    { type: "text", text: sentence, citations: [cite(p, 0, 1, whole(rows))] },
  ];

  it("reads a count only when it is one whole number equal to the rows", () => {
    expect(statedCount("Üç sözleşme var: 3 açık.", 3)?.without).toBe("Üç sözleşme var: açık.");
    expect(statedCount("3 sözleşme, 3 kez", 3)).toBeNull();
    expect(statedCount("1.250 sözleşme", 250)).toBeNull();
    expect(statedCount("13 sözleşme", 3)).toBeNull();
    expect(statedCount("1 sözleşme", 1)).toBeNull();
  });

  it("does not read a number with a sign, unit, time word, month or ordinal as a count", () => {
    for (const s of [
      "Örnek Yapı 3 TL ödedi.",
      "Sözleşme 3 yıl sürer.",
      "3. sırada Örnek Yapı var.",
      "Sözleşme 3 Mart günü bitti.",
      "Ödeme ₺3 oldu.",
      "Örnek Yapı 3'üncü sırada.",
      "Süre 3-5 gün.",
      "Boyu 3 metre.",
      "Örnek Yapı ile 3 yıllık sözleşme var.",
      "Örnek Yapı 3 yıldır müşteri.",
      "Örnek Yapı işi 3 günde bitti.",
      "Örnek Yapı 3 kere aradı.",
      "Örnek Yapı payı 3 katı arttı.",
      "Örnek Yapı 3 saatte geldi.",
      "Örnek Yapı 3 yaşında.",
    ]) {
      expect(statedCount(s, 3)).toBeNull();
    }
    expect(statedCount("3 firma açık.", 3)).not.toBeNull();
    expect(statedCount("Listede 3 ayrı firma var.", 3)).not.toBeNull();
  });

  it("counts by place and never counts the header row", () => {
    const at = (rowsFrom: number, rowsTo: number) => ({
      passage: p,
      start: body.indexOf(lines[rowsFrom] as string),
      end: body.indexOf(lines[rowsTo - 1] as string) + (lines[rowsTo - 1] as string).length,
    });
    expect(citedRows([at(0, 3)])).toBe(2);
    expect(citedRows([at(1, 4)])).toBe(3);
    // two quotes holding two parts of one row make one row
    const row = body.indexOf(ROWS[0] as string);
    expect(
      citedRows([
        { passage: p, start: row, end: row + 5 },
        { passage: p, start: row + 8, end: row + 14 },
      ]),
    ).toBe(1);
  });

  it("accepts the right count and refuses the wrong one when the header and two rows are cited", () => {
    const right = readCited(
      reply("2 firma listede var: Örnek Yapı ve Örnek İnşaat.", 3),
      sent,
      [],
      on,
    );
    expect(right.known).toHaveLength(1);
    expect(right.known[0]?.countedRows).toBe(2);
    expect(right.counts.counted).toBe(1);
    const wrong = readCited(
      reply("3 firma listede var: Örnek Yapı ve Örnek İnşaat.", 3),
      sent,
      [],
      on,
    );
    expect(wrong.known).toHaveLength(0);
  });

  it("refuses a count that is not the rows cited", () => {
    const r = readCited(reply("5 firma listede var: Örnek Yapı ve Örnek İnşaat.", 3), sent, [], on);
    expect(r.known).toHaveLength(0);
    expect(r.counts.counted).toBe(0);
  });

  it("refuses a number that only looks like the count, with three rows cited", () => {
    for (const s of [
      "Örnek Yapı 3 TL ödedi.",
      "Örnek Yapı sözleşmesi 3 yıl sürer.",
      "3. sırada Örnek Yapı var.",
    ]) {
      expect(readCited(reply(s, 4), sent, [], on).known).toHaveLength(0);
    }
  });

  it("still refuses another number that is not in the cited rows", () => {
    const r = readCited(reply("2 firma var, Örnek Yapı 9.999 TL.", 3), sent, [], on);
    expect(r.known).toHaveLength(0);
  });

  it("does nothing with the switch off", () => {
    const r = readCited(reply("2 firma listede var: Örnek Yapı ve Örnek İnşaat.", 3), sent, []);
    expect(r.known).toHaveLength(0);
    expect(r.counts.counted).toBe(0);
  });

  it("keeps the prompt line apart from the answer system text", () => {
    expect(COUNT_RULE).toMatch(/header row/);
  });
});
