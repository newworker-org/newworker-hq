// A checked identifier (e-mail, IBAN, phone, T.C. number, plate, card number) never leaves in a
// page for a guest, also when a card field or a thing's name holds one (S4 rule 7). The same
// finders as the model's mask, kept equal to the record service's by eval/pii/samples.ornek.json.
//
// The finders want a boundary on each side of a value: no letter or digit may touch it. So two
// values written with no space between them ("0528 123 45 67ornek@example.com") hide each other:
// one is dropped where they overlap, or neither is found at all. The scrub does not lean on those
// boundaries alone:
//   1. It masks every span that any finder marks (findAllSpans), merged where they overlap or
//      touch, not only the spans findIdentifiers keeps.
//   2. It looks for values that touch: at each place p where two characters touch, a value that
//      ends at p when the text is cut there, followed by a value that starts at p (or a run of
//      values, each whole on its own, ending in one that starts there). Both sides must be values,
//      so a long number is not cut into a "card" and its leftover. An IBAN may be in small
//      letters: a small letter is such a place only at an IBAN's head (two letters, two digits) or
//      within an IBAN's length after one, so prose adds no places to look.
//   3. It runs again over the masked text until a pass finds nothing. After MAX_PASSES passes
//      that still find something, the whole text is masked: it fails closed.

import type { prospectPage } from "@hq/contracts";
import type { z } from "zod";
import { findAllSpans, WS_CHARS } from "../model/finders.js";

type Page = z.infer<typeof prospectPage>;

export const MASK = "•••";

/** Passes over one text before it is masked whole. Each pass masks at least one value. */
export const MAX_PASSES = 8;
/** The longest value a finder marks: an e-mail address of 254 characters. */
const LONGEST = 254;
/** Values in a run of touching values, each whole on its own, taken in one pass after the first. */
const LONGEST_RUN = 8;

