// Finding what a look-alike must change besides names (task B1b): dates, years, numbers and codes,
// and the places it must leave alone (links, list numbers, section numbers). Pure. One function,
// `scan`, serves both the swap and the check, so the two always agree on what a number or a date is.
//
// How far it goes (call):
//   - dates in these forms are read and written again in the same form: 2027-01-10, 10.01.2027,
//     10/01/2027, "10 Ocak 2027", "10 Jan 2027", "Jan 10, 2027", "Ocak 2027", "10 Ocak" (no year);
//   - a year alone (1900 to 2099) is a year; the swap moves every year and date by the same whole
//     years, so order and lengths of time stay (2019 to 2022 stays three years);
//   - every number is changed when it has two digits or more, or a decimal, or a % or money sign,
//     or a unit word after it (3 gün). A lone digit in plain text ("step 3") stays;
//   - digits inside a code written with letters (SM-2024-001, KVKK6698, x14) are replaced by
//     digits of the same count when the run has two or more;
//   - links and addresses, list numbers at the start of a line and section numbers such as 3.1
//     (also where the text points to them) stay as they are.

import { escapeRe, flat } from "./flat.js";

export type Part = { kind: "day" | "month" | "mname" | "year"; start: number; end: number };
export type Span = {
  kind: "url" | "date" | "monthyear" | "dm" | "year" | "number" | "code" | "dotted" | "time";
  start: number;
  end: number;
  text: string;
  /** For dates: the numbers read. */
  y?: number;
  m?: number;
  d?: number;
  /** For dates: where each part sits inside the span (relative to its start). */
  parts?: Part[];
};

const TR_FULL = [
  "ocak",
  "subat",
  "mart",
  "nisan",
  "mayis",
  "haziran",
  "temmuz",
  "agustos",
  "eylul",
  "ekim",
  "kasim",
  "aralik",
];
const TR_ABBR = [
  "oca",
  "sub",
  "mar",
  "nis",
  "may",
  "haz",
  "tem",
  "agu",
  "eyl",
  "eki",
  "kas",
  "ara",
];
const EN_FULL = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
const EN_ABBR = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
];

export const MONTH_WRITE = {
  tr: {
    full: [
      "Ocak",
      "Şubat",
      "Mart",
      "Nisan",
      "Mayıs",
      "Haziran",
      "Temmuz",
      "Ağustos",
      "Eylül",
      "Ekim",
      "Kasım",
      "Aralık",
    ],
    abbr: ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"],
  },
  en: {
    full: [
      "January",
      "February",
      "March",
      "April",
      "May",
      "June",
      "July",
      "August",
      "September",
      "October",
      "November",
      "December",
    ],
    abbr: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  },
};

/** The month words (folded) with their number: the check reads day and month from them on its own. */
export const monthIndex = new Map<string, number>();
for (const table of [TR_FULL, TR_ABBR, EN_FULL, EN_ABBR]) {
  table.forEach((n, i) => {
    monthIndex.set(n, i + 1);
  });
}
monthIndex.set("sept", 9);
const MONTH = [...monthIndex.keys()]
  .sort((a, b) => b.length - a.length)
  .map(escapeRe)
  .join("|");
const MN = `(${MONTH})\\.?(?![\\p{L}])`;
// Day and month with no year: only whole month names, and never "may" ("5 may be" is not a date).
const MONTH_LONG = [...monthIndex.keys()]
  .filter((n) => (TR_FULL.includes(n) || EN_FULL.includes(n)) && n !== "may")
  .sort((a, b) => b.length - a.length)
  .map(escapeRe)
  .join("|");
const MN_LONG = `(${MONTH_LONG})(?![\\p{L}])`;
const YEAR4 = "((?:19|20)\\d{2})";

