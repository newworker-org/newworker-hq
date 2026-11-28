// Task E6, the samples: drawn by code from a fixed seed. Pure parts; made-up ids only.

import { describe, expect, it } from "vitest";
import { rngOf } from "../src/exam/random.js";
import {
  BROKEN_TOTAL,
  byShare,
  CHECKED_TOTAL,
  drawFacts,
  PER_SOURCE,
} from "../src/exam/sample-facts.js";
import { drawPairs, scorePairs } from "../src/exam/sample-pairs.js";
import { drawPieces, scorePieces } from "../src/exam/sample-pieces.js";
import { readSetMap, type SetName } from "../src/exam/sets.js";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** Facts spread over records: `perRecord` facts each. The first third of the records are set A, the next third B, the rest C. */
function world(
  records: number,
  perRecord: number,
  setOf = (r: number): SetName => (r % 3 === 0 ? "A" : r % 3 === 1 ? "B" : "C"),
) {
  const checked = [];
  const sets = new Map<string, SetName>();
  let n = 0;
  for (let r = 0; r < records; r++) {
    sets.set(id(10_000 + r), setOf(r));
    for (let k = 0; k < perRecord; k++) checked.push({ claim: id(++n), record: id(10_000 + r) });
  }
  return { checked, sets };
}
const broken = (n: number, record = id(10_000)) =>
  Array.from({ length: n }, (_, i) => ({ claim: id(90_000 + i), record }));

describe("the seed", () => {
  it("the same seed gives the same numbers, another seed other ones", () => {
    const a = rngOf(7);
    const b = rngOf(7);
    const c = rngOf(8);
    const xs = [a(), a(), a()];
    expect(xs).toEqual([b(), b(), b()]);
    expect(xs).not.toEqual([c(), c(), c()]);
  });
});

