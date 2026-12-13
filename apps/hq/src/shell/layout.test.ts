import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  middleWidth,
  PAGE,
  PANEL,
  pageLeft,
  panelLeft,
  RAIL,
  RAIL_PINNED,
  SIDE,
  WIDE,
} from "./layout.js";

const css = readFileSync(join(import.meta.dirname, "..", "index.css"), "utf8");
const px = (name: string) => Number(new RegExp(`${name}:\\s*(\\d+)px;`).exec(css)?.[1]);

describe("the numbers in code are the numbers in index.css", () => {
  it("432, 1168, 72, 1024 and 1672", () => {
    expect([
      px("--spacing-panel"),
      px("--spacing-page"),
      px("--spacing-rail"),
      px("--breakpoint-side"),
      px("--breakpoint-wide"),
    ]).toEqual([PANEL, PAGE, RAIL, SIDE, WIDE]);
  });
  it("the page-left utility is max(0, min((W - rail - page) / 2, W - rail - 1600)), rail being --rail-w when the frame pins it", () => {
    const rule = /@utility page-left \{([^}]*)\}/.exec(css)?.[1]?.replace(/\s+/g, "");
    expect(rule).toBe(
      "margin-left:max(0px,min(calc((100vw-var(--rail-w,var(--spacing-rail))-var(--spacing-page))/2),calc(100vw-var(--rail-w,var(--spacing-rail))-var(--breakpoint-wide)+var(--spacing-rail))));",
    );
  });
  it("the pinned rail is 264 px, as in the rail", () => {
    expect(RAIL_PINNED).toBe(264);
  });
});

describe("from 1672 px the page never moves when the panel opens", () => {
  it.each([
    [1672, 0],
    [1944, 272],
    [2584, 672],
  ])("%i px: left edge %i, width 1168, closed and open", (width, left) => {
    expect(pageLeft(width)).toBe(left);
    expect(middleWidth(width, false)).toBe(1168);
    expect(middleWidth(width, true)).toBe(1168);
    // The panel sits to the right of the page, in the margin, with no overlap (the rail is 72 px).
    expect(RAIL + left + 1168).toBeLessThanOrEqual(width - PANEL);
  });
  it("2584 px is centred in the main area", () => {
    expect(pageLeft(2584)).toBe((2584 - RAIL - 1168) / 2);
  });
  it("the panel's left edge is W - 432", () => {
    expect(panelLeft(1920)).toBe(1488);
  });
});

describe("from 1048 to 1671 px the middle narrows by one step", () => {
  it("1124 px: 1052 closed, 620 open; and 544 at 1048", () => {
    expect(middleWidth(1124, false)).toBe(1052);
    expect(middleWidth(1124, true)).toBe(620);
    expect(middleWidth(1048, true)).toBe(544);
    expect(middleWidth(1671, false)).toBe(1168);
    expect(middleWidth(1671, true)).toBe(1167);
  });
});

describe("under 1024 px the panel lies over the page", () => {
  it("the middle keeps the whole main area and the panel has no column", () => {
    expect(middleWidth(900, true)).toBe(828);
    expect(panelLeft(900)).toBeNull();
  });
});

describe("with the rail pinned (264 px) the middle takes the room that is left", () => {
  // [window, left edge, width with the panel open]; closed it is always 1168 from 1672 px.
  it.each([
    [1692, 0, 996],
    [1744, 0, 1048],
    [1864, 0, 1168],
    [1964, 100, 1168],
    [2604, 586, 1168],
  ])(
    "%i px: left edge %i, 1168 closed, %i open, and the panel never lies on it",
    (width, left, opened) => {
      expect(pageLeft(width, RAIL_PINNED)).toBe(left);
      expect(middleWidth(width, false, RAIL_PINNED)).toBe(1168);
      // Open, it narrows only by what the panel needs: never more, and the left edge stays.
      expect(middleWidth(width, true, RAIL_PINNED)).toBe(opened);
      expect(RAIL_PINNED + left + opened).toBeLessThanOrEqual(width - PANEL);
    },
  );
});
