// @vitest-environment node

import { describe, expect, it } from "vitest";
import { bigBrain } from "./bigbrain.js";
import { MAX_DOTS, place } from "./place.js";
import { sampleMap } from "./sample.js";
import { HUBS_PER_AREA, summarise } from "./summarise.js";
import type { MapReply } from "./types.js";

describe("summarise", () => {
  it("returns the map itself when no area is over the cap", () => {
    expect(summarise(sampleMap)).toBe(sampleMap);
  });

  it("keeps the HUBS_PER_AREA things with most claims and adds one rest ball for each area over the cap", () => {
    const map = bigBrain(3, 250);
    const out = summarise(map);
    expect(out.things.length).toBe(3 * (HUBS_PER_AREA + 1));
    for (const s of map.sections) {
      const mine = map.things.filter((t) => t.section_code === s.code);
      const top = [...mine]
        .sort((a, b) => b.claims - a.claims || (a.name < b.name ? -1 : 1))
        .slice(0, HUBS_PER_AREA);
      const got = out.things.filter((t) => t.section_code === s.code);
      const rest = got.filter((t) => t.rest);
      expect(rest.length).toBe(1);
      expect(rest[0]?.rest).toBe(250 - HUBS_PER_AREA);
      expect(rest[0]?.id).toBe(`rest:${s.code}`);
      expect(rest[0]?.kind).toBe("rest");
      expect(rest[0]?.name).toBe(`${250 - HUBS_PER_AREA} alt grup daha`);
      expect(new Set(got.filter((t) => !t.rest).map((t) => t.id))).toEqual(
        new Set(top.map((t) => t.id)),
      );
    }
    const sum = (m: { things: { claims: number }[] }) => m.things.reduce((s, t) => s + t.claims, 0);
    expect(sum(out)).toBe(sum(map));

    const ends = new Map<string, string>();
    for (const t of out.things) if (!t.rest) ends.set(t.id, t.id);
    for (const t of map.things) if (!ends.has(t.id)) ends.set(t.id, `rest:${t.section_code}`);
    let inside = 0;
    for (const t of map.ties) if (ends.get(t.a) === ends.get(t.b)) inside += t.n;
    expect(out.ties.every((t) => t.a < t.b)).toBe(true);
    expect(out.ties.some((t) => t.a === t.b)).toBe(false);
    expect(out.ties.reduce((s, t) => s + t.n, 0)).toBe(
      map.ties.reduce((s, t) => s + t.n, 0) - inside,
    );
    expect(out.total).toEqual(map.total);
    expect(out.sections).toEqual(map.sections);
  });

  it("gives the same answer for shuffled input", () => {
    const map = bigBrain(3, 250);
    const shuffled: MapReply = {
      ...map,
      things: [...map.things].sort(
        (a, b) =>
          ((a.id.charCodeAt(30) * 7) % 11) - ((b.id.charCodeAt(30) * 7) % 11) ||
          (a.id < b.id ? 1 : -1),
      ),
      ties: [...map.ties].reverse(),
    };
    expect(summarise(shuffled)).toEqual(summarise(map));
  });

  it("keeps 100,000 things to about 1,000 balls and a fixed number of dots", () => {
    const map = bigBrain(10, 10_000);
    const c0 = process.cpuUsage();
    const t0 = performance.now();
    const summed = summarise(map);
    const t1 = performance.now();
    const stats = { passes: 0, pairs: 0 };
    const placed = place(summed, stats);
    const t2 = performance.now();
    const cpu = process.cpuUsage(c0);
    console.log(
      `100,000 things: summarise ${Math.round(t1 - t0)} ms, place ${Math.round(t2 - t1)} ms, ${stats.pairs} pairs`,
    );
    expect((cpu.user + cpu.system) / 1000).toBeLessThan(1000);
    expect(placed.things.length).toBeLessThanOrEqual(10 * (HUBS_PER_AREA + 1));
    expect(stats.pairs / (stats.passes * placed.things.length)).toBeLessThan(64);
    expect(placed.dots.n).toBeLessThan(MAX_DOTS + 2000);
  }, 120_000);
});
