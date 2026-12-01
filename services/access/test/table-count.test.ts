// P10: table pieces and the count rule. Pure. Made-up "Örnek" text only. Each test fails when its rule is taken out of
// src/work/passages.ts or src/work/cited-answer.ts.

import { describe, expect, it } from "vitest";
import type { PacketPassage } from "../src/data/passages.js";
import { citedRows, readCited, statedCount } from "../src/work/cited-answer.js";
import {
  type Citation,
  isTablePiece,
  rowLinesOf,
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
  it("gives its rows folded to Turkish lower case", () => {
    expect(rowLinesOf("başlık\nÖRNEK  YAPI | AÇIK | I")).toEqual(["örnek yapı | açık | ı"]);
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
  it("reads a count only when it is one whole number equal to the rows", () => {
    expect(statedCount("Üç sözleşme var: 3 açık.", 3)?.without).toBe("Üç sözleşme var: açık.");
    expect(statedCount("3 sözleşme, 3 kez", 3)).toBeNull();
    expect(statedCount("1.250 sözleşme", 250)).toBeNull();
    expect(statedCount("13 sözleşme", 3)).toBeNull();
    expect(statedCount("1 sözleşme", 1)).toBeNull();
  });

  const body = ROWS.join("\n");
  const sent = sendPassages([packet("p1", body)]);
  const p = sent[0];
  if (!p) throw new Error("no passage");
  const two = cite(p, 0, 1, `${ROWS[0]}\n${ROWS[1]}`);

  it("counts distinct rows once, also when two citations hold the same row", () => {
    const q = (t: string) => ({ passage: p, text: t });
    expect(citedRows([q(`${ROWS[0]}\n${ROWS[1]}`), q(ROWS[1] as string)])).toBe(2);
  });

  it("accepts a count that equals the rows cited, and records it", () => {
    const r = readCited(
      [
        {
          type: "text",
          text: "2 sözleşme listede var: Örnek Yapı ve Örnek İnşaat.",
          citations: [two],
        },
      ],
      sent,
      [],
    );
    expect(r.known).toHaveLength(1);
    expect(r.known[0]?.countedRows).toBe(2);
    expect(r.counts.counted).toBe(1);
  });

  it("refuses a count that is not the rows cited", () => {
    const r = readCited(
      [
        {
          type: "text",
          text: "5 sözleşme listede var: Örnek Yapı ve Örnek İnşaat.",
          citations: [two],
        },
      ],
      sent,
      [],
    );
    expect(r.known).toHaveLength(0);
    expect(r.counts.counted).toBe(0);
  });

  it("still refuses another number that is not in the cited rows", () => {
    const r = readCited(
      [{ type: "text", text: "2 sözleşme var, Örnek Yapı 9.999 TL.", citations: [two] }],
      sent,
      [],
    );
    expect(r.known).toHaveLength(0);
  });
});
