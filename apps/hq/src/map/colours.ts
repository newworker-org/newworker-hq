// The six data tokens as classes, written out whole so Tailwind finds them.
// The six largest areas take one data colour each, so no two areas share one (SW5, M5). Colour 7 is
// the quiet grey of every smaller area: the rest, never a seventh data colour.

export const AREA_BG = [
  "bg-data-1",
  "bg-data-2",
  "bg-data-3",
  "bg-data-4",
  "bg-data-5",
  "bg-data-6",
  "bg-grey-5",
] as const;
export const AREA_BORDER = [
  "border-data-1",
  "border-data-2",
  "border-data-3",
  "border-data-4",
  "border-data-5",
  "border-data-6",
  "border-grey-5",
] as const;
export const AREA_FILL = [
  "fill-data-1",
  "fill-data-2",
  "fill-data-3",
  "fill-data-4",
  "fill-data-5",
  "fill-data-6",
  "fill-grey-5",
] as const;

/** The class of colour `n` (1 to 6, or 7 for the rest) from one of the lists above. */
export const pick = (list: readonly string[], n: number) =>
  list[Math.min(Math.max(n, 1), 7) - 1] as string;
