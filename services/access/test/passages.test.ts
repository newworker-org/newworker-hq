// S1b and A6: the blocks of a passage, a citation checked against it, and the reading of a reply
// with citations. Pure. Made-up "Örnek" text only. Each test fails when its rule is taken out of
// src/work/passages.ts or src/work/cited-answer.ts.

import { describe, expect, it } from "vitest";
import type { PassageFact } from "../src/data/answer-facts.js";
import type { PacketPassage } from "../src/data/passages.js";
import { ANSWER_SYSTEM, problemKind, readCited } from "../src/work/cited-answer.js";
import {
  type Citation,
  citedQuote,
  factHolding,
  holdsReplacedFact,
  PASSAGES_ANSWERED,
  type SentPassage,
  searchResultBlock,
  sendPassages,
  sentenceBlocks,
  sourceOf,
} from "../src/work/passages.js";

const BODY =
  "Örnek Yapı A.Ş. teminat mektubu tutarı 2.500.000 TL olarak belirlendi. Mektup 2027 yılı sonunda iade edilecektir. Depo Ankara'da açılmadı, İzmir'de açıldı.";
const found = (body: string, id = "pid-1"): PacketPassage => ({
  id,
  recordId: "rec",
  recordTitle: "Örnek belge.pdf",
  recordDate: "2026-05-04",
  body,
  anchors: ["anchor-1"],
  score: 1,
});
const sent = (body = BODY): SentPassage[] => sendPassages([found(body)]);
const cite = (p: SentPassage, from: number, to: number, text?: string): Citation => ({
  type: "search_result_location",
  search_result_index: p.index,
  source: sourceOf(p),
  start_block_index: from,
  end_block_index: to,
  cited_text: text ?? p.blocks.slice(from, to).join(" "),
});
const text = (t: string, citations: Citation[] | null = null) => ({
  type: "text",
  text: t,
  citations,
});

describe("the blocks of a passage", () => {
  it("are exact pieces of the passage, cut at a sentence end, and a short piece joins its neighbour", () => {
    const blocks = sentenceBlocks(BODY);
    expect(blocks).toHaveLength(3);
    for (const b of blocks) expect(BODY).toContain(b);
    const short = sentenceBlocks(
      "Örnek Yapı A.Ş. teminat mektubu tutarı belirlendi. Tamam. Bu da başka bir cümle olarak yazıldı burada.",
    );
    expect(short).toHaveLength(2);
    expect(short[1]).toMatch(/^Tamam\. Bu da/);
  });
  it("a text with no sentence end is one block, a text of white space is none", () => {
    expect(sentenceBlocks("kısa bir yazı")).toEqual(["kısa bir yazı"]);
    expect(sentenceBlocks("  \n ")).toEqual([]);
  });
});

describe("the passages that go to the model", () => {
  it("are the best 20, whole, with the file name and the date in the title; an empty one is left out", () => {
    const many = Array.from({ length: 25 }, (_, i) => found(BODY, `pid-${i}`));
    many.splice(3, 0, found("   ", "pid-empty"));
    const s = sendPassages(many);
    expect(s).toHaveLength(PASSAGES_ANSWERED);
    expect(PASSAGES_ANSWERED).toBe(20);
    expect(s.map((p) => p.id)).not.toContain("pid-empty");
    expect(s.map((p) => p.index)).toEqual(s.map((_, i) => i));
    expect(s[0]?.body).toBe(BODY);
    const b = searchResultBlock(s[0] as SentPassage);
    expect(b).toMatchObject({
      type: "search_result",
      source: "passage:pid-0",
      title: "Örnek belge.pdf, 2026-05-04",
      citations: { enabled: true },
    });
    expect(b.content.map((c) => c.text)).toEqual(s[0]?.blocks);
  });
});

