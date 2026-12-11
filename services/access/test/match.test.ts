// The Matcher's rules without a database (src/work/match.ts). Made-up "Örnek" names only.

import { describe, expect, it } from "vitest";
import {
  fold,
  legalForm,
  type MatchInput,
  type MatchThing,
  nameIndex,
  planMatches,
} from "../src/work/match.js";

const SHARED = new Set(["info", "iletisim"]);
let n = 0;
const id = () => `00000000-0000-0000-0000-${String(++n).padStart(12, "0")}`;
const thing = (name: string, kind = "role", extra: Partial<MatchThing> = {}): MatchThing => ({
  id: id(),
  kind,
  name,
  aliases: [],
  mergedInto: null,
  createdMs: 1000 + n,
  ...extra,
});
const input = (things: MatchThing[], more: Partial<MatchInput> = {}): MatchInput => ({
  things,
  keys: [],
  firstClaim: {},
  existing: [],
  sharedLocalParts: SHARED,
  ...more,
});
const key = (about: MatchThing, keyKind: string, keyValue: string, persons = 1) => ({
  claimId: id(),
  aboutId: about.id,
  keyKind,
  keyValue,
  namedInPassage: persons,
});

describe("folding names the Turkish way", () => {
  it("makes I, İ, ı and i one letter, and drops accents and punctuation", () => {
    expect(fold("ISPARTA")).toBe(fold("ıspartA"));
    expect(fold("İSTANBUL")).toBe("istanbul");
    expect(fold("Örnek Yapı A.Ş.")).toBe("ornek yapi a s");
    expect(fold("  Örnek   Ayşe ")).toBe(fold("ornek ayse"));
  });
});

describe("the name index", () => {
  it("finds equal names and a name inside another, and never pairs unlike names", () => {
    const a = thing("Örnek Ayşe");
    const b = thing("ORNEK AYSE");
    const c = thing("Örnek Ayşe Yıldız");
    const d = thing("Örnek Veli");
    const pairs = nameIndex([a, b, c, d]).pairs.map((p) => [p.a, p.b].sort().join("|"));
    expect(pairs).toContain([a.id, b.id].sort().join("|"));
    expect(pairs).toContain([a.id, c.id].sort().join("|"));
    expect(pairs.some((p) => p.includes(d.id))).toBe(false);
  });
  it("keeps a person and a company apart, even with the same name", () => {
    const p = thing("Örnek Yıldız", "role");
    const o = thing("Örnek Yıldız", "org");
    expect(nameIndex([p, o]).pairs).toEqual([]);
  });
  it("ignores a thing already merged into another", () => {
    const a = thing("Örnek Ayşe");
    const b = thing("Örnek Ayşe", "role", { mergedInto: a.id });
    expect(nameIndex([a, b]).pairs).toEqual([]);
  });
  // Task 3.3: it counts the work instead of timing it. A time of 2 s measured the machine as much as the code.
  it("does not compare every pair: 3000 unlike names make no pairs, and twice the names is twice the work", () => {
    const names = (n: number) =>
      Array.from({ length: n }, (_, i) => thing(`Örnek Kişi${i} Soyad${i}`));
    const half = nameIndex(names(1500));
    const all = nameIndex(names(3000));
    expect(all.pairs).toEqual([]);
    // Each thing is sorted into its class once; its name has three words, so six parts to look up; and its whole
    // name gives back its own thing: 8.
    expect(all.lookups).toBe(3000 * 8);
    expect(all.lookups).toBe(2 * half.lookups);
  });
});