/** The kind of month word: language and short or long, from the letters as written. */
export function monthStyle(word: string): { lang: "tr" | "en"; abbr: boolean } {
  const f = flat(word).replace(/\.$/, "");
  const tr = TR_FULL.includes(f) || TR_ABBR.includes(f);
  const en = EN_FULL.includes(f) || EN_ABBR.includes(f) || f === "sept";
  const abbr = TR_ABBR.includes(f) || EN_ABBR.includes(f) || f === "sept";
  const full = TR_FULL.includes(f) || EN_FULL.includes(f);
  return { lang: tr && !en ? "tr" : "en", abbr: abbr && !full };
}

type Pattern = {
  re: RegExp;
  kind: Span["kind"];
  day?: number;
  month?: number;
  mname?: number;
  year?: number;
};
const dates: Pattern[] = [
  {
    re: /(?<![\d.])((?:19|20)\d{2})[./](\d{1,2})[./](\d{1,2})(?![\d])/dgu,
    kind: "date",
    year: 1,
    month: 2,
    day: 3,
  },
  { re: /(?<![\d.-])(\d{4})-(\d{2})-(\d{2})(?![\d])/dgu, kind: "date", year: 1, month: 2, day: 3 },
  {
    re: new RegExp(`(?<![\\d.])(\\d{1,2})([./])(\\d{1,2})\\2${YEAR4}(?![\\d])`, "gdu"),
    kind: "date",
    day: 1,
    month: 3,
    year: 4,
  },
  {
    re: new RegExp(
      `(?<![\\d])(\\d{1,2})(?:st|nd|rd|th)?\\.?\\s+${MN},?\\s+${YEAR4}(?![\\d])`,
      "gdu",
    ),
    kind: "date",
    day: 1,
    mname: 2,
    year: 3,
  },
  {
    re: new RegExp(
      `(?<![\\p{L}])${MN}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+${YEAR4}(?![\\d])`,
      "gdu",
    ),
    kind: "date",
    mname: 1,
    day: 2,
    year: 3,
  },
  {
    re: new RegExp(`(?<![\\p{L}\\d])${MN}\\s+${YEAR4}(?![\\d])`, "gdu"),
    kind: "monthyear",
    mname: 1,
    year: 2,
  },
  { re: new RegExp(`(?<![\\d])(\\d{1,2})\\.?\\s+${MN_LONG}`, "gdu"), kind: "dm", day: 1, mname: 2 },
];

const UNIT = [
  "gun",
  "ay",
  "yil",
  "hafta",
  "saat",
  "dakika",
  "dk",
  "saniye",
  "sn",
  "day",
  "days",
  "week",
  "weeks",
  "month",
  "months",
  "year",
  "years",
  "hour",
  "hours",
  "minute",
  "minutes",
  "second",
  "seconds",
  "tl",
  "usd",
  "eur",
  "try",
  "kisi",
  "people",
  "user",
  "users",
  "dosya",
  "file",
  "files",
  "adet",
  "gb",
  "mb",
  "tb",
  "kb",
  "ms",
  "kat",
  "puan",
  "sayfa",
  "page",
  "pages",
  "madde",
  "slayt",
  "slide",
  "slides",
  "ofis",
  "worker",
  "workers",
  "model",
  "models",
  "sirket",
  "musteri",
  "customer",
  "customers",
];
const CURRENCY = /[₺$€£]/;

