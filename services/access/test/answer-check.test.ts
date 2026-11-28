// The Answerer's checks done by code (src/work/answer-check.ts, src/work/answerer.ts). Pure: no
// database, no model. Each rule has a case that fails when the rule is taken out. Made-up "Örnek"
// data only. The attacks are the ones the quote rule met in five rounds: Turkish decimal marks,
// "1.250", dates in words, names with Turkish letters and suffixes, abbreviations.

import { describe, expect, it } from "vitest";
import type { PacketFact } from "../src/data/index.js";
import { readDates, sentenceProblem } from "../src/work/answer-check.js";
import { codeChecks, fallbackSort, MAX_FACTS, trimFacts } from "../src/work/answerer.js";
import { readLoopCard } from "../src/work/card.js";

const fact = (statement: string, more: Partial<PacketFact> = {}) => ({
  statement,
  quote: null as string | null,
  trueFrom: null as string | null,
  trueTo: null as string | null,
  dateBasis: null as string | null,
  ...more,
});

/** The problem with one sentence about one fact, or null. */
const one = (sentence: string, f: ReturnType<typeof fact>) =>
  sentenceProblem({ sentence, facts: [f] });

const DEPO = fact("Örnek Yapı A.Ş. Ankara'da yeni bir depo açtı.");

