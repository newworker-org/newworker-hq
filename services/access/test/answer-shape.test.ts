// A20r: the answer's shape. The prompt line, and the check of a sentence put into Turkish from an English quote.
// Pure. Made-up "Örnek" text only, fake model blocks. Each test fails when its rule is taken out of
// src/work/cited-answer.ts, src/work/answer-check.ts or the switch.

import { describe, expect, it } from "vitest";
import { otherLanguage, sentenceMismatch, textLanguage } from "../src/work/answer-check.js";
import {
  ANSWER_SHAPE,
  ANSWER_SYSTEM,
  answerSystem,
  COUNT_RULE,
  DIRECT_ANSWER,
  type ReplyBlock,
  readCited,
} from "../src/work/cited-answer.js";
import { type Citation, type SentPassage, sendPassages, sourceOf } from "../src/work/passages.js";
import { readSearchConfig } from "../src/work/search-config.js";

const OWNER = "Örnek owner rule.";

const passage = (id: string, body: string): SentPassage =>
  sendPassages([
    {
      id,
      recordId: `rec-${id}`,
      recordTitle: "Örnek report.pdf",
      recordDate: null,
      body,
      anchors: ["a1"],
      score: 1,
    },
  ])[0] as SentPassage;
const cite = (p: SentPassage, from = 0, to = 1): Citation => ({
  type: "search_result_location",
  search_result_index: p.index,
  source: sourceOf(p),
  start_block_index: from,
  end_block_index: to,
  cited_text: p.blocks.slice(from, to).join(" "),
});
const text = (t: string, citations: Citation[] | null = null): ReplyBlock => ({
  type: "text",
  text: t,
  citations,
});

/** One cited sentence against one passage: Known or refused, with the switch on or off. */
function read(body: string, sentence: string, answerShape: boolean, quoteFallback = false) {
  const p = passage("p1", body);
  return readCited([text(sentence, [cite(p)])], [p], [], {
    countRule: false,
    quoteFallback,
    answerShape,
  });
}
const known = (r: ReturnType<typeof read>) => r.known.map((k) => k.sentence);

const EN = "The revenue of Örnek Lojistik was 5 million dollars in 2023.";
const TR_OK = "Örnek Lojistik'in 2023 geliri 5 milyon dolar oldu.";

describe("the shape line in the answer prompt", () => {
  it("off: the system text is what main sends", () => {
    expect(answerSystem({ directAnswer: true, answerShape: false }, OWNER)).toBe(
      `${ANSWER_SYSTEM}\n${DIRECT_ANSWER}`,
    );
    expect(answerSystem({}, OWNER)).toBe(ANSWER_SYSTEM);
    expect(answerSystem({ countRule: true, directAnswer: true }, OWNER)).toBe(
      [ANSWER_SYSTEM, COUNT_RULE, DIRECT_ANSWER].join("\n"),
    );
  });
  it("on: the shape line in the direct-answer line's place, said once", () => {
    expect(answerSystem({ directAnswer: true, answerShape: true }, OWNER)).toBe(
      `${ANSWER_SYSTEM}\n${ANSWER_SHAPE}`,
    );
    expect(answerSystem({ directAnswer: false, answerShape: true }, OWNER)).toBe(
      `${ANSWER_SYSTEM}\n${ANSWER_SHAPE}`,
    );
  });
  it("holds the five rules of page 20r", () => {
    // 5 (first, so a nearby fact is never asked for before it), 1, 2, 3, 4.
    expect(ANSWER_SHAPE.indexOf("files do not say")).toBeLessThan(
      ANSWER_SHAPE.indexOf("answers the question directly"),
    );
    for (const words of [
      "you stop there",
      "less than 200 characters",
      "carries its citation",
      "at most three more Turkish sentences",
      "each with its citation",
      "put a document's English into Turkish",
      "keep every number, date, unit and name exactly",
      "Never use a quote as a sentence",
      "a cut sentence, a table cell or a label",
    ])
      expect(ANSWER_SHAPE).toContain(words);
  });
  it("is off in config/search.yaml", () => {
    expect(readSearchConfig().answerShape).toBe(false);
  });
});

describe("which language a text is in, by code", () => {
  it("tells Turkish and English apart, and says null when it cannot", () => {
    expect(textLanguage(EN)).toBe("en");
    expect(textLanguage(TR_OK)).toBe("tr");
    expect(textLanguage("Şirketin satış geliri arttı.")).toBe("tr");
    expect(textLanguage("5 milyon")).toBe(null);
    expect(textLanguage("Revenue 5 million")).toBe(null);
    expect(otherLanguage(TR_OK, EN)).toBe(true);
    expect(otherLanguage(TR_OK, "Örnek Lojistik'in geliri 5 milyon dolar oldu.")).toBe(false);
    expect(otherLanguage("Revenue 5 million", EN)).toBe(false);
  });
});

