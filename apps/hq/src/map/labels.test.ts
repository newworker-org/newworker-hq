// @vitest-environment node

import { describe, expect, it } from "vitest";
import { type Box, cut, type Dot, fitLabels, onDot, type Room, thingLabelShown } from "./labels.js";

const seven = (s: string) => s.length * 7;
const room: Room = { left: 100, right: 700, top: 16, bottom: 500 };
const apart = (a: Box, b: Box) =>
  a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h;

describe("cut", () => {
  it("keeps a short name whole", () => {
    expect(cut("Örnek", 180, seven)).toBe("Örnek");
  });
  it("cuts a long name to at most max and ends it in an ellipsis", () => {
    const out = cut("Örnek çok uzun bir grubun adı burada bitmiyor", 100, seven);
    expect(out.endsWith("…")).toBe(true);
    expect(seven(out)).toBeLessThanOrEqual(100);
    expect(out.length).toBeGreaterThan(5);
  });
});

describe("fitLabels", () => {
  it("shows two area labels on one point without a overlap, or hides the second", () => {
    const w = { kind: "area" as const, x: 400, y: 200, w: 80, side: 0 };
    const [a, b] = fitLabels([w, w], room, []);
    expect(a).not.toBeNull();
    if (b) expect(apart(a as Box, b)).toBe(true);
  });

  it("shows all four area names on one point, moved along the edge, never stacked (part 13)", () => {
    const w = { kind: "area" as const, x: 400, y: 200, w: 80, side: 0 };
    const out = fitLabels([w, w, w, w], room, []);
    const shown = out.filter((b): b is Box => b !== null);
    expect(shown.length).toBe(4);
    for (let i = 0; i < shown.length; i++)
      for (let j = i + 1; j < shown.length; j++)
        expect(apart(shown[i] as Box, shown[j] as Box)).toBe(true);
  });

  it("keeps every box inside the room", () => {
    const wants = [
      { kind: "area" as const, x: 0, y: 0, w: 90, side: 0 },
      { kind: "area" as const, x: 900, y: 900, w: 90, side: 0 },
      { kind: "thing" as const, x: 650, y: 300, w: 120, side: 40 },
    ];
    for (const b of fitLabels(wants, room, [])) {
      if (!b) continue;
      expect(b.x).toBeGreaterThanOrEqual(room.left);
      expect(b.x + b.w).toBeLessThanOrEqual(room.right);
      expect(b.y).toBeGreaterThanOrEqual(room.top);
      expect(b.y + b.h).toBeLessThanOrEqual(room.bottom);
    }
  });

  it("hides a label wider than the room", () => {
    expect(fitLabels([{ kind: "area", x: 400, y: 200, w: 900, side: 0 }], room, [])).toEqual([
      null,
    ]);
  });

  it("puts a thing label at the right edge on the left of its ball", () => {
    const [b] = fitLabels([{ kind: "thing", x: 650, y: 300, w: 120, side: 40 }], room, []);
    expect(b).not.toBeNull();
    expect((b as Box).x + (b as Box).w).toBeLessThanOrEqual(650 - 30);
  });

  it("keeps a thing label off a hub dot: it moves to the other side, or hides", () => {
    const want = { kind: "thing" as const, x: 300, y: 300, w: 100, side: 40 };
    const [b] = fitLabels([want], room, [{ x: 350, y: 300, r: 8 }]);
    expect(b).not.toBeNull();
    expect((b as Box).x + (b as Box).w).toBeLessThan(300);
    const both = fitLabels([want], room, [
      { x: 350, y: 300, r: 8 },
      { x: 230, y: 300, r: 8 },
    ]);
    expect(both).toEqual([null]);
  });

  it("gives a box to at most maxThings thing labels, the first that fit, and skips the rest", () => {
    const wants = Array.from({ length: 12 }, (_, i) => ({
      kind: "thing" as const,
      x: 150,
      y: 40 + i * 30,
      w: 60,
      side: 10,
    }));
    const out = fitLabels(wants, room, [], 8);
    expect(out.filter(Boolean).length).toBe(8);
    expect(out.slice(0, 8).every(Boolean)).toBe(true);
    expect(out.slice(8).every((b) => b === null)).toBe(true);
    expect(fitLabels(wants, room, [], 1).filter(Boolean).length).toBe(1);
  });

  it("keeps an area label off a hub dot: it moves, and still shows", () => {
    const w = { kind: "area" as const, x: 400, y: 200, w: 80, side: 0 };
    const dot = { x: 400, y: 200, r: 6, hard: true };
    const [b] = fitLabels([w], room, [dot]);
    expect(b).not.toBeNull();
    if (b) {
      const nx = Math.min(Math.max(dot.x, b.x), b.x + b.w);
      const ny = Math.min(Math.max(dot.y, b.y), b.y + b.h);
      expect((nx - dot.x) ** 2 + (ny - dot.y) ** 2).toBeGreaterThanOrEqual((dot.r + 2) ** 2);
    }
  });
});