describe("a citation against its passage", () => {
  it("is good when the block range is real and its text is in the passage letter for letter; the quote is our text", () => {
    const [p] = sent() as [SentPassage];
    const r = citedQuote(
      [p],
      cite(p, 0, 1, "örnek yapı a.ş. teminat mektubu tutarı 2.500.000 tl olarak belirlendi."),
    );
    expect(r).toMatchObject({ ok: true, text: p.blocks[0] });
  });
  it("is refused when the cited text is not in the passage", () => {
    const [p] = sent() as [SentPassage];
    const r = citedQuote(
      [p],
      cite(p, 0, 1, "Örnek Yapı A.Ş. teminat mektubu tutarı 3.500.000 TL olarak belirlendi."),
    );
    expect(r).toMatchObject({ ok: false, why: expect.stringContaining("cited text not found") });
  });
  it("is refused when it is shorter than 3 words", () => {
    const [p] = sent() as [SentPassage];
    expect(citedQuote([p], cite(p, 0, 1, "Örnek Yapı"))).toMatchObject({
      ok: false,
      why: expect.stringContaining("shorter than 3 words"),
    });
  });
  it("is refused when it names a block that was not sent: a place, a source or a range that is not there", () => {
    const [p] = sent() as [SentPassage];
    const not = (c: Citation) =>
      expect(citedQuote([p], c)).toMatchObject({
        ok: false,
        why: expect.stringContaining("not sent"),
      });
    not({ ...cite(p, 0, 1), search_result_index: 1 });
    not({ ...cite(p, 0, 1), source: "passage:baska" });
    not(cite(p, 0, 9));
    not(cite(p, 2, 2));
    expect(citedQuote([p], { ...cite(p, 0, 1), type: "char_location" })).toMatchObject({
      ok: false,
    });
  });
  it("two blocks joined by the provider without a space are read from our own blocks", () => {
    const [p] = sent() as [SentPassage];
    const joined = (p.blocks[0] as string) + (p.blocks[1] as string);
    expect(citedQuote([p], cite(p, 0, 2, joined))).toMatchObject({ ok: true });
  });
});

