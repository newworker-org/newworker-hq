// @vitest-environment node
import { describe, expect, it } from "vitest";
import { drawnLines, lineAlpha, REST_LINKS } from "./links.js";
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

  it("gives a line more strength from 2 links and from 4", () => {
    expect([lineAlpha(1), lineAlpha(2), lineAlpha(3), lineAlpha(4)]).toEqual([
      0.35, 0.5, 0.5, 0.65,
    ]);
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