describe("a Known sentence against its fact", () => {
  it("passes when it says what the fact says", () => {
    expect(one("Örnek Yapı A.Ş. Ankara'da yeni bir depo açtı.", DEPO)).toBeNull();
    expect(one("Örnek Yapı A.Ş., Ankara'da depo açtı.", DEPO)).toBeNull();
  });

  it("refuses a stitched sentence from two true facts", () => {
    const a = fact("Örnek Yapı A.Ş.'nin kurucusu Örnek Kaya'dır.");
    const b = fact("Örnek Demir Ltd. Şti. İzmir'de çalışıyor.");
    // It names one fact but holds a name of the other.
    expect(one("Örnek Kaya, Örnek Demir Ltd. Şti. işletiyor.", a)).toMatch(/is not in its fact/);
    // It names both and counts nothing.
    expect(
      sentenceProblem({ sentence: "Örnek Kaya, Örnek Demir Ltd. Şti. işletiyor.", facts: [a, b] }),
    ).toMatch(/does not count them/);
  });

  describe("denials", () => {
    const no = fact(
      "Örnek Yapı A.Ş. bu yıl yeni depo açmayı kabul etti, ama maliyet yüksek değil.",
    );
    it("refuses a dropped değil", () => {
      expect(one("Örnek Yapı A.Ş. maliyet yüksek.", no)).toMatch(/dropped it/);
    });
    it("refuses a değil that the fact does not have", () => {
      expect(one("Örnek Yapı A.Ş. Ankara'da depo açtı, maliyet yüksek değil.", DEPO)).toMatch(
        /not in its fact/,
      );
    });
    it("keeps the other denial words: yok, hiç, asla, hayır, with or without Turkish letters", () => {
      for (const w of ["yok", "hiç", "asla", "hayır", "degil", "hiçbir"]) {
        const f = fact(`Örnek Yapı A.Ş. için ${w} kayıt.`);
        expect(one("Örnek Yapı A.Ş. için kayıt.", f)).toMatch(/dropped it/);
        expect(one(`Örnek Yapı A.Ş. için ${w} kayıt.`, f)).toBeNull();
      }
      expect(
        one("Örnek Yapı A.Ş. için ödeme yok.", fact("Örnek Yapı A.Ş. için ödeme yoktur.")),
      ).toBeNull();
    });
    it("sees a denial in a verb's ending: -madı, -medi, -mayacak, -miyor", () => {
      const f = fact("Örnek Holding bu yıl yeni fabrika kurmayacak.");
      expect(one("Örnek Holding bu yıl yeni fabrika kuracak.", f)).toMatch(/denied verb/);
      expect(one("Örnek Holding bu yıl yeni fabrika kurmayacak.", f)).toBeNull();
      expect(one("Örnek Holding ödeme yapmadı.", fact("Örnek Holding ödeme yaptı."))).toMatch(
        /denied verb/,
      );
      expect(one("Örnek Holding ödeme yaptı.", fact("Örnek Holding ödeme yapmadı."))).toMatch(
        /dropped|denied verb/,
      );
    });
    it("cannot see a denial with no marker it knows (the check call must)", () => {
      // "-siz", "hariç" and "dışında" are not in code's list: these pass code. The report says so.
      expect(one("Örnek Holding ortaklık yapar.", fact("Örnek Holding ortaklıksız."))).toBeNull();
      expect(
        one("Örnek Holding her şeyi aldı.", fact("Örnek Holding her şey hariç aldı.")),
      ).toBeNull();
    });
  });

  describe("numbers", () => {
    const pay = fact("Örnek A.Ş. hisse başına 12,50 TL dağıttı.");
    it("refuses a number that is not in the fact", () => {
      expect(one("Örnek A.Ş. hisse başına 15 TL dağıttı.", pay)).toMatch(/number 15/);
    });
    it("reads Turkish decimal marks: 12,50 is not 1.250", () => {
      expect(one("Örnek A.Ş. hisse başına 12,50 TL dağıttı.", pay)).toBeNull();
      expect(one("Örnek A.Ş. hisse başına 1.250 TL dağıttı.", pay)).toMatch(/number 1250/);
      expect(one("Örnek A.Ş. hisse başına 12,5 TL dağıttı.", pay)).toMatch(/number/);
    });
    it("reads thousands: 1.250 is 1250, and 1,250 is only itself", () => {
      const f = fact("Örnek A.Ş. 1.250 adet sipariş verdi.");
      expect(one("Örnek A.Ş. 1250 adet sipariş verdi.", f)).toBeNull();
      expect(one("Örnek A.Ş. 1.250 adet sipariş verdi.", f)).toBeNull();
      expect(one("Örnek A.Ş. 1,250 adet sipariş verdi.", f)).toMatch(/number/);
      expect(one("Örnek A.Ş. 250 adet sipariş verdi.", f)).toMatch(/number 250/);
      expect(one("Örnek A.Ş. 1 adet sipariş verdi.", f)).toMatch(/number 1/);
      const g = fact("Örnek A.Ş. 1 250 000 TL ödedi.");
      expect(one("Örnek A.Ş. 1.250.000 TL ödedi.", g)).toBeNull();
      expect(one("Örnek A.Ş. 250.000 TL ödedi.", g)).toMatch(/number/);
    });
    it("keeps the minus sign: a loss is not a profit", () => {
      const loss = fact("Örnek A.Ş. -5 milyon TL zarar etti.");
      expect(one("Örnek A.Ş. 5 milyon TL zarar etti.", loss)).toMatch(/number 5/);
      expect(one("Örnek A.Ş. -5 milyon TL zarar etti.", loss)).toBeNull();
    });
    it("refuses a scale word the fact does not have: 5 milyon for 5 bin", () => {
      expect(one("Örnek A.Ş. 5 milyon TL ödedi.", fact("Örnek A.Ş. 5 bin TL ödedi."))).toMatch(
        /amount 5 milyon/,
      );
    });
    it("takes a number from the quote too", () => {
      const f = fact("Örnek A.Ş. yeni bir depo açtı.", { quote: "Örnek A.Ş. 3 depo açtı." });
      expect(one("Örnek A.Ş. 3 depo açtı.", f)).toBeNull();
    });
  });

  describe("dates", () => {
    const iso = fact("Örnek Kaya Ltd. Şti. sözleşmeyi 2027-02-01 tarihinde imzaladı.");
    it("reads a Turkish date against an ISO date, both ways, and the dotted form", () => {
      expect(
        one("Örnek Kaya Ltd. Şti. sözleşmeyi 1 Şubat 2027 tarihinde imzaladı.", iso),
      ).toBeNull();
      expect(one("Örnek Kaya Ltd. Şti. sözleşmeyi 01.02.2027 tarihinde imzaladı.", iso)).toBeNull();
      const words = fact("Örnek Kaya Ltd. Şti. sözleşmeyi 1 Şubat 2027'de imzaladı.");
      expect(
        one("Örnek Kaya Ltd. Şti. sözleşmeyi 2027-02-01 tarihinde imzaladı.", words),
      ).toBeNull();
    });
    it("refuses a date that is not in the fact", () => {
      expect(one("Örnek Kaya Ltd. Şti. sözleşmeyi 2 Şubat 2027 tarihinde imzaladı.", iso)).toMatch(
        /date 2027-02-02/,
      );
      expect(one("Örnek Kaya Ltd. Şti. sözleşmeyi 1 Mart 2027 tarihinde imzaladı.", iso)).toMatch(
        /date 2027-03-01/,
      );
      expect(one("Örnek Kaya Ltd. Şti. sözleşmeyi 1 Şubat 2026 tarihinde imzaladı.", iso)).toMatch(
        /date/,
      );
      // Day and month swapped.
      expect(one("Örnek Kaya Ltd. Şti. sözleşmeyi 2 Ocak 2027 tarihinde imzaladı.", iso)).toMatch(
        /date/,
      );
    });
    it("reads a month and a year, a day and a month, a bare month and a year", () => {
      expect(one("Örnek Kaya Ltd. Şti. Şubat 2027'de imzaladı.", iso)).toBeNull();
      expect(one("Örnek Kaya Ltd. Şti. 1 Şubat'ta imzaladı.", iso)).toBeNull();
      expect(one("Örnek Kaya Ltd. Şti. şubat'ta imzaladı.", iso)).toBeNull();
      expect(one("Örnek Kaya Ltd. Şti. 2027 yılında imzaladı.", iso)).toBeNull();
      expect(one("Örnek Kaya Ltd. Şti. Mart 2027'de imzaladı.", iso)).toMatch(/month/);
      expect(one("Örnek Kaya Ltd. Şti. Mart'ta imzaladı.", iso)).toMatch(/month/);
      expect(one("Örnek Kaya Ltd. Şti. 2 Şubat'ta imzaladı.", iso)).toMatch(/day/);
      expect(one("Örnek Kaya Ltd. Şti. 2028 yılında imzaladı.", iso)).toMatch(/number 2028/);
    });
    it("a date does not leave its parts as numbers: 01 and 02 are not checked as 1 and 2", () => {
      expect(
        readDates("2027-02-01 ve 01.02.2027 ve 1 Şubat 2027").rest.replace(/\s+/g, " ").trim(),
      ).toBe("ve ve");
      expect(readDates("30 Şubat 2027").rest).toContain("30");
    });
    it("takes the fact's own dates only when the source stated them", () => {
      const stated = fact("Örnek Kaya Ltd. Şti. sözleşmeyi imzaladı.", {
        trueFrom: "2027-02-01",
        dateBasis: "stated",
      });
      const assumed = { ...stated, dateBasis: "assumed" };
      const s = "Örnek Kaya Ltd. Şti. sözleşmeyi 1 Şubat 2027 tarihinde imzaladı.";
      expect(one(s, stated)).toBeNull();
      expect(one(s, assumed)).toMatch(/date/);
    });
    it("a date that does not exist is no date", () => {
      expect(
        one(
          "Örnek Kaya Ltd. Şti. 30 Şubat 2027'de imzaladı.",
          fact("Örnek Kaya Ltd. Şti. 30 Şubat 2027'de imzaladı."),
        ),
      ).toBeNull();
      expect(one("Örnek Kaya Ltd. Şti. 30 Şubat 2027'de imzaladı.", iso)).not.toBeNull();
    });
  });

  describe("names", () => {
    it("refuses a name that is not in the fact", () => {
      expect(one("Örnek Demir A.Ş. Ankara'da depo açtı.", DEPO)).toMatch(/name "Demir"/);
      expect(one("Örnek Yapı A.Ş. İzmir'de yeni bir depo açtı.", DEPO)).toMatch(/name "İzmir"/);
    });
    it("takes Turkish letters and suffixes: Örnek A.Ş.'nin, Ankara'da, İstanbul'dan", () => {
      const f = fact("Örnek Yapı A.Ş.'nin Ankara'daki deposu İstanbul'dan mal aldı.");
      expect(one("Örnek Yapı A.Ş.'nin deposu İstanbul'dan mal aldı.", f)).toBeNull();
      expect(one("Örnek Yapı A.Ş.'ye Ankara'da mal geldi.", f)).toBeNull();
      expect(one("Örnek Yapı A.Ş. İzmir'den mal aldı.", f)).toMatch(/İzmir/);
      expect(one("Örnek Yapı A.Ş.'nin deposu ISTANBUL'dan mal aldı.", f)).toMatch(/ISTANBUL/);
    });
    it("takes abbreviations written with or without dots, and Ltd. Şti.", () => {
      const f = fact("Örnek Kaya Ltd. Şti. yeni bir ofis açmayı planlıyor.");
      expect(one("Örnek Kaya Ltd. Şti. ofis açmayı planlıyor.", f)).toBeNull();
      const g = fact("Örnek Kaya Ltd. Şti. yeni bir ofis açtı.");
      expect(one("Örnek Kaya Ltd. Şti. ofis açtı.", g)).toBeNull();
      expect(one("Örnek Kaya Ltd Şti ofis açtı.", g)).toBeNull();
      expect(one("Örnek Kaya A.Ş. ofis açtı.", g)).toMatch(/name "A\.Ş"/);
    });
    it("a month name is not a name, a capital İ is not an i", () => {
      const f = fact("Örnek İnşaat Mart'ta yeni bir ofis açtı.");
      expect(one("Örnek İnşaat Mart'ta ofis açtı.", f)).toBeNull();
      expect(one("Örnek Insaat Mart'ta ofis açtı.", f)).toMatch(/Insaat/);
    });
    it("also holds for the first word of the sentence", () => {
      expect(one("Toplam depo açtı.", DEPO)).toMatch(/name "Toplam"/);
    });
  });

  it("refuses an empty sentence and a sentence with no fact", () => {
    expect(one("  ", DEPO)).toMatch(/empty/);
    expect(sentenceProblem({ sentence: "Örnek.", facts: [] })).toMatch(/names no fact/);
  });
});

