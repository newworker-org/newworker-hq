import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { middleWidth, PAGE, PANEL, pageLeft, panelLeft, RAIL, SIDE, WIDE } from "./layout.js";

const css = readFileSync(join(import.meta.dirname, "..", "index.css"), "utf8");
const px = (name: string) => Number(new RegExp(`${name}:\\s*(\\d+)px;`).exec(css)?.[1]);

describe("the numbers in code are the numbers in index.css", () => {
  it("432, 1168, 48, 1024 and 1648", () => {
    expect([
      px("--spacing-panel"),
      px("--spacing-page"),
      px("--spacing-rail"),
      px("--breakpoint-side"),
      px("--breakpoint-wide"),
    ]).toEqual([PANEL, PAGE, RAIL, SIDE, WIDE]);
  });
  it("the page-left utility is max(0, min((W - rail - page) / 2, W - 1648))", () => {
    const rule = /@utility page-left \{([^}]*)\}/.exec(css)?.[1]?.replace(/\s+/g, "");
    expect(rule).toBe(
      "margin-left:max(0px,min(calc((100vw-var(--spacing-rail)-var(--spacing-page))/2),calc(100vw-var(--breakpoint-wide))));",
    );
  });
});

describe("from 1648 px the page never moves when the panel opens", () => {
  it.each([
    [1648, 0],
    [1920, 272],
    [2560, 672],
  ])("%i px: left edge %i, width 1168, closed and open", (width, left) => {
    expect(pageLeft(width)).toBe(left);
    expect(middleWidth(width, false)).toBe(1168);
    expect(middleWidth(width, true)).toBe(1168);
    // The panel sits to the right of the page, in the margin, with no overlap (the rail is 48 px).
    expect(RAIL + left + 1168).toBeLessThanOrEqual(width - PANEL);
  });
  it("2560 px is centred in the main area", () => {
    expect(pageLeft(2560)).toBe((2560 - RAIL - 1168) / 2);
  });
  it("the panel's left edge is W - 432", () => {
    expect(panelLeft(1920)).toBe(1488);
  });
});

describe("from 1024 to 1647 px the middle narrows by one step", () => {
  it("1100 px: 1052 closed, 620 open; and 544 at 1024", () => {
    expect(middleWidth(1100, false)).toBe(1052);
    expect(middleWidth(1100, true)).toBe(620);
    expect(middleWidth(1024, true)).toBe(544);
    expect(middleWidth(1647, false)).toBe(1168);
    expect(middleWidth(1647, true)).toBe(1167);
  });
});

describe("under 1024 px the panel lies over the page", () => {
  it("the middle keeps the whole main area and the panel has no column", () => {
    expect(middleWidth(900, true)).toBe(852);
    expect(panelLeft(900)).toBeNull();
  });
});
