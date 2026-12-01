// Task S4: the pure parts of `engine:measure resort`: the fixed sample, the counts (with the harm count), the
// estimate, the stage-1 gate and the price from config. Made-up "Örnek" ids only.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CHARS_PER_TOKEN,
  countsOf,
  estimateOf,
  FIXED_IN_TOKENS,
  OUT_TOKENS,
  type ResortRow,
  S4_SEED,
  sampleIds,
  sortPrice,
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
    const tin = 1000 + 2000 + 2 * FIXED_IN_TOKENS;
    expect(CHARS_PER_TOKEN).toBe(3);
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
