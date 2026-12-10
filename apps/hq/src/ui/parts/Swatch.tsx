// A Brain's colour square: beside its name in the bar, the picker, the Ekle panel, the drop layer
// and every window's head (design/README.md 11.1). One of data-1 to 6.

export type Colour = 1 | 2 | 3 | 4 | 5 | 6;

const BG: Record<Colour, string> = {
  1: "bg-data-1",
  2: "bg-data-2",
  3: "bg-data-3",
  4: "bg-data-4",
  5: "bg-data-5",
  6: "bg-data-6",
};

/** The 2 px Brain line under the bar, in the same colour. */
export const LINE_BG = BG;

export function Swatch({ colour, className = "" }: { colour: Colour; className?: string }) {
  return (
    <i aria-hidden="true" className={`block size-square flex-none ${BG[colour]} ${className}`} />
  );
}

/** Until a Brain has a stored colour, a fixed rule on its id picks it (11.1). */
export function colourOf(id: string): Colour {
  let sum = 0;
  for (const ch of id) sum = (sum * 31 + ch.charCodeAt(0)) % 9973;
  return ((sum % 6) + 1) as Colour;
}
