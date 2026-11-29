// Reciprocal rank fusion (Cormack, Clarke and Buettcher, 2009): a word list and a meaning list, each best first,
// become one list. An item's score is the sum, over the lists that hold it, of 1 / (k + its rank), the first
// rank being 1. The words keep their own order (R7 for facts, the passage score for passages); this only
// decides where the meaning list's items come in. Pure: no database, no clock.
//
// Ties (the same score): the item that is higher in the word list first, then higher in the meaning list.
// An item in one list only is kept. A meaning list that is empty gives the word list back, in its own order.

export type Via = "words" | "meaning" | "both";
export type Fused = { id: string; via: Via; score: number };

/** The usual constant. A larger k flattens the gain of a high rank. */
export const FUSE_K = 60;
/** How many of the nearest facts, and of the nearest passages, go into the mix (call). */
export const MEANING_DEPTH = 50;

export function fuse(words: string[], meaning: string[], k: number = FUSE_K): Fused[] {
  const w = new Map<string, number>();
  words.forEach((id, i) => {
    if (!w.has(id)) w.set(id, i + 1);
  });
  const m = new Map<string, number>();
  meaning.forEach((id, i) => {
    if (!m.has(id)) m.set(id, i + 1);
  });
  const ids = [...new Set([...w.keys(), ...m.keys()])];
  const score = (id: string) =>
    (w.has(id) ? 1 / (k + (w.get(id) as number)) : 0) +
    (m.has(id) ? 1 / (k + (m.get(id) as number)) : 0);
  const out = ids.map<Fused>((id) => ({
    id,
    via: w.has(id) ? (m.has(id) ? "both" : "words") : "meaning",
    score: score(id),
  }));
  const wordRank = (id: string) => w.get(id) ?? Number.POSITIVE_INFINITY;
  const meaningRank = (id: string) => m.get(id) ?? Number.POSITIVE_INFINITY;
  return out.sort(
    (a, b) =>
      b.score - a.score || wordRank(a.id) - wordRank(b.id) || meaningRank(a.id) - meaningRank(b.id),
  );
}
