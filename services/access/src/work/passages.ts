// Source text beside facts in an answer (task S1b). Pure. A passage goes to the model as a window
// of its own text (at most PASSAGE_WINDOW characters, exact text, the stretch that holds most of
// the question's words). A Known sentence that rests on a passage quotes it; the quote must be
// found in the window that was sent, by the one quote finder the Reader and the Checker use.

import type { PacketFact } from "../data/answer.js";
import { PASSAGE_WINDOW, PASSAGES_SENT, type PacketPassage } from "../data/passages.js";
import { fold } from "./fold.js";
import { findAll } from "./quote.js";

/** A passage as the model saw it: the ref it was given and the exact text that was sent. */
export type SentPassage = {
  ref: string;
  id: string;
  recordTitle: string;
  recordDate: string | null;
  text: string;
  /** The refs of the sent facts that were read from this passage. */
  facts: string[];
  /** Every fact of the passage's record: they go in the packet as seen (see data/passages.ts). */
  anchors: string[];
  /** Quotes of retired or replaced facts read from this passage. Compared in code, never sent. */
  retired: string[];
};

/** A quote of a passage must hold at least this many words (call: a lone word proves little). */
export const MIN_QUOTE_WORDS = 3;

const wordCount = (text: string) => text.trim().split(/\s+/u).filter(Boolean).length;

/**
 * At most `max` characters of the body, cut at white space, from the start that holds the most of
 * the question's words (a word counts when its first letters, all but the last two, are in the
 * window; the earlier start wins a tie). A body that fits is returned whole.
 */
export function windowOf(body: string, words: string[], max = PASSAGE_WINDOW): string {
  if (body.length <= max) return body;
  const stems = [...new Set(words.map(fold))]
    .filter((w) => w.length > 0)
    .map((w) => w.slice(0, Math.max(3, w.length - 2)));
  const starts = [0];
  for (let s = 100; s < body.length; s += 100) {
    const gap = body.slice(s).search(/\s/u);
    if (gap >= 0 && s + gap + 1 < body.length) starts.push(s + gap + 1);
  }
  let best = { text: "", score: -1 };
  for (const s of starts) {
    let text = body.slice(s, s + max);
    if (s + max < body.length) {
      const cut = text.search(/\s\S*$/u);
      if (cut > 0) text = text.slice(0, cut);
    }
    text = text.trim();
    const low = fold(text);
    const score = stems.filter((w) => low.includes(w)).length;
    if (score > best.score) best = { text, score };
  }
  return best.text;
}

/** The passages that go to the model: the best PASSAGES_SENT, each as its window, with refs p1, p2, ... */
export function trimPassages(
  found: PacketPassage[],
  facts: Map<string, PacketFact>,
  words: string[],
): SentPassage[] {
  return found.slice(0, PASSAGES_SENT).map((p, i) => ({
    ref: `p${i + 1}`,
    id: p.id,
    recordTitle: p.recordTitle,
    recordDate: p.recordDate,
    text: windowOf(p.body, words),
    facts: [...facts].filter(([, f]) => f.passageId === p.id).map(([ref]) => ref),
    anchors: p.anchors,
    retired: [],
  }));
}

/**
 * A quote of a passage, checked. Answers the text cut from the passage (the form the Known
 * sentence keeps, never the model's own copy), or why not. Exact, letter for letter after the
 * fold of quote.ts, in the window that was sent.
 */
export function passageQuote(
  passage: SentPassage,
  quote: string,
): { ok: true; text: string } | { ok: false; why: string } {
  if (wordCount(quote) < MIN_QUOTE_WORDS) {
    return {
      ok: false,
      why: `passage quote not found: the quote is shorter than ${MIN_QUOTE_WORDS} words`,
    };
  }
  const hit = findAll(passage.text, quote)[0];
  if (!hit) {
    return {
      ok: false,
      why: `passage quote not found: "${quote.slice(0, 80)}" is not in ${passage.ref} letter for letter`,
    };
  }
  return { ok: true, text: hit.text };
}

/** Facts first: the first sent fact whose own quote holds this passage quote, or null. */
export function factHolding(quote: string, facts: Iterable<PacketFact>): PacketFact | null {
  for (const f of facts) {
    if (f.quote && findAll(f.quote, quote).length > 0) return f;
  }
  return null;
}

/**
 * Whether the quote holds the quote of a retired or replaced fact of its passage: an old statement
 * (call: coordinator's ruling). A retired quote of fewer than MIN_QUOTE_WORDS words is not compared.
 */
export function holdsReplacedFact(passage: SentPassage, quote: string): boolean {
  return passage.retired.some(
    (r) => wordCount(r) >= MIN_QUOTE_WORDS && findAll(quote, r).length > 0,
  );
}