describe("planning matches", () => {
  it("two people with one name and no key: a suggestion, no merge", () => {
    const a = thing("Örnek Ayşe");
    const b = thing("Örnek Ayşe");
    const plan = planMatches(input([a, b]));
    expect(plan.map((p) => p.kind)).toEqual(["suggest"]);
  });
  it("a work e-mail in a one-name passage on both merges, the older thing stays", () => {
    const a = thing("Örnek Ayşe");
    const b = thing("Örnek Ayşe Yıldız");
    const plan = planMatches(
      input([a, b], {
        keys: [
          key(a, "email", "ayse@ornek-sirket.test"),
          key(b, "email", "ayse@ornek-sirket.test"),
        ],
      }),
    );
    expect(plan).toMatchObject([{ kind: "merge", survivor: a.id, merged: b.id }]);
  });
  it("an address with two names in its passage is a suggestion", () => {
    const a = thing("Örnek Ayşe");
    const b = thing("Örnek Ayşe Yıldız");
    const plan = planMatches(
      input([a, b], {
        keys: [
          key(a, "email", "ayse@ornek-sirket.test", 2),
          key(b, "email", "ayse@ornek-sirket.test"),
        ],
      }),
    );
    expect(plan.map((p) => p.kind)).toEqual(["suggest"]);
  });
  it("one address on two unlike names is a suggestion with the key claims as evidence", () => {
    const a = thing("Örnek Ayşe");
    const b = thing("Örnek Veli");
    const ka = key(a, "email", "ortak@ornek-sirket.test");
    const kb = key(b, "email", "ortak@ornek-sirket.test");
    const plan = planMatches(input([a, b], { keys: [ka, kb] }));
    expect(plan).toMatchObject([{ kind: "suggest", evidence: [ka.claimId, kb.claimId] }]);
  });
  it("a shared or team address never merges, and is no reason to suggest", () => {
    const a = thing("Örnek Ayşe");
    const b = thing("Örnek Veli");
    const plan = planMatches(
      input([a, b], {
        keys: [
          key(a, "email", "info@ornek-sirket.test"),
          key(b, "email", "info@ornek-sirket.test"),
        ],
      }),
    );
    expect(plan).toEqual([]);
  });
  it("an address on three things is a box, not a person", () => {
    const t = [thing("Örnek Ayşe"), thing("Örnek Ayşe Yıldız"), thing("Örnek Ayşe Kaya")];
    const plan = planMatches(
      input(t, { keys: t.map((x) => key(x, "email", "kutu@ornek-sirket.test")) }),
    );
    expect(plan.some((p) => p.kind === "merge")).toBe(false);
  });
  it("the same tax number merges two spellings of a company", () => {
    const a = thing("Örnek Yapı A.Ş.", "org");
    const b = thing("Örnek Yapi Anonim", "company");
    const plan = planMatches(
      input([a, b], { keys: [key(a, "tax_no", "1234567890"), key(b, "tax_no", "1234567890")] }),
    );
    expect(plan).toMatchObject([{ kind: "merge", survivor: a.id }]);
  });
  it("two companies with one name and different tax numbers: a suggestion for a person, with both numbers as evidence", () => {
    const a = thing("Örnek Yapı", "org");
    const b = thing("Örnek Yapı", "org");
    const ka = key(a, "tax_no", "1111111111");
    const kb = key(b, "tax_no", "2222222222");
    const plan = planMatches(input([a, b], { keys: [ka, kb] }));
    expect(plan).toMatchObject([
      {
        kind: "suggest",
        why: "numbers of the same kind that differ",
        evidence: [ka.claimId, kb.claimId],
      },
    ]);
  });
  it("the same tax number with different registry numbers is a suggestion, not a merge", () => {
    const a = thing("Örnek Yapı A.Ş.", "org");
    const b = thing("Örnek Yapı Anonim", "org");
    const plan = planMatches(
      input([a, b], {
        keys: [
          key(a, "tax_no", "1"),
          key(b, "tax_no", "1"),
          key(a, "registry_no", "r-1"),
          key(b, "registry_no", "r-2"),
        ],
      }),
    );
    expect(plan.map((p) => p.kind)).toEqual(["suggest"]);
  });
  it("a number in a passage that names two companies, with unlike names, is a suggestion", () => {
    const a = thing("Örnek Yapı A.Ş.", "org");
    const b = thing("Örnek Yapi Anonim", "org");
    const plan = planMatches(
      input([a, b], { keys: [key(a, "tax_no", "1", 2), key(b, "tax_no", "1", 2)] }),
    );
    expect(plan.map((p) => p.kind)).toEqual(["suggest"]);
  });
  it("a team box is caught by its first word: info.tr, destek2, satis-ekibi, İnfo", () => {
    for (const box of ["info.tr", "destek2", "satis-ekibi", "İnfo"]) {
      const a = thing("Örnek Ali");
      const b = thing("Örnek Ali Kaya");
      const plan = planMatches(
        input([a, b], {
          keys: [
            key(a, "email", `${box}@ornek-sirket.test`),
            key(b, "email", `${box}@ornek-sirket.test`),
          ],
          sharedLocalParts: new Set(["info", "destek", "satis"]),
        }),
      );
      expect(
        plan.some((p) => p.kind === "merge"),
        box,
      ).toBe(false);
    }
    const a = thing("Örnek Ali");
    const b = thing("Örnek Ali Kaya");
    const own = planMatches(
      input([a, b], {
        keys: [
          key(a, "email", "ali.kaya@ornek-sirket.test"),
          key(b, "email", "ali.kaya@ornek-sirket.test"),
        ],
        sharedLocalParts: new Set(["info", "destek", "satis"]),
      }),
    );
    expect(own.map((p) => p.kind)).toEqual(["merge"]);
  });
  it("a refusal holds across the whole group: A and B refused, both with the number of an older C", () => {
    const c = thing("Örnek Birinci", "org");
    const a = thing("Örnek İkinci", "org");
    const b = thing("Örnek Üçüncü", "org");
    const plan = planMatches(
      input([c, a, b], {
        keys: [key(a, "tax_no", "T"), key(b, "tax_no", "T"), key(c, "tax_no", "T")],
        existing: [{ id: id(), aId: a.id, bId: b.id, basis: "suggested", state: "refused" }],
      }),
    );
    expect(plan.filter((p) => p.kind === "merge")).toHaveLength(1);
    expect(plan.filter((p) => p.kind === "suggest" || p.kind === "apart")).toHaveLength(1);
  });
  it("two groups linked by names only, with a refusal between them, stay apart and are not asked again", () => {
    const a = thing("Örnek Birinci Alfa", "org");
    const x = thing("Örnek Birinci", "org", { mergedInto: a.id });
    const y = thing("Örnek Birinci Alfa Ltd", "org");
    const refusal = {
      id: id(),
      aId: x.id,
      bId: y.id,
      basis: "suggested" as const,
      state: "refused" as const,
    };
    const plan = planMatches(input([a, x, y], { existing: [refusal] }));
    expect(plan.map((p) => p.kind)).toEqual(["apart"]);
  });
  it("the same groups with an exact key in common: the refusal makes it a suggestion", () => {
    const a = thing("Örnek Birinci Alfa", "org");
    const x = thing("Örnek Birinci", "org", { mergedInto: a.id });
    const y = thing("Örnek Birinci Alfa Ltd", "org");
    const refusal = {
      id: id(),
      aId: x.id,
      bId: y.id,
      basis: "suggested" as const,
      state: "refused" as const,
    };
    const plan = planMatches(
      input([a, x, y], {
        keys: [key(a, "tax_no", "1"), key(y, "tax_no", "1")],
        existing: [refusal],
      }),
    );
    expect(plan.map((p) => p.kind)).toEqual(["suggest"]);
  });
  it("names that fit do not make up for a passage that names two companies", () => {
    const a = thing("Örnek Yapı", "org");
    const b = thing("Örnek Yapı Market", "org");
    const plan = planMatches(
      input([a, b], { keys: [key(a, "tax_no", "1", 2), key(b, "tax_no", "1", 2)] }),
    );
    expect(plan.map((p) => p.kind)).toEqual(["suggest"]);
  });
  it("a merge carries its keys: a chain merges in one run, and a second run changes nothing", () => {
    const a = thing("Örnek Alfa", "org");
    const b = thing("Örnek Beta", "org");
    const c = thing("Örnek Gama", "org");
    const first = input([a, b, c], {
      keys: [
        key(a, "tax_no", "1"),
        key(b, "tax_no", "1"),
        key(b, "registry_no", "9"),
        key(c, "registry_no", "9"),
      ],
    });
    const plan = planMatches(first);
    expect(plan.map((p) => p.kind)).toEqual(["merge", "merge"]);
    // apply the plan the way the database would, then run again
    const things = first.things.map((t) => ({ ...t }));
    const existing = [...first.existing];
    for (const p of plan) {
      if (p.kind !== "merge") continue;
      const t = things.find((x) => x.id === p.merged);
      if (t) t.mergedInto = p.survivor;
      existing.push({
        id: id(),
        aId: p.survivor,
        bId: p.merged,
        basis: "hard_key",
        state: "merged",
      });
    }
    expect(planMatches({ ...first, things, existing })).toEqual([]);
  });
  it("a tax number is no key for a person, and an e-mail none for a company", () => {
    const a = thing("Örnek Ayşe", "role");
    const b = thing("Örnek Ayşe", "role");
    const c = thing("Örnek Yapı", "org");
    const d = thing("Örnek Yapı", "org");
    const plan = planMatches(
      input([a, b, c, d], {
        keys: [
          key(a, "tax_no", "1"),
          key(b, "tax_no", "1"),
          key(c, "email", "x@ornek-sirket.test"),
          key(d, "email", "x@ornek-sirket.test"),
        ],
      }),
    );
    expect(plan.some((p) => p.kind === "merge")).toBe(false);
    expect(plan.filter((p) => p.kind === "suggest")).toHaveLength(2);
  });
  it("a contract number merges two projects", () => {
    const a = thing("Örnek Köprü", "project");
    const b = thing("Köprü işi", "project");
    const plan = planMatches(
      input([a, b], {
        keys: [key(a, "contract_no", "sz-2026-1"), key(b, "contract_no", "sz-2026-1")],
      }),
    );
    expect(plan.map((p) => p.kind)).toEqual(["merge"]);
  });
  it("a refused pair is never suggested again, and a suggested one is not suggested twice", () => {
    const a = thing("Örnek Ayşe");
    const b = thing("Örnek Ayşe");
    const row = (state: "refused" | "suggested") => ({
      id: id(),
      aId: b.id,
      bId: a.id,
      basis: "suggested" as const,
      state,
    });
    expect(planMatches(input([a, b], { existing: [row("refused")] })).map((p) => p.kind)).toEqual([
      "apart",
    ]);
    expect(planMatches(input([a, b], { existing: [row("suggested")] }))).toEqual([]);
  });
  it("a refused pair is not merged on a key either", () => {
    const a = thing("Örnek Yapı", "org");
    const b = thing("Örnek Yapı", "org");
    const plan = planMatches(
      input([a, b], {
        keys: [key(a, "tax_no", "1"), key(b, "tax_no", "1")],
        existing: [{ id: id(), aId: a.id, bId: b.id, basis: "suggested", state: "refused" }],
      }),
    );
    expect(plan.map((p) => p.kind)).toEqual(["apart"]);
  });
  it("a waiting suggestion becomes the merge when a key turns up", () => {
    const a = thing("Örnek Yapı", "org");
    const b = thing("Örnek Yapı", "org");
    const waiting = {
      id: id(),
      aId: a.id,
      bId: b.id,
      basis: "suggested" as const,
      state: "suggested" as const,
    };
    const plan = planMatches(
      input([a, b], { keys: [key(a, "tax_no", "1"), key(b, "tax_no", "1")], existing: [waiting] }),
    );
    expect(plan).toMatchObject([{ kind: "merge", upgrades: waiting.id }]);
  });
  it("is the same for the same input, in any order", () => {
    const a = thing("Örnek Ayşe");
    const b = thing("Örnek Ayşe");
    const c = thing("Örnek Ayşe");
    expect(planMatches(input([a, b, c]))).toEqual(planMatches(input([c, a, b])));
  });
});

