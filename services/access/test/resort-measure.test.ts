// Task S4: the pure parts of `engine:measure resort`: the fixed sample, the counts (with the harm count), the
// estimate, the stage-1 gate and the price from config. Made-up "Örnek" ids only.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  addMix,
  CHARS_PER_TOKEN,
  countsOf,
  estimateOf,
  FIXED_IN_TOKENS,
  flagsRefusal,
  OUT_TOKENS,
  type ResortRow,
  readFlags,
  S4_SEED,
  sampleIds,
  sortPrice,
  sourceMixOf,
  splitCounts,
  spread,
  stageOneRefusal,
} from "../src/measure/resort.js";

const ids = Array.from({ length: 272 }, (_, i) => `q${String(i).padStart(3, "0")}`);
const row = (
  before: number | null,
  after: number | null,
  over: Partial<ResortRow> = {},
): ResortRow => ({
  id: "q",
  source_passage: "p",
  before,
  after,
  sorted: true,
  seconds: 1,
  sent: 100,
  ...over,
});

describe("the sample", () => {
  it("is 100 distinct ids, the same for the seed whatever the input order, and another for another seed", () => {
    const a = sampleIds(ids, 100, S4_SEED);
    expect(a).toHaveLength(100);
    expect(new Set(a).size).toBe(100);
    expect(sampleIds([...ids].reverse(), 100, S4_SEED)).toEqual(a);
    expect(sampleIds(ids, 100, S4_SEED + 1)).not.toEqual(a);
    for (const x of a) expect(ids).toContain(x);
  });
  it("the seed is the written one", () => expect(S4_SEED).toBe(20261201));
});

describe("counts", () => {
  it("count what the sorting pushed out of the best 20 and best 5, not only the net", () => {
    const c = countsOf([
      row(3, 1), // stays in 5 and 20
      row(4, 30), // pushed out of both
      row(18, 25), // pushed out of 20
      row(40, 2), // brought in to both
      row(25, 19), // brought in to 20
      row(null, null), // not in the mix
      row(2, 2, { source_passage: null }), // cannot be scored: left out
      row(10, 10, { sorted: false }), // mix kept
    ]);
    expect(c.scorable).toBe(7);
    expect(c.best20).toEqual({ before: 4, after: 4 });
    expect(c.best5).toEqual({ before: 2, after: 2 });
    expect(c.pushed_out_20).toBe(2);
    expect(c.brought_in_20).toBe(2);
    expect(c.pushed_out_5).toBe(1);
    expect(c.brought_in_5).toBe(1);
    expect(c.not_sorted).toBe(1);
  });
  it("a net of zero can hide harm: the net equals brought_in minus pushed_out", () => {
    const c = countsOf([row(5, 30), row(30, 5)]);
    expect(c.best20.after - c.best20.before).toBe(c.brought_in_20 - c.pushed_out_20);
    expect(c.pushed_out_20).toBe(1);
  });
});

describe("seconds and estimate", () => {
  it("middle and 19 in 20 by nearest rank", () => {
    const xs = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(spread(xs)).toEqual({ middle: 50, p95: 95 });
  });
  it("the estimate adds characters/3 plus the fixed words per call, and the reply, at the table's prices", () => {
    const e = estimateOf([3000, 6000], { usdIn: 0.1, usdOut: 0.5 });
    const tin = 1500 + 3000 + 2 * FIXED_IN_TOKENS;
    expect(CHARS_PER_TOKEN).toBe(2);
    expect(e).toMatchObject({ calls: 2, tokensIn: tin, tokensOut: 2 * OUT_TOKENS });
    expect(e.usd).toBeCloseTo((tin * 0.1 + 2 * OUT_TOKENS * 0.5) / 1e6, 10);
  });
  it("the price is that of the model the route for job sort names, from config/models.yaml", () => {
    const p = sortPrice();
    expect(p.model).toMatch(/\S/);
    expect(p.usdIn).toBeGreaterThanOrEqual(0);
    expect(p.valid_from).toMatch(/^\d{4}-\d\d-\d\d$/);
  });
});

