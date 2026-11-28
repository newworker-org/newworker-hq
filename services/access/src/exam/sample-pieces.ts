// The sample for "the share the Reader caught" (spec section 7, E6). Code draws 10 text pieces
// from a seed, one from each of 10 sources that the Reader has read, each between 60 and 600
// words. A person reads a piece and lists the facts that should be there; then, against the facts
// the Reader wrote, says for each listed fact whether it was caught.

import { rngOf, shuffled, sortedBy } from "./random.js";

export const PIECES_TOTAL = 10;
export const PIECE_MIN_WORDS = 60;
export const PIECE_MAX_WORDS = 600;

export type PieceCandidate = { passage: string; record: string; words: number };
export type PieceItem = { item: string; passage: string; record: string };

/** One passage from each of up to 10 records, seeded. A passage outside 60 to 600 words is not a candidate. */
export function drawPieces(candidates: PieceCandidate[], seed: number): PieceItem[] {
  const rng = rngOf(seed);
  const fit = sortedBy(
    candidates.filter((c) => c.words >= PIECE_MIN_WORDS && c.words <= PIECE_MAX_WORDS),
    (c) => c.passage,
  );
  const byRecord = new Map<string, PieceCandidate>();
  for (const c of shuffled(fit, rng)) if (!byRecord.has(c.record)) byRecord.set(c.record, c);
  return shuffled(
    sortedBy([...byRecord.values()], (c) => c.passage),
    rng,
  )
    .slice(0, PIECES_TOTAL)
    .map((c, i) => ({
      item: `t${String(i + 1).padStart(2, "0")}`,
      passage: c.passage,
      record: c.record,
    }));
}

export type PieceResult = { pieces: number; done: number; listed: number; caught: number };

export function scorePieces(
  items: { done: boolean; facts: { caught: boolean | null }[] }[],
): PieceResult {
  const out: PieceResult = { pieces: items.length, done: 0, listed: 0, caught: 0 };
  for (const it of items) {
    if (!it.done) continue;
    out.done += 1;
    out.listed += it.facts.length;
    out.caught += it.facts.filter((f) => f.caught === true).length;
  }
  return out;
}