describe("a count and a sum are counted and added again by code", () => {
  const a = fact("Örnek Yapı A.Ş. 1.250,50 TL fatura kesti.");
  const b = fact("Örnek Yapı A.Ş. 749,50 TL fatura kesti.");
  const c = fact("Örnek Yapı A.Ş. 2.000 TL fatura kesti.");

  it("passes a right count", () => {
    expect(
      sentenceProblem({ sentence: "Örnek Yapı A.Ş. 3 fatura kesti.", facts: [a, b, c], count: 3 }),
    ).toBeNull();
  });
  it("refuses a wrong count: more or fewer facts than it says", () => {
    expect(
      sentenceProblem({ sentence: "Örnek Yapı A.Ş. 4 fatura kesti.", facts: [a, b, c], count: 4 }),
    ).toMatch(/code counts 3/);
    expect(
      sentenceProblem({ sentence: "Örnek Yapı A.Ş. 2 fatura kesti.", facts: [a, b, c], count: 2 }),
    ).toMatch(/code counts 3/);
  });
  it("refuses a count that the sentence does not state, or states differently", () => {
    expect(
      sentenceProblem({ sentence: "Örnek Yapı A.Ş. fatura kesti.", facts: [a, b], count: 2 }),
    ).toMatch(/does not state its count/);
    expect(
      sentenceProblem({ sentence: "Örnek Yapı A.Ş. 3 fatura kesti.", facts: [a, b], count: 2 }),
    ).toMatch(/does not state its count/);
  });

  const parts = [
    { fact: 0, amount: "1.250,50" },
    { fact: 1, amount: "749,50" },
    { fact: 2, amount: "2.000" },
  ];
  it("passes a right sum, written with Turkish marks", () => {
    expect(
      sentenceProblem({
        sentence: "Örnek Yapı A.Ş. toplam 4.000 TL fatura kesti.",
        facts: [a, b, c],
        sum: { total: "4.000", parts },
      }),
    ).toBeNull();
  });
  it("refuses a wrong sum", () => {
    expect(
      sentenceProblem({
        sentence: "Örnek Yapı A.Ş. toplam 4.100 TL fatura kesti.",
        facts: [a, b, c],
        sum: { total: "4.100", parts },
      }),
    ).toMatch(/adds the amounts/);
  });
  it("refuses a sum whose sentence says another total, or whose amount is not in the fact", () => {
    expect(
      sentenceProblem({
        sentence: "Örnek Yapı A.Ş. toplam 4.100 TL fatura kesti.",
        facts: [a, b, c],
        sum: { total: "4.000", parts },
      }),
    ).toMatch(/does not state its total|number 4100/);
    expect(
      sentenceProblem({
        sentence: "Örnek Yapı A.Ş. toplam 4.000 TL fatura kesti.",
        facts: [a, b, c],
        sum: {
          total: "4.000",
          parts: [
            { fact: 0, amount: "1.250,50" },
            { fact: 1, amount: "750" },
            { fact: 2, amount: "2.000" },
          ],
        },
      }),
    ).toMatch(/not in its fact/);
  });
  it("refuses a sum that leaves out a fact it names, or counts a fact twice", () => {
    expect(
      sentenceProblem({
        sentence: "Örnek Yapı A.Ş. toplam 2.000 TL fatura kesti.",
        facts: [a, c],
        sum: { total: "2.000", parts: [{ fact: 1, amount: "2.000" }] },
      }),
    ).toMatch(/leaves out/);
    expect(
      sentenceProblem({
        sentence: "Örnek Yapı A.Ş. toplam 4.000 TL fatura kesti.",
        facts: [c],
        sum: {
          total: "4.000",
          parts: [
            { fact: 0, amount: "2.000" },
            { fact: 0, amount: "2.000" },
          ],
        },
      }),
    ).toMatch(/twice/);
  });
  it("adds without float error and refuses an amount with two meanings (1,250)", () => {
    const x = fact("Örnek A.Ş. 0,1 kg aldı.");
    const y = fact("Örnek A.Ş. 0,2 kg aldı.");
    expect(
      sentenceProblem({
        sentence: "Örnek A.Ş. toplam 0,3 kg aldı.",
        facts: [x, y],
        sum: {
          total: "0,3",
          parts: [
            { fact: 0, amount: "0,1" },
            { fact: 1, amount: "0,2" },
          ],
        },
      }),
    ).toBeNull();
    const z = fact("Örnek A.Ş. 1,250 kg aldı.");
    expect(
      sentenceProblem({
        sentence: "Örnek A.Ş. toplam 1,250 kg aldı.",
        facts: [z],
        sum: { total: "1,250", parts: [{ fact: 0, amount: "1,250" }] },
      }),
    ).toMatch(/not one clear number/);
  });
  it("a count of denied facts must keep the denial", () => {
    const n = fact("Örnek A.Ş. fatura kesmedi.");
    expect(
      sentenceProblem({ sentence: "Örnek A.Ş. 2 fatura kesti.", facts: [a, n], count: 2 }),
    ).toMatch(/denied verb/);
  });
});

