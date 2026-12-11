// T8-5: our own Brain's count and merge list, without a database (src/work/things-count.ts). "Örnek" names only.

import { describe, expect, it } from "vitest";
import { type CountThing, countThings, mergeList } from "../src/work/things-count.js";

let n = 0;
const t = (name: string, kind = "org", signs = 1, anchored = false): CountThing => {
  n += 1;
  return {
    id: `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`,
    name,
    kind,
    signs,
    anchored,
    createdMs: 1000 + n,
  };
};

describe("the count (T8-5)", () => {
  it("counts subgroups at the line, candidates, one-sign things, titles and the Brain's own balls", () => {
    const own1 = t("Örnek İşçi", "company", 9);
    const own2 = t("ÖRNEK IŞÇI", "product", 1);
    const own3 = t("Örnek-İşçi", "brand", 2);
    const title = t("Şirket Kitabı", "document", 4);
    const one = t("Örnek Battaniye 138", "product", 1);
    const keyed = t("Örnek Liman A.Ş.", "org", 1, true);
    const c = countThings(
      {
        own: "Örnek İşçi",
        things: [own1, own2, own3, title, one, keyed],
        titles: ["şirket kitabı.pdf"],
        refused: [],
      },
      2,
    );
    expect(c).toMatchObject({ things: 6, subgroups: 4, candidates: 2, oneSign: 3 });
    expect(c.titles.map((x) => x.id)).toEqual([title.id]);
    expect(c.ownBalls.map((x) => x.id)).toEqual([own1.id, own2.id, own3.id]);
  });
});

describe("the merge list (T8-5)", () => {
  it("groups names that fold the same across kinds; the oldest stays", () => {
    const a = t("Örnek İşçi", "company");
    const b = t("örnek işçi", "product");
    const c = t("Örnek Işçi", "brand");
    const d = t("Örnek Başka", "org");
    expect(mergeList({ own: "", things: [c, b, a, d], titles: [], refused: [] })).toEqual([
      { keep: a, into: [b, c] },
    ]);
  });
  it("a person goes only with a person; A.Ş. never with Ltd.; a refused pair is left out", () => {
    const p = t("Örnek Ayşe", "role");
    const q = t("Örnek Ayşe", "org");
    const as = t("Örnek Gıda A.Ş.", "org");
    const ltd = t("Örnek Gıda Ltd.", "org");
    const r1 = t("Örnek Depo", "org");
    const r2 = t("Örnek Depo", "system");
    const list = mergeList({
      own: "",
      things: [p, q, as, ltd, r1, r2],
      titles: [],
      refused: [{ a: r2.id, b: r1.id }],
    });
    expect(list).toEqual([]);
  });
});

describe("the merge list reads a pair across the things merged into each side, as the engine does (T8-5)", () => {
  it("leaves out a pair when a person refused any thing under one side with any thing under the other", () => {
    const keep = t("Örnek Depo");
    const merged = t("Örnek Depo Eski"); // already merged into keep
    const late = t("Örnek Depo");
    const input = {
      own: "Örnek İşçi",
      things: [{ ...keep, members: [keep.id, merged.id] }, late],
      titles: [],
      refused: [{ a: late.id, b: merged.id }],
    };
    expect(mergeList(input)).toEqual([]);
    expect(mergeList({ ...input, refused: [] }).map((g) => g.into.map((x) => x.id))).toEqual([
      [late.id],
    ]);
  });

  it("never pairs an A.Ş. with a Ltd., when the forms are only on things merged in or on aliases", () => {
    const keep = t("Örnek Yazılım");
    const late = t("Örnek Yazılım");
    const input = {
      own: "Örnek İşçi",
      things: [
        { ...keep, names: ["Örnek Yazılım", "Örnek Yazılım Ltd. Şti."] },
        { ...late, names: ["Örnek Yazılım", "Örnek Yazılım A.Ş."] },
      ],
      titles: [],
      refused: [],
    };
    expect(mergeList(input)).toEqual([]);
    // One side with a form and the other with none still merges.
    expect(mergeList({ ...input, things: [input.things[0] as CountThing, late] }).length).toBe(1);
  });
});