describe("the sample of facts", () => {
  const w = world(60, 10);

  it("the same seed draws the same sample; another seed draws another", () => {
    const one = drawFacts({ ...w, broken: broken(30), setOf: w.sets }, 1);
    const again = drawFacts({ ...w, broken: broken(30), setOf: w.sets }, 1);
    const other = drawFacts({ ...w, broken: broken(30), setOf: w.sets }, 2);
    expect(again).toEqual(one);
    expect(other.items.map((i) => i.claim)).not.toEqual(one.items.map((i) => i.claim));
  });

  it("does not depend on the order the database answered in", () => {
    const a = drawFacts({ checked: w.checked, broken: broken(30), setOf: w.sets }, 5);
    const b = drawFacts(
      { checked: [...w.checked].reverse(), broken: broken(30).reverse(), setOf: w.sets },
      5,
    );
    expect(b).toEqual(a);
  });

  it("holds 100 Checked and 20 Broken", () => {
    const d = drawFacts({ checked: w.checked, broken: broken(30), setOf: w.sets }, 1);
    expect(d.items.filter((i) => i.kind === "checked")).toHaveLength(CHECKED_TOTAL);
    expect(d.items.filter((i) => i.kind === "broken")).toHaveLength(BROKEN_TOTAL);
  });

  it("takes at most 5 facts from one source", () => {
    const d = drawFacts({ checked: w.checked, broken: [], setOf: w.sets }, 1);
    const per = new Map<string, number>();
    for (const i of d.items) per.set(i.record, (per.get(i.record) ?? 0) + 1);
    expect(Math.max(...per.values())).toBeLessThanOrEqual(PER_SOURCE);
    // Few sources: it cannot reach 100, and says how many it drew.
    const few = world(6, 40);
    const small = drawFacts({ checked: few.checked, broken: [], setOf: few.sets }, 1);
    expect(small.checkedGot).toBe(6 * PER_SOURCE);
  });

  it("every Broken fact is in the sample when there are no more than 20", () => {
    const b = broken(12);
    const d = drawFacts({ checked: w.checked, broken: b, setOf: w.sets }, 3);
    expect(
      d.items
        .filter((i) => i.kind === "broken")
        .map((i) => i.claim)
        .sort(),
    ).toEqual(b.map((x) => x.claim).sort());
  });

  it("spreads the Checked facts over the sets by their share", () => {
    expect(byShare({ A: 600, B: 300, C: 100 }, 100)).toEqual({ A: 60, B: 30, C: 10 });
    expect(byShare({ A: 1, B: 1, C: 1 }, 100)).toEqual({ A: 34, B: 33, C: 33 });
    const big = world(100, 10, (r) => (r < 60 ? "A" : r < 90 ? "B" : "C"));
    const d = drawFacts({ checked: big.checked, broken: [], setOf: big.sets }, 1);
    expect(d.quotas).toEqual({
      A: { asked: 60, got: 60 },
      B: { asked: 30, got: 30 },
      C: { asked: 10, got: 10 },
    });
  });

  it("a set that cannot fill its quota hands the rest to the others", () => {
    // Set C has one source: at most 5 facts, though its share asks for more.
    const mixed = world(50, 10, (r) => (r === 0 ? "C" : r < 25 ? "A" : "B"));
    const d = drawFacts({ checked: mixed.checked, broken: [], setOf: mixed.sets }, 1);
    expect(d.quotas.C.got).toBeLessThanOrEqual(5);
    expect(d.checkedGot).toBe(100);
  });

  it("big documents in one set do not stop the draw short of 100 when 100 can be had", () => {
    // Set A: 2 documents of 300 facts. Set B: 50 documents of 2 facts. At most 5 a source.
    const checked: { claim: string; record: string }[] = [];
    const sets = new Map<string, SetName>();
    let n = 0;
    for (let r = 0; r < 52; r++) {
      sets.set(id(20_000 + r), r < 2 ? "A" : "B");
      for (let k = 0; k < (r < 2 ? 300 : 2); k++)
        checked.push({ claim: id(++n), record: id(20_000 + r) });
    }
    const d = drawFacts({ checked, broken: [], setOf: sets }, 20261128);
    expect(d.checkedGot).toBe(100);
    const per = new Map<string, number>();
    for (const i of d.items) per.set(i.record, (per.get(i.record) ?? 0) + 1);
    expect(Math.max(...per.values())).toBeLessThanOrEqual(5);
  });

  it("10 Checked and 10 Broken are marked by both markers, the rest by one", () => {
    const d = drawFacts({ checked: w.checked, broken: broken(30), setOf: w.sets }, 1);
    const both = d.items.filter((i) => i.markers.length === 2);
    expect(both.filter((i) => i.kind === "checked")).toHaveLength(10);
    expect(both.filter((i) => i.kind === "broken")).toHaveLength(10);
    expect(
      d.items
        .filter((i) => i.markers.length === 1)
        .every((i) => i.markers[0] === 1 || i.markers[0] === 2),
    ).toBe(true);
    const one = d.items.filter((i) => i.markers.length === 1);
    expect(one.filter((i) => i.markers[0] === 1).length).toBeGreaterThan(30);
    expect(one.filter((i) => i.markers[0] === 2).length).toBeGreaterThan(30);
  });

  it("numbers the items without a hint of their kind, and leaves facts with no set out and says so", () => {
    const d = drawFacts(
      {
        checked: [...w.checked, { claim: id(5), record: id(77) }],
        broken: broken(5),
        setOf: w.sets,
      },
      1,
    );
    expect(d.items.map((i) => i.item)[0]).toBe("f001");
    expect(d.items.every((i) => /^f\d{3}$/.test(i.item))).toBe(true);
    expect(d.outsideMap).toBe(1);
    // Broken items are not together at the end or the start.
    const at = d.items.map((i, n) => (i.kind === "broken" ? n : -1)).filter((n) => n >= 0);
    expect(Math.max(...at) - Math.min(...at)).toBeGreaterThan(10);
  });
});

