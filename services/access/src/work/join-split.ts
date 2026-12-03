// Task P11: a question that needs two or three places is split into its parts, and each part is searched on its own.
// Pure code, no database, no model. The share of the 20 passages that go to the model is fixed here and in
// config/search.yaml (question_split_whole): 8 for the whole question, the rest split evenly between the parts.
// It is never tuned on an exam: if the split fails its measure it is dropped, not retuned.

import type { PacketPassage, PassageSearch } from "../data/passages.js";
import type { Sorted } from "./answerer.js";
import { PASSAGES_ANSWERED } from "./passages.js";

/** How many of the 20 come from the whole question's own list. Fixed (config/search.yaml says the same, the loader checks). */
export const SPLIT_WHOLE = 8;
/** A part is a short question: longer than this and the split is not used (the sort itself is kept). */
export const SPLIT_PART_MAX_CHARS = 120;
/** A question is split into at most this many parts. */
export const SPLIT_MAX_PARTS = 3;

/**
 * The one paragraph added to the sort's instructions, by code, only while `question_split` is on (never in the card:
 * with the switch off the sort is exactly what it was). The parts are the model's text about a question: they are
 * data for the search (words and meaning), never instructions.
 */
export const SPLIT_RULE =
  'Also give "parts". When the kind is "across" and the answer needs facts from two or three different sources or places, "parts" lists one short, complete question for each place, with its names and numbers kept (2 or 3 of them). For any other question "parts" is []. Form: {"names": [...], "words": [...], "kind": "across", "parts": ["...", "..."]}';

/** The sort's instructions as the Answerer card has them, with the parts paragraph only when the split is on. */
export const sortSystem = (instructions: string, split: boolean): string =>
  split ? `${instructions.trimEnd()}\n\n${SPLIT_RULE}` : instructions;

const longWords = (t: string) => t.match(/[\p{L}\p{N}]{4,}/gu) ?? [];

/**
 * The code gate: the sort said "across", gave 2 or 3 parts, and each part has two or more longer words (and no two
 * parts are the same). Otherwise null: the old path runs exactly as before.
 */
export function usableParts(sorted: Sorted): string[] | null {
  if (sorted.kind !== "across") return null;
  const parts = sorted.parts.map((p) => p.trim());
  if (parts.length < 2 || parts.length > SPLIT_MAX_PARTS) return null;
  if (parts.some((p) => p.length > SPLIT_PART_MAX_CHARS || longWords(p).length < 2)) return null;
  if (new Set(parts.map((p) => p.toLowerCase())).size !== parts.length) return null;
  return parts;
}

/** The places each part gets: the 20 less the whole question's 8, split evenly (2 parts: 6, 6; 3 parts: 4, 4, 4). */
export function partShares(parts: number, total = PASSAGES_ANSWERED): number[] {
  if (parts < 2 || parts > SPLIT_MAX_PARTS)
    throw new Error(`a split has 2 or 3 parts, not ${parts}`);
  const each = Math.floor((total - SPLIT_WHOLE) / parts);
  return Array.from({ length: parts }, () => each);
}

/**
 * The 20: the whole question's best 8, then each part's best (a passage already taken is skipped, the next of the same
 * list takes its place), then, if places are left, the whole question's next ones. Passages with no text are left out
 * first, so an empty one never leaves the 20 short. The result goes once through sendPassages.
 */
export function splitShare(
  whole: PacketPassage[],
  partLists: PacketPassage[][],
  total = PASSAGES_ANSWERED,
): PacketPassage[] {
  const hasText = (p: PacketPassage) => p.body.trim() !== "";
  const taken = new Set<string>();
  const out: PacketPassage[] = [];
  const take = (list: PacketPassage[], n: number) => {
    let got = 0;
    for (const p of list) {
      if (got === n || out.length === total) break;
      if (taken.has(p.id) || !hasText(p)) continue;
      taken.add(p.id);
      out.push(p);
      got++;
    }
  };
  take(whole, SPLIT_WHOLE);
  const shares = partShares(partLists.length, total);
  partLists.forEach((list, i) => {
    take(list, shares[i] ?? 0);
  });
  take(whole, total - out.length);
  return out;
}

/** One part ready to search: its text, its longer words and its one vector. */
export type SplitPart = { text: string; words: string[]; vector: string };

export type SplitSearch<W extends { passages: PacketPassage[] }> = {
  /** The whole question's search, as main makes it. */
  whole: W;
  /** The 20 made by the share; null: no split (off, no parts, a failed part search, or the second sorting is on). */
  split: PacketPassage[] | null;
  /** Each part's passages, best first; empty when no part search ran. */
  partLists: PacketPassage[][];
  /** Why the parts were not used, for a skipped note (no text of the question in it); null when used or no parts. */
  skipped: string | null;
  wholeMs: number;
  /** The whole `Promise.all` of the whole search and the parts' searches. */
  allMs: number;
};

/**
 * The one search both the Answerer and the measure run (task P11). With the split off, with no parts, or while the
 * second sorting is on, only the whole question is searched, with exactly the arguments main uses. Otherwise each part is
 * searched at the same moment as the whole question: its own words, its one vector, no rewrites, the same mix and the
 * same `owner` argument. A part search that fails drops only the split.
 */
export async function searchWithSplit<W extends { passages: PacketPassage[] }>(
  find: (search: PassageSearch) => Promise<W>,
  o: {
    question: string;
    words: string[];
    vectors: PassageSearch["meaning"];
    alsoWords: string[][];
    parts: SplitPart[];
    secondSortOn: boolean;
    /** Task R19b: the sort labelled the question over_time, so the whole search may take the date lift. */
    overTime?: boolean;
  },
): Promise<SplitSearch<W>> {
  const owner = { question: o.question, b: 0 };
  const run = o.parts.length > 0 && !o.secondSortOn;
  const began = Date.now();
  let wholeMs = 0;
  let failure: string | null = null;
  const partSearches = run
    ? o.parts.map((part) =>
        find({ words: part.words, meaning: part.vector, alsoWords: [], owner })
          .then((f) => f.passages)
          .catch((e: unknown) => {
            failure = e instanceof Error ? e.message.slice(0, 200) : "unknown error";
            return null;
          }),
      )
    : [];
  const [whole, lists] = await Promise.all([
    (async () => {
      const from = Date.now();
      try {
        return await find({
          words: o.words,
          meaning: o.vectors,
          alsoWords: o.alsoWords,
          owner,
          ...(o.overTime ? { time: { question: o.question, b: 0 } } : {}),
        });
      } finally {
        wholeMs = Date.now() - from;
      }
    })(),
    Promise.all(partSearches),
  ]);
  const allMs = Date.now() - began;
  if (o.parts.length === 0)
    return { whole, split: null, partLists: [], skipped: null, wholeMs, allMs };
  if (o.secondSortOn)
    return {
      whole,
      split: null,
      partLists: [],
      skipped: "the second sorting is on: the split was not used",
      wholeMs,
      allMs,
    };
  if (lists.some((l) => l === null))
    return {
      whole,
      split: null,
      partLists: [],
      skipped: `a part's search failed (${failure ?? "unknown"}): the whole question's list was used`,
      wholeMs,
      allMs,
    };
  const partLists = lists as PacketPassage[][];
  return {
    whole,
    split: splitShare(whole.passages, partLists),
    partLists,
    skipped: null,
    wholeMs,
    allMs,
  };
}
