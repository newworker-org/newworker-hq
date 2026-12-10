// A topic's facts take its small dots in order (W4.3): ten dots of one topic are ten facts.

import { describe, expect, it } from "vitest";
import { bind, factDots } from "./bind.js";
import { place } from "./place.js";
import { sampleMap } from "./sample.js";

const placed = place(sampleMap);
// The topic with the most small dots.
const big = placed.things
  .map((t, i) => ({ i, n: factDots(placed, i).length, rest: t.rest }))
  .filter((x) => x.rest === 0)
  .sort((a, b) => b.n - a.n)[0] as { i: number; n: number };
const facts = (n: number) => Array.from({ length: n }, (_, k) => ({ id: `F-${k}` }));

describe("binding a topic's facts to its dots", () => {
  it("takes only the topic's own small dots, never a hub, a hollow dot or another topic's", () => {
    const dots = factDots(placed, big.i);
    expect(dots.length).toBeGreaterThanOrEqual(10);
    for (const d of dots) {
      expect(placed.dots.thing[d]).toBe(big.i);
      expect(placed.dots.level[d]).toBe(2);
      expect(placed.dots.hole[d] ?? -1).toBe(-1);
    }
    expect([...dots].sort((a, b) => a - b)).toEqual(dots);
  });

  it("gives ten different dots ten different facts, in order", () => {
    const bound = bind(placed, big.i, facts(big.n));
    const ten = factDots(placed, big.i).slice(0, 10);
    expect(ten.map((d) => bound.get(d)?.id)).toEqual(facts(10).map((f) => f.id));
    expect(new Set(ten.map((d) => bound.get(d))).size).toBe(10);
  });

  it("leaves dots past the last fact empty, and drops facts past the last dot", () => {
    const few = bind(placed, big.i, facts(3));
    expect(few.size).toBe(3);
    const many = bind(placed, big.i, facts(big.n + 50));
    expect(many.size).toBe(big.n);
  });

  it("binds nothing for a topic with no facts read", () => {
    expect(bind(placed, big.i, []).size).toBe(0);
  });
});
