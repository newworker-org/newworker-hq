// Source text in an answer (tasks S1b, A6). Pure. The best passages go to the answer model WHOLE,
// each as one `search_result` block of sentence-sized text blocks, with citations on. A Known
// sentence rests on a citation: the model names a block range, and the text of it must be found
// word for word in our passage by the one quote finder the Reader and the Checker use. The quote
// that is stored is cut from our passage, never the model's copy.

import type { PacketFact } from "../data/answer.js";
import type { PacketPassage } from "../data/passages.js";
import { findAll } from "./quote.js";

/** How many passages go to the answer model (call: the control thread). */
export const PASSAGES_ANSWERED = 20;

/** A passage as the model saw it: its place among the blocks sent and its text, whole. */
export type SentPassage = {
  /** 0-based place among the search results of the request: what a citation names. */
  index: number;
  id: string;
  /** The block's title: the file name and the document's date. */
  title: string;
  /**
   * Task S3: the line of context, shown as the block's title when the search setting asks for it. Never part of the
   * text, never quotable: the quote check reads `body` only, and the number and date check still reads `title`.
   */
  lineTitle?: string;
  /** Task P10: a sibling piece of a table, added after the best 20. Logged apart from the sent ids. */
  extra?: boolean;
  /** Task S20 (m3): the passage before or after one of the best; part of the extras, logged apart from table pieces. */
  neighbour?: boolean;
  /** Task P10: the table's header row, from the context line (may end in "…" when cut). Filled when the count rule is on. */
  header?: string;
  /** Task O1: "issuer: own" or "issuer: another firm (name)", shown after the block title when the switch is on. */
  ownerTag?: string;
  /** The whole text of the passage (NFC). */
  body: string;
  /** The sentence blocks, in order. Each is an exact piece of `body`. */
  blocks: string[];
  /** Every fact of the passage's record: they go in the packet as seen (data/passages.ts). */
  anchors: string[];
  /** Quotes of retired or replaced facts read from this passage. Compared in code, never sent. */
  retired: string[];
  /**
   * Task R19a2 (switch reader_end_dates): quotes of live, checked newer facts that replace something, read from this
   * passage. The part of a retired quote inside one of them is not retired (the same sentence says old and new).
   */
  keep?: string[];
  /** Task R19a2: old quotes of this passage whose "was replaced on" line was sent. They are not retired in the check. */
  told?: string[];
};

/** A quote of a passage must hold at least this many words (call: a lone word proves little). */
export const MIN_QUOTE_WORDS = 3;
/** A block is at least this long: a shorter piece is joined to its neighbour (the try-out's rule). */
export const MIN_BLOCK = 40;

/**
 * Words are the pieces between spaces that hold a letter or a digit: "A.Ş." and "2.500.000" are one
 * word each, a lone dash or quote mark is none, and a mark inside a word (Örnek’in) does not split it.
 */
const wordCount = (text: string) =>
  text.split(/\s+/u).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

/**
 * The text cut into sentence blocks: at a sentence end followed by white space, and at a new line.
 * A piece shorter than MIN_BLOCK is joined to the one before it (the last one too). Every block
 * is an exact piece of the text, so a cited block is exact text of the passage.
 */
export function sentenceBlocks(body: string): string[] {
  const pieces: [number, number][] = [];
  let from = 0;
  for (const m of body.matchAll(/(?<=[.!?])\s+|\n+/gu)) {
    pieces.push([from, m.index]);
    from = m.index + m[0].length;
  }
  pieces.push([from, body.length]);
  const out: [number, number][] = [];
  for (const [a, b] of pieces) {
    if (body.slice(a, b).trim() === "") continue;
    const last = out[out.length - 1];
    if (last && last[1] - last[0] < MIN_BLOCK) last[1] = b;
    else out.push([a, b]);
  }
  const tail = out[out.length - 1];
  const before = out[out.length - 2];
  if (tail && before && tail[1] - tail[0] < MIN_BLOCK) {
    before[1] = tail[1];
    out.pop();
  }
  return out.map(([a, b]) => body.slice(a, b).trim()).filter((t) => t !== "");
}

