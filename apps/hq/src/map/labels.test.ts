// @vitest-environment node

import { describe, expect, it } from "vitest";
import { type Box, cut, fitLabels, type Room } from "./labels.js";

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

  it("hides the fourth of four labels on one point, never stacks it", () => {
    const w = { kind: "area" as const, x: 400, y: 200, w: 80, side: 0 };
    const out = fitLabels([w, w, w, w], room, []);
    const shown = out.filter((b): b is Box => b !== null);
    expect(shown.length).toBe(3);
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
});
