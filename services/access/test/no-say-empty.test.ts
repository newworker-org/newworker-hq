// A20j: "the files do not say" first keeps Known empty. Pure. Made-up "Örnek" text only, fake model blocks. Each test
// fails when its rule is taken out of src/work/cited-answer.ts.

import { describe, expect, it } from "vitest";
import { type ReplyBlock, readCited } from "../src/work/cited-answer.js";
import { type Citation, type SentPassage, sendPassages, sourceOf } from "../src/work/passages.js";
import { readSearchConfig } from "../src/work/search-config.js";

const BODY = "Şirketin 2024 yılı satış geliri 5 milyon TL olarak gerçekleşti.";
const [p] = sendPassages([
  {
    id: "pid-1",
    recordId: "rec",
    recordTitle: "Örnek rapor.pdf",
    recordDate: null,
    body: BODY,
    anchors: ["a1"],
    score: 1,
  },
]) as [SentPassage];
const cite = (): Citation => ({
  type: "search_result_location",
  search_result_index: p.index,
  source: sourceOf(p),
  start_block_index: 0,
  end_block_index: 1,
  cited_text: p.blocks.join(" "),
});
const text = (t: string, citations: Citation[] | null = null): ReplyBlock => ({
  type: "text",
  text: t,
  citations,
});

const NO = "Dosyalar bunu söylemiyor.";
const GOOD = "Şirketin 2024 yılı satış geliri 5 milyon TL olarak gerçekleşti.";
const NEAR = "Örnek A.Ş. 2024 cirosu 5 milyon TL oldu.";
const firstNo = [text(NO), text(GOOD, [cite()])];
const on = { countRule: false, noSayEmpty: true };
const off = { countRule: false };

describe("no_say_empty, off", () => {
  it("gives exactly what main gives for a first block that says the files do not say", () => {
    const main = readCited(firstNo, [p], []);
    expect(main.known).toHaveLength(1);
    expect(readCited(firstNo, [p], [], off)).toEqual(main);
    expect(readCited(firstNo, [p], [], { ...off, noSayEmpty: false })).toEqual(main);
    expect(main.counts).not.toHaveProperty("no_say_emptied");
  });
  it("is off in config/search.yaml", () => {
    expect(readSearchConfig().noSayEmpty).toBe(false);
  });
});

describe("no_say_empty, on", () => {
  it("first block says it: Known is empty, refused holds the sentence, the count is right", () => {
    const r = readCited(firstNo, [p], [], on);
    expect(r.known).toEqual([]);
    expect(r.counts.known).toBe(0);
    expect(r.refused).toEqual([
      { sentence: GOOD, why: "the reply's first line says the files do not say it" },
    ]);
    expect(r.counts.no_say_emptied).toBe(1);
    expect(r.counts.says_files_do_not_say).toBe(true);
  });
  it("counts every sentence moved", () => {
    const r = readCited([text(NO), text(GOOD, [cite()]), text(GOOD, [cite()])], [p], [], on);
    expect(r.known).toEqual([]);
    expect(r.counts.no_say_emptied).toBe(2);
    expect(r.refused).toHaveLength(2);
  });
  it("a line in the second block changes nothing", () => {
    const reply = [text(GOOD, [cite()]), text(NO)];
    const main = readCited(reply, [p], []);
    const r = readCited(reply, [p], [], on);
    expect(r.known).toHaveLength(1);
    expect(r.known).toEqual(main.known);
    expect(r.refused).toEqual(main.refused);
    expect(r.counts.no_say_emptied).toBe(0);
  });
  it("an empty first block is not the first block", () => {
    const r = readCited([text("  "), text(NO), text(GOOD, [cite()])], [p], [], on);
    expect(r.known).toEqual([]);
  });
  it("a reply without such a line is unchanged", () => {
    const reply = [text(GOOD, [cite()])];
    const r = readCited(reply, [p], [], on);
    expect(r.known).toEqual(readCited(reply, [p], []).known);
    expect(r.counts.no_say_emptied).toBe(0);
  });
  it("works with quoteFallback on: fallback quotes go to refused too", () => {
    const reply = [text(NO), text(NEAR, [cite()])];
    const both = { countRule: false, quoteFallback: true, noSayEmpty: true };
    const r = readCited(reply, [p], [], both);
    expect(r.known).toEqual([]);
    // With the first line first, the fallback is skipped anyway; a good sentence still moves.
    const r2 = readCited([text(NO), text(GOOD, [cite()]), text(NEAR, [cite()])], [p], [], both);
    expect(r2.known).toEqual([]);
    expect(r2.counts.no_say_emptied).toBe(1);
    expect(r2.refused.map((x) => x.sentence)).toContain(GOOD);
  });
});