describe("the stage-1 gate", () => {
  const file = (body: string) => {
    const p = join(mkdtempSync(join(tmpdir(), "s4-")), "r.yaml");
    writeFileSync(p, body);
    return p;
  };
  it("stage 2 starts only on a stage-1 file that passed", () => {
    expect(stageOneRefusal(undefined)).toMatch(/--after/);
    expect(stageOneRefusal("/nonexistent/x.yaml")).toMatch(/nothing at/);
    expect(stageOneRefusal(file("stage: 1\nverdict: stop\n"))).toMatch(/did not pass/);
    expect(stageOneRefusal(file("stage: 1\nverdict: incomplete\n"))).toMatch(/did not pass/);
    expect(stageOneRefusal(file("stage: 2\nverdict: pass\n"))).toMatch(/not a stage-1/);
    expect(stageOneRefusal(file("stage: 1\nverdict: pass\n"))).toBeNull();
  });
});

describe("where the 20 come from", () => {
  const tags = {
    kinds: new Map([
      ["rS", "original"],
      ["rL", "look-alike"],
      ["rM", "look-alike"],
      ["rO", "original"],
    ]),
    madeFrom: new Map([
      ["rL", "rS"],
      ["rM", "rX"],
    ]),
  };
  const recordOf = new Map([
    ["p1", "rS"],
    ["p2", "rL"],
    ["p3", "rL"],
    ["p4", "rM"],
    ["p5", "rO"],
  ]);
  it("counts own source, look-alikes of it, and others (look-alikes of other files kept apart), only the first 20", () => {
    const list = [
      "p1",
      "p2",
      "p3",
      "p4",
      "p5",
      "unknown",
      ...Array.from({ length: 30 }, (_, i) => `z${i}`),
    ];
    const m = sourceMixOf(list, recordOf, tags, "rS");
    expect(m).toEqual({ own: 1, lookalike_of_own: 2, other: 17, other_lookalike: 1 });
    expect(m.own + m.lookalike_of_own + m.other).toBe(20);
  });
  it("with no source record everything is other, and counts add", () => {
    expect(sourceMixOf(["p1", "p2"], recordOf, tags, null)).toEqual({
      own: 0,
      lookalike_of_own: 0,
      other: 2,
      other_lookalike: 1,
    });
    expect(
      addMix(sourceMixOf(["p1"], recordOf, tags, "rS"), sourceMixOf(["p2"], recordOf, tags, "rS")),
    ).toEqual({ own: 1, lookalike_of_own: 1, other: 0, other_lookalike: 0 });
  });
});

describe("the split by a changed word (I1's flags)", () => {
  it("reads question id to changed, and splits the counts into the two groups", () => {
    const dir = mkdtempSync(join(tmpdir(), "s4-fl-"));
    const p = join(dir, "f.yaml");
    writeFileSync(
      p,
      "q1:\n  changed: true\n  namesFile: false\nq2:\n  changed: false\n  namesFile: false\n",
    );
    const flags = readFlags(p);
    expect([...flags]).toEqual([
      ["q1", true],
      ["q2", false],
    ]);
    const c = splitCounts(
      [row(30, 5, { id: "q1" }), row(4, 40, { id: "q2" }), row(3, 2, { id: "q3" })],
      flags,
    );
    expect(c.holds_changed.best20).toEqual({ before: 0, after: 1 });
    expect(c.holds_none.best20).toEqual({ before: 1, after: 0 });
    expect(c.holds_none.pushed_out_20).toBe(1);
    expect(c.holds_changed.scorable + c.holds_none.scorable).toBe(2);
  });
  it("refuses a changed value that is not true or false", () => {
    const p = join(mkdtempSync(join(tmpdir(), "s4-fl-")), "f.yaml");
    writeFileSync(p, "q1:\n  changed: yes please\nq2:\n  changed: false\n");
    expect(() => readFlags(p)).toThrow(/q1.*true or false/);
    writeFileSync(p, "q1:\n  namesFile: false\n");
    expect(() => readFlags(p)).toThrow(/q1.*true or false/);
  });
  it("says how many ids have no flag, and passes a full list", () => {
    const flags = new Map([["q1", true]]);
    expect(flagsRefusal(flags, ["q1", "q2", "q3"])).toMatch(/no flag for 2 of the 3/);
    expect(flagsRefusal(flags, ["q1"])).toBeNull();
  });
});