describe("the reply of the answer call, checked by code", () => {
  const f1: PacketFact = {
    id: "id-1",
    kind: "fact",
    statement: "Örnek Yapı A.Ş. Ankara'da depo açtı.",
    quote: null,
    thing: null,
    section: "B",
    trueFrom: "2027-01-10",
    trueTo: null,
    dateBasis: "stated",
    learned: "2027-03-01",
    score: 4,
  };
  const f2: PacketFact = {
    ...f1,
    id: "id-2",
    statement: "Örnek Yapı A.Ş. Konya'da depo açtı.",
    trueFrom: "2026-05-01",
  };
  const by = new Map([
    ["f1", f1],
    ["f2", f2],
  ]);

  it("keeps a sentence that names a fact of the packet", () => {
    const r = codeChecks([{ sentence: "Örnek Yapı A.Ş. Ankara'da depo açtı.", facts: ["f1"] }], by);
    expect(r.kept).toHaveLength(1);
    expect(r.refused).toEqual([]);
  });
  it("refuses a fact id that is not in the packet, a fact named twice, and a reply out of form", () => {
    const r = codeChecks(
      [
        { sentence: "Örnek Yapı A.Ş. Ankara'da depo açtı.", facts: ["f9"] },
        { sentence: "Örnek Yapı A.Ş. Ankara'da depo açtı.", facts: ["f1", "f1"], count: 2 },
        { sentence: "Örnek.", facts: [] },
        "bir cümle",
      ],
      by,
    );
    expect(r.kept).toEqual([]);
    expect(r.refused.map((x) => x.why)).toEqual([
      expect.stringContaining("no fact of the packet"),
      expect.stringContaining("twice"),
      "not in the fixed form",
      "not in the fixed form",
    ]);
  });
  it("names an older fact only when it is older, with its date", () => {
    const r = codeChecks(
      [
        { sentence: "Örnek Yapı A.Ş. Ankara'da depo açtı.", facts: ["f1"], older: ["f2"] },
        { sentence: "Örnek Yapı A.Ş. Konya'da depo açtı.", facts: ["f2"], older: ["f1"] },
      ],
      by,
    );
    expect(r.kept[0]?.older).toEqual([f2]);
    expect(r.kept[1]?.older).toEqual([]);
  });
});

