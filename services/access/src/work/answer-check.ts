// The Answerer's checks done by code (spec section 5, step 5). Pure: no model, no database.
// A Known sentence passes only when it names one fact (or every fact it counts) and every number,
// date, proper name and denial word in it is found in the fact. The numbers, months and "lower"
// come from reader-text.ts and quote.ts, the same code the Reader's quote rule uses.
//
// What code cannot see, and the check call must: a changed verb ("açtı" for "kapattı"), a hedge
// ("önerildi", "planlanıyor") dropped, a spelled-out number ("iki"), a unit that changed, two
// facts that say the same thing twice (a count of copies), and every denial that has no marker
// code knows (see NEGATION below: only the endings -madı/-medi, -mayacak/-meyecek, -mıyor/-miyor).

import { lower, MONTHS, monthsOf, numbersOf } from "./reader-text.js";

/** A fact as the checks read it. "text" is its statement and quote. */
export type FactText = {
  statement: string;
  quote: string | null;
  trueFrom: string | null;
  trueTo: string | null;
  dateBasis: string | null;
};

// ---------- dates ----------

const NO_BREAK = /[  ]/g;

function monthNo(word: string): string | null {
  const w = lower(word);
  for (const [name, no] of MONTHS) if (w.startsWith(name)) return no;
  return null;
}

function isDate(y: string, m: string, d: string): boolean {
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  return (
    date.getUTCFullYear() === Number(y) &&
    date.getUTCMonth() === Number(m) - 1 &&
    date.getUTCDate() === Number(d)
  );
}
const two = (n: string) => n.padStart(2, "0");

export type Dates = {
  /** Whole dates, as YYYY-MM-DD. */
  iso: Set<string>;
  /** A month and a year ("Şubat 2027"), as YYYY-MM. */
  ym: Set<string>;
  /** A day and a month with no year ("1 Şubat"), as MM-DD. */
  md: Set<string>;
  /** The text with each date taken out, so its parts are not read as numbers. */
  rest: string;
};

/**
 * The dates a text states, in any of: 2027-02-01, 01.02.2027 (or with slashes), "1 Şubat 2027",
 * "Şubat 2027", "1 Şubat". A date that does not exist (30 Şubat) is no date and stays in "rest",
 * so its numbers are checked as numbers.
 */
