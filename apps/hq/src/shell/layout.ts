// The page middle's size and place, in numbers, for tests. The screen gets the same rule from
// src/index.css (--spacing-panel, --spacing-page, --spacing-rail, the breakpoints and the page-left
// utility). Since B1a the slim rail (48 px) stands left of the main area from 760 px, so every
// width here is the main area's: the window less the rail.

export const PANEL = 432;
export const PAGE = 1168;
export const RAIL = 48;
/** The rail when it is kept open (Sabit). */
export const RAIL_PINNED = 220;
export const SIDE = 1024;
/** The window width from which the page middle has a fixed place: 1600 of main area and the rail. */
export const WIDE = 1648;

/** The left edge of the page middle, counted from the main area, from 1648 px. Before it is 0. */
export function pageLeft(width: number, rail: number = RAIL): number {
  if (width < WIDE) return 0;
  const main = width - rail;
  // The panel needs 432 beside the page: the middle is centred only while 1168 + 432 fit beside it.
  return Math.max(0, Math.min((main - PAGE) / 2, main - (WIDE - RAIL)));
}

/** The page middle's width. From 1024 to 1647 px it narrows by the panel; under that it never does. */
export function middleWidth(width: number, panelOpen: boolean, rail: number = RAIL): number {
  const main = width - rail;
  const left = pageLeft(width, rail);
  if (width >= SIDE && panelOpen) return Math.min(PAGE, main - PANEL - left);
  return Math.min(PAGE, main - left);
}

/** The panel's left edge, or null when it lies over the page (under 1024 px). */
export function panelLeft(width: number): number | null {
  return width >= SIDE ? width - PANEL : null;
}
