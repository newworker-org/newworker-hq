// Which lines of the Map are lit while a dot is selected. Pure, so it is tested without WebGL.
// A line is [from, to, area, kind]: kind 0 a thing to its bilgi, 1 the centre to a thing (the
// sheaf), 2 and 3 a tie. With a dot selected its bilgi lines and its ties are lit (2), and the
// sheaf is not: zoomed on the selection the centre is far off, and its line would run out of frame.

export type Line = readonly [number, number, number, number];

/** The state of each line with dot `sel` selected: 2 lit, 0 not. */
export function litLines(
  rel: readonly Line[],
  sel: number,
  thingOf: ArrayLike<number>,
  level: ArrayLike<number>,
): Uint8Array {
  // A hub stands for its thing: every line inside the thing is its own.
  const h = level[sel] === 1 ? (thingOf[sel] ?? -1) : -1;
  const out = new Uint8Array(rel.length);
  rel.forEach((r, e) => {
    // The centre selected: the sheaf is its own lines.
    if (r[3] === 1 && sel !== 0) return;
    const hit =
      r[0] === sel || r[1] === sel || (h >= 0 && thingOf[r[0]] === h && thingOf[r[1]] === h);
    out[e] = hit ? 2 : 0;
  });
  return out;
}
