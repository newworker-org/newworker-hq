// Task S2: the grid of settings. Pure scoring: no database, made-up ids only.

import { describe, expect, it } from "vitest";
import {
  type Cell,
  cells,
  count,
  type Lists,
  mixCell,
  pick,
  type Scored,
} from "../src/measure/grid.js";

const lists: Lists = {
  words: ["w1", "w2", "both"],
  also: [["r1"], ["r2"], ["r3"]],
  cut: ["c1"],
  meanings: [["m1", "both"], ["x1"], ["x2"], ["x3"]],
};
const cell = (o: Partial<Cell>): Cell => ({
  wordWeight: 1,
  k: 60,
  rewrites: "none",
  cut: false,
  ...o,
});

describe("the grid", () => {
  it("has every cell: 4 weights x 2 k x 3 rewrite settings x 2 cut settings", () => {
    expect(cells()).toHaveLength(48);
  });

  it("a cell without rewrites mixes the question's own lists only", () => {
    const ids = mixCell(lists, cell({})).map((m) => m.id);
    expect(ids).toEqual(expect.arrayContaining(["w1", "m1", "both"]));
    expect(ids).not.toContain("x1");
    expect(ids).not.toContain("r1");
  });

  it("rewrites by meaning add the rewrites' meaning lists; by words, their word lists too", () => {
    const m = mixCell(lists, cell({ rewrites: "meaning" })).map((x) => x.id);
    expect(m).toEqual(expect.arrayContaining(["x1", "x2", "x3"]));
    expect(m).not.toContain("r1");
    const mw = mixCell(lists, cell({ rewrites: "meaning+words" })).map((x) => x.id);
    expect(mw).toEqual(expect.arrayContaining(["r1", "r2", "r3"]));
  });

  it("the cut word list is added only when the cell asks for it", () => {
    expect(mixCell(lists, cell({})).map((m) => m.id)).not.toContain("c1");
    expect(mixCell(lists, cell({ cut: true })).map((m) => m.id)).toContain("c1");
  });

  it("a cell with a rewrite that could not be read equals the plain cell (the lists are not there)", () => {
    const bare: Lists = { ...lists, also: [], meanings: [lists.meanings[0] as string[]] };
    expect(mixCell(bare, cell({ rewrites: "meaning+words" }))).toEqual(mixCell(bare, cell({})));
  });
});

/** Places for each cell: `at(plainCell)` is how the plain cell scored. */
const rows = (
  spec: { mode: "own_words" | "reworded"; fact: number | null; passage: number | null }[][],
) => {
  // spec[q] is the list of places by cell index: only cell 0 and the others are filled by the helper below.
  return spec.map<Scored>((s) => ({
    mode: s[0]?.mode ?? "own_words",
    places: s.map(({ fact, passage }) => ({ fact, passage })),
  }));
};

describe("counting and picking", () => {
  const all = cells();
  const plain = all.findIndex(
    (c) => c.wordWeight === 1 && c.k === 60 && c.rewrites === "none" && !c.cut,
  );
  const lowSimple = all.findIndex(
    (c) => c.wordWeight === 0.25 && c.k === 60 && c.rewrites === "none" && !c.cut,
  );
  const lowRewrites = all.findIndex(
    (c) => c.wordWeight === 0.25 && c.k === 60 && c.rewrites === "meaning" && !c.cut,
  );
  /** Every cell scores `base`, except the ones named. */
  const build = (
    qs: {
      mode: "own_words" | "reworded";
      base: [number | null, number | null];
      at?: Record<number, [number | null, number | null]>;
    }[],
  ) =>
    rows(
      qs.map((q) =>
        all.map((_, i) => {
          const [fact, passage] = q.at?.[i] ?? q.base;
          return { mode: q.mode, fact, passage };
        }),
      ),
    );

  it("counts found within a place, by mode, and leaves out what cannot be scored", () => {
    const r: Scored[] = [
      { mode: "own_words", places: [{ fact: 3, passage: 18 }] },
      { mode: "reworded", places: [{ fact: 30, passage: null }] },
      { mode: "reworded", places: [{ fact: null, passage: undefined }] },
    ];
    expect(count(r, 0, "passage", 20)).toEqual({
      all: { of: 2, hit: 1 },
      own_words: { of: 1, hit: 1 },
      reworded: { of: 1, hit: 0 },
    });
    expect(count(r, 0, "fact", 5).all).toEqual({ of: 3, hit: 1 });
    expect(count(r, 0, "fact", 40).all).toEqual({ of: 3, hit: 2 });
  });

  it("picks the cell with the most passages in the best 20", () => {
    const r = build([
      { mode: "own_words", base: [1, 25], at: { [lowRewrites]: [1, 5] } },
      { mode: "reworded", base: [1, 25], at: { [lowRewrites]: [1, 5] } },
    ]);
    expect(pick(r, all).picked).toBe(lowRewrites);
  });

  it("refuses a cell whose own-words facts or passages fall below the plain cell", () => {
    const r = build([
      { mode: "own_words", base: [1, 5], at: { [lowRewrites]: [50, 5] } },
      { mode: "reworded", base: [1, 25], at: { [lowRewrites]: [1, 5] } },
    ]);
    // lowRewrites wins on passages overall but loses an own-words fact: it is out.
    expect(pick(r, all).picked).not.toBe(lowRewrites);
  });

  it("a tie goes to the simpler setting: fewer lists, then a weight nearer 0.25", () => {
    const r = build([
      { mode: "own_words", base: [1, 5] },
      { mode: "reworded", base: [1, 25] },
    ]);
    // Every cell ties; the simplest is a weight of 0.25, k 60, no rewrites, no cut.
    expect(pick(r, all).picked).toBe(lowSimple);
    expect(plain).not.toBe(lowSimple);
  });

  it("the line for own-words facts is 147: a cell at 147 may be picked when the plain cell has 148, one at 146 may not", () => {
    const winner = all.findIndex(
      (c) => c.wordWeight === 1 && c.k === 20 && c.rewrites === "meaning+words" && !c.cut,
    );
    const mk = (factOwn: number) => {
      // 148 own-words questions: the plain cell finds all 148 facts, the cell under test finds `factOwn`; it finds every
      // passage in the best 20, the plain cell finds the same own-words passages but fewer reworded ones.
      const own = Array.from({ length: 148 }, (_, q) =>
        all.map((_c, i) => ({
          mode: "own_words" as const,
          fact: i === winner && q >= factOwn ? 50 : 1,
          passage: 1,
        })),
      );
      const reworded = Array.from({ length: 10 }, () =>
        all.map((_c, i) => ({
          mode: "reworded" as const,
          fact: 1,
          passage: i === winner ? 1 : 30,
        })),
      );
      return rows([...own, ...reworded]);
    };
    expect(count(mk(148), plain, "fact", 40).own_words.hit).toBe(148);
    expect(pick(mk(147), all).picked).toBe(winner);
    expect(pick(mk(146), all).picked).not.toBe(winner);
  });
});