describe("thingLabelShown (M6)", () => {
  const at = (filt: number, sel: number, area: number, thing: number, selThing = -1) =>
    thingLabelShown({ filt, sel, area, selThing, thing });

  it("wants no thing label at rest: only the areas are named", () => {
    for (let area = 0; area < 6; area++) expect(at(-1, -1, area, area * 3)).toBe(false);
  });

  it("with area 2 chosen, wants the things of area 2 only", () => {
    expect(at(2, -1, 2, 7)).toBe(true);
    expect(at(2, -1, 1, 4)).toBe(false);
    expect(at(2, -1, 3, 9)).toBe(false);
  });

  it("with a dot selected, wants its own thing only", () => {
    expect(at(-1, 40, 2, 7, 7)).toBe(true);
    expect(at(-1, 40, 2, 8, 7)).toBe(false);
    expect(at(2, 40, 2, 8, 7)).toBe(false);
  });
});

describe("no label on a dot (M5)", () => {
  it("starts a thing label clear of its ball", () => {
    const [b] = fitLabels([{ kind: "thing", x: 500, y: 300, w: 80, side: 40 }], room, []);
    expect(b).not.toBeNull();
    const box = b as Box;
    expect(box.x >= 546 || box.x + box.w <= 454).toBe(true);
  });

  it("in a field of 50 small dots and 6 balls, no box meets any of them", () => {
    let seed = 7;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const small: Dot[] = Array.from({ length: 50 }, () => ({
      x: 120 + rnd() * 560,
      y: 40 + rnd() * 440,
      r: 1 + rnd() * 4,
    }));
    const balls: Dot[] = Array.from({ length: 6 }, (_, i) => ({
      x: 180 + i * 90,
      y: 120 + (i % 3) * 120,
      r: 20 + i * 3,
      hard: true,
    }));
    const wants = [
      ...balls.map((b) => ({ kind: "thing" as const, x: b.x, y: b.y, w: 70, side: b.r })),
      { kind: "area" as const, x: 300, y: 200, w: 90, side: 0 },
      { kind: "area" as const, x: 520, y: 360, w: 90, side: 0 },
    ];
    const out = fitLabels(wants, room, [...small, ...balls]);
    const things = out.slice(0, 6).filter((b): b is Box => b !== null);
    expect(things.length).toBeGreaterThan(0);
    for (const b of things) for (const d of [...small, ...balls]) expect(onDot(b, d)).toBe(false);
    // An area label stands off every ball; the small bilgi dots do not push it out.
    const areas = out.slice(6);
    expect(areas.every((b) => b !== null)).toBe(true);
    for (const b of areas as Box[]) for (const d of balls) expect(onDot(b, d)).toBe(false);
  });

  it("keeps an area label standing in a dense ring of bilgi dots around its point", () => {
    // The bilgi dots stand on the rim of the area's cluster, where its label is anchored.
    const ring: Dot[] = [];
    for (let i = 0; i < 80; i++) {
      const a = (i / 80) * Math.PI * 2;
      for (const rr of [6, 18, 30])
        ring.push({ x: 400 + Math.cos(a) * rr * 3, y: 240 + Math.sin(a) * rr, r: 3 });
    }
    const [b] = fitLabels([{ kind: "area", x: 400, y: 240, w: 90, side: 0 }], room, ring);
    expect(b).not.toBeNull();
    // A thing label in the same field still keeps off the dots: it hides rather than lie on one.
    const [t] = fitLabels([{ kind: "thing", x: 400, y: 240, w: 60, side: 10 }], room, ring);
    if (t) for (const d of ring) expect(onDot(t, d)).toBe(false);
  });
});

describe("fitLabels, area names always (part 13)", () => {
  it("shows an area name even where every place is on a hub, rather than drop it", () => {
    const w = { kind: "area" as const, x: 400, y: 200, w: 80, side: 0 };
    const dots = Array.from({ length: 60 }, (_, i) => ({
      x: 150 + (i % 12) * 50,
      y: 60 + Math.floor(i / 12) * 50,
      r: 30,
      hard: true,
    }));
    expect(fitLabels([w], room, dots)[0]).not.toBeNull();
  });
});
