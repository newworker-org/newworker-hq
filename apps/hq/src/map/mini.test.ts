import { describe, expect, it } from "vitest";
import { teamWord } from "../ui/teams.js";
import { cloudOf, MINI_DOTS, project } from "./mini.js";
import { place } from "./place.js";
import { sampleMap } from "./sample.js";

describe("the small cloud's dots", () => {
  const placed = place(sampleMap);

  it("draws at most MINI_DOTS dots, and every hub, hole and the centre stay", () => {
    const cloud = cloudOf(placed, 300);
    const must = Array.from({ length: placed.dots.n }, (_, i) => i).filter(
      (i) => placed.dots.level[i] !== 2 || (placed.dots.hole[i] ?? -1) >= 0,
    ).length;
    expect(cloud.n).toBeLessThanOrEqual(Math.max(300, must));
    expect(cloud.level.filter((l) => l === 1).length).toBe(placed.things.length);
    expect(cloud.hole.filter((h) => h === 1).length).toBe(placed.holes.length);
    expect(cloud.level[0]).toBe(0);
    expect(cloudOf(placed).n).toBeLessThanOrEqual(Math.max(MINI_DOTS, must));
  });

  it("is the same every time, and takes its colours from the Map's areas", () => {
    expect(cloudOf(placed)).toEqual(cloudOf(placed));
    const cloud = cloudOf(placed);
    const colours = new Set(cloud.colour);
    expect([...colours].every((c) => c >= 0 && c <= 6)).toBe(true);
    expect(colours.size).toBeGreaterThan(3);
  });

  it("keeps every dot inside the picture, and a full turn brings it back", () => {
    const cloud = cloudOf(placed);
    const x = new Float32Array(cloud.n);
    const y = new Float32Array(cloud.n);
    project(cloud, 0.7, 300, 200, x, y);
    for (let i = 0; i < cloud.n; i++) {
      expect(x[i]).toBeGreaterThan(0);
      expect(x[i]).toBeLessThan(300);
      expect(y[i]).toBeGreaterThan(0);
      expect(y[i]).toBeLessThan(200);
    }
    const again = new Float32Array(cloud.n);
    const againY = new Float32Array(cloud.n);
    project(cloud, 0.7 + Math.PI * 2, 300, 200, again, againY);
    expect(again[5]).toBeCloseTo(x[5] as number, 2);
    expect(againY[5]).toBeCloseTo(y[5] as number, 2);
  });

  it("an empty Brain has the centre only", () => {
    const empty = place({
      ...sampleMap,
      sections: [],
      things: [],
      ties: [],
      holes: [],
      total: { claims: 0, ties: 0, holes: 0 },
    });
    expect(cloudOf(empty).n).toBeLessThanOrEqual(1);
  });
});

describe("a worker's team, from its card", () => {
  it("names the team in Turkish", () => {
    expect(teamWord("model-try")).toBe("Alım ekibi");
    expect(teamWord("Checker")).toBe("Denetim ekibi");
    expect(teamWord("answerer")).toBe("Düşünme ekibi");
  });
  it("a worker with no card has no team", () => {
    expect(teamWord("analyst")).toBeNull();
  });
});