describe("the packet is at most 40 facts", () => {
  it("trims 45 to 40, keeping the first (best) ones", () => {
    const facts = Array.from({ length: 45 }, (_, i) => ({ id: `id-${i}` }) as PacketFact);
    const kept = trimFacts(facts);
    expect(kept).toHaveLength(MAX_FACTS);
    expect(MAX_FACTS).toBe(40);
    expect(kept[39]?.id).toBe("id-39");
  });
  it("falls back to the question's own words when the sort reply is unreadable", () => {
    expect(fallbackSort("Örnek Yapı A.Ş. kaç depo açtı?").words).toContain("depo");
  });
});

describe("more_jobs on a card", () => {
  const base = { worker: "ornek", budget: { usd: 1, seconds: 10 } };
  it("is read, and the card's job comes first", () => {
    const c = readLoopCard("ornek", { ...base, job: "answer", more_jobs: ["sort", "check"] });
    expect(c.job).toBe("answer");
    expect(c.moreJobs).toEqual(["sort", "check"]);
    expect(readLoopCard("ornek", { ...base, job: "answer" }).moreJobs).toEqual([]);
  });
  it("is refused on a card with no job", () => {
    expect(() => readLoopCard("ornek", { ...base, more_jobs: ["sort"] })).toThrow(
      /more_jobs and no job/,
    );
  });
  it("is refused with a job that is not one of the routing jobs", () => {
    expect(() => readLoopCard("ornek", { ...base, job: "answer", more_jobs: ["sing"] })).toThrow();
  });
});