export function readDates(text: string): Dates {
  const out: Dates = { iso: new Set(), ym: new Set(), md: new Set(), rest: "" };
  let rest = text.normalize("NFC").replace(NO_BREAK, " ");
  const take = (re: RegExp, keep: (m: RegExpExecArray) => boolean) => {
    rest = rest.replace(re, (...args) => {
      const groups = args.slice(0, -2) as string[];
      const m = Object.assign(groups, {}) as unknown as RegExpExecArray;
      return keep(m) ? " " : (groups[0] as string);
    });
  };
  take(/(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/g, (m) => {
    if (!isDate(m[1] as string, m[2] as string, m[3] as string)) return false;
    out.iso.add(`${m[1]}-${m[2]}-${m[3]}`);
    return true;
  });
  take(/(?<![\d.,])(\d{1,2})[./](\d{1,2})[./](\d{4})(?![\d])/g, (m) => {
    if (!isDate(m[3] as string, m[2] as string, m[1] as string)) return false;
    out.iso.add(`${m[3]}-${two(m[2] as string)}-${two(m[1] as string)}`);
    return true;
  });
  take(/(?<![\d.,])(\d{1,2})\s+(\p{L}+)\s+(\d{4})(?!\d)/gu, (m) => {
    const month = monthNo(m[2] as string);
    if (!month || !isDate(m[3] as string, month, m[1] as string)) return false;
    out.iso.add(`${m[3]}-${month}-${two(m[1] as string)}`);
    return true;
  });
  take(/(\p{L}+)\s+(\d{4})(?!\d)/gu, (m) => {
    const month = monthNo(m[1] as string);
    if (!month) return false;
    out.ym.add(`${m[2]}-${month}`);
    return true;
  });
  take(/(?<![\d.,])(\d{1,2})\s+(\p{L}+)/gu, (m) => {
    const month = monthNo(m[2] as string);
    if (!month || !isDate("2000", month, m[1] as string)) return false;
    out.md.add(`${month}-${two(m[1] as string)}`);
    return true;
  });
  out.rest = rest;
  return out;
}

// ---------- what a fact holds ----------

type Held = {
  iso: Set<string>;
  ym: Set<string>;
  md: Set<string>;
  numbers: Set<string>;
  months: Set<string>;
  /** Every word, in the one form names are compared in. */
  names: Set<string>;
  /** Every word, with no Turkish letters and no suffix mark: for scale and unit words. */
  words: Set<string>;
};

/** Turkish lower case, then the Turkish letters as plain ones. Only for denial and unit words. */
export function plain(word: string): string {
  return lower(word)
    .replaceAll("ğ", "g")
    .replaceAll("ı", "i")
    .replaceAll("ö", "o")
    .replaceAll("ş", "s")
    .replaceAll("ü", "u")
    .replaceAll("ç", "c")
    .replaceAll("â", "a")
    .replaceAll("î", "i")
    .replaceAll("û", "u");
}

/** The apostrophe marks of Turkish suffixes: Örnek A.Ş.'nin, Ankara'da. */
const APOSTROPHE = /['’ʼ‘`´]/;

/** A word's stem for names: before the apostrophe, no dots (A.Ş. is aş), Turkish lower case. */
function nameKey(token: string): string {
  const stem = token.split(APOSTROPHE)[0] ?? "";
  return lower(stem.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "").replaceAll(".", ""));
}

function tokensOf(text: string): string[] {
  return text.split(/[\s/|]+/u).filter(Boolean);
}

function hold(f: FactText): Held {
  const text = `${f.statement}\n${f.quote ?? ""}`;
  const d = readDates(text);
  const held: Held = {
    iso: d.iso,
    ym: d.ym,
    md: d.md,
    numbers: new Set(numbersOf(d.rest)),
    months: new Set(monthsOf(d.rest)),
    names: new Set(tokensOf(d.rest).map(nameKey)),
    words: new Set((d.rest.match(/[\p{L}%]+/gu) ?? []).map(plain)),
  };
  // The fact's own dates, as the table keeps them: only when the source stated them.
  if (f.dateBasis === "stated" || f.dateBasis === "relative") {
    for (const day of [f.trueFrom, f.trueTo])
      if (day && /^\d{4}-\d{2}-\d{2}$/.test(day)) held.iso.add(day);
  }
  for (const day of held.iso) {
    const [y, m, dd] = day.split("-") as [string, string, string];
    held.ym.add(`${y}-${m}`);
    held.md.add(`${m}-${dd}`);
    held.numbers.add(y);
    held.months.add(m);
  }
  for (const ym of held.ym) {
    held.numbers.add(ym.slice(0, 4));
    held.months.add(ym.slice(5));
  }
  for (const md of held.md) held.months.add(md.slice(0, 2));
  return held;
}

// ---------- numbers: reading and adding ----------

const SCALE = 6;

/** A written number as a count of millionths. Null for "1,250": one mark and three digits is two meanings. */
function scaled(value: string): bigint | null {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (!m || (m[3] ?? "").length > SCALE) return null;
  const n = BigInt((m[2] as string) + (m[3] ?? "").padEnd(SCALE, "0"));
  return m[1] === "-" ? -n : n;
}

/** The one value of a written number, or null. "1.250" and "1250" are one; "1,250" never is. */
function oneNumber(written: string): bigint | null {
  const all = numbersOf(written);
  return all.length === 1 ? scaled(all[0] as string) : null;
}

// ---------- denials ----------

/**
 * The denial words code knows, each as its root: değil(dir), yok(tu, tur), hiç and hiçbir, asla,
 * hayır. Spelled with or without Turkish letters. Beside them, a verb that carries its denial in
 * its suffix ("kurmayacak", "açmadı", "yapmıyor") is seen by a plain ending test: a presence mark
 * only. NEGATION is a list of what code knows, and it is short on purpose.
 */
const DENIAL_ROOTS: [RegExp, string][] = [
  [/^degil\w*$/, "değil"],
  [/^yok(?:tu|tur)?$/, "yok"],
  [/^hic(?:bir\w*)?$/, "hiç"],
  [/^asla$/, "asla"],
  [/^hayir$/, "hayır"],
];
const NEGATION = /(?:ma|me)(?:d[iu]\w{0,3}|yacak\w*|yecek\w*|yor\w*)$/;

export type Negation = { roots: Set<string>; suffix: boolean };

export function negationOf(text: string): Negation {
  const out: Negation = { roots: new Set(), suffix: false };
  for (const raw of text.match(/[\p{L}]+/gu) ?? []) {
    const w = plain(raw);
    for (const [re, root] of DENIAL_ROOTS) if (re.test(w)) out.roots.add(root);
    if (NEGATION.test(w) && !/(?:mas[iu]|mes[iu])$/.test(w)) out.suffix = true;
  }
  return out;
}

// ---------- the check ----------

/** Scale, money and percent words: if the sentence says one, the fact must say it too. */
const UNITS = new Set([
  "bin",
  "milyon",
  "milyar",
  "trilyon",
  "yuzde",
  "lira",
  "dolar",
  "avro",
  "euro",
  "kurus",
  "%",
]);

export type Sentence = {
  sentence: string;
  /** The facts it names, in the form the checks read. At least one. */
  facts: FactText[];
  /** A count the sentence makes: code counts the facts it names. */
  count?: number | undefined;
  /** A sum: the amount written in each named fact, and the total. Code adds them. */
  sum?: { total: string; parts: { fact: number; amount: string }[] } | undefined;
};

/** Why a Known sentence fails the code checks, or null when it passes. */
export function sentenceProblem(s: Sentence): string | null {
  const sentence = s.sentence.trim();
  if (sentence === "") return "the sentence is empty";
  if (s.facts.length === 0) return "it names no fact";
  const counting = s.count !== undefined || s.sum !== undefined;
  if (!counting && s.facts.length !== 1) {
    return `it names ${s.facts.length} facts and does not count them: a sentence names one fact`;
  }
  const held = s.facts.map(hold);
  const extra = new Set<string>();

  if (s.count !== undefined) {
    if (!Number.isInteger(s.count) || s.count < 1) return `its count ${s.count} is not a count`;
    if (s.count !== s.facts.length) {
      return `it says ${s.count} but code counts ${s.facts.length} facts it names`;
    }
    extra.add(String(s.count));
  }
  if (s.sum !== undefined) {
    const total = oneNumber(s.sum.total);
    if (total === null) return `the total "${s.sum.total}" is not one clear number`;
    const named = new Set<number>();
    let added = 0n;
    for (const part of s.sum.parts) {
      const fact = s.facts[part.fact];
      if (!fact || named.has(part.fact))
        return "a part of the sum names a fact twice or one not named";
      named.add(part.fact);
      const value = oneNumber(part.amount);
      if (value === null) return `the amount "${part.amount}" is not one clear number`;
      const written = numbersOf(`${fact.statement}\n${fact.quote ?? ""}`).map(scaled);
      if (!written.includes(value)) return `the amount "${part.amount}" is not in its fact`;
      added += value;
    }
    if (named.size !== s.facts.length) return "the sum leaves out a fact it names";
    if (added !== total) return "code adds the amounts and the total is not what they make";
    for (const n of numbersOf(s.sum.total)) extra.add(n);
    for (const part of s.sum.parts) for (const n of numbersOf(part.amount)) extra.add(n);
    if (!numbersOf(sentence).some((n) => scaled(n) === total)) {
      return "the sentence does not state its total";
    }
  }
  if (s.count !== undefined && !numbersOf(readDates(sentence).rest).includes(String(s.count))) {
    return "the sentence does not state its count";
  }

  const union = <T>(pick: (h: Held) => Set<T>) => new Set(held.flatMap((h) => [...pick(h)]));
  const have = {
    iso: union((h) => h.iso),
    ym: union((h) => h.ym),
    md: union((h) => h.md),
    numbers: union((h) => h.numbers),
    months: union((h) => h.months),
    names: union((h) => h.names),
    words: union((h) => h.words),
  };
  const d = readDates(sentence);
  for (const day of d.iso) if (!have.iso.has(day)) return `the date ${day} is not in its fact`;
  for (const ym of d.ym) if (!have.ym.has(ym)) return `the month ${ym} is not in its fact`;
  for (const md of d.md) if (!have.md.has(md)) return `the day ${md} is not in its fact`;
  for (const n of numbersOf(d.rest)) {
    if (!have.numbers.has(n) && !extra.has(n)) return `the number ${n} is not in its fact`;
  }
  for (const m of monthsOf(d.rest))
    if (!have.months.has(m)) return `the month ${m} is not in its fact`;
  for (const w of d.rest.match(/[\p{L}%]+/gu) ?? []) {
    const p = plain(w);
    if (UNITS.has(p) && !have.words.has(p)) return `the word "${w}" is not in its fact`;
  }
  // A proper name: a word that starts with a capital letter, as the fact writes it, before any
  // suffix mark. The first word of a sentence is not excused: the Answerer's card says to begin
  // with the name of the thing.
  for (const token of tokensOf(d.rest)) {
    const stem = (token.split(APOSTROPHE)[0] ?? "").replace(/^[^\p{L}\p{N}]+/u, "");
    if (!/^\p{Lu}/u.test(stem) || monthNo(stem) !== null) continue;
    if (!have.names.has(nameKey(token)))
      return `the name "${stem.replace(/[.,;:!?)]+$/u, "")}" is not in its fact`;
  }
  // A denial in one is in the other.
  const said = negationOf(sentence);
  const facts = s.facts.map((f) => negationOf(f.statement));
  const factRoots = new Set(facts.flatMap((n) => [...n.roots]));
  for (const root of said.roots) {
    if (!factRoots.has(root)) return `"${root}" is in the sentence and not in its fact`;
  }
  for (const root of factRoots) {
    if (!said.roots.has(root)) return `"${root}" is in its fact and the sentence dropped it`;
  }
  const factSuffix = facts.some((n) => n.suffix);
  if (said.suffix !== factSuffix) {
    return said.suffix
      ? "the sentence has a denied verb and its fact has none"
      : "its fact has a denied verb and the sentence has none";
  }
  return null;
}
