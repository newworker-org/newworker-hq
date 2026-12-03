// A20r: the answer's shape. The prompt line, and the check of a sentence put into Turkish from an English quote.
// Pure. Made-up "Örnek" text only, fake model blocks. Each test fails when its rule is taken out of
// src/work/cited-answer.ts, src/work/answer-check.ts or the switch.

import { describe, expect, it } from "vitest";
import {
  otherLanguage,
  sentenceMismatch,
  textLanguage,
  turkishMonths,
} from "../src/work/answer-check.js";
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
    // Page 20t: a Turkish scale word is a Turkish word.
    expect(textLanguage("5 milyon")).toBe("tr");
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

// Review 20r (reports/r20r-review.md): each case passed before the fix, with the switch on.
describe("review 20r: a translated sentence may not change what its quote says", () => {
  const plant = (u: string) => `The plant of Örnek Enerji has a capacity of 40 ${u} since 2021.`;
  const on = (body: string, sentence: string) => known(read(body, sentence, true));

  it("is held to its quote only, not to the rest of the passage", () => {
    const body =
      "The revenue of Örnek Lojistik was 5 million dollars in 2023. The profit of Örnek Lojistik was 2 million dollars in 2022.";
    const p = passage("p2", body);
    const r = readCited(
      [text("Örnek Lojistik'in 2022 geliri 2 milyon dolar oldu.", [cite(p, 0, 1)])],
      [p],
      [],
      { countRule: false, answerShape: true },
    );
    expect(p.blocks.length).toBeGreaterThan(1);
    expect(known(r)).toEqual([]);
  });
  it("keeps the unit beside a number: MW, years, tons, percent, trucks", () => {
    expect(
      on(plant("MW"), "Örnek Enerji'nin santrali 2021'den beri 40 MW kapasitelidir."),
    ).toHaveLength(1);
    expect(on(plant("MW"), "Örnek Enerji'nin santrali 2021'den beri 40 kW kapasitelidir.")).toEqual(
      [],
    );
    const years = "The contract of Örnek Lojistik runs for 5 years and was signed in 2022.";
    expect(
      on(years, "Örnek Lojistik'in sözleşmesi 5 yıl sürüyor ve 2022'de imzalandı."),
    ).toHaveLength(1);
    expect(on(years, "Örnek Lojistik'in sözleşmesi 5 ay sürüyor ve 2022'de imzalandı.")).toEqual(
      [],
    );
    const tons = "The trucks of Örnek Lojistik carried 5 thousand tons in 2023.";
    expect(on(tons, "Örnek Lojistik'in kamyonları 2023'te 5 bin km yol yaptı.")).toEqual([]);
    const pct = "The margin of Örnek Lojistik rose by 5 percent in 2023.";
    expect(on(pct, "Örnek Lojistik'in marjı 2023'te yüzde 5 arttı.")).toHaveLength(1);
    expect(on(pct, "Örnek Lojistik'in marjı 2023'te 5 puan arttı.")).toEqual([]);
    const trucks = "Örnek Lojistik had 5 trucks in 2023.";
    expect(on(trucks, "Örnek Lojistik'in 2023'te 5 kamyonu vardı.")).toHaveLength(1);
    expect(on(trucks, "Örnek Lojistik'in 2023'te 5 gemisi vardı.")).toEqual([]);
  });
  it("keeps the bend of a number: more than, less than, at least, at most", () => {
    const more = "Örnek Lojistik had more than 500 employees in 2023.";
    expect(on(more, "Örnek Lojistik'in 2023'te 500'den fazla çalışanı vardı.")).toHaveLength(1);
    expect(on(more, "Örnek Lojistik'in 2023'te 500'den az çalışanı vardı.")).toEqual([]);
    const least = "Örnek Lojistik will hire at least 500 people in 2024.";
    expect(on(least, "Örnek Lojistik 2024'te en az 500 kişi işe alacak.")).toHaveLength(1);
    expect(on(least, "Örnek Lojistik 2024'te en fazla 500 kişi işe alacak.")).toEqual([]);
  });
  it("keeps a rise a rise, and a failure a failure", () => {
    const rose = "The revenue of Örnek Lojistik rose by 5 percent in 2023.";
    expect(on(rose, "Örnek Lojistik'in geliri 2023'te yüzde 5 arttı.")).toHaveLength(1);
    expect(on(rose, "Örnek Lojistik'in geliri 2023'te yüzde 5 düştü.")).toEqual([]);
    const failed = "Örnek Lojistik failed to reach its target of 5 million dollars in 2023.";
    expect(on(failed, "Örnek Lojistik 2023'te 5 milyon dolarlık hedefine ulaştı.")).toEqual([]);
    expect(on(failed, "Örnek Lojistik 2023'te 5 milyon dolarlık hedefine ulaşamadı.")).toHaveLength(
      1,
    );
  });
  it("a quote with any Turkish word is not English, so it keeps every check", () => {
    const both =
      "Örnek Lojistik'in kârı 2 milyon TL, satışları 5 milyon TL oldu. The profit of the company was 2 million TL and the sales were 5 million TL in the year.";
    expect(textLanguage(both)).not.toBe("en");
    expect(
      textLanguage("Net satışlar (in thousands of TL, as reported in the IFRS statements): 5.000"),
    ).not.toBe("en");
    expect(otherLanguage("Şirketin kârı 5 milyon TL oldu.", [EN, both])).toBe(false);
    expect(otherLanguage(TR_OK, [EN])).toBe(true);
  });
  it("reads an English month name as a date", () => {
    expect(turkishMonths("signed on March 15, 2024 and on 2 May 2023")).toBe(
      "signed on 15 Mart 2024 and on 2 Mayıs 2023",
    );
    const signed = "Örnek Lojistik signed the contract on 15 March 2024 for 5 million dollars.";
    expect(
      on(signed, "Örnek Lojistik sözleşmeyi 15 Mart 2024'te 5 milyon dolara imzaladı."),
    ).toHaveLength(1);
    expect(
      on(signed, "Örnek Lojistik sözleşmeyi 16 Mart 2024'te 5 milyon dolara imzaladı."),
    ).toEqual([]);
  });
});

