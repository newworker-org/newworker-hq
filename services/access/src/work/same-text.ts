// One origin for one text (task R1.2, backlog P1-14; contract list 3 line 6, migration 0054). Pure: no database.
//
// One press release on two news sites is one source, not two: the second page repeats the first one's text. Two pages
// are one origin when most of each page's runs of words stand in the other: the shorter page's, and the longer page's
// too, so a long page that holds several texts (a digest, an archive) is never one origin with each of them. Runs of
// words, not whole passages: two sites cut the same text into passages at other places, and each puts its own words
// around it.

import { fold, latin } from "./fold.js";

/** How many words make one run. Long enough that two pages that only share a subject never share many runs. */
export const RUN_WORDS = 8;
/** At least this share of each page's runs stand in the other page: one origin. */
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

/**
 * The smaller of the two pages' shares of runs that stand in the other page: the longer page's share, as it is never
 * more than the shorter's. 0 when a page is too short to tell.
 */
export function sharedShare(a: Set<string>, b: Set<string>): number {
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  if (small.size < MIN_RUNS) return 0;
  let shared = 0;
  for (const r of small) if (big.has(r)) shared += 1;
  return shared / big.size;
}

/** Whether two pages, given by their runs (runsOf), are one origin: one text under two addresses. */
export function oneOriginRuns(a: Set<string>, b: Set<string>): boolean {
  return sharedShare(a, b) >= SAME_SHARE;
}

/** Whether two pages, given by their passages, are one origin. */
export function oneOrigin(a: readonly string[], b: readonly string[]): boolean {
  return oneOriginRuns(runsOf(a), runsOf(b));
}

const hostOf = (h: string | null) => (h === null ? null : h.toLowerCase().replace(/^www\./, ""));

/** Whether two pages are of one site (one outlet): never a second source for each other. Null: not known. */
export function sameSite(a: string | null, b: string | null): boolean {
  const x = hostOf(a);
  return x !== null && x !== "" && x === hostOf(b);
}

/**
 * Whether two pages are compared by text at all: only pages of two sites (outlets). Two pages of one site share its
 * own words (a cookie line, a related-news block) and are one outlet anyway (sameSite); one address is one source already.
 * A host is compared without "www.". Null: no address known, never compared.
 */
export function twoOutlets(a: string | null, b: string | null): boolean {
  const x = hostOf(a);
  const y = hostOf(b);
  return x !== null && y !== null && x !== "" && x !== y;
}
