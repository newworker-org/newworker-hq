// The Reader's unit test (src/work/reader-units.ts). Made-up Örnek data.

import { describe, expect, it } from "vitest";
import { sentenceProblem } from "../src/work/answer-check.js";
import { checkFact } from "../src/work/reader.js";
import { unitProblem } from "../src/work/reader-units.js";

const passage = (body: string, context: string | null = null) => ({
  id: "p1",
  record_id: "r1",
  page: 1,
  body,
  context,
});
const run = (quote: string, statement: string, context: string | null = null) =>
  checkFact({ quote, statement }, [passage(quote, context)]);
const refused = (why: string) => ({ ok: false, why });

describe("units in the number test", () => {
  it("refuses a scale word of another size (milyar against million)", () => {
    expect(
      run("Örnek A.Ş. geliri 5 milyar TL oldu.", "Örnek A.Ş.'nin geliri 5 million TL oldu."),
    ).toEqual(refused("unit_differs"));
    expect(
      run("Örnek Ltd. revenue was 5 billion TL last year.", "Örnek Ltd. 5 million TL kazandı."),
    ).toEqual(refused("unit_differs"));
  });
  it("refuses a wrong currency", () => {
    expect(
      run("Örnek A.Ş. geliri 5 milyon TL oldu.", "Örnek A.Ş.'nin geliri 5 milyon USD oldu."),
    ).toEqual(refused("unit_differs"));
    expect(
      run("Örnek Ltd. earned 5 million TL last year.", "Örnek Ltd. 5 million USD kazandı."),
    ).toEqual(refused("unit_differs"));
  });
  it("refuses a wrong weight", () => {
    expect(run("Örnek A.Ş. yıllık 500 ton üretti.", "Örnek A.Ş. yılda 500 kg üretti.")).toEqual(
      refused("unit_differs"),
    );
    expect(run("Örnek Ltd. made 500 ton of steel.", "Örnek Ltd. 500 kg çelik üretti.")).toEqual(
      refused("unit_differs"),
    );
  });
  it("refuses a scale, currency or weight the evidence names nowhere", () => {
    expect(
      run("Örnek A.Ş. 5 kişiyi işe aldı bu yıl.", "Örnek A.Ş. 5 milyon kişiyi işe aldı."),
    ).toEqual(refused("unit_not_in_quote"));
    expect(run("Örnek A.Ş. 500 çalışanı var bugün.", "Örnek A.Ş. 500 TL ödedi.")).toEqual(
      refused("unit_not_in_quote"),
    );
    expect(run("Örnek A.Ş. 500 çalışanı var bugün.", "Örnek A.Ş. 500 kg taşıdı.")).toEqual(
      refused("unit_not_in_quote"),
    );
    expect(run("Örnek A.Ş. kârı 15 oldu bu yıl.", "Örnek A.Ş. kârı %15 oldu.")).toEqual(
      refused("unit_not_in_quote"),
    );
  });
  it("passes the same unit written another way", () => {
    const ok = (quote: string, statement: string) => expect(run(quote, statement).ok).toBe(true);
    ok("Örnek A.Ş. geliri 5 milyar TL oldu.", "Örnek A.Ş.'nin geliri 5 billion TL oldu.");
    ok("Örnek A.Ş. geliri ₺5 milyon oldu.", "Örnek A.Ş.'nin geliri 5 milyon TL oldu.");
    ok("Örnek A.Ş. kârı yüzde 15 arttı.", "Örnek A.Ş.'nin kârı %15 arttı.");
    ok("Örnek A.Ş. kârı %15 arttı.", "Örnek A.Ş.'nin kârı yüzde 15 arttı.");
    ok("Örnek A.Ş. 2 bin kişi çalıştırıyor.", "Örnek A.Ş. 2 thousand kişi çalıştırıyor.");
    ok("Örnek A.Ş. yıllık 500 ton üretti.", "Örnek A.Ş. yılda 500 tonne üretti.");
  });
  it("takes a unit given once in a heading for the numbers under it", () => {
    const row = "Örnek A.Ş. | 12";
    expect(run(row, "Örnek A.Ş.'nin geliri 12 milyon TL.", "Gelirler (milyon TL)").ok).toBe(true);
    expect(run(row, "Örnek A.Ş.'nin geliri 12 milyon USD.", "Gelirler (milyon TL)")).toEqual(
      refused("unit_differs"),
    );
    expect(run(row, "Örnek A.Ş.'nin geliri 12 milyar TL.", "Gelirler (milyon TL)")).toEqual(
      refused("unit_differs"),
    );
    expect(run(row, "Örnek A.Ş.'nin 12 kg çeliği var.", "Gelirler (milyon TL)")).toEqual(
      refused("unit_not_in_quote"),
    );
  });
  it("leaves a statement number with no unit alone", () => {
    expect(run("Örnek A.Ş. geliri 5 milyon TL oldu.", "Örnek A.Ş.'nin geliri 5 oldu.").ok).toBe(
      true,
    );
    expect(run("Örnek A.Ş. 500 çalışanı var bugün.", "Örnek A.Ş.'nin 500 çalışanı var.").ok).toBe(
      true,
    );
  });
  it("does not read a day or a metre word as a weight or a scale", () => {
    expect(unitProblem("30 gün sonra silinir", "deleted after 30 days")).toBeNull();
    expect(unitProblem("25 bin dosya", "above about 25k files")).toBeNull();
  });
  it("reads a unit only for the number it stands with", () => {
    // The stated unit is in the quote, but it belongs to another number.
    expect(unitProblem("5 milyar TL", "5 milyon TL ve 3 milyar TL")).toBe("unit_differs");
    expect(unitProblem("12 milyon TL ve 3 ton", "12 milyon TL | 3 ton")).toBeNull();
    expect(unitProblem("12 milyon TL ve 3 ton", "12 milyon TL | 3 kg")).toBe("unit_differs");
  });

  it("reads bn as milyar", () => {
    expect(
      run("Örnek Ltd. raised 5 bn TL in new funds.", "Örnek Ltd. raised 5 billion TL.").ok,
    ).toBe(true);
    expect(
      run("Örnek Ltd. raised 5 bn TL in new funds.", "Örnek Ltd. 5 million TL topladı."),
    ).toEqual(refused("unit_differs"));
  });
  it("reads TRY only as a code in capitals, never the verb try", () => {
    expect(
      run("We try to ship 5 million units to Örnek Ltd.", "Örnek Ltd. 5 milyon TL aldı."),
    ).toEqual(refused("unit_not_in_quote"));
    expect(
      run("Örnek Ltd. paid TRY 5 million for the site.", "Örnek Ltd. 5 milyon TL ödedi.").ok,
    ).toBe(true);
    expect(
      run("Örnek Ltd. paid 5 million TRY for the site.", "Örnek Ltd. 5 milyon lira ödedi.").ok,
    ).toBe(true);
    // The answer check keeps a sentence with the verb, as it did before U1.
    const f = {
      statement: "Örnek Ltd. bir depo açtı.",
      quote: null,
      trueFrom: null,
      trueTo: null,
      dateBasis: null,
    };
    expect(
      sentenceProblem({ sentence: "Örnek Ltd. will try to open a depot.", facts: [f] }),
    ).toBeNull();
  });
  it("reads English plurals of weights", () => {
    const ok = (quote: string, statement: string) => expect(run(quote, statement).ok).toBe(true);
    ok("Örnek Ltd. makes 500 tonnes of flour a year.", "Örnek Ltd. yılda 500 ton un üretiyor.");
    ok("Each Örnek pack weighs 250 grams in total.", "Örnek paketi 250 gram.");
    ok("Each Örnek box weighs 2 kilograms when full.", "Örnek kutusu 2 kg.");
    ok("Örnek Ltd. makes 500 tons of flour a year.", "Örnek Ltd. yılda 500 ton un üretiyor.");
  });
  it("lends no unit to a number that already has one of another family", () => {
    expect(
      run(
        "Örnek A.Ş. %15 büyüdü ve 20 milyon TL kâr etti.",
        "Örnek A.Ş. 15 milyon TL büyüdü ve %20 kâr etti.",
      ),
    ).toEqual(refused("unit_differs"));
  });
  it("keeps the answer check's counted word when a weight stands by the number", () => {
    const f = {
      statement: "Örnek A.Ş. 500 ton üretim yaptı.",
      quote: null,
      trueFrom: null,
      trueTo: null,
      dateBasis: null,
    };
    // The weight itself is checked on its own (N2); the word after it is the counted word.
    expect(
      sentenceProblem({ sentence: "Örnek A.Ş. 500 ton üretim yaptı.", facts: [f] }),
    ).toBeNull();
    expect(sentenceProblem({ sentence: "Örnek A.Ş. 500 ton satış yaptı.", facts: [f] })).toMatch(
      /word "satis"/,
    );
  });
  it("reads percent in English and pounds as GBP / sterlin", () => {
    expect(
      run("Örnek Ltd. grew 15 percent last year overall.", "Örnek Ltd. 15 milyon büyüdü."),
    ).toEqual(refused("unit_differs"));
    expect(run("Örnek Ltd. grew 15 percent last year overall.", "Örnek Ltd. %15 büyüdü.").ok).toBe(
      true,
    );
    expect(
      run("Örnek Ltd. paid £3 million for the site.", "Örnek Ltd. 3 milyon sterlin ödedi.").ok,
    ).toBe(true);
    expect(
      run("Örnek Ltd. paid £3 million for the site.", "Örnek Ltd. 3 milyon euro ödedi."),
    ).toEqual(refused("unit_differs"));
    expect(
      run("Örnek A.Ş. 5 milyon euro ödedi geçen ay.", "Örnek A.Ş. 5 milyon sterlin ödedi."),
    ).toEqual(refused("unit_differs"));
    expect(
      run("Örnek Ltd. paid 3 million GBP for the site.", "Örnek Ltd. 3 million euro ödedi."),
    ).toEqual(refused("unit_differs"));
    expect(
      run("Örnek Ltd. paid 3 million GBP for the site.", "Örnek Ltd. 3 milyon sterlin ödedi.").ok,
    ).toBe(true);
  });
  it("reads 10M and 10M+ as million, and a small m only after a money sign", () => {
    expect(
      run(
        "10M+ Görüntülenme · %23+ Marka Bilinirliği",
        "Örnek işi 10 milyondan fazla görüntülendi.",
      ).ok,
    ).toBe(true);
    expect(
      run(
        "Örnek kanalı 10M görüntülenme aldı bu yıl.",
        "Örnek kanalı 10 million görüntülenme aldı.",
      ).ok,
    ).toBe(true);
    expect(
      run(
        "Örnek kanalı 10M+ görüntülenme aldı bu yıl.",
        "Örnek kanalı 10 milyar görüntülenme aldı.",
      ),
    ).toEqual(refused("unit_differs"));
    expect(
      run("Örnek Ltd. raised $5m from Örnek Fon last year.", "Örnek Ltd. 5 milyon dolar topladı.")
        .ok,
    ).toBe(true);
    // "5m" with no money sign is metres, not a million.
    expect(
      run("Örnek A.Ş. 5m yüksekliğinde duvar yaptı.", "Örnek A.Ş. 5 milyon TL harcadı."),
    ).toEqual(refused("unit_not_in_quote"));
  });

  it("reads TRY after a scale word in a statement", () => {
    expect(
      run("Örnek Ltd. was fined 5 million USD last year.", "Örnek Ltd. was fined 5 million TRY."),
    ).toEqual(refused("unit_differs"));
    expect(
      run("Örnek Ltd. was fined 5 million TL last year.", "Örnek Ltd. was fined 5 million TRY.").ok,
    ).toBe(true);
  });
  it("refuses a currency that drops the scale word the quote carries", () => {
    expect(run("Örnek A.Ş. 5 milyon TL ödedi geçen yıl.", "Örnek A.Ş. 5 TL ödedi.")).toEqual(
      refused("unit_differs"),
    );
    expect(run("Örnek A.Ş. 5 milyar dolar ödedi geçen yıl.", "Örnek A.Ş. 5 dolar ödedi.")).toEqual(
      refused("unit_differs"),
    );
    // No unit at all stays as before; a quote that has the bare number as well passes.
    expect(run("Örnek A.Ş. 5 milyon TL ödedi geçen yıl.", "Örnek A.Ş. 5 ödedi.").ok).toBe(true);
    expect(run("Örnek A.Ş. 5 TL ve 5 milyon TL ödedi.", "Örnek A.Ş. 5 TL ödedi.").ok).toBe(true);
    expect(run("Örnek A.Ş. 5 TL ödedi geçen yıl.", "Örnek A.Ş. 5 TL ödedi.").ok).toBe(true);
  });
});
