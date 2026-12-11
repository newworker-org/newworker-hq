// One origin for one text (task R1.2, backlog P1-14; contract list 3 line 6, migration 0054). Pure: no database.
//
// One press release on two news sites is one source, not two: the second page repeats the first one's text. Two pages
// are one origin when most of the shorter page's runs of words stand in the longer one too. Runs of words, not whole
// passages: two sites cut the same text into passages at other places, and each puts its own words around it.

import { fold, latin } from "./fold.js";

/** How many words make one run. Long enough that two pages that only share a subject never share many runs. */
export const RUN_WORDS = 8;
/** At least this share of the shorter page's runs stand in the other page: one origin. */
export const SAME_SHARE = 0.6;
/** A page with fewer runs than this is too short to tell apart from a quote: never one origin by its text. */
export const MIN_RUNS = 20;
/** At most this many characters of a page are compared. */
export const MAX_CHARS = 60_000;

/** The runs of words of a page's passages, in folded form. */
export function runsOf(passages: readonly string[]): Set<string> {
  let text = "";
  for (const p of passages) {
    if (text.length >= MAX_CHARS) break;
    text += ` ${p}`;
  }
  const words = latin(fold(text.slice(0, MAX_CHARS)))
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w !== "");
  const runs = new Set<string>();
  for (let i = 0; i + RUN_WORDS <= words.length; i += 1) {
    runs.add(words.slice(i, i + RUN_WORDS).join(" "));
  }
  return runs;
}

/** The share of the shorter page's runs that stand in the other page (0 when a page is too short to tell). */
export function sharedShare(a: Set<string>, b: Set<string>): number {
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  if (small.size < MIN_RUNS) return 0;
  let shared = 0;
  for (const r of small) if (big.has(r)) shared += 1;
  return shared / small.size;
}

/** Whether two pages, given by their passages, are one origin: one text under two addresses. */
export function oneOrigin(a: readonly string[], b: readonly string[]): boolean {
  return sharedShare(runsOf(a), runsOf(b)) >= SAME_SHARE;
}