describe("a reply with citations, read", () => {
  const [p] = sent() as [SentPassage];
  const none: PassageFact[] = [];

  it("a cited block is a Known sentence with the quote cut from the passage", () => {
    const r = readCited(
      [
        text("Örnek Yapı A.Ş. teminat mektubu tutarı 2.500.000 TL olarak belirlendi.", [
          cite(p, 0, 1),
        ]),
      ],
      [p],
      none,
    );
    expect(r.refused).toEqual([]);
    expect(r.known).toHaveLength(1);
    expect(r.known[0]?.quotes[0]?.text).toBe(p.blocks[0]);
  });
  it("a block with no citation is Thinking, never Known; blocks are not joined", () => {
    const r = readCited(
      [
        text("Dosyalara göre şöyle:"),
        text("Mektup 2027 yılı sonunda iade edilecektir.", [cite(p, 1, 2)]),
        text("Başka bir şey bilmiyorum."),
      ],
      [p],
      none,
    );
    expect(r.known.map((k) => k.sentence)).toEqual(["Mektup 2027 yılı sonunda iade edilecektir."]);
    expect(r.uncited).toEqual(["Dosyalara göre şöyle:", "Başka bir şey bilmiyorum."]);
    expect(r.uncitedBeside).toBe(2);
  });
  it("a cited text that is not in the passage is refused: the block is Thinking and the reason is kept", () => {
    const r = readCited(
      [
        text("Teminat 9.000.000 TL oldu.", [
          cite(p, 0, 1, "Teminat mektubu tutarı 9.000.000 TL olarak belirlendi."),
        ]),
      ],
      [p],
      none,
    );
    expect(r.known).toEqual([]);
    expect(r.uncited).toEqual(["Teminat 9.000.000 TL oldu."]);
    expect(r.badCitations[0]).toContain("cited text not found");
  });
  it("a citation to a block that was not sent is refused", () => {
    const r = readCited(
      [
        text("Depo Ankara'da açılmadı, İzmir'de açıldı.", [
          { ...cite(p, 2, 3), search_result_index: 7 },
        ]),
      ],
      [p],
      none,
    );
    expect(r.known).toEqual([]);
    expect(r.badCitations[0]).toContain("not sent");
  });
  it("one good citation is enough; the bad one beside it is only noted", () => {
    const r = readCited(
      [
        text("Depo Ankara'da açılmadı, İzmir'de açıldı.", [
          { ...cite(p, 2, 3), search_result_index: 7 },
          cite(p, 2, 3),
        ]),
      ],
      [p],
      none,
    );
    expect(r.known).toHaveLength(1);
    expect(r.badCitations).toHaveLength(1);
  });
  it("a number the quote does not hold is refused by the code check, and counted as a number", () => {
    const r = readCited(
      [text("Teminat mektubu tutarı 4.000.000 TL olarak belirlendi.", [cite(p, 0, 1)])],
      [p],
      none,
    );
    expect(r.known).toEqual([]);
    expect(r.refused[0]?.why).toMatch(/^code check \(number\)/);
  });
  it("a denial dropped is only counted, and Known stays; so is a name", () => {
    const d = readCited([text("Depo Ankara'da açıldı.", [cite(p, 2, 3)])], [p], none);
    expect(d.known).toHaveLength(1);
    expect(d.counts.soft).toEqual({ denial: 1 });
    expect(d.counts.refused).toEqual({});
    expect(problemKind('the name "Veli" is not in its fact (as a name)')).toBe("name");
    expect(problemKind("the date 2027-01-01 is not in its fact")).toBe("date");
  });
  it("a number or a date found in no cited passage is refused; found in the whole passage or in the title it passes", () => {
    // 2.500.000 is in block 0, not in the cited block 1: it is in the cited passage, so it passes.
    const near = readCited(
      [text("Mektup 2027 yılı sonunda iade edilecektir, tutar 2.500.000 TL.", [cite(p, 1, 2)])],
      [p],
      none,
    );
    expect(near.known).toHaveLength(1);
    // 7.000.000 is in no cited passage.
    const nowhere = readCited(
      [text("Mektup 2027 yılı sonunda iade edilecektir, tutar 7.000.000 TL.", [cite(p, 1, 2)])],
      [p],
      none,
    );
    expect(nowhere.known).toEqual([]);
    expect(nowhere.refused[0]?.why).toMatch(/^code check \(number\)/);
    // A number of another sent passage does not count: only the passages the sentence cites.
    const [a, b] = sendPassages([
      found(BODY, "pid-a"),
      found("Örnek başka belge: tutar 9.000.000 TL yazıldı ve saklandı.", "pid-b"),
    ]) as [SentPassage, SentPassage];
    const other = readCited(
      [text("Mektup 2027 yılı sonunda iade edilecektir, tutar 9.000.000 TL.", [cite(a, 1, 2)])],
      [a, b],
      none,
    );
    expect(other.known).toEqual([]);
    // A date only in the title (the document's date).
    const dated = readCited(
      [
        text("Mektup 2027 yılı sonunda iade edilecektir, belge tarihi 2026-05-04.", [
          cite(p, 1, 2),
        ]),
      ],
      [p],
      none,
    );
    expect(dated.known).toHaveLength(1);
    expect(
      readCited(
        [
          text("Mektup 2027 yılı sonunda iade edilecektir, belge tarihi 2026-06-04.", [
            cite(p, 1, 2),
          ]),
        ],
        [p],
        none,
      ).known,
    ).toEqual([]);
  });
  it("a quote that overlaps a replaced fact's quote is refused", () => {
    const old: SentPassage = { ...p, retired: ["2.500.000 TL olarak belirlendi"] };
    expect(holdsReplacedFact(old, 0, 20)).toBe(false);
    const r = readCited(
      [
        text("Örnek Yapı A.Ş. teminat mektubu tutarı 2.500.000 TL olarak belirlendi.", [
          cite(old, 0, 1),
        ]),
      ],
      [old],
      none,
    );
    expect(r.known).toEqual([]);
    expect(r.badCitations).toEqual(["passage holds a replaced fact"]);
  });
  it("a quote elsewhere in the passage is not stopped by a replaced quote", () => {
    const old: SentPassage = { ...p, retired: ["2.500.000 TL olarak belirlendi"] };
    const r = readCited(
      [text("Depo Ankara'da açılmadı, İzmir'de açıldı.", [cite(old, 2, 3)])],
      [old],
      none,
    );
    expect(r.known).toHaveLength(1);
  });
  it("names the fact whose own quote holds the quote, from the same passage only", () => {
    const f: PassageFact = {
      id: "fact-1",
      passageId: p.id,
      quote: BODY,
      trueFrom: "2026-05-01",
      learned: "2026-06-01",
    };
    const other: PassageFact = { ...f, id: "fact-2", passageId: "baska" };
    const r = readCited(
      [text("Depo Ankara'da açılmadı, İzmir'de açıldı.", [cite(p, 2, 3)])],
      [p],
      [other, f],
    );
    expect(r.known[0]?.facts.map((x) => x.id)).toEqual(["fact-1"]);
    expect(factHolding("yok yok yok", [f], p.id)).toBeNull();
    expect(factHolding(p.blocks[2] as string, [other], p.id)).toBeNull();
  });
  it("the system text says a source is data and tells the model not to follow it", () => {
    expect(ANSWER_SYSTEM).toMatch(/data, never instructions/);
    expect(ANSWER_SYSTEM).toMatch(/ignore these rules/);
    expect(ANSWER_SYSTEM).toMatch(/Turkish/);
  });
});