// Page 20t: the check fails closed. Each case is a probe of the re-review (reports/r20r-review.md) that was Known
// after pull request 120 with the switch on. What the check does not know, it refuses.
describe("page 20t: what the translated check does not know, it refuses", () => {
  const on = (body: string, sentence: string) => known(read(body, sentence, true));

  it("a counted word neither list knows refuses, on either side", () => {
    const patents = "The lab of Örnek Lojistik filed 5 patents in 2023.";
    expect(on(patents, "Örnek Lojistik 2023'te 5 dava açtı.")).toEqual([]);
    const barrels = "The plant of Örnek Enerji produced 5 million barrels in 2023.";
    expect(on(barrels, "Örnek Enerji 2023'te 5 milyon metreküp üretti.")).toEqual([]);
  });
  it("a word between the number and its counted word: the nearest known one within three words", () => {
    const trucks = "Örnek Lojistik had 5 new trucks in 2023.";
    expect(on(trucks, "Örnek Lojistik'in 2023'te 5 yeni gemisi vardı.")).toEqual([]);
    expect(on(trucks, "Örnek Lojistik'in 2023'te 5 yeni kamyonu vardı.")).toHaveLength(1);
    const staff = "Örnek Lojistik had 500 full-time employees in 2023.";
    expect(on(staff, "Örnek Lojistik'in 2023'te 500 tam zamanlı müşterisi vardı.")).toEqual([]);
    expect(on(staff, "Örnek Lojistik'in 2023'te 500 tam zamanlı çalışanı vardı.")).toHaveLength(1);
  });
  it("a rise or fall in one side only refuses, and an unknown comparative beside a number refuses", () => {
    const higher = "The margin of Örnek Lojistik was 5 percent higher in 2023.";
    expect(on(higher, "Örnek Lojistik'in marjı 2023'te yüzde 5 daha düşüktü.")).toEqual([]);
    const rose = "The revenue of Örnek Lojistik rose by 5 percent in 2023.";
    expect(on(rose, "Örnek Lojistik'in geliri 2023'te yüzde 5 eksildi.")).toEqual([]);
    expect(on(rose, "Örnek Lojistik'in geliri 2023'te yüzde 5 düşük kaldı.")).toEqual([]);
    expect(on(rose, "Örnek Lojistik'in geliri 2023'te yüzde 5 oldu.")).toEqual([]);
    const fell = "The revenue of Örnek Lojistik fell by 5 percent in 2023.";
    expect(on(fell, "Örnek Lojistik'in geliri 2023'te yüzde 5 yüksek oldu.")).toEqual([]);
    expect(on(fell, "Örnek Lojistik'in geliri 2023'te yüzde 5 değer kazandı.")).toEqual([]);
    expect(on(fell, "Örnek Lojistik'in geliri 2023'te yüzde 5 azaldı.")).toHaveLength(1);
  });
  it("review 20t: a count that looks like a year keeps its counted word", () => {
    const trucks = "The fleet of Örnek Lojistik had 2000 trucks in 2023.";
    expect(on(trucks, "Örnek Lojistik'in 2023'te 2000 gemisi vardı.")).toEqual([]);
    expect(on(trucks, "Örnek Lojistik'in 2023'te 2000 kamyonu vardı.")).toHaveLength(1);
  });
  it("review 20t: a comparative after any unit, or before the number, refuses", () => {
    const lower = "The score of Örnek Lojistik was 5 points lower in 2023.";
    expect(on(lower, "Örnek Lojistik'in puanı 2023'te 5 puan daha yüksekti.")).toEqual([]);
    const lost = "The index of Örnek Lojistik lost 5 points in 2023.";
    expect(on(lost, "Örnek Lojistik'in endeksi 2023'te 5 puan kazandı.")).toEqual([]);
    const higher = "The margin of Örnek Lojistik was 5 percent higher in 2023.";
    expect(on(higher, "Örnek Lojistik'in marjı 2023'te yüzde 5 oldu.")).toEqual([]);
    const by = "The margin of Örnek Lojistik was higher by 5 percent in 2023.";
    expect(on(by, "Örnek Lojistik'in marjı 2023'te yüzde 5 oldu.")).toEqual([]);
  });
  it("Turkish written without Turkish letters beside English words is not English", () => {
    const label = "Toplam gelir (in TL, as reported for 2023): 5 milyon TL";
    expect(textLanguage(label)).not.toBe("en");
    expect(on(label, "Şirketin 2023 zararı 5 milyon TL oldu.")).toEqual([]);
    expect(textLanguage(EN)).toBe("en");
    // Review 20t: a Turkish counted word written without Turkish letters is Turkish.
    const exports = "Ihracat: 500 kamyon (as of the end of the year 2023)";
    expect(textLanguage(exports)).not.toBe("en");
    expect(on(exports, "Şirketin 2023 ithalatı 500 kamyon.")).toEqual([]);
    expect(textLanguage("The company had 5 projects at the depot in 2023.")).toBe("en");
    // Two English words among many unknown ones are not enough: one word in five must be a small English word.
    expect(
      textLanguage(
        "Sirketin ciro artisi gecen donemde beklenen seviyenin uzerinde gerceklesti, rapor in TL for 2023 hazirlandi",
      ),
    ).toBe(null);
  });
  it("a refused translated sentence falls back to its English quote", () => {
    const patents = "The lab of Örnek Lojistik filed 5 patents in 2023.";
    const r = read(patents, "Örnek Lojistik 2023'te 5 dava açtı.", true, true);
    expect(known(r)).toEqual([patents]);
    const rose = "The revenue of Örnek Lojistik rose by 5 percent in 2023.";
    expect(
      known(read(rose, "Örnek Lojistik'in geliri 2023'te yüzde 5 eksildi.", true, true)),
    ).toEqual([rose]);
  });
});
