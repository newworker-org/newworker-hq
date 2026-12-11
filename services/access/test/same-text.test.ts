// Task R1.2: one text under two addresses is one origin (src/work/same-text.ts). Made-up "Örnek" text only.

import { describe, expect, it } from "vitest";
import { MIN_RUNS, oneOrigin, runsOf, sharedShare } from "../src/work/same-text.js";
import { decideFact, type Judged } from "../src/work/sorter-rules.js";

const RELEASE = [
  "Örnek Yapı bugün yaptığı açıklamada yeni lojistik merkezinin Kocaeli Gebze bölgesinde açıldığını duyurdu ve merkezin toplam kapalı alanının otuz bin metrekare olduğunu belirtti.",
  "Şirketin genel müdürü Örnek Kişi merkezin bölgedeki müşterilere aynı gün teslimat imkanı sunacağını ve yüz yeni çalışanın işe alınacağını söyledi.",
  "Açıklamada ayrıca Örnek Yapı müşteri sayısının yüz kişiye ulaştığı ve önümüzdeki yıl iki yeni şube açılmasının planlandığı ifade edildi.",
];

describe("one origin for one text (R1.2)", () => {
  it("one release on two sites, cut into passages at other places and with each site's own words, is one origin", () => {
    const haber = [
      "Örnek Haber ana sayfa ekonomi spor",
      `${RELEASE[0]} ${RELEASE[1]}`,
      RELEASE[2] as string,
    ];
    const gazete = [
      RELEASE[0] as string,
      `${RELEASE[1]} ${RELEASE[2]}`.toLocaleUpperCase("tr"),
      "Örnek Gazete okur yorumları ve ilgili haberler burada yer alır ve abonelik için tıklayın",
    ];
    expect(oneOrigin(haber, gazete)).toBe(true);
    expect(oneOrigin(gazete, haber)).toBe(true);
  });

  it("two pages that only share a subject and a number are two sources", () => {
    const own = [
      "Örnek Ajans ile konuşan Örnek Kişi şirketin bu yılki büyümesini anlattı ve müşteri sayısının yüz kişiyi bulduğunu, hedefin ise gelecek yıl iki katına çıkmak olduğunu söyledi. Görüşmede sektördeki rekabet, enerji maliyetleri ve yeni yatırımlar da konuşuldu.",
    ];
    expect(oneOrigin(RELEASE, own)).toBe(false);
  });

  it("a page too short to tell apart from a quote is never one origin by its text", () => {
    const quote = [RELEASE[2] as string];
    expect(runsOf(quote).size).toBeLessThan(MIN_RUNS);
    expect(sharedShare(runsOf(quote), runsOf(RELEASE))).toBe(0);
    expect(oneOrigin(quote, RELEASE)).toBe(false);
    expect(oneOrigin([], RELEASE)).toBe(false);
  });

  it("a fact the model calls the same, on a page of one origin, is not a confirmation; on another source it is", () => {
    const fact = {
      id: "f1",
      aboutId: null,
      thingName: null,
      thingKind: null,
      mergedKind: null,
      family: [],
      familyPerson: false,
      section: "B",
      body: "Örnek",
      quote: null,
      trueFrom: null,
      trueTo: null,
      trust: "checked",
      checkVerdict: "holds",
      dateBasis: "stated",
      questionCode: null,
      newThing: false,
      closesGap: false,
    } as unknown as Parameters<typeof decideFact>[0];
    const judged = (recordId: string): Judged[] => [
      { relation: "same", old: { id: "o1", recordId, trust: "checked" } as Judged["old"] },
    ];
    const config = { lowConfidence: { verdicts: new Set<string>(), dateBases: new Set<string>() } };
    const areas = { money: new Set<string>(), people: new Set<string>() };
    const decide = (recordId: string, same: Set<string>) =>
      decideFact(fact, judged(recordId), config as never, areas as never, same).changeKind;
    expect(decide("r-haber", new Set(["r-haber"]))).toBe("new_fact");
    expect(decide("r-ajans", new Set(["r-haber"]))).toBe("confirms");
    expect(decide("r-ajans", new Set())).toBe("confirms");
  });
});