const URL_RE =
  /https?:\/\/[^\s<>"')\]]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+|\b(?:[a-z0-9-]+\.)+(?:com|net|org|global|istanbul|tr|io|co|app|dev|ai|info|biz|edu|gov|tv|me|xyz)\b(?:\/[^\s<>"')\]]*)?/giu;

/** The spans of a text to change, left to right, none overlapping. */
export function scan(text: string): Span[] {
  const f = flat(text);
  const taken = new Uint8Array(text.length);
  const free = (a: number, b: number) => {
    for (let i = a; i < b; i++) if (taken[i]) return false;
    return true;
  };
  const mark = (a: number, b: number) => taken.fill(1, a, b);
  const out: Span[] = [];

  // Places that stay as they are, and links (kept as spans so the swap can fix names inside them).
  for (const m of text.matchAll(URL_RE)) {
    const raw = m[0].replace(/[.,;:]+$/, "");
    const start = m.index as number;
    if (!free(start, start + raw.length)) continue;
    mark(start, start + raw.length);
    out.push({ kind: "url", start, end: start + raw.length, text: raw });
  }
  // Clock times (3:16 PM, 25 minutes past is no time): kept as valid times.
  for (const m of f.matchAll(/(?<![\d:.])([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?(?![\d:])/gu)) {
    const start = m.index as number;
    const end = start + m[0].length;
    if (!free(start, end)) continue;
    mark(start, end);
    out.push({ kind: "time", start, end, text: text.slice(start, end) });
  }

  for (const p of dates) {
    p.re.lastIndex = 0;
    for (const m of f.matchAll(p.re)) {
      const start = m.index as number;
      const end = start + m[0].length;
      if (!free(start, end)) continue;
      const idx = (m as RegExpMatchArray & { indices: [number, number][] }).indices;
      const g = (n?: number) => (n === undefined ? null : (m[n] as string));
      const month = p.mname
        ? monthIndex.get((g(p.mname) as string).replace(/\.$/, ""))
        : Number(g(p.month));
      const day = p.day ? Number(g(p.day)) : 1;
      const year = p.year ? Number(g(p.year)) : undefined;
      if (!month || month < 1 || month > 12 || day < 1 || day > 31) continue;
      if (p.kind === "dm" && year === undefined && day > 31) continue;
      if (p.kind === "date" || p.kind === "monthyear") {
        const probe = new Date(Date.UTC(year as number, month - 1, day));
        if (p.kind === "date" && (probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day))
          continue;
      }
      const parts: Part[] = [];
      const add = (kind: Part["kind"], n?: number) => {
        if (n === undefined) return;
        const [a, b] = idx[n] as [number, number];
        parts.push({ kind, start: a - start, end: b - start });
      };
      add("day", p.day);
      add("month", p.month);
      add("mname", p.mname);
      add("year", p.year);
      mark(start, end);
      out.push({
        kind: p.kind,
        start,
        end,
        text: text.slice(start, end),
        y: year,
        m: month,
        d: day,
        parts,
      });
    }
  }

  // Years alone.
  for (const m of f.matchAll(new RegExp(`(?<![\\d])${YEAR4}(?![\\d])`, "gu"))) {
    const start = m.index as number;
    if (!free(start, start + 4)) continue;
    mark(start, start + 4);
    out.push({ kind: "year", start, end: start + 4, text: m[1] as string, y: Number(m[1]) });
  }

  // Numbers.
  for (const m of f.matchAll(/(?<![\p{L}\p{N}_])\d+(?:[.,]\d+)*/gu)) {
    const start = m.index as number;
    const end = start + m[0].length;
    if (!free(start, end)) continue;
    const t = m[0];
    const style = styleOf(t);
    if (style === null) {
      // 3.1.2 and the like: a section or a version. It is changed too (a number of the original may not stay).
      if (t.replace(/\D/g, "").length >= 2) {
        mark(start, end);
        out.push({ kind: "dotted", start, end, text: t });
      }
      continue;
    }
    if (/^0\d+$/.test(t)) {
      // 001, 007: a code with its zeros, not an amount.
      mark(start, end);
      out.push({ kind: "code", start, end, text: t });
      continue;
    }
    const digits = t.replace(/\D/g, "").length;
    const before = text.slice(Math.max(0, start - 2), start);
    const after = f.slice(end, end + 14);
    const pct = /^\s?%/.test(after) || /%\s?$/.test(before);
    const money = CURRENCY.test(before) || CURRENCY.test(text.slice(end, end + 2));
    const unit =
      (/^\s?([a-z]+)/.exec(after)?.[1] ?? "") !== "" &&
      UNIT.includes(/^\s?([a-z]+)/.exec(after)?.[1] as string);
    if (digits < 2 && !pct && !money && !unit) continue;
    mark(start, end);
    out.push({ kind: "number", start, end, text: t });
  }
  // A version or section written after letters (v1.3, SP-1.2 is a dotted number after a hyphen already): changed as a dotted number.
  for (const m of f.matchAll(/(?<=[\p{L}_])\d+(?:[.,]\d+)+/gu)) {
    const start = m.index as number;
    const end = start + m[0].length;
    if (!free(start, end)) continue;
    mark(start, end);
    out.push({ kind: "dotted", start, end, text: text.slice(start, end) });
  }
  // Codes: two digits or more after a letter.
  for (const m of f.matchAll(/(?<=[\p{L}_])\d{2,}/gu)) {
    const start = m.index as number;
    const end = start + m[0].length;
    if (!free(start, end)) continue;
    mark(start, end);
    out.push({ kind: "code", start, end, text: text.slice(start, end) });
  }
  return out.sort((a, b) => a.start - b.start);
}

export type NumStyle = {
  thousand: string | null;
  decimal: string | null;
  decimals: number;
};

/** How a number is written. Null: it is a section or version number (3.1.2), not an amount. */
export function styleOf(t: string): NumStyle | null {
  const seps = t.match(/[.,]/g) ?? [];
  if (seps.length === 0) return { thousand: null, decimal: null, decimals: 0 };
  const groups = t.split(/[.,]/);
  const lastSep = t[t.length - (groups.at(-1) as string).length - 1] as string;
  const allSame = seps.every((s) => s === seps[0]);
  const thousandsLike =
    groups.slice(1).every((g) => g.length === 3) && (groups[0] as string).length <= 3;
  if (seps.length === 1) {
    if (thousandsLike) return { thousand: lastSep, decimal: null, decimals: 0 };
    return { thousand: null, decimal: lastSep, decimals: (groups[1] as string).length };
  }
  if (allSame) return thousandsLike ? { thousand: lastSep, decimal: null, decimals: 0 } : null;
  // Mixed: the last separator is the decimal one, the first is the thousands one.
  const body = groups.slice(1, -1);
  if (!body.every((g) => g.length === 3)) return null;
  return {
    thousand: seps[0] as string,
    decimal: lastSep,
    decimals: (groups.at(-1) as string).length,
  };
}

/** The value of a number as written. */
export function numberValue(t: string, s: NumStyle): number {
  let x = t;
  if (s.thousand) x = x.split(s.thousand).join("");
  if (s.decimal) x = x.replace(s.decimal, ".");
  return Number(x);
}

export type Sets = {
  /** Number texts with two digits or more (a decimal counts its digits too). */
  numbers: Set<string>;
  codes: Set<string>;
  years: Set<number>;
  /** "y-m-d" of full dates, "y-m" of month and year, "m-d" of day and month. */
  dates: Set<string>;
};

export const dateKey = (s: Span): string =>
  s.kind === "date"
    ? `${s.y}-${s.m}-${s.d}`
    : s.kind === "monthyear"
      ? `${s.y}-${s.m}`
      : `${s.m}-${s.d}`;

/** What a text holds, from its spans. The original's sets are the ones no look-alike may hold. */
export function setsOf(spans: Span[]): Sets {
  const sets: Sets = { numbers: new Set(), codes: new Set(), years: new Set(), dates: new Set() };
  for (const s of spans) {
    if (s.kind === "number") {
      if (s.text.replace(/\D/g, "").length >= 2) sets.numbers.add(s.text);
    } else if (s.kind === "code") sets.codes.add(s.text);
    else if (s.kind === "year") sets.years.add(s.y as number);
    else if (s.kind !== "url") {
      sets.dates.add(`${s.kind}:${dateKey(s)}`);
      if (s.kind !== "dm") sets.years.add(s.y as number);
    }
  }
  return sets;
}
