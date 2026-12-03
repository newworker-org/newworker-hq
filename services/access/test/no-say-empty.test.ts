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
  it("is on in config/search.yaml (kept by judge 20m, switched on by page 20o)", () => {
    expect(readSearchConfig().noSayEmpty).toBe(true);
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
  it("works with quoteFallback on: a good sentence after the line still moves", () => {
    const both = { countRule: false, quoteFallback: true, noSayEmpty: true };
    const r = readCited([text(NO), text(GOOD, [cite()]), text(NEAR, [cite()])], [p], [], both);
    expect(r.known).toEqual([]);
    expect(r.counts.no_say_emptied).toBe(1);
    expect(r.refused.map((x) => x.sentence)).toContain(GOOD);
  });
  it("a cited first block is an answer, not the line: unchanged", () => {
    // A cited "there is no X" sentence is a fact of the passage, even when the pattern matches it.
    const NEG = "Örnek A.Ş. kaynakları arasında kömür bulunmuyor.";
    const [q] = sendPassages([
      {
        id: "pid-2",
        recordId: "rec2",
        recordTitle: "Örnek enerji.pdf",
        recordDate: null,
        body: NEG,
        anchors: ["a2"],
        score: 1,
      },
    ]) as [SentPassage];
    const c: Citation = {
      type: "search_result_location",
      search_result_index: q.index,
      source: sourceOf(q),
      start_block_index: 0,
      end_block_index: 1,
      cited_text: q.blocks.join(" "),
    };
    const reply = [text("Örnek belgeler kömür içermiyor.", [c])];
    const main = readCited(reply, [q], []);
    expect(main.known).toHaveLength(1);
    const r = readCited(reply, [q], [], on);
    expect(r.known).toEqual(main.known);
    expect(r.counts.no_say_emptied).toBe(0);
  });
  it("a partly missing answer is emptied too (chosen: the first line rules the whole reply)", () => {
    // The page's rule, with its known cost (report a20f): a right part after an uncited "not in the files" line is lost.
    const r = readCited(
      [text("Belgelerde 2025 yer almıyor; 2024 için:"), text(GOOD, [cite()])],
      [p],
      [],
      on,
    );
    expect(r.known).toEqual([]);
    expect(r.counts.no_say_emptied).toBe(1);
  });
});
