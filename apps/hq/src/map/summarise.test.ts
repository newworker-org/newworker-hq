// @vitest-environment node

import { describe, expect, it } from "vitest";
import { cpuMs } from "../test/cpu.js";
import { bigBrain } from "./bigbrain.js";
import { MAX_DOTS, place } from "./place.js";
import { sampleMap } from "./sample.js";
import { candidatesOf, HUBS_PER_AREA, restWord, summarise } from "./summarise.js";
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
      expect(rest[0]?.name).toBe(`+${250 - HUBS_PER_AREA} konu`);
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
    // Processor time of this test's own thread: process.cpuUsage() would also count the engine's
    // compiler and garbage collector threads, which do more when other test files run beside it.
    const c0 = cpuMs().usage;
    const t0 = performance.now();
    const summed = summarise(map);
    const t1 = performance.now();
    const stats = { passes: 0, pairs: 0 };
    const placed = place(summed, stats);
    const t2 = performance.now();
    const cpuTime = cpuMs(c0).ms;
    console.log(
      `100,000 things: summarise ${Math.round(t1 - t0)} ms, place ${Math.round(t2 - t1)} ms, ${stats.pairs} pairs, ${Math.round(cpuTime)} ms of processor time`,
    );
    expect(cpuTime).toBeLessThan(1000);
    expect(placed.things.length).toBeLessThanOrEqual(10 * (HUBS_PER_AREA + 1));
    expect(stats.pairs / (stats.passes * placed.things.length)).toBeLessThan(64);
    expect(placed.dots.n).toBeLessThan(MAX_DOTS + 2000);
  }, 120_000);

  it("builds the rest balls and their ties from the server's rest and rest_ties", () => {
    const base = sampleMap;
    const [s1, s2] = base.sections;
    const t1 = base.things.find((t) => t.section_code === s1?.code);
    const t2 = base.things.find((t) => t.section_code === s2?.code);
    if (!s1 || !s2 || !t1 || !t2) throw new Error("the sample needs two areas with things");
    const map = {
      ...base,
      sections: base.sections.map((s) =>
        s.code === s1.code
          ? { ...s, things: 9, rest: { things: 7, claims: 21 } }
          : s.code === s2.code
            ? { ...s, things: 5, rest: { things: 2, claims: 5 } }
            : { ...s, things: 3, rest: { things: 0, claims: 0 } },
      ),
      ties: [],
      rest_ties: [
        { a: t1.id, section_code: s1.code, n: 2 },
        { a: t1.id, section_code: s1.code, n: 1 },
        { a: t2.id, section_code: s1.code, n: 4 },
        { a: `rest:${s2.code}`, section_code: s1.code, n: 5 },
        { a: `rest:${s1.code}`, section_code: s1.code, n: 6 },
        // An end that has no ball (no such area) is dropped, not kept as a tie to nothing.
        { a: t1.id, section_code: "NO_SUCH_AREA", n: 9 },
        { a: "rest:NO_SUCH_AREA", section_code: s1.code, n: 8 },
      ],
    } as MapReply;
    const out = summarise(map);
    const balls = out.things.filter((t) => t.rest);
    expect(balls).toHaveLength(2);
    expect(balls.find((t) => t.section_code === s1.code)).toMatchObject({
      id: `rest:${s1.code}`,
      // T8-4 (page 8): the server's rest is mostly candidates, so the ball says "aday".
      name: "+7 aday",
      section_code: s1.code,
      claims: 21,
      rest: 7,
      latest_at: null,
    });
    expect(out.things.filter((t) => t.section_code === s1.code).at(-1)?.id).toBe(`rest:${s1.code}`);
    const n = (a: string, b: string) => out.ties.find((t) => t.a === a && t.b === b)?.n;
    const [x, y] = [t1.id, `rest:${s1.code}`].sort() as [string, string];
    expect(n(x, y)).toBe(3);
    const [p, q] = [t2.id, `rest:${s1.code}`].sort() as [string, string];
    expect(n(p, q)).toBe(4);
    const [u, v] = [`rest:${s2.code}`, `rest:${s1.code}`].sort() as [string, string];
    expect(n(u, v)).toBe(5);
    expect(out.ties).toHaveLength(3);
  });

  it("without rest and rest_ties it sums as before", () => {
    const map = bigBrain(2, 120);
    expect("rest_ties" in map).toBe(false);
    expect(summarise(map).things.length).toBe(2 * (HUBS_PER_AREA + 1));
  });
});

describe("candidatesOf (T8-4)", () => {
  it("counts what the read counts but does not list; 0 when it sends no count per area", () => {
    const listed = sampleMap.things.length;
    const withCounts = {
      ...sampleMap,
      sections: sampleMap.sections.map((s, i) => ({
        ...s,
        things: (i === 0 ? listed : 0) + (i === 1 ? 12 : 0),
        rest: { things: i === 1 ? 12 : 0, claims: 0 },
      })),
    } as MapReply;
    expect(candidatesOf(withCounts)).toBe(12);
    expect(candidatesOf(sampleMap)).toBe(0);
  });
});

describe("restWord (T8-4)", () => {
  it("says aday for the server's rest and konu for the client's own cut", () => {
    expect(restWord("+7 aday")).toBe("aday");
    expect(restWord(`+${250 - HUBS_PER_AREA} konu`)).toBe("konu");
  });
});
