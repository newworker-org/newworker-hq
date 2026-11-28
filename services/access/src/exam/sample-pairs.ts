// The sample for "same thing matched" (spec section 7, attack must-fix 10, E6). Code draws 50
// pairs from a seed: every hard-key merge up to 20, 15 suggestions, and the rest near-name pairs
// the engine kept apart. A person says for each pair: same, different or not sure. The engine's
// call (merged, suggested, apart) is in the manifest only, so the person is not led by it.
// Right means the engine's call agrees with the person. One wrong hard-key merge fails the number.

import { rngOf, shuffled, sortedBy } from "./random.js";

export const PAIRS_TOTAL = 50;
export const PAIRS_MERGES = 20;
export const PAIRS_SUGGESTIONS = 15;

export type Call = "merged" | "suggested" | "apart";
export type PairCandidate = { a: string; b: string };
export type PairItem = { item: string; a: string; b: string; call: Call };

const key = (p: PairCandidate) => (p.a < p.b ? `${p.a}|${p.b}` : `${p.b}|${p.a}`);

export function drawPairs(
  pool: { merged: PairCandidate[]; suggested: PairCandidate[]; apart: PairCandidate[] },
  seed: number,
): PairItem[] {
  const rng = rngOf(seed);
  const pick = (list: PairCandidate[], n: number) =>
    shuffled(sortedBy(list, key), rng).slice(0, Math.max(0, n));
  const merged = pick(pool.merged, PAIRS_MERGES);
  const suggested = pick(pool.suggested, PAIRS_SUGGESTIONS);
  const apart = pick(pool.apart, PAIRS_TOTAL - merged.length - suggested.length);
  const all = [
    ...merged.map((p) => ({ ...p, call: "merged" as const })),
    ...suggested.map((p) => ({ ...p, call: "suggested" as const })),
    ...apart.map((p) => ({ ...p, call: "apart" as const })),
  ];
  return shuffled(all, rng).map((p, i) => ({ ...p, item: `p${String(i + 1).padStart(2, "0")}` }));
}

export type PairAnswer = "same" | "different" | "not_sure";

export type PairResult = {
  pairs: number;
  marked: number;
  agree: number;
  /** A merge on a hard key that the person calls two things. */
  wrongMerges: number;
  byCall: Record<Call, { n: number; agree: number }>;
};

/** Whether the engine's call agrees with the person's answer. "Not sure" agrees with nothing. */
export const agrees = (call: Call, answer: PairAnswer) =>
  (call !== "apart" && answer === "same") || (call === "apart" && answer === "different");

export function scorePairs(items: { call: Call; answer: PairAnswer | null }[]): PairResult {
  const out: PairResult = {
    pairs: items.length,
    marked: 0,
    agree: 0,
    wrongMerges: 0,
    byCall: {
      merged: { n: 0, agree: 0 },
      suggested: { n: 0, agree: 0 },
      apart: { n: 0, agree: 0 },
    },
  };
  for (const it of items) {
    if (it.answer === null) continue;
    out.marked += 1;
    out.byCall[it.call].n += 1;
    if (agrees(it.call, it.answer)) {
      out.agree += 1;
      out.byCall[it.call].agree += 1;
    }
    if (it.call === "merged" && it.answer === "different") out.wrongMerges += 1;
  }
  return out;
}
