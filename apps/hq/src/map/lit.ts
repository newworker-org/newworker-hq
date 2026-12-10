// Which lines of the Map are lit while a dot is selected. Pure, so it is tested without WebGL.
// A line is [from, to, area, kind] and is always a real link between two things (links.ts):
// kind 2 inside one area, 3 across areas. With a topic or one of its facts selected, the links of
// that topic are lit (2). The company in the middle lights none (BrainMap keeps the rest look).

export type Line = readonly [number, number, number, number];

/** The state of each line with dot `sel` selected: 2 lit, 0 not. */
export function litLines(
  rel: readonly Line[],
  sel: number,
  thingOf: ArrayLike<number>,
  level: ArrayLike<number>,
): Uint8Array {
  const out = new Uint8Array(rel.length);
  if (level[sel] === 0) return out;
  // A hub or a small dot stands for its thing: the thing's links are its own.
  const h = thingOf[sel] ?? -1;
  rel.forEach((r, e) => {
    const hit =
      r[0] === sel || r[1] === sel || (h >= 0 && (thingOf[r[0]] === h || thingOf[r[1]] === h));
    out[e] = hit ? 2 : 0;
  });
  return out;
}