const WS = new RegExp(`^[${WS_CHARS}]$`, "u");
/** Every kind holds a digit or an @. */
const HINT = /[0-9@]/gu;
/** How a value other than an e-mail ends and begins. */
const END = /^[0-9A-Z]$/u;
const START = /^[0-9A-Z+(]$/u;
/** How an e-mail ends and begins. */
const MAIL_END = /^[\p{L}\p{No}\p{Nl}]$/u;
const MAIL_START = /^[\p{L}\p{N}_.%+-]$/u;
/** An IBAN may be written in small letters: it begins with two letters and two digits, and ends
 * at most IBAN_LONGEST after that head. Only those places are looked at for a small letter, so
 * prose in small letters adds no places to look. */
const IBAN_HEAD = /(?=[A-Za-z]{2}[0-9]{2})/gu;
const SMALL = /^[a-z]$/u;
/** The longest IBAN as written: 34 characters and a white space before each group of 4. */
const IBAN_LONGEST = 42;
/** The finders look this far on each side of a place where two values may touch. */
const WINDOW = LONGEST + 2;

type Span = { start: number; end: number };

const spansOf = (text: string): Span[] =>
  findAllSpans(text).map(({ start, end }) => ({ start, end }));

/** Values that touch another value: see 2. above. Offsets into `text`. */
function touching(text: string): Span[] {
  const hints = [...text.matchAll(HINT)].map((m) => m.index);
  if (hints.length === 0 || (!text.includes("@") && hints.length < 4)) return [];
  const ats = hints.filter((i) => text.charAt(i) === "@");
  const atWithin = (from: number, to: number) => ats.some((i) => i >= from && i < to);
  const heads = [...text.matchAll(IBAN_HEAD)].map((m) => m.index);
  const headSet = new Set(heads);

  // The places where two characters touch and a value may end on the left and begin on the right:
  // every kind but the e-mail ends in a digit or a capital and begins with one (or "+" or "("); an
  // e-mail ends LONGEST at most after its @ and begins at most 64 before it.
  const points: number[] = [];
  let h = 0;
  let k = 0;
  for (let p = 1; p < text.length; p++) {
    const low = text.charCodeAt(p);
    if (low >= 0xdc00 && low <= 0xdfff) continue; // inside one character
    const l = text.charAt(p - 1);
    const r = text.charAt(p);
    if (WS.test(l) || WS.test(r)) continue;
    while (h < hints.length && (hints[h] as number) < p) h++;
    const before = h > 0 ? (hints[h - 1] as number) : -Infinity;
    const after = h < hints.length ? (hints[h] as number) : Infinity;
    if (p - before > LONGEST || after - p >= LONGEST) continue;
    while (k < heads.length && (heads[k] as number) < p) k++;
    const ibanBefore = k > 0 && p - (heads[k - 1] as number) <= IBAN_LONGEST;
    const leftOk =
      END.test(l) ||
      (MAIL_END.test(l) && atWithin(p - LONGEST, p)) ||
      (ibanBefore && SMALL.test(l));
    const rightOk =
      START.test(r) || (MAIL_START.test(r) && atWithin(p, p + 65)) || headSet.has(p);
    if (leftOk && rightOk) points.push(p);
  }
  if (points.length === 0) return [];
  const isPoint = new Set(points);

  // The finders over a window of the text around p, never the whole text: a window starts and ends
  // WINDOW from p, and a span that touches a cut edge of a window is not taken (it is longer than any
  // value, and the cut gave it a boundary the text does not have).
  const endsAt = (p: number): Span[] => {
    const from = Math.max(0, p - WINDOW);
    return spansOf(text.slice(from, p))
      .filter((s) => s.end === p - from && (from === 0 || s.start > 0))
      .map((s) => ({ start: from + s.start, end: p }));
  };
  const startsAt = (p: number): Span[] => {
    const to = Math.min(text.length, p + WINDOW);
    return spansOf(text.slice(p, to))
      .filter((s) => s.start === 0 && (to === text.length || s.end < to - p))
      .map((s) => ({ start: p, end: p + s.end }));
  };

  // The values that start at p and run on, touching, to one that ends where the text lets it.
  const runs = new Map<number, Span[] | null>();
  const runFrom = (p: number, depth: number): Span[] | null => {
    const known = runs.get(p);
    if (known !== undefined) return known;
    // So many whole values in a row: take the run so far; the next pass goes on from its end.
    if (depth >= LONGEST_RUN) return [];
    let found: Span[] | null = startsAt(p);
    if (found.length === 0) {
      found = null;
      for (let q = p + 1; q <= Math.min(text.length - 1, p + LONGEST) && found === null; q++) {
        if (!isPoint.has(q)) continue;
        const whole = spansOf(text.slice(p, q)).some((s) => s.start === 0 && s.end === q - p);
        if (!whole) continue;
        const rest = runFrom(q, depth + 1);
        if (rest !== null) found = [{ start: p, end: q }, ...rest];
      }
    }
    runs.set(p, found);
    return found;
  };

  const out: Span[] = [];
  for (const p of points) {
    const left = endsAt(p);
    if (left.length === 0) continue;
    const right = runFrom(p, 0);
    if (right !== null) out.push(...left, ...right);
  }
  return out;
}

/** Every span to mask in `text`, sorted, merged where they overlap or touch. */
function spansToMask(text: string): Span[] {
  const all = [...spansOf(text), ...touching(text)].sort((a, b) => a.start - b.start);
  const merged: Span[] = [];
  for (const s of all) {
    const last = merged[merged.length - 1];
    if (last && s.start <= last.end) last.end = Math.max(last.end, s.end);
    else merged.push({ ...s });
  }
  return merged;
}

/** The text with every identifier replaced by the mask, also identifiers that touch. */
export function scrub(text: string): string {
  let out = text;
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const spans = spansToMask(out);
    if (spans.length === 0) return out;
    let next = "";
    let at = 0;
    for (const s of spans) {
      next += out.slice(at, s.start) + MASK;
      at = s.end;
    }
    out = next + out.slice(at);
  }
  return spansToMask(out).length === 0 ? out : MASK;
}

/**
 * Masks every string of a page that holds words: the report's lines, the card's title, tags,
 * labels and values, the Brain's, the areas' and the things' names, and the holes' labels. Ids,
 * dates, colours and codes hold none and stay as they are. Changes the page and answers how many
 * strings changed (for the log: a number only, never a text).
 */
export function scrubPage(page: Page): number {
  let changed = 0;
  const one = (text: string): string => {
    const clean = scrub(text);
    if (clean !== text) changed++;
    return clean;
  };
  const line = (l: { text: string }) => {
    l.text = one(l.text);
  };
  if (page.report) {
    const b = page.report.body;
    line(b.lead);
    for (const list of [b.notable, b.people, b.changed, b.gaps, b.next]) list.forEach(line);
  }
  if (page.card) {
    if (page.card.title !== null) page.card.title = one(page.card.title);
    page.card.tags = page.card.tags.map(one);
    for (const g of page.card.groups) {
      for (const f of g.fields) {
        f.label = one(f.label);
        if (f.value !== null) f.value = one(f.value);
      }
    }
  }
  page.map.brain.name = one(page.map.brain.name);
  page.map.brain.slug = one(page.map.brain.slug);
  for (const s of page.map.sections) s.name = one(s.name);
  for (const t of page.map.things) t.name = one(t.name);
  for (const h of page.map.holes) h.label = one(h.label);
  return changed;
}
