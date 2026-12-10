// @vitest-environment node
import type { BrainCard, Phase } from "@hq/contracts";
import { describe, expect, it } from "vitest";
import { daysSince, lastMove, listed, NO_NARROW, narrow, sectorsOf } from "./filters.js";
import { gateWord, groupName, groups, track } from "./track.js";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function brain(n: number, name: string, rest: Partial<BrainCard> = {}): BrainCard {
  return {
    id: uuid(n),
    kind: "company",
    slug: `ornek-${n}`,
    name,
    state: "target",
    life: "active",
    sector: null,
    phase: null,
    next_meeting: null,
    claims: 0,
    gaps: 0,
    updated_at: "2026-11-20T09:00:00+03:00",
    ...rest,
  };
}

const three = [
  brain(1, "Örnek Market", { phase: "P1", sector: "Perakende", waiting: 1 }),
  brain(2, "Örnek Gıda", { phase: "P2", sector: "Gıda", waiting: 0 }),
  brain(3, "ÖRNEK IŞIK", { phase: "P4", sector: "Gıda", waiting: 2 }),
];

const PHASES: Phase[] = ["P0", "P1", "P2", "P3", "P4", "P5"];
const hundred = Array.from({ length: 100 }, (_, i) =>
  brain(100 + i, `Örnek ${i}`, {
    phase: PHASES[i % 6] as Phase,
    sector: `Sektör ${i % 4}`,
    waiting: i % 10 === 0 ? 1 : undefined,
  }),
);

describe("track", () => {
  it("counts the Brains and the waiting decisions per phase", () => {
    expect(track(three).map((s) => [s.phase, s.count, s.waiting])).toEqual([
      ["P0", 0, 0],
      ["P1", 1, 1],
      ["P2", 1, 0],
      ["P3", 0, 0],
      ["P4", 1, 2],
      ["P5", 0, 0],
    ]);
  });
  it("counts 100 Brains", () => {
    const stops = track(hundred);
    expect(stops.reduce((sum, s) => sum + s.count, 0)).toBe(100);
    expect(stops.map((s) => s.count)).toEqual([17, 17, 17, 17, 16, 16]);
    expect(stops.reduce((sum, s) => sum + s.waiting, 0)).toBe(10);
  });
});

describe("groups", () => {
  it("puts the groups that hold a waiting Brain first, then phase order", () => {
    expect(groups(three).map((g) => g.phase)).toEqual(["P1", "P4", "P2"]);
    expect(groups(three).map((g) => g.waiting)).toEqual([1, 2, 0]);
  });
  it("keeps the Brains with no phase in the last group", () => {
    const more = [...three, brain(9, "Örnek Sektör", { kind: "sector", state: "sector" })];
    expect(groups(more).at(-1)?.phase).toBeNull();
    expect(groupName(null)).toBe("Aşaması yok");
    expect(groupName("P1")).toBe("P1 · Görüşüldü");
  });
  it("holds all 100 Brains, none twice, waiting groups first", () => {
    const all = groups(hundred);
    expect(all.flatMap((g) => g.brains)).toHaveLength(100);
    const flags = all.map((g) => g.waiting > 0);
    expect(flags).toEqual([...flags].sort((a, b) => Number(b) - Number(a)));
  });
});

describe("narrow", () => {
  it("keeps everything with no filter", () => {
    expect(narrow(three, NO_NARROW)).toHaveLength(3);
    expect(narrow(hundred, NO_NARROW)).toHaveLength(100);
  });
  it("filters by phase", () => {
    expect(narrow(three, { ...NO_NARROW, phase: "P2" }).map((b) => b.name)).toEqual(["Örnek Gıda"]);
    expect(narrow(hundred, { ...NO_NARROW, phase: "P4" })).toHaveLength(16);
  });
  it("searches the name with Turkish case folding", () => {
    expect(narrow(three, { ...NO_NARROW, query: "ışık" }).map((b) => b.id)).toEqual([uuid(3)]);
    expect(narrow(three, { ...NO_NARROW, query: "IŞIK" })).toHaveLength(1);
    expect(narrow(three, { ...NO_NARROW, query: "örnek gı" })).toHaveLength(1);
    expect(narrow(three, { ...NO_NARROW, query: "ÖRNEK GI" })).toHaveLength(1);
    expect(narrow(three, { ...NO_NARROW, query: "örnek" })).toHaveLength(3);
    expect(narrow(hundred, { ...NO_NARROW, query: "örnek 99" })).toHaveLength(1);
  });
  it("keeps only the Brains that wait for me", () => {
    expect(narrow(three, { ...NO_NARROW, needMe: true }).map((b) => b.name)).toEqual([
      "Örnek Market",
      "ÖRNEK IŞIK",
    ]);
    expect(narrow(hundred, { ...NO_NARROW, needMe: true })).toHaveLength(10);
  });
  it("filters by sector, and the filters work together", () => {
    expect(narrow(three, { ...NO_NARROW, sector: "Gıda" })).toHaveLength(2);
    expect(narrow(three, { ...NO_NARROW, sector: "Gıda", needMe: true })).toHaveLength(1);
    expect(narrow(hundred, { ...NO_NARROW, sector: "Sektör 1" })).toHaveLength(25);
    expect(narrow(hundred, { ...NO_NARROW, sector: "Sektör 0", phase: "P0" })).toHaveLength(9);
  });
  it("lists the sectors present once, in Turkish order", () => {
    expect(sectorsOf(three)).toEqual(["Gıda", "Perakende"]);
    expect(sectorsOf(hundred)).toHaveLength(4);
  });
});

describe("listed", () => {
  it("leaves out our own Brain and a closed one", () => {
    const rows = [
      brain(1, "Örnek Biz", { kind: "own", state: "ours" }),
      brain(2, "Örnek Arşiv", { life: "archived" }),
      brain(3, "Örnek Açık"),
    ];
    expect(listed(rows).map((b) => b.name)).toEqual(["Örnek Açık"]);
  });
});

describe("words", () => {
  it("gives the gate words from the gate id, and null for an unknown id", () => {
    expect(gateWord("p4-kabul")).toBe("Kabul imzalandı");
    expect(gateWord("nope")).toBeNull();
  });
  it("counts days and says the last move", () => {
    const now = new Date(2026, 11, 10, 15, 0);
    expect(daysSince(new Date(2026, 11, 1, 15, 0).toISOString(), now)).toBe(9);
    expect(daysSince(new Date(2026, 11, 11).toISOString(), now)).toBe(0);
    expect(lastMove(new Date(2026, 11, 10, 2, 0).toISOString(), now)).toBe("bugün 02.00");
    expect(lastMove(new Date(2026, 11, 9, 13, 10).toISOString(), now)).toBe("dün 13.10");
    expect(lastMove(new Date(2026, 10, 27, 9, 0).toISOString(), now)).toBe("27 Kas");
    expect(lastMove(new Date(2025, 10, 27, 9, 0).toISOString(), now)).toBe("27 Kas 2025");
  });
});
