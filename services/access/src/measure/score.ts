// Scoring (task Q1, steps "found" and "used"). Pure.
//
// A fact counts as the source when it is the same id, or when it comes from the same file (the
// same content hash, or the same file name) and its quote holds at least 80 percent of the source
// quote's words. So a set made on one Brain can be scored again on a Brain that was read anew,
// where the ids are new.

import { quoteShare, wordsOf } from "./text.js";

export const SAME_QUOTE = 0.8;

export type Source = { id: string; quote: string; file: string; hash: string | null };
export type Candidate = Source;

export type Match = "id" | "same_file_quote";

/** Two hashes decide when both are there; a title only when one hash is missing (titles are not unique). */
const sameFile = (a: Source, b: Source) =>
  a.hash !== null && b.hash !== null
    ? a.hash === b.hash
    : wordsOf(a.file).join(" ") === wordsOf(b.file).join(" ");

/**
 * "idOnly": the source is a fact of the Brain being scored, so only itself is the source (a
 * longer fact of the same file is another fact). On a Brain read anew the ids are new, so the file
 * and the quote decide: the quotes must hold 80 percent of each other's words, both ways.
 */
export function matches(source: Source, other: Candidate, idOnly = false): Match | null {
  if (source.id === other.id) return "id";
  if (idOnly || !sameFile(source, other)) return null;
  return quoteShare(source.quote, other.quote) >= SAME_QUOTE &&
    quoteShare(other.quote, source.quote) >= SAME_QUOTE
    ? "same_file_quote"
    : null;
}

/** The place (from 1) of the source in a ranked list, with how it matched, or null. */
export function rankOf(
  source: Source,
  ranked: readonly Candidate[],
  idOnly = false,
): { rank: number; how: Match } | null {
  for (const [i, c] of ranked.entries()) {
    const how = matches(source, c, idOnly);
    if (how) return { rank: i + 1, how };
  }
  return null;
}

/** The source in a fetched list: its place there, and again only if the first `max` (what is sent) hold it. */
export function foundIn(
  source: Source,
  fetched: readonly Candidate[],
  max: number,
  idOnly = false,
) {
  const all = rankOf(source, fetched, idOnly);
  return { all, sent: all !== null && all.rank <= max ? all : null };
}

/** Whether a fact named under a Known sentence is the source. Thinking and Not-sure never reach here. */
export const named = (source: Source, knownFacts: readonly Candidate[], idOnly = false) =>
  knownFacts.some((c) => matches(source, c, idOnly) !== null);

export type Tally = { of: number; hit: number };
export type Result = { mode: "own_words" | "reworded"; hit: boolean | null; rank?: number | null };

/** Counts by mode and together. A result with hit null was not scored (the run failed): it is in none. */
export function tally(results: readonly Result[]) {
  const by = (pick: (r: Result) => boolean): Tally => {
    const scored = results.filter((r) => pick(r) && r.hit !== null);
    return { of: scored.length, hit: scored.filter((r) => r.hit).length };
  };
  return {
    own_words: by((r) => r.mode === "own_words"),
    reworded: by((r) => r.mode === "reworded"),
    together: by(() => true),
    not_scored: results.filter((r) => r.hit === null).length,
  };
}

export const share = (t: Tally) => (t.of === 0 ? "none" : `${((100 * t.hit) / t.of).toFixed(1)}%`);
export const say = (name: string, t: Tally) => `${name} ${t.hit} of ${t.of} (${share(t)})`;

/** How many found facts sat at each place: 1, 2 to 3, 4 to 10, 11 to 20, 21 to 40. */
export const RANK_BINS = [
  { name: "1", to: 1 },
  { name: "2-3", to: 3 },
  { name: "4-10", to: 10 },
  { name: "11-20", to: 20 },
  { name: "21-40", to: 40 },
] as const;
export function rankSpread(ranks: readonly number[]): Record<string, number> {
  const out: Record<string, number> = Object.fromEntries(RANK_BINS.map((b) => [b.name, 0]));
  for (const r of ranks) {
    const bin = RANK_BINS.find((b) => r <= b.to);
    if (bin) out[bin.name] = (out[bin.name] ?? 0) + 1;
  }
  return out;
}