/** The passages that go to the model: the best PASSAGES_ANSWERED, whole. A passage with no text is left out. */
export function sendPassages(
  found: PacketPassage[],
  max = PASSAGES_ANSWERED,
  startIndex = 0,
): SentPassage[] {
  const out: SentPassage[] = [];
  for (const p of found) {
    if (out.length === max) break;
    const body = p.body.normalize("NFC");
    const blocks = sentenceBlocks(body);
    if (blocks.length === 0) continue;
    out.push({
      index: startIndex + out.length,
      id: p.id,
      title: p.recordDate ? `${p.recordTitle}, ${p.recordDate}` : p.recordTitle,
      body,
      blocks,
      anchors: p.anchors,
      retired: [],
    });
  }
  return out;
}

/** A passage that holds table rows: two or more " | " between cells (the readers join cells with it, one row a line). */
export const isTablePiece = (body: string): boolean => body.split(" | ").length > 2;

/** What a passage's `source` says: its id. A citation names it back and code compares them. */
export const sourceOf = (p: Pick<SentPassage, "id">) => `passage:${p.id}`;

/** The `search_result` block of a passage, citations on. */
export function searchResultBlock(p: SentPassage) {
  return {
    type: "search_result" as const,
    source: sourceOf(p),
    title: p.ownerTag ? `${p.lineTitle ?? p.title} · ${p.ownerTag}` : (p.lineTitle ?? p.title),
    content: p.blocks.map((text) => ({ type: "text" as const, text })),
    citations: { enabled: true },
  };
}

/** What a citation of the reply says that code needs (the SDK's `search_result_location`). */
export type Citation = {
  type: string;
  cited_text?: string;
  search_result_index?: number;
  start_block_index?: number;
  end_block_index?: number;
  source?: string;
};

export type CitedQuote =
  | { ok: true; passage: SentPassage; text: string; start: number; end: number }
  | { ok: false; why: string };

const strip = (t: string) => t.replace(/\s+/gu, "");

/**
 * One citation, checked. Good only when it is a search-result citation of a passage that was sent
 * (place and source agree), its block range is real, and its cited text is found in that passage
 * letter for letter after the one fold (case, white space, quote marks), in at least
 * MIN_QUOTE_WORDS words. When the provider joined two blocks without a space, the text of our own
 * blocks of that range stands in (it is ours, and the same letters). The answer is the text cut
 * from our passage and its place in the body, never the model's copy.
 */
export function citedQuote(sent: readonly SentPassage[], c: Citation): CitedQuote {
  if (c.type !== "search_result_location") {
    return { ok: false, why: `citation not usable: its type is "${c.type}"` };
  }
  const passage = sent[c.search_result_index ?? -1];
  if (!passage) {
    return {
      ok: false,
      why: `citation to a block that was not sent: search result ${c.search_result_index}`,
    };
  }
  if (c.source !== sourceOf(passage)) {
    return {
      ok: false,
      why: `citation to a block that was not sent: its source is not the one of search result ${passage.index}`,
    };
  }
  const from = c.start_block_index ?? -1;
  const to = c.end_block_index ?? -1;
  if (!(from >= 0 && to > from && to <= passage.blocks.length)) {
    return { ok: false, why: `citation to a block that was not sent: blocks ${from} to ${to}` };
  }
  const cited = c.cited_text ?? "";
  let hit = findAll(passage.body, cited)[0];
  if (!hit) {
    const range = passage.blocks.slice(from, to).join(" ");
    if (cited.trim() !== "" && strip(range) === strip(cited)) hit = findAll(passage.body, range)[0];
  }
  if (!hit) {
    return {
      ok: false,
      why: `cited text not found: "${cited.slice(0, 80)}" is not in the passage letter for letter`,
    };
  }
  if (wordCount(hit.text) < MIN_QUOTE_WORDS) {
    return { ok: false, why: `cited text not found: it is shorter than ${MIN_QUOTE_WORDS} words` };
  }
  return { ok: true, passage, text: hit.text, start: hit.start, end: hit.end };
}

/**
 * The fact a quote of a passage names, or null. Facts read from this same passage only. First the
 * fact whose own quote holds the quote (the sentence is that fact's). Else the one fact whose own
 * quote lies inside the quote (the cited block says it and more); two or more of them name none,
 * because a sentence that rests on one of them must not name them all.
 */