describe("subgroups and legal forms (page 8 part 3, T8-4)", () => {
  it('never asks "Aynı mı?" between two candidates; asks once one side is a subgroup', () => {
    const a = thing("Örnek Oğuz Denizci", "role", { signs: 1 });
    const b = thing("Örnek Oğuz Denizci", "role", { signs: 1 });
    expect(planMatches(input([a, b], { subgroupAt: 2 }))).toEqual([]);
    const c = thing("Örnek Oğuz Denizci", "role", { signs: 2 });
    expect(planMatches(input([a, c], { subgroupAt: 2 }))).toMatchObject([
      { kind: "suggest", why: "the names are alike and there is no key" },
    ]);
  });
  it("counts the signs of the things merged into a side, as the Map does (T8-5)", () => {
    const a = thing("Örnek Depo", "org", { signs: 1 });
    const into = thing("Örnek Depo Merkez", "org", { signs: 1, mergedInto: a.id });
    const b = thing("Örnek Depo", "org", { signs: 1 });
    expect(planMatches(input([a, into, b], { subgroupAt: 2 }))).toMatchObject([
      { kind: "suggest", a: a.id, b: b.id },
    ]);
  });
  it("an anchored thing (a hard key, or made by a person) is a subgroup at one sign", () => {
    const a = thing("Örnek Liman", "org", { signs: 1, anchored: true });
    const b = thing("Örnek Liman", "org", { signs: 1 });
    expect(planMatches(input([a, b], { subgroupAt: 2 }))).toMatchObject([{ kind: "suggest" }]);
  });
  it("line 0 or none given: every thing is a subgroup, as before", () => {
    const a = thing("Örnek Veli", "role", { signs: 0 });
    const b = thing("Örnek Veli", "role", { signs: 0 });
    expect(planMatches(input([a, b]))).toMatchObject([{ kind: "suggest" }]);
  });
  it("reads the legal form a name ends with", () => {
    expect(legalForm("Örnek Gıda A.Ş.")).toBe("A.Ş.");
    expect(legalForm("ÖRNEK GIDA ANONİM ŞİRKETİ")).toBe("A.Ş.");
    expect(legalForm("Örnek Gıda Ltd. Şti.")).toBe("Ltd.");
    expect(legalForm("Örnek Gıda Limited Şirketi")).toBe("Ltd.");
    expect(legalForm("Örnek Gıda GmbH")).toBe("GmbH");
    expect(legalForm("Örnek Gıda")).toBeNull();
    expect(legalForm("Örnek Basınç")).toBeNull();
  });
  it("A.Ş. and Ltd. never merge without a person, even on one tax number", () => {
    const a = thing("Örnek Gıda A.Ş.", "org", { signs: 3 });
    const b = thing("Örnek Gıda Ltd. Şti.", "org", { signs: 3 });
    const plan = planMatches(
      input([a, b], {
        keys: [key(a, "tax_no", "1234567890"), key(b, "tax_no", "1234567890")],
        subgroupAt: 2,
      }),
    );
    expect(plan).toMatchObject([
      { kind: "suggest", why: "the legal forms differ (A.Ş. and Ltd.)" },
    ]);
  });
  it("one form against no form still merges on a tax number", () => {
    const a = thing("Örnek Gıda A.Ş.", "org");
    const b = thing("Örnek Gıda", "org");
    const plan = planMatches(
      input([a, b], { keys: [key(a, "tax_no", "1234567890"), key(b, "tax_no", "1234567890")] }),
    );
    expect(plan).toMatchObject([{ kind: "merge" }]);
  });
});
