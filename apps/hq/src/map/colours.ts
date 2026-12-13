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

/**
 * The colour of each area as the Map gives it (place.ts, SW5): the six largest (facts and holes together; on a tie,
 * the earlier pos) take data colours 1 to 6, every smaller one the rest's grey (7). Read from GET map's sections, so a
 * screen outside the Map (Ekle's Sonuç) shows an area in the colour the Map will light it in.
 */
export function areaColours(
  sections: readonly { code: string; name: string; pos: number; claims: number; holes: number }[],
): Map<string, { name: string; colour: number }> {
  const bySize = sections
    .map((s, i) => ({ s, i }))
    .sort(
      (a, b) => b.s.claims + b.s.holes - (a.s.claims + a.s.holes) || a.s.pos - b.s.pos || a.i - b.i,
    );
  return new Map(
    bySize.map(({ s }, rank) => [s.code, { name: s.name, colour: rank < 6 ? rank + 1 : 7 }]),
  );
}
