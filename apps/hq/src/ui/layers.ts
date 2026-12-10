// The eight layers of the screen, bottom to top (design/README.md section 11.1). Named once, here.
// A part stands on one of these and on no other z-index. The numbers sit above the small z-1 to z-5
// that pages use inside themselves today (task 4.3 moves those onto this list).

export const LAYER = {
  /** The page in its box. */
  page: "z-0",
  /** Floating panels and sheets: over the page, which does not move. */
  float: "z-10",
  /** Windows: chat, job, report. */
  window: "z-20",
  /** The strip, grown upward over the page. */
  strip: "z-30",
  /** Menus and pickers, over any window. */
  menu: "z-40",
  /** The drop layer, while files are dragged over the window. */
  drop: "z-50",
  /** A dialog and its scrim, the one part that dims the page. */
  dialog: "z-60",
  /** Toasts, over everything, bottom left above the strip. */
  toast: "z-70",
} as const;

export type Layer = keyof typeof LAYER;

/** The order, bottom to top. */
export const LAYERS: Layer[] = Object.keys(LAYER) as Layer[];
