// The Reader's unit test (src/work/reader-units.ts). Made-up Örnek data.

import { describe, expect, it } from "vitest";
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
});
