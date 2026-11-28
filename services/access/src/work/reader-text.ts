// The Reader's checks done by code, with no model and no database (task E2). Pure functions.
// The model's quote is only a claim until code finds it in the passage here.

import type { PassageRow } from "../data/index.js";
import { type Found, findAll, lower, normal } from "./quote.js";

export { type Found, findAll, lower, normal };

export const BATCH_WORDS = 3000;
/** A batch may run over its size to reach a page or heading border, but never past this. */
export const BATCH_HARD_WORDS = 4500;
export const MIN_QUOTE_WORDS = 5;

/** The words of a text: runs of letters or digits. */
export const wordCount = (text: string) => (text.match(/[\p{L}\p{N}]+/gu) ?? []).length;

const ends = (text: string) => normal(text).text.replace(/[.!?;:\s]+$/u, "");

/** True when the quote is the whole passage, whether or not it keeps the last full stop. */
export function isWholePassage(passage: string, quote: string): boolean {
  return ends(passage) === ends(quote);
}

/** True when the quote is a part of the passage's context line, such as a table's header row. */
export function isContextPart(passage: PassageRow, quote: string): boolean {
  const q = normal(quote).text;
  return (passage.context ?? "").split(" > ").some((part) => normal(part).text === q);
}

/** True when the stretch is one whole line of the body, and that line is a table row. */
export function isTableRow(body: string, found: Found): boolean {
  const before = found.start === 0 || /[\n\r]/.test(body.charAt(found.start - 1));
  const after = found.end >= body.length || /[\n\r]/.test(body.charAt(found.end));
  if (!before || !after) return false;
  return body.slice(found.start, found.end).includes(" | ");
}

// ---------- numbers and dates ----------

const MONTHS: [string, string][] = [
  ["ocak", "01"],
  ["şubat", "02"],
  ["mart", "03"],
  ["nisan", "04"],
  ["mayıs", "05"],
  ["haziran", "06"],
  ["temmuz", "07"],
  ["ağustos", "08"],
  ["eylül", "09"],
  ["ekim", "10"],
  ["kasım", "11"],
  ["aralık", "12"],
];

/**
 * One written number as a value. A group of exactly three digits after a mark is thousands
 * ("1.250", "1,250.000"); anything else after the last mark is a decimal part ("12,50").
 */
function numberValue(token: string): string {
  const parts = token.split(/[.,]/);
  const first = parts[0] ?? "";
  const rest = parts.slice(1);
  if (rest.length === 0) return first;
  if (rest.every((p) => p.length === 3)) return first + rest.join("");
  const decimal = rest[rest.length - 1] ?? "";
  return `${first}${rest.slice(0, -1).join("")}.${decimal}`;
}

/** The numbers of a text, each as its value: "1.250" is "1250", "12,50" is "12.50". */
export function numbersOf(text: string): string[] {
  const joined = text.replace(/(\d)[\s\u00a0](?=\d{3}(?!\d))/g, "$1");
  return (joined.match(/\d+(?:[.,]\d+)*/g) ?? []).map(numberValue);
}

/** The month names a text uses, as their number. A suffix after the name is fine (Mart'ta). */
export function monthsOf(text: string): string[] {
  const words = lower(text).match(/[\p{L}]+/gu) ?? [];
  const out: string[] = [];
  for (const w of words) {
    for (const [name, no] of MONTHS) if (w.startsWith(name)) out.push(no);
  }
  return out;
}

/** The numbers or months of the statement that the evidence (quote and heading) does not hold. */
export function missingFrom(statement: string, evidence: string): string[] {
  const have = new Set(numbersOf(evidence));
  const haveMonths = new Set(monthsOf(evidence));
  const missing: string[] = [];
  for (const n of numbersOf(statement)) if (!have.has(n)) missing.push(n);
  for (const m of monthsOf(statement)) if (!haveMonths.has(m)) missing.push(`ay ${m}`);
  return missing;
}

/** The first full date in a text (day, month, year), as YYYY-MM-DD. Null when it has none. */
export function dateIn(text: string): string | null {
  const t = text.normalize("NFC");
  const iso = /(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/.exec(t);
  const dotted = /(?<!\d)(\d{1,2})[./](\d{1,2})[./](\d{4})(?!\d)/.exec(t);
  const named = /(?<!\d)(\d{1,2})\s+(\p{L}+)\s+(\d{4})(?!\d)/u;
  const pick = (y: string, m: string, d: string) => {
    const day = Number(d);
    const month = Number(m);
    const date = new Date(Date.UTC(Number(y), month - 1, day));
    const ok =
      date.getUTCFullYear() === Number(y) &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day;
    return ok ? `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}` : null;
  };
  if (iso) return pick(iso[1] ?? "", iso[2] ?? "", iso[3] ?? "");
  if (dotted) return pick(dotted[3] ?? "", dotted[2] ?? "", dotted[1] ?? "");
  const words = t.matchAll(new RegExp(named.source, "gu"));
  for (const w of words) {
    const month = MONTHS.find(([name]) => lower(w[2] ?? "").startsWith(name));
    if (month) {
      const date = pick(w[3] ?? "", month[1], w[1] ?? "");
      if (date) return date;
    }
  }
  return null;
}

// ---------- headings ----------

/**
 * The headings that apply to a passage: its context line (title, headings, a table's header row),
 * nearest last. The record service never lets a passage cross a heading, so a line of the body
 * is not a heading and never counts as one.
 */
export function headingsFor(passage: PassageRow): string[] {
  return passage.context ? passage.context.split(" > ") : [];
}

/** The date of the nearest dated heading above a quote, or null. */
export function headingDate(headings: string[]): string | null {
  for (let i = headings.length - 1; i >= 0; i--) {
    const d = dateIn(headings[i] ?? "");
    if (d) return d;
  }
  return null;
}

// ---------- batches ----------

const wordsOf = (p: PassageRow) => wordCount(p.body);

/**
 * Cuts the passages, in order, into batches of about BATCH_WORDS words. A batch closes at a page
 * or heading border (the next passage starts a page, or has another context line), once it has
 * its size. One that would pass BATCH_HARD_WORDS closes at the next passage border.
 */
export function batches(passages: PassageRow[]): PassageRow[][] {
  const out: PassageRow[][] = [];
  let current: PassageRow[] = [];
  let words = 0;
  for (const p of passages) {
    const last = current[current.length - 1];
    if (last) {
      const border = last.page !== p.page || (last.context ?? "") !== (p.context ?? "");
      const size = wordsOf(p);
      if ((words >= BATCH_WORDS && border) || words + size > BATCH_HARD_WORDS) {
        out.push(current);
        current = [];
        words = 0;
      }
    }
    current.push(p);
    words += wordsOf(p);
  }
  if (current.length > 0) out.push(current);
  return out;
}