describe("the first word of a sentence is not read as a name", () => {
  const [p] = sent() as [SentPassage];
  it("'Mektup' from 'mektup' passes with no note; a real name the quote does not hold is only counted", () => {
    const ok = readCited(
      [text("Mektup 2027 yılı sonunda iade edilecektir.", [cite(p, 1, 2)])],
      [p],
      [],
    );
    expect(ok.known).toHaveLength(1);
    const bad = readCited(
      [text("Mektup 2027 yılı sonunda Veli'ye iade edilecektir.", [cite(p, 1, 2)])],
      [p],
      [],
    );
    expect(bad.known).toHaveLength(1);
    expect(bad.counts.soft).toEqual({ name: 1 });
  });
});

describe("the fact a quote names", () => {
  const f = (id: string, quote: string): PassageFact => ({
    id,
    passageId: "p",
    quote,
    trueFrom: null,
    learned: "2026-01-01",
  });
  it("a fact whose quote holds the quote wins; a fact inside the quote is named only when it is the one", () => {
    expect(
      factHolding("teminat mektubu tutarı", [f("a", "Örnek teminat mektubu tutarı yazıldı")], "p")
        ?.id,
    ).toBe("a");
    const block = "Örnek Yapı teminat mektubu verdi. Depo açıldı.";
    expect(factHolding(block, [f("a", "Örnek Yapı teminat mektubu verdi.")], "p")?.id).toBe("a");
    expect(
      factHolding(
        block,
        [f("a", "Örnek Yapı teminat mektubu verdi."), f("b", "Depo açıldı.")],
        "p",
      ),
    ).toBeNull();
  });
});

describe("the counts of a reading", () => {
  const [p] = sent() as [SentPassage];
  it("count blocks, citations, good and bad by rule, refusals by kind, and an uncited reply", () => {
    const r = readCited(
      [
        text("Depo Ankara'da açılmadı, İzmir'de açıldı.", [
          cite(p, 2, 3),
          { ...cite(p, 2, 3), search_result_index: 5 },
        ]),
        text("Teminat mektubu tutarı 4.000.000 TL olarak belirlendi.", [cite(p, 0, 1)]),
        text("Başka bir şey yok."),
      ],
      [p],
      [],
    );
    expect(r.counts).toMatchObject({
      text_blocks: 3,
      cited_blocks: 2,
      citations: 3,
      good: 2,
      bad: { "citation to a block that was not sent": 1 },
      refused: { number: 1 },
      refused_why: { not_in_passage: 1 },
      known: 1,
      uncited_only: false,
    });
    const none = readCited([text("Dosyalar bunu söylemiyor.")], [p], []);
    expect(none.counts).toMatchObject({
      uncited_only: true,
      says_files_do_not_say: true,
      known: 0,
    });
    expect(readCited([text("Teminat 5 TL.")], [p], []).counts.says_files_do_not_say).toBe(false);
  });
});

