// Task I1: the pure parts of the index-read measure and the setting it proposes. Made-up "Örnek" text only.
import { describe, expect, it } from "vitest";
import { INDEX_EF_SEARCH } from "../src/data/passages.js";
import { settingsOf, summarise } from "../src/measure/index-read.js";
import {
  changedWords,
  holdsAny,
  nameWords,
  splitCounts,
  splitLines,
} from "../src/measure/index-split.js";

describe("index read setting", () => {
  it("is the most pgvector takes", () => {
    expect(INDEX_EF_SEARCH).toBe(1000);
  });
  it("runs a read once when ef_search is below the list length", () => {
    const names = settingsOf([100, 200, 500], [100, 500], true).map((s) => `${s.ef}/${s.depth}`);
    expect(names).toEqual(["100/100", "200/100", "500/100", "500/500", "exact/100"]);
  });
  it("sums places, overlap and seconds", () => {
    const rows = [
      { scored: true, meaning: 3, words: null, mix: { "1": 7 }, overlap: 0.5, seconds: 1 },
      { scored: true, meaning: null, words: 2, mix: { "1": 30 }, overlap: 1, seconds: 3 },
      { scored: false, meaning: 1, words: 1, mix: { "1": 1 }, overlap: 1, seconds: 2 },
    ];
    const s = summarise("x", rows, [1], "{}");
    expect(s.meaning).toEqual({ "5": 1, "20": 1, "100": 1 });
    expect(s.mix["1"]).toEqual({ "5": 0, "20": 1, "100": 2 });
    expect(s.overlap_mean).toBeCloseTo(0.8333, 3);
    expect(s.seconds.middle).toBe(2);
  });
});

describe("split by what the look-alike changed", () => {
  const original = "Örnek Ali Bey 2024 yılında 45 kişi aldı. Toplantı Ankara'da yapıldı.";
  const copy = "Örnek Veli Bey 2031 yılında 52 kişi aldı. Toplantı Ankara'da yapıldı.";
  it("finds the words only the original holds", () => {
    const c = changedWords(original, [copy]);
    expect(c.has("ali")).toBe(true);
    expect(c.has("2024")).toBe(true);
    expect(c.has("ankara")).toBe(false);
  });
  it("says whether a question holds one", () => {
    const c = changedWords(original, [copy]);
    expect(holdsAny("Ali Bey kaç kişi aldı?", c)).toBe(true);
    expect(holdsAny("Toplantı nerede yapıldı?", c)).toBe(false);
  });
  it("reads the long words of a file name", () => {
    expect(nameWords("klasör/Örnek-Bütçe-Raporu.pdf").has("butce")).toBe(true);
    expect(nameWords("a/ab.pdf").size).toBe(0);
  });
  it("counts the groups and the look-alike-above questions", () => {
    const c = splitCounts([
      { mix: 3, scored: true, changed: true, namesFile: true, lookalikeAbove: false },
      { mix: 50, scored: true, changed: false, namesFile: false, lookalikeAbove: true },
      { mix: null, scored: true, changed: false, namesFile: false, lookalikeAbove: true },
      { mix: 1, scored: false, changed: true, namesFile: true, lookalikeAbove: false },
    ]);
    expect(c.scored).toBe(3);
    expect(c.holds_none).toEqual({ n: 2, best20: 0, best100: 1 });
    expect(c.holds_changed).toEqual({ n: 1, best20: 1, best100: 1 });
    expect(c.lookalike_above).toEqual({ all: 2, holds_none: 2, holds_changed: 0 });
    expect(c.all).toEqual({ n: 3, best20: 1, best100: 2 });
    expect(splitLines(c)[0]).toBe("  all: 3 questions, right passage in best 20 1, in best 100 2");
  });
});
