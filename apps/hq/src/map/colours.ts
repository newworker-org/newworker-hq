// The six data tokens as classes, written out whole so Tailwind finds them.
// An area's colour is its place in pos order: 1 to 6, then again from 1.

export const AREA_BG = [
  "bg-data-1",
  "bg-data-2",
  "bg-data-3",
  "bg-data-4",
  "bg-data-5",
  "bg-data-6",
] as const;
export const AREA_BORDER = [
  "border-data-1",
  "border-data-2",
  "border-data-3",
  "border-data-4",
  "border-data-5",
  "border-data-6",
] as const;
export const AREA_FILL = [
  "fill-data-1",
  "fill-data-2",
  "fill-data-3",
  "fill-data-4",
  "fill-data-5",
  "fill-data-6",
] as const;

/** The class of colour `n` (1 to 6) from one of the lists above. */
export const pick = (list: readonly string[], n: number) => list[(n - 1) % 6] as string;
