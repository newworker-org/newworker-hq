// Weighted reciprocal rank fusion (Cormack, Clarke and Buettcher, 2009). Several lists, each best first,
// become one. An item's score is the sum, over the lists that hold it, of that list's weight / (k + its rank),
// the first rank being 1. The words keep a weight of their own (config/search.yaml, "word_weight"): the try-out
// found that words at a quarter of the weight of meaning find more than words at an equal weight. Meaning
// lists (the question's and its rewrites') weigh 1 each. This only decides where the lists' items come in.
// Pure: no database, no clock.
//
// Ties (the same score): the item that is higher in the word list first, then higher in the first meaning list.
// An item in one list only is kept (at a word weight of 0 a word-only item scores 0 and comes last).
// With no meaning list, or only empty ones, the word list is given back in its own order, whatever the weight.

export type Via = "words" | "meaning" | "both";
export type Fused = { id: string; via: Via; score: number };

/** The word weight and the constant k of the mix. config/search.yaml sets both for facts and for passages. */
export type Mix = { wordWeight: number; k: number };

/** The mix before the setting was picked: equal weights, k 60. Used when a caller names none. */
export const DEFAULT_MIX: Mix = { wordWeight: 1, k: 60 };
/** The usual constant. A larger k flattens the gain of a high rank. */
export const FUSE_K = DEFAULT_MIX.k;
/** How many of the nearest facts, and of the nearest passages, go into the mix (call: as the try-out's 100). */
export const MEANING_DEPTH = 100;

const ranks = (list: string[]) => {
  const m = new Map<string, number>();
  list.forEach((id, i) => {
    if (!m.has(id)) m.set(id, i + 1);
  });
  return m;
};

/**
 * "words": the word lists (the question's own first, then the rewrites'), each at the word weight.
 * "meaning": one list or several, each at weight 1. A list of ids best first.
 */
export function fuse(
  words: string[] | string[][],
  meaning: string[] | string[][],
  mix: Mix = DEFAULT_MIX,
): Fused[] {
  const wordLists = (Array.isArray(words[0]) ? words : [words]) as string[][];
  const meaningLists = (Array.isArray(meaning[0]) ? meaning : [meaning]) as string[][];
  const w = wordLists.map(ranks);
  const m = meaningLists.map(ranks);
  const { k, wordWeight } = mix;
  const inWords = (id: string) => w.some((r) => r.has(id));
  const inMeaning = (id: string) => m.some((r) => r.has(id));
  const ids = [
    ...new Set([...w.flatMap((r) => [...r.keys()]), ...m.flatMap((r) => [...r.keys()])]),
  ];
  const bestRank = (rs: Map<string, number>[], id: string) =>
    Math.min(...rs.map((r) => r.get(id) ?? Number.POSITIVE_INFINITY));
  const score = (id: string) =>
    w.reduce((s, r) => s + (r.has(id) ? wordWeight / (k + (r.get(id) as number)) : 0), 0) +
    m.reduce((s, r) => s + (r.has(id) ? 1 / (k + (r.get(id) as number)) : 0), 0);
  const out = ids.map<Fused>((id) => ({
    id,
    via: inWords(id) ? (inMeaning(id) ? "both" : "words") : "meaning",
    score: score(id),
  }));
  // No meaning at all: the word list is the answer, in its own order (a weight of 0 must not wipe it out).
  if (!meaningLists.some((l) => l.length > 0)) {
    return out.sort((a, b) => bestRank(w, a.id) - bestRank(w, b.id));
  }
  return out.sort(
    (a, b) =>
      b.score - a.score ||
      bestRank(w, a.id) - bestRank(w, b.id) ||
      bestRank(m, a.id) - bestRank(m, b.id),
  );
}
