import { readFileSync } from "node:fs";
import { join } from "node:path";
import { COLOR_HEX, type SectionColor } from "@hq/contracts";
import { CORE_SCHEMA, load } from "js-yaml";
import { describe, expect, it } from "vitest";
import { AREA_COLORS, cloudInner, networkInner } from "../../src/deck/cloud.js";

const AREAS = [
  { area: "D", count: 120 },
  { area: "B", count: 110 },
  { area: "N", count: 30 },
  { area: "I", count: 64 },
  { area: "P", count: 25 },
  { area: "Y", count: 18 },
];
const ID = "4a1b2c3d-0000-4000-8000-000000000001";

describe("the cover cloud", () => {
  it("is the same for the same Brain, byte for byte", () => {
    expect(cloudInner(AREAS, { brainId: ID })).toBe(cloudInner(AREAS, { brainId: ID }));
    expect(networkInner(412, { brainId: ID })).toBe(networkInner(412, { brainId: ID }));
  });

  it("does not use Math.random", () => {
    const real = Math.random;
    Math.random = () => {
      throw new Error("Math.random was called");
    };
    try {
      expect(cloudInner(AREAS, { brainId: ID }).length).toBeGreaterThan(1000);
    } finally {
      Math.random = real;
    }
  });

  it("differs for another Brain and for other counts", () => {
    const a = cloudInner(AREAS, { brainId: ID });
    expect(cloudInner(AREAS, { brainId: "4a1b2c3d-0000-4000-8000-000000000002" })).not.toBe(a);
    expect(cloudInner([{ area: "D", count: 20 }, ...AREAS.slice(1)], { brainId: ID })).not.toBe(a);
  });

  it("draws an area in the colour of its token in config/sections.yaml", () => {
    const file = load(readFileSync(join(__dirname, "../../../../config/sections.yaml"), "utf8"), {
      schema: CORE_SCHEMA,
    }) as Record<string, { code: string; color: string }[]>;
    for (const kind of ["company", "own"] as const) {
      const fromFile = Object.fromEntries(
        (file[kind] ?? []).map((s) => [s.code, COLOR_HEX[s.color as SectionColor]]),
      );
      expect(AREA_COLORS[kind]).toEqual(fromFile);
    }
    const out = cloudInner([{ area: "Y", count: 40 }], { brainId: ID });
    expect(out).toContain(AREA_COLORS.company.Y);
    expect(out).not.toContain(AREA_COLORS.company.D);
  });

  it("never draws an area that is ours only, because a deck goes to the prospect", () => {
    const file = load(readFileSync(join(__dirname, "../../../../config/sections.yaml"), "utf8"), {
      schema: CORE_SCHEMA,
    }) as Record<string, { code: string; us_only?: boolean }[]>;
    const ours = (file.company ?? []).filter((s) => s.us_only === true).map((s) => s.code);
    expect(ours).toEqual(["H", "F"]);
    for (const code of ours) {
      expect(cloudInner([{ area: code, count: 40 }], { brainId: ID })).toBe("");
    }
  });

  it("is full: many dots, with the lines fainter than the dots", () => {
    const out = cloudInner(AREAS, { brainId: ID });
    const dots = (out.match(/h0/g) ?? []).length;
    expect(dots).toBeGreaterThan(8000);
    // a small Brain still looks full
    const small = cloudInner(
      AREAS.map((a) => ({ ...a, count: 3 })),
      { brainId: ID },
    );
    expect((small.match(/h0/g) ?? []).length).toBeGreaterThan(6000);
    // every area a deck may show is drawn in its own colour
    const colors: Record<string, string> = AREA_COLORS.company;
    for (const a of AREAS) expect(out).toContain(colors[a.area]);
    // the yellow cloud is dots first
    const y = networkInner(412, { brainId: ID });
    expect((y.match(/<circle/g) ?? []).length).toBeGreaterThan(140);
    expect(out.length).toBeLessThan(300_000);
  });

  it("draws nothing for an area with no things", () => {
    expect(cloudInner([{ area: "D", count: 0 }], { brainId: ID })).toBe("");
  });
});
