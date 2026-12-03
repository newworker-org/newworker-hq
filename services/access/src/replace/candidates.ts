// Step (c), the replaced-fact pass: which facts may be compared at all, by code, before any model
// call. Design: reports/r19-replaced-design.md sections 2 to 4. Pure: no database, no model.

import { judgeOwner } from "../links/owner.js";
import { fold } from "../work/fold.js";
import { datesIn } from "../work/reader-text.js";
import type { FactRow, PaperRow, PassageText, RefusalCode } from "./types.js";

const day = (d: string | null): string | null => (d ? d.slice(0, 10) : null);

/** Live, with trust checked or confirmed: the only facts this step reads or writes. */
export const isHeld = (f: FactRow): boolean =>
  f.state === "live" && (f.trust === "checked" || f.trust === "confirmed");

/**
 * The date a fact may be ordered by (trap 8): `true_from` with basis `stated`, or basis `assumed`
 * only when it equals the paper's `doc_date` with basis `stated`. `relative`, `file`, anything else
 * (and an upload or fetch date, which never reaches here): null.
 */
export function orderDate(f: FactRow): string | null {
  const from = day(f.trueFrom);
  if (!from) return null;
  if (f.dateBasis === "stated") return from;
  if (
    f.dateBasis === "assumed" &&
    f.paper.docDateBasis === "stated" &&
    day(f.paper.docDate) === from
  )
    return from;
  return null;
}

/**
 * The trap 8 exception: a date written in the found replacing quote ("1 Mart 2025 tarihinden
 * itibaren"). Null when it holds none, or two different dates (which one would close is not
 * known, call).
 */
export function quoteDate(quote: string): string | null {
  const all = new Set(datesIn(quote).map((d) => d.iso));
  return all.size === 1 ? ([...all][0] as string) : null;
}

/**
 * May these two papers hold an old and a new value of one fact? Stricter than P9's `pairAllowed`
 * (section 2): any unknown side is no (own+unknown too); never other with own; other+other only
 * with a party both name; own+own must share a named party (other than our own names) when both
 * papers name one.
 */
export function replaceOwnerOk(a: PaperRow, b: PaperRow, own: ReadonlySet<string>): boolean {
  const ja = judgeOwner(a.meta, own);
  const jb = judgeOwner(b.meta, own);
  if (ja.owner === "unknown" || jb.owner === "unknown") return false;
  if (ja.owner !== jb.owner) return false;
  if (ja.owner === "other") return jb.parties.some((p) => ja.parties.includes(p));
  // own+own: our own name is on both, so only the other parties (a landlord, a client) count.
  const isOwn = (p: string) => [...own].some((k) => p === k || p.endsWith(` ${k}`));
  const pa = ja.parties.filter((p) => !isOwn(p));
  const pb = jb.parties.filter((p) => !isOwn(p));
  if (pa.length > 0 && pb.length > 0) return pb.some((p) => pa.includes(p));
  return true;
}

const wordsOf = (text: string): Set<string> => new Set(fold(text).match(/\p{L}+/gu) ?? []);

/**
 * How much two statements share. Words are runs of letters after Turkish lower case, so digits
 * and number marks are left out ("55.000 TL'dir" gives "tl" and "dir"). Each word counts once. The
 * share is the words both hold, divided by the word count of the shorter one (so a short statement
 * inside a longer one counts as 1). No words on either side: 0.
 */
export function wordOverlap(a: string, b: string): number {
  const wa = wordsOf(a);
  const wb = wordsOf(b);
  const small = wa.size <= wb.size ? wa : wb;
  const big = small === wa ? wb : wa;
  if (small.size === 0) return 0;
  let both = 0;
  for (const w of small) if (big.has(w)) both++;
  return both / small.size;
}

/** Doc kinds whose facts are never the new side (P9's list, trap 5). */
const BAD_KINDS = new Set(["invoice", "meeting_note", "mail"]);
/** Word starts that tell an old value (trap 7). "idi" only as a whole word. */
const OLD_WORDS = ["eski", "önceki", "evvelki", "önceden", "formerly", "previous", "former"];
const OLD_WHOLE = new Set(["idi", "old"]);
/** Word starts that tell the new value in the same sentence ("eski 40.000 idi; yeni 55.000"). */
const NEW_WORDS = ["yeni", "artık", "itibaren", "itibarıyla", "değiştiril", "değişik", "new"];
/** Word starts that make a paper or passage a draft (trap 2). "taslağ" is "taslak" with an ending. */
const DRAFT_WORDS = ["taslak", "taslağ", "draft", "öneri"];

const hasStart = (text: string, starts: string[], whole: ReadonlySet<string> = new Set()) =>
  [...wordsOf(text)].some((w) => whole.has(w) || starts.some((s) => w.startsWith(s)));

/**
 * Old-value words: in the statement, always; in the quote, only when it holds no new-value word
 * too, since one sentence often carries both the old and the new value and both facts quote it.
 */
export function tellsOldValue(f: FactRow): boolean {
  if (hasStart(f.statement, OLD_WORDS, OLD_WHOLE)) return true;
  return hasStart(f.quote, OLD_WORDS, OLD_WHOLE) && !hasStart(f.quote, NEW_WORDS);
}

