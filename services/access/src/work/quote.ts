// The one quote finder, shared by the Reader and the Checker: a quote is found in a passage
// ignoring Turkish case, white space, quote marks of any shape and a hyphen at a line break.
// A hit must start and end at a word border, so a quote can never cut a word in half
// (Turkish puts "not" at the end of the verb).

import { lower as turkishLower } from "./fold.js";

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

/** Turkish lower case: İ becomes i, I becomes ı. The rule is written in fold.ts. */
export const lower = turkishLower;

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

export type Found = {
  /** The found text, cut from the passage in its NFC form (the form the positions count in). */
  text: string;
  /** Where the quote starts and ends in the passage's body, in the body's own letters. */
  start: number;
  end: number;
};

/** Every place a quote is found in a passage. Overlaps count. */
export function findAll(passage: string, quote: string): Found[] {
  const nfc = passage.normalize("NFC");
  const p = normal(nfc);
  const q = normal(quote).text;
  if (q === "") return [];
  const found: Found[] = [];
  let from = 0;
  for (;;) {
    const i = p.text.indexOf(q, from);
    if (i < 0) break;
    from = i + 1;
    const before = p.text.charAt(i - 1);
    const after = p.text.charAt(i + q.length);
    if (/[\p{L}\p{N}]/u.test(before) || /[\p{L}\p{N}]/u.test(after)) continue;
    // A mark or a sign inside a number is no border: "250.000" from "1.250.000", "50" from
    // "12,50", "5" from "-5".
    const digit = /\p{N}/u;
    const first = q.charAt(0);
    const last = q.charAt(q.length - 1);
    if (digit.test(first) && /[-\u2212]/.test(before)) continue;
    if (digit.test(first) && /[.,]/.test(before) && digit.test(p.text.charAt(i - 2))) continue;
    // A thousands space: "250 000" from "1 250 000".
    if (/^\d{3}(?!\d)/.test(q) && before === " " && digit.test(p.text.charAt(i - 2))) continue;
    if (digit.test(last) && /^ \d{3}(?!\d)/.test(p.text.slice(i + q.length))) continue;
    if (digit.test(last) && /[.,]/.test(after) && digit.test(p.text.charAt(i + q.length + 1)))
      continue;
    const start = p.at[i] ?? 0;
    const end = (p.at[i + q.length - 1] ?? start) + 1;
    found.push({ start, end, text: nfc.slice(start, end) });
  }
  return found;
}
