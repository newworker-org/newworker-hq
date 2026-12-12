// @vitest-environment node
// One test per placement rule of the approved Map (preview/hq-map-1/NOTES.md, version 2).

import { mapReply } from "@hq/contracts";
import { describe, expect, it } from "vitest";
import { cpuMs } from "../test/cpu.js";
import { bigBrain } from "./bigbrain.js";
import {
  BALL_GAP,
  ballRadius,
  CONE_GAP,
  forView,
  type Placed,
  type PlaceStats,
  place,
  type Vec,
  worldScale,
} from "./place.js";
import { sampleMap } from "./sample.js";
import { summarise } from "./summarise.js";
import type { MapReply } from "./types.js";

const len = (v: Vec) => Math.hypot(v[0], v[1], v[2]);
const angle = (a: Vec, b: Vec) =>
  Math.acos(Math.min(1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (len(a) * len(b))));
const dist = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** A Brain of the given size, built by rule. */
function brainOf(areas: number, perArea: number, claimsOf: (i: number) => number): MapReply {
  const sections = Array.from({ length: areas }, (_, i) => ({
    code: String.fromCharCode(65 + i),
    name: `Örnek alan ${i + 1}`,
    color: "data",
    pos: i + 1,
    us_only: false,
    claims: 0,
    holes: 1,
  }));
  const things = sections.flatMap((s, a) =>
    Array.from({ length: perArea }, (_, j) => ({
      id: uuid(a * 100 + j),
      name: `Örnek şey ${a}-${j}`,
      section_code: s.code,
      kind: "thing",
      claims: claimsOf(a * perArea + j),
      latest_at: null,
    })),
  );
  const ties = things
    .slice(1)
    .map((t, i) => ({ a: (things[i] as { id: string }).id, b: t.id, n: 1 }));
  const holes = sections.map((s) => ({
    section_code: s.code,
    question_code: `${s.code}1`,
    label: "Örnek soru",
  }));
  return {
    brain: { slug: "ornek", name: "Örnek", kind: "company", phase: "P2" },
    sections,
    things,
    ties,
    holes,
    total: { claims: 0, ties: ties.length, holes: holes.length },
  };
}

function ballsOf(placed: Placed) {
  return [
    ...placed.things.map((t) => ({ area: t.area, p: t.p, r: t.r })),
    ...placed.emptyBalls.flatMap((b, area) => (b ? [{ area, p: b.p, r: b.r }] : [])),
  ];
}

describe("the sample", () => {
  it("is exactly the shape of GET map: about 40 things, 3,400 bilgi, six areas, ties, holes", () => {
    expect(mapReply.parse(sampleMap)).toEqual(sampleMap);
    expect(sampleMap.things.length).toBeGreaterThanOrEqual(36);
    expect(sampleMap.things.reduce((s, t) => s + t.claims, 0)).toBe(3400);
    expect(sampleMap.sections.length).toBe(6);
    expect(sampleMap.ties.length).toBeGreaterThan(20);
    expect(sampleMap.holes.length).toBe(sampleMap.total.holes);
    expect(sampleMap.ties.every((t) => t.a < t.b)).toBe(true);
    expect(sampleMap.things.every((t) => t.name.startsWith("Örnek"))).toBe(true);
  });
});