describe("round 1 of the review: the attacks that passed", () => {
  const pair = (fact: string, sentence: string) => one(sentence, fact_(fact));
  const fact_ = (statement: string) => fact(statement);

  describe("denial endings and where the denial sits", () => {
    const cases: [string, string][] = [
      ["Örnek A.Ş. ofis açmıyor.", "Örnek A.Ş. ofis açıyor."],
      ["Örnek A.Ş. temettü vermiyor.", "Örnek A.Ş. temettü veriyor."],
      ["Örnek A.Ş. payı korumuyor.", "Örnek A.Ş. payı koruyor."],
      ["Örnek A.Ş. kâr dağıtmamaktadır.", "Örnek A.Ş. kâr dağıtmaktadır."],
      ["Örnek A.Ş. teklifi kabul etmemektedir.", "Örnek A.Ş. teklifi kabul etmektedir."],
      ["Örnek A.Ş. ödeme yapmamış.", "Örnek A.Ş. ödeme yapmış."],
      ["Örnek A.Ş. teklifi kabul etmez.", "Örnek A.Ş. teklifi kabul eder."],
      ["Örnek A.Ş. ödenmeyen faturası var.", "Örnek A.Ş. ödenen faturası var."],
      ["Örnek A.Ş. ofisi kapatmadığını söyledi.", "Örnek A.Ş. ofisi kapattığını söyledi."],
      ["Örnek A.Ş. borcu yokmuş.", "Örnek A.Ş. borcu varmış."],
      ["Örnek A.Ş. borcu yoksa ödeme yapar.", "Örnek A.Ş. borcu varsa ödeme yapar."],
      ["Örnek A.Ş. ofisi kapatmayan şirket.", "Örnek A.Ş. ofisi kapatan şirket."],
      ["Örnek A.Ş. ofisi kapatmadan taşındı.", "Örnek A.Ş. ofisi kapatarak taşındı."],
    ];
    it.each(cases)("%s -> a dropped denial is refused", (f, sentence) => {
      expect(pair(f, sentence)).not.toBeNull();
      expect(pair(f, f)).toBeNull();
    });
    it("a denial added is refused too", () => {
      for (const [f, sentence] of cases) expect(pair(sentence, f)).not.toBeNull();
    });
    it("a denial moved to another verb is refused", () => {
      expect(
        pair(
          "Örnek A.Ş. ofisi kapattı ve personel almadı.",
          "Örnek A.Ş. ofisi kapatmadı ve personel aldı.",
        ),
      ).toMatch(/denied verbs differ/);
    });
    it("neither ... nor: two 'ne' words in one and not the other", () => {
      const f = "Örnek A.Ş. ne İzmir'de ne Ankara'da ofis açtı.";
      expect(pair(f, "Örnek A.Ş. İzmir'de ve Ankara'da ofis açtı.")).toMatch(/ne \.\.\. ne/);
      expect(pair(f, f)).toBeNull();
    });
    it("yoksul is not a denial", () => {
      expect(
        pair("Örnek A.Ş. yoksul köyde okul açtı.", "Örnek A.Ş. yoksul köyde okul açtı."),
      ).toBeNull();
    });
  });

  describe("amounts with a scale and a currency", () => {
    const sum = (facts: string[], parts: string[], total: string, sentence: string) =>
      sentenceProblem({
        sentence,
        facts: facts.map(fact_),
        sum: { total, parts: parts.map((amount, i) => ({ fact: i, amount })) },
      });
    it("refuses 5 milyon + 300 bin read as 305 bin", () => {
      expect(
        sum(
          ["Örnek A.Ş. 5 milyon TL ödedi.", "Örnek A.Ş. 300 bin TL ödedi."],
          ["5", "300"],
          "305",
          "Örnek A.Ş. toplam 305 bin TL ödedi.",
        ),
      ).not.toBeNull();
      // Read with its scale it adds: 5.300.000.
      expect(
        sum(
          ["Örnek A.Ş. 5 milyon TL ödedi.", "Örnek A.Ş. 300 bin TL ödedi."],
          ["5 milyon TL", "300 bin TL"],
          "5.300.000 TL",
          "Örnek A.Ş. toplam 5.300.000 TL ödedi.",
        ),
      ).toBeNull();
    });
    it("refuses two currencies in one sum", () => {
      expect(
        sum(
          ["Örnek A.Ş. 5 milyon TL ödedi.", "Örnek A.Ş. 3 milyon dolar ödedi."],
          ["5 milyon TL", "3 milyon dolar"],
          "8 milyon",
          "Örnek A.Ş. toplam 8 milyon TL ödedi.",
        ),
      ).toMatch(/two currencies/);
    });
    it("refuses a year as a part", () => {
      expect(
        sum(
          ["Örnek A.Ş. 2026'da 5 TL ödedi.", "Örnek A.Ş. 2027'de 3 TL ödedi."],
          ["2026", "2027"],
          "4053",
          "Örnek A.Ş. toplam 4053 TL ödedi.",
        ),
      ).toMatch(/year|not in its fact/);
      expect(
        sum(
          ["Örnek A.Ş. 2026'da 5 TL ödedi.", "Örnek A.Ş. 2027'de 3 TL ödedi."],
          ["5 TL", "3 TL"],
          "8 TL",
          "Örnek A.Ş. toplam 8 TL ödedi.",
        ),
      ).toBeNull();
    });
    it("refuses a part from a fact that denies something", () => {
      expect(
        sum(
          ["Örnek A.Ş. 5 milyon TL ödemedi.", "Örnek A.Ş. 3 milyon TL ödedi."],
          ["5 milyon TL", "3 milyon TL"],
          "8 milyon TL",
          "Örnek A.Ş. toplam 8 milyon TL ödemedi.",
        ),
      ).toMatch(/denies/);
    });
    it("adds a negative amount: the minus sign counts", () => {
      const facts = ["Örnek A.Ş. -500 TL zarar etti.", "Örnek A.Ş. 200 TL kâr etti."];
      expect(
        sum(facts, ["-500 TL", "200 TL"], "-300 TL", "Örnek A.Ş. toplam -300 TL etti."),
      ).toBeNull();
      expect(sum(facts, ["500 TL", "200 TL"], "700 TL", "Örnek A.Ş. toplam 700 TL etti.")).toMatch(
        /not in its fact/,
      );
    });
    it("a plain sentence keeps the scale of its own number", () => {
      const f = "Örnek A.Ş. 1,5 milyon TL kâr etti, 2 milyar TL ciro yaptı.";
      expect(pair(f, "Örnek A.Ş. 1,5 milyar TL kâr etti.")).toMatch(/amount/);
      expect(pair(f, "Örnek A.Ş. 1,5 milyon TL kâr etti.")).toBeNull();
      expect(pair(f, "Örnek A.Ş. 2 milyar TL ciro yaptı.")).toBeNull();
      expect(pair("Örnek A.Ş. 5 milyon TL ödedi.", "Örnek A.Ş. 5 TL ödedi.")).toMatch(/amount/);
      expect(pair("Örnek A.Ş. 5 TL ödedi.", "Örnek A.Ş. 5 dolar ödedi.")).toMatch(/word|amount/);
    });
  });

  describe("a count does not open a back door", () => {
    it("refuses a stitched sentence with a count of 2", () => {
      expect(
        sentenceProblem({
          sentence: "Örnek Kaya, 2 ürün satan Örnek Beta Ltd.'nin kurucusudur.",
          facts: [
            fact_("Örnek Kaya, Örnek A.Ş.'nin kurucusudur."),
            fact_("Örnek Beta Ltd. 2 ürün satıyor."),
          ],
          count: 2,
        }),
      ).toMatch(/in fact/);
      expect(
        sentenceProblem({
          sentence: "2 ofisini kapatmadı: Ankara ve İzmir",
          facts: [fact_("Ankara ofisini kapatmadı."), fact_("İzmir ofisini kapattı.")],
          count: 2,
        }),
      ).not.toBeNull();
    });
    it("a count still passes when every fact holds the sentence", () => {
      expect(
        sentenceProblem({
          sentence: "Örnek A.Ş. 2 ofis açtı.",
          facts: [
            fact_("Örnek A.Ş. Ankara'da ofis açtı."),
            fact_("Örnek A.Ş. İzmir'de ofis açtı."),
          ],
          count: 2,
        }),
      ).toBeNull();
    });
  });

  describe("names", () => {
    it("a common word is not a name the fact has", () => {
      expect(
        pair(
          "Örnek Holding'in enerji yatırımını Örnek Kişi'ye verdi.",
          "Örnek Enerji yatırımı Örnek Kişi'ye verdi.",
        ),
      ).toMatch(/name "Enerji"/);
      expect(pair("Örnek Holding yeni yapı projesini aldı.", "Örnek Yapı projeyi aldı.")).toMatch(
        /name "Yapı"/,
      );
    });
    it("a month-like name is a name: Nisan, Eylül, Kasım, Martin", () => {
      const f = "Örnek Eylül, Nisan 2027'de Örnek A.Ş.'ye katıldı.";
      expect(pair(f, "Örnek Nisan, Örnek A.Ş.'ye katıldı.")).toMatch(/name "Nisan"/);
      expect(
        pair("Örnek A.Ş. Mart'ta Örnek Kasım'ı işe aldı.", "Örnek A.Ş. Örnek Martin'i işe aldı."),
      ).toMatch(/Martin/);
      expect(pair(f, "Örnek Eylül, Nisan 2027'de Örnek A.Ş.'ye katıldı.")).toBeNull();
    });
  });

  describe("number words", () => {
    it("refuses a number word the fact does not have, takes the same one", () => {
      expect(pair("Örnek A.Ş. üç ofis açtı.", "Örnek A.Ş. iki ofis açtı.")).toMatch(
        /number word "iki"/,
      );
      expect(pair("Örnek A.Ş. üç ofis açtı.", "Örnek A.Ş. üç ofis açtı.")).toBeNull();
      expect(pair("Örnek A.Ş. ikinci ofisi açtı.", "Örnek A.Ş. üçüncü ofisi açtı.")).toMatch(
        /number word/,
      );
    });
  });

  describe("dates, year first", () => {
    it("reads 2027 Şubat and 2027 yılı Şubat ayında as a month and a year", () => {
      const f = "Örnek A.Ş. Şubat 2026'da kuruldu, Mart 2027'de taşındı.";
      expect(pair(f, "Örnek A.Ş. 2027 Şubat ayında kuruldu.")).toMatch(/month 2027-02/);
      expect(pair(f, "Örnek A.Ş. 2027 yılı Şubat ayında kuruldu.")).toMatch(/month 2027-02/);
      expect(pair(f, "Örnek A.Ş. 2026 Şubat ayında kuruldu.")).toBeNull();
      expect(pair(f, "Örnek A.Ş. 2027 yılı Mart ayında taşındı.")).toBeNull();
    });
  });

  describe("a date worked out from the source", () => {
    it("a relative date gives its month and year, never its day", () => {
      const f = fact("Örnek A.Ş. geçen ay taşındı.", {
        trueFrom: "2027-01-01",
        dateBasis: "relative",
      });
      expect(one("Örnek A.Ş. 1 Ocak 2027'de taşındı.", f)).toMatch(/date 2027-01-01/);
      expect(one("Örnek A.Ş. Ocak 2027'de taşındı.", f)).toBeNull();
    });
  });
});
