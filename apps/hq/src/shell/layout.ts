// The page middle's size and place, in numbers, for tests. The screen gets the same rule from
// src/index.css (--spacing-panel, --spacing-page, the breakpoints and the page-left utility).

export const PANEL = 432;
export const PAGE = 1168;
export const SIDE = 1024;
export const WIDE = 1600;

/** The left edge of the page middle, from 1600 px, open panel or not. Before 1600 it is 0. */
export function pageLeft(width: number): number {
  if (width < WIDE) return 0;
  return Math.max(0, Math.min((width - PAGE) / 2, width - WIDE));
}

/** The page middle's width. From 1024 to 1599 px it narrows by the panel; under that it never does. */
export function middleWidth(width: number, panelOpen: boolean): number {
  if (width >= WIDE) return PAGE;
  if (width >= SIDE && panelOpen) return width - PANEL;
  return Math.min(PAGE, width);
}

/** The panel's left edge, or null when it lies over the page (under 1024 px). */
export function panelLeft(width: number): number | null {
  return width >= SIDE ? width - PANEL : null;
}
