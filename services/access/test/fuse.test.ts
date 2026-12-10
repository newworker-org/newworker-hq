// The mix of the word list and the meaning list (data/fuse.ts), and the setting that turns meaning search on.

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_MIX, FUSE_K, fuse } from "../src/data/fuse.js";
import { meaningFromEnv, readSearchConfig } from "../src/work/search-config.js";

describe("reciprocal rank fusion", () => {
  it("keeps the word list as it is when the meaning list is empty", () => {
    const got = fuse(["a", "b", "c"], []);
    expect(got.map((x) => x.id)).toEqual(["a", "b", "c"]);
    expect(got.every((x) => x.via === "words")).toBe(true);
  });

  it("keeps an item found only by words and one found only by meaning", () => {
    const got = fuse(["w1", "w2"], ["m1", "m2"]);
    expect(Object.fromEntries(got.map((x) => [x.id, x.via]))).toEqual({
      w1: "words",
      w2: "words",
      m1: "meaning",
      m2: "meaning",
    });
  });

  it("scores 1 / (60 + rank) from each list, and an item in both lists beats one in a single list", () => {
    const got = fuse(["x", "both"], ["both", "y"]);
    expect(FUSE_K).toBe(60);
    const score = Object.fromEntries(got.map((g) => [g.id, g.score]));
    expect(score.both).toBeCloseTo(1 / 62 + 1 / 61, 12);
    expect(score.x).toBeCloseTo(1 / 61, 12);
    expect(got[0]?.id).toBe("both");
  });

  it("breaks a tie by the word list first, then the meaning list", () => {
    expect(fuse(["w1"], ["m1"]).map((x) => x.id)).toEqual(["w1", "m1"]);
    expect(fuse(["a", "b"], ["b", "a"]).map((x) => x.id)).toEqual(["a", "b"]);
  });

  it("counts an id once if a list repeats it", () => {
    expect(fuse(["a", "a"], []).map((x) => x.id)).toEqual(["a"]);
  });
});

describe("weighted mix", () => {
  const w = ["a", "b", "c", "w1"];
  const m = ["m1", "m2", "a", "m3"];
  it("a word weight of 0 gives the meaning order, then the word-only items last", () => {
    const got = fuse(w, m, { wordWeight: 0, k: 60 }).map((x) => x.id);
    expect(got.slice(0, 4)).toEqual(m);
    expect(new Set(got)).toEqual(new Set([...w, ...m]));
  });
  it("a word-only item is kept at any weight above 0", () => {
    for (const wordWeight of [0.01, 0.25, 0.5, 1]) {
      const got = fuse(w, m, { wordWeight, k: 60 }).map((x) => x.id);
      expect(got).toEqual(expect.arrayContaining(["b", "c", "w1"]));
    }
  });
  it("equal weights give today's order (weight 1, k 60)", () => {
    const today = [...new Set([...w, ...m])]
      .map((id) => ({
        id,
        s:
          (w.includes(id) ? 1 / (60 + w.indexOf(id) + 1) : 0) +
          (m.includes(id) ? 1 / (60 + m.indexOf(id) + 1) : 0),
      }))
      .sort(
        (x, y) =>
          y.s - x.s ||
          (w.indexOf(x.id) < 0 ? 99 : w.indexOf(x.id)) -
            (w.indexOf(y.id) < 0 ? 99 : w.indexOf(y.id)) ||
          (m.indexOf(x.id) < 0 ? 99 : m.indexOf(x.id)) -
            (m.indexOf(y.id) < 0 ? 99 : m.indexOf(y.id)),
      )
      .map((x) => x.id);
    expect(fuse(w, m).map((x) => x.id)).toEqual(today);
    expect(fuse(w, m, DEFAULT_MIX).map((x) => x.id)).toEqual(today);
  });
  it("a lower word weight lets meaning lead", () => {
    const equal = fuse(["x"], ["y"], { wordWeight: 1, k: 60 }).map((f) => f.id);
    const low = fuse(["x"], ["y"], { wordWeight: 0.25, k: 60 }).map((f) => f.id);
    expect(equal).toEqual(["x", "y"]);
    expect(low).toEqual(["y", "x"]);
  });
  it("several meaning lists add up; a word list keeps its own order with no meaning at all, at any weight", () => {
    const got = fuse(["a"], [["m", "z"], ["z"], ["z"]], { wordWeight: 1, k: 60 }).map((f) => f.id);
    expect(got[0]).toBe("z");
    expect(fuse(["a", "b"], [[], []], { wordWeight: 0, k: 60 }).map((f) => f.id)).toEqual([
      "a",
      "b",
    ]);
  });
  it("more than one word list: an item in a rewrite's word list counts too", () => {
    const got = fuse([["a"], ["b"], ["b"]], [["q"]], { wordWeight: 1, k: 60 });
    expect(got[0]?.id).toBe("b");
  });
});