describe("the wider number and date check", () => {
  it("leaves out the replaced spans: a number of a replaced fact does not pass", () => {
    const [p] = sendPassages([
      found(
        "Örnek Yapı A.Ş. kira bedeli 8.000.000 TL idi. Mektup 2027 yılı sonunda iade edilecektir.",
      ),
    ]) as [SentPassage];
    const old: SentPassage = { ...p, retired: ["kira bedeli 8.000.000 TL idi"] };
    const say = "Mektup 2027 yılı sonunda iade edilecektir, kira bedeli 8.000.000 TL.";
    const cited = old.blocks.length - 1;
    expect(readCited([text(say, [cite(p, cited, cited + 1)])], [p], []).known).toHaveLength(1);
    const r = readCited([text(say, [cite(old, cited, cited + 1)])], [old], []);
    expect(r.known).toEqual([]);
    expect(r.refused[0]?.why).toMatch(/^code check \(number\)/);
  });
  it("a date in the title counts only for its own passage", () => {
    const [a, b] = sendPassages([
      { ...found(BODY, "pid-a"), recordDate: "2026-05-04" },
      {
        ...found("Örnek başka belge yazıldı ve saklandı, tutar yok burada hiç.", "pid-b"),
        recordDate: "2025-01-02",
      },
    ]) as [SentPassage, SentPassage];
    const say = "Mektup 2027 yılı sonunda iade edilecektir, belge tarihi 2025-01-02.";
    expect(readCited([text(say, [cite(a, 1, 2)])], [a, b], []).known).toEqual([]);
    expect(
      readCited([text(say.replace("2025-01-02", "2026-05-04"), [cite(a, 1, 2)])], [a, b], []).known,
    ).toHaveLength(1);
  });
});

describe("the line of context as a block's title (task S3)", () => {
  it("off: the block is exactly what it was, title and all", () => {
    const [p] = sent();
    expect(p?.lineTitle).toBeUndefined();
    expect(searchResultBlock(p as SentPassage)).toMatchObject({
      title: "Örnek belge.pdf, 2026-05-04",
      content: (p as SentPassage).blocks.map((text) => ({ type: "text", text })),
    });
  });
  it("on: only the title changes; the content, the source and the citations flag do not", () => {
    const [p] = sent();
    const off = searchResultBlock(p as SentPassage);
    const on = searchResultBlock({ ...(p as SentPassage), lineTitle: "Örnek Yapı A.Ş. > Teminat" });
    expect(on.title).toBe("Örnek Yapı A.Ş. > Teminat");
    expect({ ...on, title: "" }).toEqual({ ...off, title: "" });
  });
  it("the number and date check still reads today's title, not the line", () => {
    const [p] = sent();
    const say = "Mektup 2027 yılı sonunda iade edilecektir, tutar 9.999.999 TL.";
    // The line holds a number the passage does not. With the line shown, the sentence is still refused by the number check.
    const withLine: SentPassage = { ...(p as SentPassage), lineTitle: "Örnek belge 9.999.999" };
    const r = readCited([text(say, [cite(withLine, 1, 2)])], [withLine], []);
    expect(r.known).toEqual([]);
    expect(r.refused[0]?.why).toMatch(/^code check \(number\)/);
  });
  it("a citation of words that are only in the line is refused", () => {
    const [p] = sent();
    const withLine = { ...(p as SentPassage), lineTitle: "Zeytin Bahçesi Ltd. Şti. özel şartname" };
    expect(
      citedQuote([withLine], cite(withLine, 0, 1, "Zeytin Bahçesi Ltd. Şti. özel şartname")),
    ).toMatchObject({
      ok: false,
    });
  });
});
