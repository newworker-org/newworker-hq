// Task P11: a question that needs two or three places is split into its parts, and each part is searched on its own.
// Pure code, no database, no model. The share of the 20 passages that go to the model is fixed here and in
// config/search.yaml (question_split_whole): 8 for the whole question, the rest split evenly between the parts.
// It is never tuned on an exam: if the split fails its measure it is dropped, not retuned.

import type { PacketPassage } from "../data/passages.js";
import type { Sorted } from "./answerer.js";
import { PASSAGES_ANSWERED } from "./passages.js";

/** How many of the 20 come from the whole question's own list. Fixed (config/search.yaml says the same, the loader checks). */
export const SPLIT_WHOLE = 8;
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
  if (parts.some((p) => longWords(p).length < 2)) return null;
  if (new Set(parts.map((p) => p.toLowerCase())).size !== parts.length) return null;
  return parts;
}

/** The places each part gets: the 20 less the whole question's 8, split evenly (2 parts: 6, 6; 3 parts: 4, 4, 4). */
export function partShares(parts: number, total = PASSAGES_ANSWERED): number[] {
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