export function factHolding<F extends Pick<PacketFact, "id" | "passageId" | "quote">>(
  quote: string,
  facts: Iterable<F>,
  passageId: string,
): F | null {
  const own = [...facts].filter((f) => f.passageId === passageId && f.quote);
  const holds = own.find((f) => findAll(f.quote as string, quote).length > 0);
  if (holds) return holds;
  const inside = own.filter((f) => findAll(quote, f.quote as string).length > 0);
  return inside.length === 1 ? (inside[0] as F) : null;
}

/** What is left of [start, end) when the ranges in `cut` are taken out. A leftover with no letter or digit is dropped. */
function without(
  body: string,
  start: number,
  end: number,
  cut: { start: number; end: number }[],
): { start: number; end: number }[] {
  let pieces = [{ start, end }];
  for (const c of cut) {
    pieces = pieces.flatMap((p) => {
      if (c.end <= p.start || c.start >= p.end) return [p];
      const left = { start: p.start, end: Math.max(p.start, c.start) };
      const right = { start: Math.min(p.end, c.end), end: p.end };
      return [left, right].filter((x) => x.end > x.start);
    });
  }
  return pieces.filter((p) => /[\p{L}\p{N}]/u.test(body.slice(p.start, p.end)));
}

/**
 * The places in the passage of its retired or replaced facts' quotes (old statements). With no `keep` and no `told`
 * (switch reader_end_dates off) this is every place of every retired quote, as it always was. With them: an old
 * quote whose "was replaced" line was sent is left out, and what lies inside a live, checked newer fact's quote is
 * cut out of the rest (task R19a2: the same-sentence rule).
 */
export function retiredPlaces(passage: SentPassage): { start: number; end: number }[] {
  const told = new Set(passage.told ?? []);
  const keep = (passage.keep ?? []).flatMap((k) => findAll(passage.body, k));
  return passage.retired
    .filter((r) => !told.has(r))
    .flatMap((r) => findAll(passage.body, r))
    .flatMap((h) => (keep.length === 0 ? [h] : without(passage.body, h.start, h.end, keep)));
}

/**
 * Whether the quote's place in the passage overlaps the place of a retired or replaced fact's
 * quote, by even one word: an old statement (call: coordinator's ruling).
 */
export function holdsReplacedFact(passage: SentPassage, start: number, end: number): boolean {
  return retiredPlaces(passage).some((h) => h.start < end && h.end > start);
}

/** The body of a passage without the places of its retired or replaced facts' quotes (old statements). */
export function bodyWithoutReplaced(passage: SentPassage): string {
  const cuts = retiredPlaces(passage).sort((a, b) => a.start - b.start);
  let out = "";
  let at = 0;
  for (const c of cuts) {
    if (c.end <= at) continue;
    out += `${passage.body.slice(at, Math.max(at, c.start))} `;
    at = c.end;
  }
  return out + passage.body.slice(at);
}

/**
 * The `message` of the "sent" step (task B2, the short-search alarm): the ids sent, whether search by meaning ran,
 * "asked" (what the Answerer asks for), "visible" (the passages the asker may see), and "short": true when search by
 * meaning ran and fewer than min(asked, visible) were sent. A words-only search is short only by nature, so it is
 * never flagged. "meaning_path" and "index_fallbacks" say how the meaning lists were made.
 */
export function sentMessage(
  ids: string[],
  meaning: boolean,
  found: { visible?: number | null; meaningPath?: string; fallbacks?: number },
  extras: string[] = [],
  neighbours?: string[],
) {
  const visible = found.visible ?? null;
  return {
    passages: ids,
    // Task P10: sibling pieces of a table added after the best 20. Never counted as "found" by the scoreboard.
    extras,
    // Task S20 (m3): only while the switch is on, so the step is main's step with it off.
    ...(neighbours ? { neighbours } : {}),
    meaning,
    asked: PASSAGES_ANSWERED,
    visible,
    short: meaning && visible !== null && ids.length < Math.min(PASSAGES_ANSWERED, visible),
    meaning_path: found.meaningPath ?? null,
    index_fallbacks: found.fallbacks ?? 0,
  };
}
