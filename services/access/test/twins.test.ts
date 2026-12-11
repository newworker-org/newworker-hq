// Task R1.3: twins merged before the check, and a part of the company off the company's own name. Pure: no database.
// Made-up "Örnek" names only.

import { describe, expect, it } from "vitest";
import { namePacked, nameText } from "../src/work/name-fold.js";
import { findTwins, onCompany, partNamed, partsOf, type TwinFact } from "../src/work/twins.js";

const fact = (id: string, over: Partial<TwinFact> = {}): TwinFact => ({
  id,
  thing: "Örnek Yapı A.Ş.",
  body: "Örnek Yapı 2023'te 40 şube açtı.",
  quote: "2023 yılında 40 şube açtık.",
  true_from: "2023-01-01",
  ...over,
});

describe("a name folds one way (name-fold.ts)", () => {
  it("case, İ and ı, accents, quote marks and signs fold away", () => {
    expect(nameText("ÖRNEK YAPI A.Ş.")).toBe("ornek yapi a s");
    expect(nameText("Örnek Yapı A.Ş.")).toBe("ornek yapi a s");
    expect(nameText("“Örnek”  Café-İŞ")).toBe("ornek cafe is");
    expect(namePacked("Örnek Yapı A.Ş.")).toBe("ornekyapias");
  });
});

describe("twins (findTwins)", () => {
  it("a repeat in one source names the first, whatever the case of its thing", () => {
    const t = findTwins([fact("a"), fact("b", { thing: "ÖRNEK YAPI A.Ş." })], []);
    expect(t.repeats).toEqual([{ id: "b", keptId: "a" }]);
    expect(t.held).toEqual([]);
  });

  it("another date, another thing or another statement is not a twin", () => {
    const t = findTwins(
      [
        fact("a"),
        fact("b", { true_from: "2024-01-01" }),
        fact("c", { thing: "Örnek Yapı Enerji A.Ş." }),
        fact("d", { body: "Örnek Yapı 2023'te 41 şube açtı." }),
      ],
      [],
    );
    expect(t).toEqual({ repeats: [], held: [] });
  });

  it("a twin of a fact held in another source holds by code only with the same quote", () => {
    const t = findTwins(
      [fact("a"), fact("b", { body: "Başka bir ifade." })],
      [
        fact("x"),
        fact("y", { body: "Başka bir ifade.", quote: "Kendi sözleriyle başka bir alıntı." }),
      ],
    );
    expect(t.held).toEqual([{ id: "a", keptId: "x" }]);
    expect(t.repeats).toEqual([]);
  });

  it("an empty statement is never a twin", () => {
    expect(findTwins([fact("a", { body: " - " }), fact("b", { body: "." })], [])).toEqual({
      repeats: [],
      held: [],
    });
  });
});

describe("a part of the company (partsOf, partNamed)", () => {
  const things = [
    { id: "own", name: "Örnek Yapı A.Ş." },
    { id: "enerji", name: "Örnek Yapı Enerji A.Ş." },
    { id: "ankara", name: "Örnek Yapı Ankara Şubesi" },
    { id: "other", name: "Örnek Lale A.Ş." },
    { id: "city", name: "Ankara" },
  ];
  const parts = partsOf("Örnek Yapı A.Ş.", things);

  it("a part is a thing named the company's name and more", () => {
    expect(parts.map((p) => p.id)).toEqual(["enerji", "ankara"]);
    expect(parts[0]?.own).toEqual(["enerji"]);
  });

  it("a company named only the sample prefix has no parts", () => {
    expect(partsOf("Örnek A.Ş.", things)).toEqual([]);
  });

  it("the company's own name: no thing, or the same name in any case", () => {
    expect(onCompany(null, "Örnek Yapı A.Ş.")).toBe(true);
    expect(onCompany("ÖRNEK YAPI", "Örnek Yapı A.Ş.")).toBe(true);
    expect(onCompany("Örnek Yapı Enerji A.Ş.", "Örnek Yapı A.Ş.")).toBe(false);
  });

  it("a statement naming one part, by its whole name or its own words, finds it", () => {
    expect(partNamed("Örnek Yapı Enerji A.Ş. 40 MW kurdu.", parts)?.id).toBe("enerji");
    expect(partNamed("Şirketin Enerji kolu 40 MW kurdu.", parts)?.id).toBe("enerji");
    expect(partNamed("Enerji'nin santrali 40 MW.", parts)?.id).toBe("enerji");
    expect(partNamed("Ankara Şubesi'nde 12 kişi çalışıyor.", parts)?.id).toBe("ankara");
  });

  it("no part, or two parts named, stays where it is", () => {
    expect(partNamed("Örnek Yapı 2023'te 40 şube açtı.", parts)).toBeNull();
    expect(partNamed("Enerji ve Ankara şubesi birleşti.", parts)).toBeNull();
    // One common word in small letters is only a word.
    expect(partNamed("Örnek Yapı enerji tasarrufu sağladı.", parts)).toBeNull();
  });
});