describe("place", () => {
  const placed = place(sampleMap);

  it("gives the same positions for the same data, in any order", () => {
    const again = place({
      ...sampleMap,
      things: [...sampleMap.things].reverse(),
      ties: [...sampleMap.ties].reverse(),
      holes: [...sampleMap.holes].reverse(),
      sections: [...sampleMap.sections].reverse(),
    });
    expect(Array.from(again.dots.p)).toEqual(Array.from(placed.dots.p));
    expect(place(sampleMap)).toEqual(placed);
  });

  it("rule 1: volume is count, so a ball's radius grows as the cube root of its claims", () => {
    const base = ballRadius(0);
    expect((ballRadius(8 * 27) - base) / (ballRadius(27) - base)).toBeCloseTo(2, 9);
    // The count is its claims and its empty places (rule 5).
    for (const t of placed.things) expect(t.r).toBeCloseTo(ballRadius(t.claims + t.holes), 9);
    // One bilgi dot per bilgi (until a Brain passes MAX_DOTS), all inside their own ball.
    const k = worldScale(placed);
    for (const [i, t] of placed.things.entries()) {
      let count = 0;
      for (let d = 0; d < placed.dots.n; d++) {
        if (
          placed.dots.thing[d] !== i ||
          placed.dots.level[d] !== 2 ||
          (placed.dots.hole[d] ?? -1) >= 0
        )
          continue;
        count++;
        const p: Vec = [
          placed.dots.p[d * 3] ?? 0,
          placed.dots.p[d * 3 + 1] ?? 0,
          placed.dots.p[d * 3 + 2] ?? 0,
        ];
        expect(dist(p, [t.p[0] * k, t.p[1] * k, t.p[2] * k])).toBeLessThanOrEqual(t.r * k + 1e-3);
      }
      expect(count).toBe(t.claims);
    }
  });

  it("rule 2: distance from the centre is tie rank, most tied nearest", () => {
    const byRank = [...placed.things].sort((a, b) => a.rank - b.rank);
    const first = byRank.slice(0, 8).reduce((s, t) => s + len(t.p), 0) / 8;
    const last = byRank.slice(-8).reduce((s, t) => s + len(t.p), 0) / 8;
    expect(first).toBeLessThan(last * 0.75);
    // The founder, tied to every company, ranks first.
    expect(byRank[0]?.name).toBe("Örnek Kurucu");
    // The rank follows the ties' weight.
    for (let i = 1; i < byRank.length; i++) {
      expect((byRank[i] as { weight: number }).weight).toBeLessThanOrEqual(
        (byRank[i - 1] as { weight: number }).weight,
      );
    }
  });

  it("rule 3: each area keeps its own cone, with a gap to every other, sized by its count", () => {
    for (const [i, a] of placed.areas.entries()) {
      for (const b of placed.areas.slice(i + 1)) {
        expect(a.half + b.half + CONE_GAP).toBeLessThanOrEqual(angle(a.dir, b.dir) + 1e-9);
      }
    }
    for (const ball of ballsOf(placed)) {
      const area = placed.areas[ball.area] as Placed["areas"][number];
      expect(angle(ball.p, area.dir) + Math.asin(ball.r / len(ball.p))).toBeLessThanOrEqual(
        area.half + 1e-6,
      );
    }
    const big = placed.areas.reduce((x, y) => (x.claims > y.claims ? x : y));
    const small = placed.areas.reduce((x, y) => (x.claims < y.claims ? x : y));
    expect(big.half).toBeGreaterThan(small.half);
  });

  it("rule 4: tied things pull close, and balls never overlap", () => {
    for (const map of [
      sampleMap,
      brainOf(6, 30, (i) => (i * 37) % 200),
      brainOf(9, 4, (i) => i * i),
    ]) {
      const p = place(map);
      const balls = ballsOf(p);
      for (let i = 0; i < balls.length; i++) {
        for (let j = i + 1; j < balls.length; j++) {
          const A = balls[i] as (typeof balls)[number];
          const B = balls[j] as (typeof balls)[number];
          expect(dist(A.p, B.p)).toBeGreaterThanOrEqual(A.r + B.r + BALL_GAP - 1e-6);
        }
      }
    }
    // In one area, tied pairs sit closer than untied pairs.
    const tied = new Set(placed.ties.map((t) => `${t.a}|${t.b}`));
    let tiedSum = 0;
    let tiedN = 0;
    let otherSum = 0;
    let otherN = 0;
    placed.things.forEach((a, i) => {
      placed.things.forEach((b, j) => {
        if (j <= i || a.area !== b.area) return;
        const d = dist(a.p, b.p) - a.r - b.r;
        if (tied.has(`${i}|${j}`)) {
          tiedSum += d;
          tiedN++;
        } else {
          otherSum += d;
          otherN++;
        }
      });
    });
    expect(tiedSum / tiedN).toBeLessThan(otherSum / otherN);
  });

  it("rule 5: holes are outline slots on the outer shell of their area's thing balls", () => {
    const k = worldScale(placed);
    const at = (d: number): Vec => [
      placed.dots.p[d * 3] ?? 0,
      placed.dots.p[d * 3 + 1] ?? 0,
      placed.dots.p[d * 3 + 2] ?? 0,
    ];
    // One outline per unanswered question, and no separate ball: every area here has things.
    expect(Array.from(placed.dots.hole).filter((h) => h >= 0)).toHaveLength(sampleMap.holes.length);
    expect(placed.emptyBalls.every((b) => b === null)).toBe(true);
    for (const h of placed.holes) {
      const t = placed.things[h.thing] as Placed["things"][number];
      // In a thing of its own area, inside that thing's ball.
      expect(placed.dots.thing[h.dot]).toBe(h.thing);
      expect(t.area).toBe(h.area);
      expect(placed.areas[h.area]?.code).toBe(
        sampleMap.holes.find((x) => x.question_code === h.question_code)?.section_code,
      );
      const c: Vec = [t.p[0] * k, t.p[1] * k, t.p[2] * k];
      const d = dist(at(h.dot), c);
      expect(d).toBeLessThanOrEqual(t.r * k + 1e-3);
      // On the outside: no bilgi of the same ball sits farther out.
      for (let b = 0; b < placed.dots.n; b++) {
        if (placed.dots.thing[b] !== h.thing || placed.dots.level[b] !== 2) continue;
        if ((placed.dots.hole[b] ?? -1) >= 0) continue;
        expect(dist(at(b), c)).toBeLessThanOrEqual(d + 1e-3);
      }
    }
    // The holes are counted in the ball: a thing with holes is bigger than its claims alone.
    const holder = placed.things.find((t) => t.holes > 0) as Placed["things"][number];
    expect(holder.r).toBeGreaterThan(ballRadius(holder.claims));
    // Dealt in turn, biggest first: in each area no thing has two more holes than another.
    for (const [a] of placed.areas.entries()) {
      const counts = placed.things.filter((t) => t.area === a).map((t) => t.holes);
      if (counts.length) expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
    }
  });

  it("rule 5: an area with holes and no thing gets one ball of outlines only", () => {
    const map = brainOf(3, 2, () => 10);
    const lonely = { ...map, things: map.things.filter((t) => t.section_code !== "C") };
    const p = place(lonely);
    expect(p.emptyBalls[2]).not.toBeNull();
    const hole = p.holes.find((h) => h.area === 2);
    expect(hole?.thing).toBe(-1);
  });

  it("colours the areas with the six data tokens, by pos when they are the same size", () => {
    // Six areas of the sample: each its own data colour, the largest first.
    expect(placed.areas.map((a) => a.colour).sort()).toEqual([1, 2, 3, 4, 5, 6]);
    expect(place(brainOf(7, 1, () => 1)).areas.map((a) => a.colour)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("never gives two areas one data colour: the six largest take them, the rest are grey (M5)", () => {
    // Nine areas, the area at index i holding i * 3 bilgi: the last six are the largest.
    const nine = place(brainOf(9, 1, (i) => i * 3)).areas.map((a) => a.colour);
    expect(nine).toEqual([7, 7, 7, 6, 5, 4, 3, 2, 1]);
    const data = nine.filter((c) => c <= 6);
    expect(new Set(data).size).toBe(data.length);
    // At scale: 40 areas still use each data colour once.
    const forty = place(brainOf(40, 1, (i) => i)).areas.map((a) => a.colour);
    expect(forty.filter((c) => c <= 6).sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("keeps a very large Brain to a fixed number of dots", () => {
    const huge = place(brainOf(6, 10, () => 5000));
    expect(huge.per).toBeGreaterThan(1);
    expect(huge.dots.n).toBeLessThan(12_000 + 200);
  });
});

describe("the other side's view", () => {
  it("hides the areas only we see, with their things, ties and holes", () => {
    const map: MapReply = {
      ...sampleMap,
      sections: sampleMap.sections.map((s) => (s.code === "Y" ? { ...s, us_only: true } : s)),
    };
    const theirs = forView(map, "their");
    expect(theirs.sections.map((s) => s.code)).not.toContain("Y");
    expect(theirs.things.some((t) => t.section_code === "Y")).toBe(false);
    expect(theirs.holes.some((h) => h.section_code === "Y")).toBe(false);
    expect(theirs.total.holes).toBe(theirs.holes.length);
    expect(forView(map, "our")).toBe(map);
  });

  it("counts the ties the other side sees, the summed ones too", () => {
    const [a, b, y] = ["M", "R", "Y"].map((code) =>
      sampleMap.sections.find((s) => s.code === code),
    );
    const ta = sampleMap.things.find((t) => t.section_code === a?.code);
    const tb = sampleMap.things.find((t) => t.section_code === b?.code);
    const ty = sampleMap.things.find((t) => t.section_code === y?.code);
    if (!a || !b || !y || !ta || !tb || !ty) throw new Error("the sample needs areas M, R and Y");
    const [p, q] = [ta.id, tb.id].sort() as [string, string];
    const map: MapReply = {
      ...sampleMap,
      sections: sampleMap.sections.map((s) => (s.code === "Y" ? { ...s, us_only: true } : s)),
      things: [ta, tb, ty],
      ties: [
        { a: p, b: q, n: 3 },
        { a: [ta.id, ty.id].sort()[0] as string, b: [ta.id, ty.id].sort()[1] as string, n: 5 },
      ],
      rest_ties: [
        { a: ta.id, section_code: b.code, n: 2 }, // seen: both areas are theirs
        { a: ta.id, section_code: "Y", n: 7 }, // hidden end
        { a: ty.id, section_code: a.code, n: 11 }, // hidden listed end
        { a: `rest:${a.code}`, section_code: b.code, n: 4 }, // seen
        { a: `rest:${a.code}`, section_code: "Y", n: 13 }, // hidden end
      ],
    };
    const theirs = forView(map, "their");
    expect(theirs.rest_ties?.map((t) => t.n)).toEqual([2, 4]);
    expect(theirs.total.ties).toBe(3 + 2 + 4);
  });
});

describe("at scale", () => {
  const run = (areas: number, perArea: number) => {
    const map = bigBrain(areas, perArea);
    const stats: PlaceStats = { passes: 0, pairs: 0 };
    const t0 = performance.now();
    const placed = place(map, stats);
    const ms = performance.now() - t0;
    console.log(
      `place ${map.things.length} things: ${Math.round(ms)} ms, ${stats.passes} passes, ${stats.pairs} pairs`,
    );
    return { placed, stats, n: placed.things.length };
  };

  it("measures about n candidate pairs a pass at 1,000 things, and no ball overlaps", () => {
    const { placed, stats, n } = run(10, 100);
    expect(stats.passes).toBeGreaterThan(0);
    expect(stats.pairs / (stats.passes * n)).toBeLessThan(64);
    const balls = ballsOf(placed);
    let touching = 0;
    for (let i = 0; i < balls.length; i++)
      for (let j = i + 1; j < balls.length; j++) {
        const a = balls[i] as (typeof balls)[number];
        const b = balls[j] as (typeof balls)[number];
        if (dist(a.p, b.p) <= a.r + b.r + BALL_GAP - 0.05) touching++;
      }
    expect(touching).toBe(0);
  }, 60_000);

  it("grows in step with n, not with n squared: 10 times the things, under 25 times the pairs", () => {
    const small = run(10, 100);
    const large = run(10, 1000);
    expect(large.stats.pairs / (large.stats.passes * large.n)).toBeLessThan(64);
    expect(large.stats.pairs / small.stats.pairs).toBeLessThan(25);
  }, 120_000);

  it("places what the Map draws for 1,000 things in 400 ms of processor time or less, the same every time, with no ball overlapping", () => {
    const summed = summarise(bigBrain(10, 100));
    // The processor time of this test's own thread, the fastest of five warm runs. Not
    // process.cpuUsage(): that also counts the engine's compiler and garbage collector threads,
    // which do more while other test files run beside this one, and it measured 470 ms then.
    const once = () => {
      const t0 = cpuMs().usage;
      const placed = place(summed);
      return { placed, ms: cpuMs(t0).ms };
    };
    once();
    const runs = Array.from({ length: 5 }, once);
    const [a, b] = runs as [ReturnType<typeof once>, ReturnType<typeof once>];
    console.log(
      `place 1,000 things: ${runs.map((r) => Math.round(r.ms)).join(", ")} ms of processor time`,
    );
    expect(Math.min(...runs.map((r) => r.ms))).toBeLessThanOrEqual(400);
    expect(a.placed.things.map((t) => t.p)).toEqual(b.placed.things.map((t) => t.p));
    expect(Array.from(a.placed.dots.p)).toEqual(Array.from(b.placed.dots.p));
    const balls = ballsOf(a.placed);
    for (let i = 0; i < balls.length; i++)
      for (let j = i + 1; j < balls.length; j++) {
        const x = balls[i] as (typeof balls)[number];
        const y = balls[j] as (typeof balls)[number];
        expect(dist(x.p, y.p)).toBeGreaterThan(x.r + y.r + BALL_GAP - 0.05);
      }
  }, 60_000);
});

describe("what the Map knows (R4.3)", () => {
  const open = sampleMap.holes[0] as (typeof sampleMap.holes)[number];
  const answered = {
    ...sampleMap,
    holes: sampleMap.holes.slice(1),
    answered: [
      {
        section_code: open.section_code,
        question_code: open.question_code,
        label: open.label,
        claim_id: "00000000-0000-4000-8000-000000007301",
        kind: "fact" as const,
        trust: "checked" as const,
      },
    ],
  };

  it("a question a fact answers keeps the slot it had while open, and is drawn solid there", () => {
    const before = place(sampleMap);
    const after = place(answered);
    const was = before.holes.find((h) => h.question_code === open.question_code);
    const is = after.holes.find((h) => h.question_code === open.question_code);
    expect(is?.answer?.claim_id).toBe("00000000-0000-4000-8000-000000007301");
    expect(is?.dot).toBe(was?.dot);
    expect([...after.dots.p.slice((is?.dot ?? 0) * 3, (is?.dot ?? 0) * 3 + 3)]).toEqual([
      ...before.dots.p.slice((was?.dot ?? 0) * 3, (was?.dot ?? 0) * 3 + 3),
    ]);
    expect(before.dots.filled[was?.dot ?? 0]).toBe(0);
    expect(after.dots.filled[is?.dot ?? 0]).toBe(1);
    // The area's open count goes down by the one found.
    const area = (p: typeof before) => p.areas.find((a) => a.code === open.section_code)?.holes;
    expect(area(after)).toBe((area(before) ?? 0) - 1);
  });

  const withPeople = (people: number, squares_max?: number) => {
    const t = sampleMap.things[0] as (typeof sampleMap.things)[number];
    return {
      ...sampleMap,
      ...(squares_max ? { squares_max } : {}),
      things: [{ ...t, people }, ...sampleMap.things.slice(1)],
    };
  };
  const squares = (p: ReturnType<typeof place>) => [...p.dots.shape].filter((s) => s === 2).length;

  it("people are a count: 50 hollow squares for 50, at most 60, then one mark", () => {
    expect(squares(place(sampleMap))).toBe(0);
    expect(squares(place(withPeople(50)))).toBe(50);
    expect(squares(place(withPeople(60)))).toBe(60);
    expect(squares(place(withPeople(500)))).toBe(1);
    // The Brain's own most: 20 here.
    expect(squares(place(withPeople(50, 20)))).toBe(1);
    expect(squares(place(withPeople(20, 20)))).toBe(20);
    // The one mark is bigger than a bilgi dot, and the thing says it is over the most (its label names the number).
    const over = place(withPeople(500));
    const mark = [...over.dots.shape.keys()].find((d) => over.dots.shape[d] === 2) ?? -1;
    expect(over.dots.size[mark]).toBeGreaterThan(3.5);
    expect(over.things.find((x) => x.id === sampleMap.things[0]?.id)?.over).toBe(true);
    expect(over.things.find((x) => x.id === sampleMap.things[0]?.id)?.countDot).toBe(mark);
    expect(over.dots.size[mark]).toBeGreaterThanOrEqual(4 * 3.5);
    expect(place(withPeople(50)).things.find((x) => x.id === sampleMap.things[0]?.id)?.over).toBe(
      false,
    );
  });

  it("a question's mark is 1.5 times a bilgi dot, so it is found at rest", () => {
    const p = place(sampleMap);
    const mark = p.holes[0]?.dot ?? -1;
    const fact =
      [...p.dots.hole.keys()].find(
        (d) => d > 0 && p.dots.hole[d] === -1 && p.dots.level[d] === 2,
      ) ?? -1;
    expect(p.dots.size[mark]).toBeCloseTo(1.5 * (p.dots.size[fact] ?? 0));
  });

  it("a listed thing's dots are filled squares, apart from a checked fact's round dots", () => {
    const t = sampleMap.things[0] as (typeof sampleMap.things)[number];
    const p = place({
      ...sampleMap,
      things: [{ ...t, listed: true }, ...sampleMap.things.slice(1)],
    });
    const at = p.things.findIndex((x) => x.id === t.id);
    const mine = [...p.dots.thing.keys()].filter(
      (d) => p.dots.thing[d] === at && p.dots.hole[d] === -1,
    );
    expect(mine.length).toBeGreaterThan(1);
    expect(mine.every((d) => p.dots.shape[d] === 1)).toBe(true);
    const other = [...p.dots.thing.keys()].filter((d) => p.dots.thing[d] !== at && d > 0);
    expect(other.every((d) => p.dots.shape[d] === 0)).toBe(true);
  });
});
