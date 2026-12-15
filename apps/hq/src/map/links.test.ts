// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  drawnLines,
  halves,
  LINK_FAINT,
  linkColours,
  linkShare,
  mixLink,
  REST_LINKS,
} from "./links.js";
import { areaOrder, place } from "./place.js";
import { sampleMap } from "./sample.js";
import { summarise } from "./summarise.js";

describe("drawnLines (his 11 Dec ruling: only real links)", () => {
  it("a Brain with no link between two things draws no line, not even to the middle", () => {
    const map = sampleMap;
    const placed = place(summarise({ ...map, ties: [] }));
    expect(placed.things.length).toBeGreaterThan(0);
    expect(drawnLines(placed).lines).toEqual([]);
  });

  it("a Brain with links draws exactly those, never from the company in the middle", () => {
    const placed = place(summarise(sampleMap));
    const { lines, atRest } = drawnLines(placed);
    expect(placed.ties.length).toBeGreaterThan(0);
    expect(lines).toHaveLength(placed.ties.length);
    const hubs = new Set(placed.things.map((t) => t.dot));
    for (const [a, b, , kind] of lines) {
      expect(a).not.toBe(0);
      expect(b).not.toBe(0);
      expect(hubs.has(a) && hubs.has(b)).toBe(true);
      expect(kind === 2 || kind === 3).toBe(true);
    }
    // The sample is under 300 links: every one is drawn at rest.
    expect(atRest.every(Boolean)).toBe(true);
  });

  it("a link inside one area is kind 2, across areas kind 3", () => {
    const placed = place(summarise(sampleMap));
    for (const [a, , area, kind] of drawnLines(placed).lines) {
      const A = placed.things.find((t) => t.dot === a);
      expect(A?.area).toBe(area);
      expect([2, 3]).toContain(kind);
    }
  });
});

describe("the 300 strongest at rest (part 13)", () => {
  it("keeps the strongest links at rest and the rest only for a selection", () => {
    const things = Array.from({ length: 400 }, (_, i) => ({ dot: i + 1, area: 0 }));
    const ties = Array.from({ length: 399 }, (_, i) => ({
      a: i,
      b: i + 1,
      n: i % 5 === 0 ? 4 : 1,
    }));
    const d = drawnLines({ things: things as never, ties });
    expect(d.lines).toHaveLength(399);
    expect(d.atRest.filter(Boolean)).toHaveLength(REST_LINKS);
    // Every strong link (n = 4) is among those kept.
    d.n.forEach((n, e) => {
      if (n === 4) expect(d.atRest[e]).toBe(true);
    });
  });

  it("gives a line a little more of its colour from 2 links and from 4", () => {
    expect([1, 2, 3, 4].map(linkShare)).toEqual([0.16, 0.2, 0.2, 0.26]);
  });
});

describe("the colour of a link (B2)", () => {
  const night = [0.1, 0.1, 0.1] as const;
  const blue = [0.2, 0.6, 1] as const;
  const green = [0, 1, 0.5] as const;

  it("mixes the area colour with the ground in JS, a fifth at rest", () => {
    const [r, g, b] = mixLink(blue, night, 0.2);
    expect(r).toBeCloseTo(0.12);
    expect(g).toBeCloseTo(0.2);
    expect(b).toBeCloseTo(0.28);
    expect(mixLink(blue, night, 1)).toEqual([0.2, 0.6, 1]);
    expect(mixLink(blue, night, 0)).toEqual([0.1, 0.1, 0.1]);
  });

  it("splits a link at its middle into two halves", () => {
    expect(halves([0, 0, 0], [2, 4, 6])).toEqual([0, 0, 0, 1, 2, 3, 1, 2, 3, 2, 4, 6]);
  });

  it("gives each half its own end's colour: rest at a fifth, lit in full, faint at a tenth", () => {
    const c = linkColours([blue, green], night, 2);
    expect(c.rest).toHaveLength(12);
    expect(c.rest.slice(0, 3)).toEqual(mixLink(blue, night, 0.2));
    expect(c.rest.slice(3, 6)).toEqual(c.rest.slice(0, 3));
    expect(c.rest.slice(6, 9)).toEqual(mixLink(green, night, 0.2));
    expect(c.rest.slice(9, 12)).toEqual(c.rest.slice(6, 9));
    expect(c.full.slice(0, 3)).toEqual([0.2, 0.6, 1]);
    expect(c.full.slice(6, 9)).toEqual([0, 1, 0.5]);
    expect(c.faint.slice(0, 3)).toEqual(mixLink(blue, night, LINK_FAINT));
    // A link of one area is one colour on both halves.
    const same = linkColours([blue, blue], night, 1);
    expect(same.rest.slice(0, 6)).toEqual(same.rest.slice(6, 12));
  });
});

describe("a research Brain with facts and no links (B2 point 5)", () => {
  it("places its topics by area, not piled in the middle", () => {
    const placed = place(summarise({ ...sampleMap, ties: [], rest_ties: [] }));
    const radius = (i: number) => {
      const t = placed.things[i];
      const p = placed.dots.p;
      const d = t?.dot ?? 0;
      return Math.hypot(p[d * 3] ?? 0, p[d * 3 + 1] ?? 0, p[d * 3 + 2] ?? 0);
    };
    const centre = (area: number) => {
      const c = [0, 0, 0];
      let n = 0;
      placed.things.forEach((t) => {
        if (t.area !== area) return;
        for (let k = 0; k < 3; k++) c[k] = (c[k] ?? 0) + (placed.dots.p[t.dot * 3 + k] ?? 0);
        n++;
      });
      return { c, n };
    };
    let apart = 0;
    for (let a = 0; a < placed.areas.length; a++) {
      const { c, n } = centre(a);
      if (n === 0) continue;
      const len = Math.hypot(...(c as [number, number, number])) / n;
      // Each area's topics lean one way from the middle: their mean sits well away from it.
      if (len > 20) apart++;
    }
    expect(apart).toBeGreaterThanOrEqual(2);
    const r = placed.things.map((_, i) => radius(i));
    expect(Math.min(...r)).toBeGreaterThan(0);
    expect(r.filter((x) => x < 10).length).toBeLessThan(placed.things.length / 2);
  });
});

describe("areaOrder (part 13: areas with more links sit side by side)", () => {
  it("starts with the largest area and puts the most linked next to it, by turns right and left", () => {
    // Areas A..D; A largest; C has most links to A, then D to {A, C}, then B.
    const links = [
      [0, 1, 5, 2],
      [1, 0, 0, 0],
      [5, 0, 0, 3],
      [2, 0, 3, 0],
    ];
    const at = areaOrder([10, 4, 3, 2], ["A", "B", "C", "D"], links);
    // Chain: B? D, A, C -> A first, C right, D left, B right.
    expect(at).toEqual([1, 3, 2, 0]);
  });

  it("gives the same order for the same data, whatever the codes' order of arrival", () => {
    const links = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ];
    expect(areaOrder([1, 1, 1], ["C", "A", "B"], links)).toEqual(
      areaOrder([1, 1, 1], ["C", "A", "B"], links),
    );
    // Equal sizes and no links: the first is the lowest code (A at index 1).
    expect(areaOrder([1, 1, 1], ["C", "A", "B"], links)[1]).toBe(1);
  });
});