describe("config/search.yaml", () => {
  it("is valid and turns meaning on", () => {
    const c = readSearchConfig();
    expect(c.meaning).toBe(true);
    expect(c.facts.k).toBeGreaterThan(0);
    expect(c.passages.wordWeight).toBeGreaterThanOrEqual(0);
  });
  it("holds the picked weights: passages 0.5 (task I1b), facts 1", () => {
    const c = readSearchConfig();
    expect(c.passages.wordWeight).toBe(0.5);
    expect(c.facts.wordWeight).toBe(1);
  });
  const read = (text: string) => {
    const file = join(mkdtempSync(join(tmpdir(), "ornek-search-")), "search.yaml");
    writeFileSync(file, text);
    return readSearchConfig(file);
  };
  const good =
    "meaning: true\nrewrites: true\nfacts: {word_weight: 0.25, k: 20}\npassages: {word_weight: 0.5, k: 60}\n";
  it("takes owner_lift only from the fixed grid (task O1)", () => {
    for (const ok of ["0", "0.025", String(1 / 60), String(1 / 30)])
      expect(read(`${good}owner_lift: ${ok}\n`).ownerLift).toBeCloseTo(Number(ok), 9);
    for (const bad of ["0.01", "0.05", "-0.025", ".nan", "1"])
      expect(() => read(`${good}owner_lift: ${bad}\n`)).toThrow();
  });
  it("is read from the file: weights, k and rewrites, for facts and passages each", () => {
    expect(read(good)).toEqual({
      meaning: true,
      rewrites: true,
      rewriteWords: false,
      passageLine: false,
      tableHeader: false,
      tablePieces: 0,
      countRule: false,
      quoteFallback: false,
      directAnswer: false,
      noSayEmpty: false,
      answerShape: false,
      ownerLift: 0,
      timeLift: 0,
      ownerTag: false,
      questionSplit: false,
      readerEndDates: false,
      groupProposals: false,
      // CA4: no batch door when the file names none.
      batchLaneFromFiles: null,
      batchBrains: [],
      madeUpAnswer: false,
      neighbours: 0,
      facts: { wordWeight: 0.25, k: 20 },
      passages: { wordWeight: 0.5, k: 60 },
      // No second_sort key: the second sorting is off (task S4).
      secondSort: { mode: "off", depth: 100, cutChars: 0 },
    });
  });
  it("refuses a bad value: a weight outside 0 to 1, a k that is not a whole number above 0, a misspelt key", () => {
    expect(() => read(good.replace("0.25", "1.5"))).toThrow();
    expect(() => read(good.replace("0.25", "-0.1"))).toThrow();
    expect(() => read(good.replace("k: 20", "k: 0"))).toThrow();
    expect(() => read(good.replace("k: 20", "k: 2.5"))).toThrow();
    expect(() => read(good.replace("rewrites:", "rewrite:"))).toThrow();
    expect(() => read(good.replace("passages:", "pasages:"))).toThrow();
  });
  it("is used only when a server address is set", () => {
    expect(meaningFromEnv({})).toBeNull();
    expect(meaningFromEnv({ HQ_MEANING_URL: "  " })).toBeNull();
    expect(meaningFromEnv({ HQ_MEANING_URL: "http://127.0.0.1:8790" })).not.toBeNull();
  });
});
