// What must not be left of the original in a look-alike (task B1b). A plain pass over the text, on
// its own: it does not use the scanner of the swap, so it cannot share the swap's blind spots. It
// asks four things of the finished text, links and list numbers and headings included:
//   names   every name of the list, folded, with or without an ending, no apostrophe needed
//           ("Örneknin"); a name of under 5 letters only when a word boundary or an ending follows;
//   numbers every number of the original written with two digits or more, as written (dots, commas
//           and colons are part of it: 1.246, 7,5, 3:16, 3.1.2); also its digits alone (2.300 and
//           2300), and every digit run of 4 or more digits taken apart (call: shorter runs are too
//           common to keep apart, a 2-digit run is in almost every file);
//   years   every year 1900 to 2099 of the original, as a run of digits with a digit boundary;
//   days    every day and month without a year ("5 Nisan"). A date with a year is caught by its year.
// The swap asks `takenBy` too, when it picks a new number, so the two agree on what is taken.

import { flat } from "./flat.js";
import { monthIndex } from "./scan.js";
import type { Variant } from "./swap.js";
import { partsOf } from "./turkish.js";

export type Raw = {
  tokens: Set<string>;
  stripped: Set<string>;
  runs: Set<string>;
  years: Set<number>;
  dm: Set<string>;
};

const TOKEN = /\d+(?:[.,:]\d+)*/g;
const YEAR = /(?<!\d)(?:19|20)\d{2}(?!\d)/g;
const strip = (t: string) => t.replace(/[.,:]/g, "");
const digitsIn = (t: string) => t.replace(/\D/g, "").length;
const MONTHS = [...monthIndex.keys()]
  .filter((n) => n !== "may" && n.length >= 4)
  .sort((a, b) => b.length - a.length)
  .join("|");
const ALL_MONTHS = [...monthIndex.keys()].sort((a, b) => b.length - a.length).join("|");
const MN = `(?:${ALL_MONTHS})\\.?(?![\\p{L}])`;
/** Dates with a year, written in any of the usual ways. Their day and month digits are not numbers of their own: a date is checked by its year. */
const DATES = [
  /(?<!\d)\d{4}[./-]\d{1,2}[./-]\d{1,2}(?!\d)/gu,
  /(?<!\d)\d{1,2}[./-]\d{1,2}[./-]\d{4}(?!\d)/gu,
  new RegExp(`(?<!\\d)\\d{1,2}(?:st|nd|rd|th)?\\.?\\s+${MN},?\\s+\\d{4}(?!\\d)`, "gu"),
  new RegExp(`(?<![\\p{L}])${MN}\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}(?!\\d)`, "gu"),
  new RegExp(`(?<![\\p{L}\\d])${MN}\\s+\\d{4}(?!\\d)`, "gu"),
];
const DM = new RegExp(`(?<!\\d)(\\d{1,2})\\.?\\s+(${MONTHS})(?![\\p{L}])`, "gu");
/** A day and month with no year after them (a date with a year is checked by its year). */
const DM_ALONE = new RegExp(
  `(?<!\\d)(\\d{1,2})\\.?\\s+(${MONTHS})(?![\\p{L}])(?!\\.?,?\\s*(?:19|20)\\d{2})`,
  "gu",
);

/** The text with its dates blanked out (same length), for the number pass. */
export function withoutDates(text: string): string {
  const f = flat(text);
  const chars = [...text];
  const blank = (a: number, b: number) => {
    for (let i = a; i < b; i++) chars[i] = " ";
  };
  for (const re of [...DATES, DM])
    for (const m of f.matchAll(re)) blank(m.index as number, (m.index as number) + m[0].length);
  return chars.join("");
}

export function rawOf(text: string): Raw {
  const raw: Raw = {
    tokens: new Set(),
    stripped: new Set(),
    runs: new Set(),
    years: new Set(),
    dm: new Set(),
  };
  for (const m of withoutDates(text).matchAll(TOKEN)) {
    const t = m[0];
    if (digitsIn(t) >= 2) raw.tokens.add(t);
    if (strip(t).length >= 3) raw.stripped.add(strip(t));
    for (const run of t.split(/[.,:]/)) if (run.length >= 4) raw.runs.add(run);
  }
  for (const m of text.matchAll(YEAR)) raw.years.add(Number(m[0]));
  for (const m of flat(text).matchAll(DM)) {
    const month = monthIndex.get(m[2] as string);
    if (month && Number(m[1]) >= 1 && Number(m[1]) <= 31) raw.dm.add(`${month}-${Number(m[1])}`);
  }
  return raw;
}

/** Whether a number written like this is one the original holds (or holds in digits). */
export function takenBy(raw: Raw, t: string): boolean {
  if (digitsIn(t) < 2) return false;
  if (raw.tokens.has(t)) return true;
  if (strip(t).length >= 3 && raw.stripped.has(strip(t))) return true;
  return t.split(/[.,:]/).some((run) => run.length >= 4 && raw.runs.has(run));
}

export type Leaks = { names: number; numbers: number; years: number; days: number };

/** How many places of the text still hold something of the original. */
export function leaksOf(raw: Raw, variants: Variant[], text: string): Leaks {
  const f = flat(text);
  const fc = f.replace(/\s+/g, " ");
  let names = 0;
  for (const v of variants) {
    if (v.flat.length < 3) continue;
    // The name as written, and as it sits in a link or an address (no space, or hyphens).
    const forms = new Set([v.flat, v.flat.replace(/ /g, ""), v.flat.replace(/ /g, "-")]);
    for (const form of forms) {
      let from = 0;
      for (;;) {
        const at = fc.indexOf(form, from);
        if (at < 0) break;
        from = at + 1;
        if (at > 0 && /[\p{L}\p{N}]/u.test(fc[at - 1] as string)) continue;
        const rest = fc.slice(at + form.length);
        const tail = /^\p{L}+/u.exec(rest)?.[0] ?? "";
        if (form.length >= 5 || tail === "" || partsOf(tail) !== null || /^['’]\p{L}/u.test(rest)) {
          names += 1;
        }
      }
    }
  }
  let numbers = 0;
  for (const m of withoutDates(text).matchAll(TOKEN)) if (takenBy(raw, m[0])) numbers += 1;
  let years = 0;
  for (const m of text.matchAll(YEAR)) if (raw.years.has(Number(m[0]))) years += 1;
  let days = 0;
  for (const m of f.matchAll(DM_ALONE)) {
    const month = monthIndex.get(m[2] as string);
    if (month && raw.dm.has(`${month}-${Number(m[1])}`)) days += 1;
  }
  return { names, numbers, years, days };
}
