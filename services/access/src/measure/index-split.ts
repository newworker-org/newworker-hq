// `pnpm engine:index --split` (task I1, point 5): a split of the counts by code, with nobody reading a question.
// For each question: does it hold a word or a number that the look-alike maker changed? The look-alike maker changes
// names, dates and numbers only, so a word of the original record's text that none of its look-alikes holds is a word
// the maker changed (found by comparing the two texts). A question that holds none of those words gives a person
// nothing to tell the original from its look-alike by. Second: does the question hold a long word of its source file's
// name (it names its source)? Found = the right passage in the mix's best 20 and best 100. Counts only are printed
// or written, never a question, a passage or a name.

import { fuse } from "../data/fuse.js";
import { type Tags, UNTAGGED } from "./tags.js";
import { wordsOf } from "./text.js";

/** The words (folded; letters or digits) of the original that no look-alike of it holds. */
export function changedWords(original: string, lookalikes: string[]): Set<string> {
  const kept = new Set(lookalikes.flatMap((t) => wordsOf(t)));
  return new Set(wordsOf(original).filter((w) => !kept.has(w)));
}

/** Whether the question holds one of the words (numbers count by their digits, words by the whole word). */
export const holdsAny = (question: string, words: Set<string>): boolean =>
  wordsOf(question).some((w) => words.has(w));

/** A long word (5 letters or more) of the file's name, without its ending, as words (see wordsOf). */
export const nameWords = (file: string): Set<string> =>
  new Set(
    wordsOf(file.replace(/^.*[\\/]/, "").replace(/\.[A-Za-z0-9]{1,5}$/, "")).filter(
      (w) => [...w].length >= 5,
    ),
  );

export type SplitRow = {
  /** The right passage's place in the mix; null: not in it. */
  mix: number | null;
  scored: boolean;
  changed: boolean;
  namesFile: boolean;
  /** A look-alike of the question's own source sits above the right passage. */
  lookalikeAbove: boolean;
};

export type SplitCounts = {
  scored: number;
  /** All scored questions, for the line beside the two groups. */
  all: { n: number; best20: number; best100: number };
  holds_changed: { n: number; best20: number; best100: number };
  holds_none: { n: number; best20: number; best100: number };
  names_file: { n: number; best20: number; best100: number };
  names_no_file: { n: number; best20: number; best100: number };
  lookalike_above: { all: number; holds_none: number; holds_changed: number };
};

const at = (rows: SplitRow[], f: (r: SplitRow) => boolean) => {
  const xs = rows.filter((r) => r.scored && f(r));
  const w = (n: number) => xs.filter((r) => r.mix !== null && r.mix <= n).length;
  return { n: xs.length, best20: w(20), best100: w(100) };
};

export function splitCounts(rows: SplitRow[]): SplitCounts {
  const above = rows.filter((r) => r.scored && r.lookalikeAbove);
  return {
    scored: rows.filter((r) => r.scored).length,
    all: at(rows, () => true),
    holds_changed: at(rows, (r) => r.changed),
    holds_none: at(rows, (r) => !r.changed),
    names_file: at(rows, (r) => r.namesFile),
    names_no_file: at(rows, (r) => !r.namesFile),
    lookalike_above: {
      all: above.length,
      holds_none: above.filter((r) => !r.changed).length,
      holds_changed: above.filter((r) => r.changed).length,
    },
  };
}

/** The mix's list, and whether a look-alike made from the source record sits above the right passage. */
export function mixRow(
  words: string[],
  meaning: string[],
  mix: { wordWeight: number; k: number },
  source: string | null,
  sourceRecord: string | null,
  recordOf: Map<string, string>,
  tags: { kinds: Tags; madeFrom: Map<string, string> },
): { place: number | null; lookalikeAbove: boolean; ids: string[] } {
  const ids = fuse(words, meaning, mix).map((x) => x.id);
  const place = source === null ? null : ids.indexOf(source) < 0 ? null : ids.indexOf(source) + 1;
  const look = ids.findIndex((p) => {
    const r = recordOf.get(p);
    return (
      r !== undefined &&
      sourceRecord !== null &&
      (tags.kinds.get(r) ?? UNTAGGED) === "look-alike" &&
      tags.madeFrom.get(r) === sourceRecord
    );
  });
  const above = look >= 0 && (place === null || look + 1 < place);
  return { place, lookalikeAbove: above, ids };
}

/** The plain lines a report copies: all questions, then those that name a changed thing, then those that name none. */
export const splitLines = (c: SplitCounts): string[] => {
  const line = (name: string, g: { n: number; best20: number; best100: number }) =>
    `  ${name}: ${g.n} questions, right passage in best 20 ${g.best20}, in best 100 ${g.best100}`;
  return [
    line("all", c.all),
    line("name a changed thing", c.holds_changed),
    line("name none", c.holds_none),
    `  look-alike of the own source above the right passage: ${c.lookalike_above.all} (name none ${c.lookalike_above.holds_none}, name a changed thing ${c.lookalike_above.holds_changed})`,
  ];
};
