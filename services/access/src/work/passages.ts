// Source text beside facts in an answer (task S1b). Pure. A passage goes to the model as a window
// of its own text (at most PASSAGE_WINDOW characters, exact text, the stretch that holds most of
// the question's words). A Known sentence that rests on a passage quotes it; the quote must be
// found in the window that was sent, by the one quote finder the Reader and the Checker use.

import type { PacketFact } from "../data/answer.js";
import { PASSAGE_WINDOW, PASSAGES_SENT, type PacketPassage } from "../data/passages.js";
import { fold, unmark } from "./fold.js";
import { findAll } from "./quote.js";

/** A passage as the model saw it: the ref it was given and the exact text that was sent. */
export type SentPassage = {
  ref: string;
  id: string;
  recordTitle: string;
  recordDate: string | null;
  text: string;
  /** The whole text of the passage (NFC), and where the sent window starts in it. */
  body: string;
  offset: number;
  /** The refs of the sent facts that were read from this passage. */
  facts: string[];
  /** Every fact of the passage's record: they go in the packet as seen (see data/passages.ts). */
  anchors: string[];
  /** Quotes of retired or replaced facts read from this passage. Compared in code, never sent. */
  retired: string[];
};

/** A quote of a passage must hold at least this many words (call: a lone word proves little). */
export const MIN_QUOTE_WORDS = 3;

/**
 * Words are the pieces between spaces that hold a letter or a digit: "A.Ş." and "2.500.000" are one
 * word each, a lone dash or quote mark is none, and a mark inside a word (Örnek’in) does not split it.
 */
const wordCount = (text: string) =>
  text.split(/\s+/u).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

/**
 * At most `max` characters of the body, cut at white space, from the start that holds the most of
 * the question's words (a word counts when its first letters, all but the last two, are in the
 * window, with no word border; windows start every 100 characters; the earlier start wins a tie).
 * A body that fits is returned whole. "offset" is where the text starts in the body.
 */
export function windowAt(
  body: string,
  words: string[],
  max = PASSAGE_WINDOW,
): { text: string; offset: number } {
  if (body.length <= max) return { text: body, offset: 0 };
  const stems = [...new Set(words.flatMap((w) => unmark(fold(w)).split(/\s+/)))]
    .filter((w) => w.length > 0)
    .map((w) => w.slice(0, Math.max(3, w.length - 2)));
  const starts = [0];
  for (let s = 100; s < body.length; s += 100) {
    const gap = body.slice(s).search(/\s/u);
    if (gap >= 0 && s + gap + 1 < body.length) starts.push(s + gap + 1);
  }
  let best = { text: "", offset: 0, score: -1 };
  for (const s of starts) {
    let text = body.slice(s, s + max);
    if (s + max < body.length) {
      const cut = text.search(/\s\S*$/u);
      if (cut > 0) text = text.slice(0, cut);
    }
    const lead = text.length - text.trimStart().length;
    text = text.trim();
    const low = fold(text);
    const score = stems.filter((w) => low.includes(w)).length;
    if (score > best.score) best = { text, offset: s + lead, score };
  }
  return { text: best.text, offset: best.offset };
}

export const windowOf = (body: string, words: string[], max = PASSAGE_WINDOW): string =>
  windowAt(body, words, max).text;

/** The passages that go to the model: the best PASSAGES_SENT, each as its window, with refs p1, p2, ... */
export function trimPassages(
  found: PacketPassage[],
  facts: Map<string, PacketFact>,
  words: string[],
): SentPassage[] {
  return found.slice(0, PASSAGES_SENT).map((p, i) => {
    const body = p.body.normalize("NFC");
    const w = windowAt(body, words);
    return {
      ref: `p${i + 1}`,
      id: p.id,
      recordTitle: p.recordTitle,
      recordDate: p.recordDate,
      text: w.text,
      body,
      offset: w.offset,
      facts: [...facts].filter(([, f]) => f.passageId === p.id).map(([ref]) => ref),
      anchors: p.anchors,
      retired: [],
    };
  });
}

/**
 * A quote of a passage, checked. Answers the text cut from the passage (the form the Known
 * sentence keeps, never the model's own copy) and its place in the whole body, or why not. Exact,
 * letter for letter after the fold of quote.ts, in the window that was sent. The words are counted
 * on the cut text, so quote marks cannot make a short quote long enough.
 */
export function passageQuote(
  passage: SentPassage,
  quote: string,
): { ok: true; text: string; start: number; end: number } | { ok: false; why: string } {
  const hit = findAll(passage.text, quote)[0];
  if (!hit) {
    return {
      ok: false,
      why: `passage quote not found: "${quote.slice(0, 80)}" is not in ${passage.ref} letter for letter`,
    };
  }
  if (wordCount(hit.text) < MIN_QUOTE_WORDS) {
    return {
      ok: false,
      why: `passage quote not found: the quote is shorter than ${MIN_QUOTE_WORDS} words`,
    };
  }
  return {
    ok: true,
    text: hit.text,
    start: passage.offset + hit.start,
    end: passage.offset + hit.end,
  };
}

/**
 * Facts first: the first sent fact read from this same passage whose own quote holds this quote,
 * or null. A fact of another passage never takes the sentence over.
 */
export function factHolding(
  quote: string,
  facts: Iterable<PacketFact>,
  passageId: string,
): PacketFact | null {
  for (const f of facts) {
    if (f.passageId === passageId && f.quote && findAll(f.quote, quote).length > 0) return f;
  }
  return null;
}

/**
 * Whether the quote's place in the passage overlaps the place of a retired or replaced fact's
 * quote, by even one word: an old statement (call: coordinator's ruling). The retired quotes are
 * looked up in the whole body, so one that the window edge cuts still counts.
 */
export function holdsReplacedFact(passage: SentPassage, start: number, end: number): boolean {
  return passage.retired.some((r) =>
    findAll(passage.body, r).some((h) => h.start < end && h.end > start),
  );
}