describe("the sample of pairs", () => {
  const pair = (n: number) => ({ a: id(n), b: id(n + 5000) });
  const list = (from: number, n: number) => Array.from({ length: n }, (_, i) => pair(from + i));

  it("20 merges, 15 suggestions and the rest kept apart", () => {
    const d = drawPairs({ merged: list(0, 30), suggested: list(100, 40), apart: list(200, 90) }, 1);
    expect(d).toHaveLength(50);
    expect(d.filter((p) => p.call === "merged")).toHaveLength(20);
    expect(d.filter((p) => p.call === "suggested")).toHaveLength(15);
    expect(d.filter((p) => p.call === "apart")).toHaveLength(15);
  });

  it("with fewer merges and suggestions, near-name pairs fill the rest", () => {
    const d = drawPairs({ merged: list(0, 3), suggested: list(100, 2), apart: list(200, 90) }, 1);
    expect(d.filter((p) => p.call === "merged")).toHaveLength(3);
    expect(d.filter((p) => p.call === "apart")).toHaveLength(45);
  });

  it("the same seed draws the same pairs, another seed other ones", () => {
    const pool = { merged: list(0, 30), suggested: list(100, 40), apart: list(200, 90) };
    expect(drawPairs(pool, 4)).toEqual(drawPairs(pool, 4));
    expect(drawPairs(pool, 4).map((p) => p.a)).not.toEqual(drawPairs(pool, 5).map((p) => p.a));
  });

  it("scores the engine's call against the person: merged and suggested agree with same, apart with different", () => {
    const r = scorePairs([
      { call: "merged", answer: "same" },
      { call: "suggested", answer: "same" },
      { call: "apart", answer: "different" },
      { call: "apart", answer: "same" },
      { call: "suggested", answer: "not_sure" },
      { call: "merged", answer: null },
    ]);
    expect(r).toMatchObject({ pairs: 6, marked: 5, agree: 3, wrongMerges: 0 });
  });

  it("one wrong hard-key merge is counted", () => {
    expect(
      scorePairs([
        { call: "merged", answer: "different" },
        { call: "suggested", answer: "different" },
      ]).wrongMerges,
    ).toBe(1);
  });
});

describe("the text pieces", () => {
  const cands = Array.from({ length: 40 }, (_, i) => ({
    passage: id(i),
    record: id(500 + (i % 25)),
    words: 30 + i * 20,
  }));

  it("10 pieces from 10 sources, each 60 to 600 words, the same for the same seed", () => {
    const d = drawPieces(cands, 1);
    expect(d).toHaveLength(10);
    expect(new Set(d.map((p) => p.record)).size).toBe(10);
    const words = new Map(cands.map((c) => [c.passage, c.words]));
    expect(
      d.every((p) => (words.get(p.passage) ?? 0) >= 60 && (words.get(p.passage) ?? 0) <= 600),
    ).toBe(true);
    expect(drawPieces(cands, 1)).toEqual(d);
    expect(drawPieces(cands, 2).map((p) => p.passage)).not.toEqual(d.map((p) => p.passage));
  });

  it("scores caught over listed facts of finished pieces only", () => {
    expect(
      scorePieces([
        { done: true, facts: [{ caught: true }, { caught: false }, { caught: null }] },
        { done: false, facts: [{ caught: true }] },
        { done: true, facts: [] },
      ]),
    ).toEqual({ pieces: 3, done: 2, listed: 3, caught: 1 });
  });
});

describe("the set map", () => {
  it("reads record ids to A, B or C", () => {
    const r = readSetMap(`sets:\n  "${id(1)}": A\n  "${id(2)}": C\n`);
    expect(r.ok && [...r.sets.entries()]).toEqual([
      [id(1), "A"],
      [id(2), "C"],
    ]);
  });
  it("refuses a set that is not A, B or C, an id that is not one, and other keys", () => {
    expect(readSetMap(`sets:\n  "${id(1)}": D\n`).ok).toBe(false);
    expect(readSetMap(`sets:\n  nope: A\n`).ok).toBe(false);
    expect(readSetMap(`sets: {}\nextra: 1\n`).ok).toBe(false);
  });
});