/** Draft words in the paper's title or in the passage that holds the fact's quote. */
function draftWords(f: FactRow, passages: PassageText[]): boolean {
  if (hasStart(f.paper.title, DRAFT_WORDS)) return true;
  const own = passages.find((p) => p.id === f.passageId);
  return own ? hasStart(own.body, DRAFT_WORDS) : false;
}

/**
 * Why this fact can never be the new side, or null. The first that applies, in this order. A fact
 * with no order date may still pass when its own quote states one date (trap 8's exception, call);
 * `decide` then reads the date from the quote the model gives.
 */
export function newSideRefusal(f: FactRow, passages: PassageText[]): RefusalCode | null {
  if (!isHeld(f)) return "not_held";
  if (f.replaces !== null || f.trueTo !== null) return "already_marked";
  if (tellsOldValue(f)) return "old_value_words";
  if (f.paper.docKind !== null && BAD_KINDS.has(f.paper.docKind)) return "bad_kind";
  if (f.paper.docKind === "offer") return "offer_paper";
  if (draftWords(f, passages)) return "draft_words";
  if (newSideDate(f) === null) return "no_date";
  return null;
}

/** The new side's date for the candidate filter: its order date, or the one date its quote states. */
export const newSideDate = (f: FactRow): string | null => orderDate(f) ?? quoteDate(f.quote);

const sameView = (a: PaperRow, b: PaperRow): boolean =>
  a.seenLevel === b.seenLevel &&
  a.seenAreas.length === b.seenAreas.length &&
  a.seenAreas.every((x) => b.seenAreas.includes(x));

const norm = (s: string) => fold(s).replace(/\s+/g, " ").trim();
const keysDiffer = (a: FactRow, b: FactRow): boolean =>
  a.keyKind !== null &&
  a.keyKind === b.keyKind &&
  a.keyValue !== null &&
  b.keyValue !== null &&
  norm(a.keyValue) !== norm(b.keyValue);

export type CandidateOpts = { max: number; overlapMin: number; direction: "older" | "newer" };

/**
 * The facts of the pool that `f` may replace (direction "older"), or, for an older paper read after
 * a newer one, the facts that may replace `f` (direction "newer": `f` is the OLD side). Code filters
 * of section 3 step 2, nearest date first, at most `max`. `counts` says how many pool facts each
 * filter dropped; the first filter that fails is the one counted.
 */
export function findCandidates(
  f: FactRow,
  pool: FactRow[],
  own: ReadonlySet<string>,
  opts: CandidateOpts,
): { candidates: FactRow[]; counts: Partial<Record<string, number>> } {
  const counts: Partial<Record<string, number>> = {};
  const drop = (k: string) => {
    counts[k] = (counts[k] ?? 0) + 1;
  };
  const older = opts.direction === "older";
  const kept: { fact: FactRow; date: string }[] = [];
  for (const p of pool) {
    if (p.id === f.id) continue;
    const oldF = older ? p : f;
    const newF = older ? f : p;
    if (f.aboutId === null || p.aboutId !== f.aboutId) drop("other_thing");
    else if (p.section !== f.section) drop("other_section");
    else if (!sameView(p.paper, f.paper)) drop("other_view");
    // Both sides held: in direction "newer" the arriving fact `f` is the old side (review fix).
    else if (!isHeld(p) || !isHeld(f)) drop("not_held");
    else if (oldF.replacedBy || oldF.trueTo !== null) drop("already_replaced");
    else if (!older && newSideRefusal(newF, []) !== null) drop("new_side_refused");
    else if (!replaceOwnerOk(f.paper, p.paper, own)) drop("owner");
    else if (keysDiffer(f, p)) drop("key_differs");
    else if (wordOverlap(f.statement, p.statement) < opts.overlapMin) drop("overlap");
    else {
      const oldDate = orderDate(oldF);
      const newDate = newSideDate(newF);
      if (oldDate === null || newDate === null) drop("no_date");
      else if (!(oldDate < newDate)) drop("not_later");
      else if (oldF.paper.recordId === newF.paper.recordId && !laterPassage(oldF, newF))
        drop("not_later_passage");
      else kept.push({ fact: p, date: older ? oldDate : newDate });
    }
  }
  // Nearest first: the latest old date, or the earliest new date. Then by id, so runs repeat.
  kept.sort((a, b) =>
    a.date === b.date
      ? a.fact.id.localeCompare(b.fact.id)
      : (older ? a.date > b.date : a.date < b.date)
        ? -1
        : 1,
  );
  if (kept.length > opts.max) counts.over_max = kept.length - opts.max;
  return { candidates: kept.slice(0, opts.max).map((k) => k.fact), counts };
}

/** Inside one file (trap 9): the new fact's passage comes strictly after the old one's. */
export const laterPassage = (oldF: FactRow, newF: FactRow): boolean =>
  oldF.passageOrder !== null && newF.passageOrder !== null && newF.passageOrder > oldF.passageOrder;
