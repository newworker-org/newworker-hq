// An area's colour: one of the six data colours of the look (design/README.md 2). Every class is written
// out in full so the stylesheet finds it. Yellow is never used here: a report is finished work.

import { type Colour, colourOf } from "../../ui/parts/Swatch.js";

const BY_NAME: Record<string, Colour> = {
  Operasyon: 1,
  Kimlik: 2,
  Pazar: 3,
  İnsanlar: 4,
  Ağ: 5,
  "Para ve kurallar": 6,
};

export function areaColour(area: string): Colour {
  return BY_NAME[area] ?? colourOf(area);
}

export const BG: Record<Colour, string> = {
  1: "bg-data-1",
  2: "bg-data-2",
  3: "bg-data-3",
  4: "bg-data-4",
  5: "bg-data-5",
  6: "bg-data-6",
};

export const FILL: Record<Colour, string> = {
  1: "fill-data-1",
  2: "fill-data-2",
  3: "fill-data-3",
  4: "fill-data-4",
  5: "fill-data-5",
  6: "fill-data-6",
};

/** A share part with no area takes these in turn. */
export const PLAIN: Colour[] = [3, 1, 2, 5, 6];
