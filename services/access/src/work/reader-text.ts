// The Reader's checks done by code, with no model and no database (task E2). Pure functions.
// The model's quote is only a claim until code finds it in the passage here.

import type { PassageRow } from "../data/index.js";

export const BATCH_WORDS = 3000;
/** A batch may run over its size to reach a page or heading border, but never past this. */
export const BATCH_HARD_WORDS = 4500;
export const MIN_QUOTE_WORDS = 5;

const QUOTE_MARKS = new Set([
  "'",
  '"',
  "`",
  "´",
  "‘",
  "’",
  "‚",
  "‛",
  "“",
  "”",
  "„",
  "‟",
  "«",
  "»",
  "‹",
  "›",
  "ʼ",
]);
const HYPHENS = new Set(["-", "‐", "‑", "‒"]);
const SOFT_HYPHEN = "­";

/** Turkish lower case: İ becomes i, I becomes ı. */
export const lower = (text: string) => text.toLocaleLowerCase("tr");

export type Normal = { text: string; at: number[] };

/**
 * The text as it is compared: Turkish lower case, one space for any run of white space, no quote
 * marks of any shape, no hyphen at a line break. "at" gives, for each letter kept, where it was
 * in the original text.
 */
export function normal(original: string): Normal {
  const source = original.normalize("NFC");
  let text = "";
  const at: number[] = [];
  const put = (piece: string, index: number) => {
    for (const ch of piece) {
      text += ch;
      at.push(index);
    }
  };
  for (let i = 0; i < source.length; i++) {
    const c = source.charAt(i);
    if (c === SOFT_HYPHEN || QUOTE_MARKS.has(c)) continue;
    if (/\s/u.test(c)) {
      if (text.length > 0 && !text.endsWith(" ")) put(" ", i);
      continue;
    }
    if (HYPHENS.has(c) && /\p{L}$/u.test(text)) {
      // A hyphen, then only blanks up to a line break, then a letter: the word was cut there.
      let j = i + 1;
      while (j < source.length && /[^\S\n\r]/u.test(source.charAt(j))) j++;
      if (j < source.length && /[\n\r]/u.test(source.charAt(j))) {
        while (j < source.length && /\s/u.test(source.charAt(j))) j++;
        if (j < source.length && /\p{L}/u.test(source.charAt(j))) {
          i = j - 1;
          continue;
        }
      }
    }
    put(lower(c), i);
  }
  while (text.endsWith(" ")) {
    text = text.slice(0, -1);
    at.pop();
  }
  return { text, at };
}

/** The words of a text: runs of letters or digits. */
export const wordCount = (text: string) => (text.match(/[\p{L}\p{N}]+/gu) ?? []).length;

export type Found = {
  /** Where the quote starts and ends in the passage's body, in the body's own letters. */
  start: number;
  end: number;
};

/** Every place a quote is found in a passage. Overlaps count. */
export function findAll(passage: string, quote: string): Found[] {
  const p = normal(passage);
  const q = normal(quote).text;
  if (q === "") return [];
  const found: Found[] = [];
  let from = 0;
  for (;;) {
    const i = p.text.indexOf(q, from);
    if (i < 0) break;
    const first = p.at[i] ?? 0;
    const last = p.at[i + q.length - 1] ?? first;
    found.push({ start: first, end: last + 1 });
    from = i + 1;
  }
  return found;
}

/** True when the quote is the whole passage (the text of the passage and no less). */
export function isWholePassage(passage: string, quote: string): boolean {
  return normal(passage).text === normal(quote).text;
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

/** The numbers of a text, each as its digits only: "1.250,50" is "125050". */
export function numbersOf(text: string): string[] {
  const joined = text.replace(/(\d)[\s ](?=\d{3}(?!\d))/g, "$1");
  return (joined.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/[.,]/g, ""));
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

/** A line that reads as a heading: short, no sentence end, not a table row. */
export function looksLikeHeading(line: string): boolean {
  const t = line.trim();
  return t.length > 0 && t.length <= 120 && !/[.!?;:]$/.test(t) && !t.includes(" | ");
}

/**
 * The headings that apply to a quote: the passage's context line (title, headings, a table's
 * header row), and the heading-like lines of the body above the quote. Nearest last.
 */
export function headingsFor(passage: PassageRow, quoteStart: number): string[] {
  const out: string[] = [];
  if (passage.context) out.push(...passage.context.split(" > "));
  for (const line of passage.body.slice(0, quoteStart).split(/\r?\n/)) {
    if (looksLikeHeading(line)) out.push(line.trim());
  }
  return out;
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