describe("a Turkish sentence from an English quote, switch on", () => {
  it("off: refused as on main (the word beside the number)", () => {
    const r = read(EN, TR_OK, false);
    expect(known(r)).toEqual([]);
    expect(r.refused).toHaveLength(1);
    expect(r.counts.translated).toBeUndefined();
  });
  it("on: passes when every number, date, unit and name is in its quote", () => {
    const r = read(EN, TR_OK, true);
    expect(known(r)).toEqual([TR_OK]);
    expect(r.counts.translated).toBe(1);
  });
  it("on, with quote_fallback: the Turkish sentence stays, the English quote does not come back", () => {
    const r = read(EN, TR_OK, true, true);
    expect(known(r)).toEqual([TR_OK]);
    expect(r.counts.fallback).toBe(0);
  });
  it("on: a number not in the quote fails", () => {
    expect(known(read(EN, "Örnek Lojistik'in 2023 geliri 6 milyon dolar oldu.", true))).toEqual([]);
  });
  it("on: a year not in the quote fails", () => {
    expect(known(read(EN, "Örnek Lojistik'in 2022 geliri 5 milyon dolar oldu.", true))).toEqual([]);
  });
  it("on: a date not in the quote fails", () => {
    const body = "The contract of Örnek Lojistik was signed on 2024-03-15 for 5 million dollars.";
    expect(
      known(read(body, "Örnek Lojistik'in sözleşmesi 2024-03-15 tarihinde imzalandı.", true)),
    ).toHaveLength(1);
    expect(
      known(read(body, "Örnek Lojistik'in sözleşmesi 2024-03-16 tarihinde imzalandı.", true)),
    ).toEqual([]);
  });
  it("on: a unit not in the quote fails (euro for dollars, billion for million)", () => {
    expect(known(read(EN, "Örnek Lojistik'in 2023 geliri 5 milyon avro oldu.", true))).toEqual([]);
    expect(known(read(EN, "Örnek Lojistik'in 2023 geliri 5 milyar dolar oldu.", true))).toEqual([]);
  });
  it("on: a name not in the quote fails (on main a name only counts)", () => {
    expect(known(read(EN, "Örnek Taşımacılık'ın 2023 geliri 5 milyon dolar oldu.", true))).toEqual(
      [],
    );
  });
  it("on: a hedge must be in both or in neither", () => {
    const about = "The revenue of Örnek Lojistik was about 5 million dollars in 2023.";
    expect(
      known(read(about, "Örnek Lojistik'in 2023 geliri yaklaşık 5 milyon dolar oldu.", true)),
    ).toHaveLength(1);
    expect(known(read(about, TR_OK, true))).toEqual([]);
    expect(
      known(read(EN, "Örnek Lojistik'in 2023 geliri yaklaşık 5 milyon dolar oldu.", true)),
    ).toEqual([]);
  });
  it("on: a sentence that turns the quote around (a denial in one only) fails", () => {
    const not = "The revenue of Örnek Lojistik did not reach 5 million dollars in 2023.";
    expect(known(read(not, TR_OK, true))).toEqual([]);
    expect(known(read(EN, "Örnek Lojistik'in 2023 geliri 5 milyon dolar değildi.", true))).toEqual(
      [],
    );
    expect(
      known(read(not, "Örnek Lojistik'in 2023 geliri 5 milyon dolara ulaşmadı.", true)),
    ).toHaveLength(1);
  });
});

describe("a Turkish sentence from a Turkish quote, switch on", () => {
  const TR_BODY = "Örnek Lojistik'in 2023 yılı satış geliri 5 milyon dolar olarak gerçekleşti.";
  const cases = [
    "Örnek Lojistik'in 2023 yılı satış geliri 5 milyon dolar oldu.",
    "Örnek Lojistik'in 2023 yılı yatırımı 5 milyon dolar oldu.",
    "Örnek Lojistik'in 2023 yılı satış geliri 6 milyon dolar oldu.",
    "Örnek Taşımacılık'ın 2023 yılı satış geliri 5 milyon dolar oldu.",
  ];
  it("is read exactly as on main, case by case", () => {
    for (const s of cases) {
      const on = read(TR_BODY, s, true);
      const off = read(TR_BODY, s, false);
      const { translated, ...rest } = on.counts;
      expect(translated).toBe(0);
      expect({ ...on, counts: rest }).toEqual(off);
    }
    // The word beside the number still refuses a same-language sentence.
    expect(known(read(TR_BODY, cases[1] as string, true))).toEqual([]);
  });
  it("the check alone: same as main when the sentence is not marked translated", () => {
    const facts = [
      { statement: EN, quote: EN, thing: null, trueFrom: null, trueTo: null, dateBasis: null },
    ];
    expect(sentenceMismatch({ sentence: TR_OK, facts })?.kind).toBe("near_word");
    expect(sentenceMismatch({ sentence: TR_OK, facts, translated: true })).toBeNull();
  });
});
