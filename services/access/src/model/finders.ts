// Finds personal identifiers in a text: T.C. kimlik numbers, IBANs, phone numbers, e-mail
// addresses, car plates and payment card numbers. The money wrapper masks every value found
// before a request leaves (src/model/mask.ts; events.md, "Masking checked identifiers").
//
// This file is a copy, in TypeScript, of services/record/src/record_service/reader/personal.py
// (`find`): the same six finders, the same patterns and checks, the same order (iban,
// tc_kimlik, phone, email, plate, card), the earlier kind winning where two mark one place,
// sorted by start, at most 500. The two services never call each other, so each keeps its own
// copy; eval/pii/samples.ornek.json keeps them equal (test/finders.test.ts here, and the
// record service's own test over the same file).
//
// One difference: offsets are JavaScript string indexes (UTF-16 units), because the masking
// replaces in the same string. Python's `\w` is Unicode, so here `\w` is [\p{L}\p{N}_] and
// `[^\W_]` is [\p{L}\p{N}] (u flag). Python's `\s` is not JavaScript's: Python counts U+001C to
// U+001F and U+0085 as white space and not U+FEFF, JavaScript the other way round. So no
// pattern here writes `\s`: each uses WS (Python's set, the same as `str.isspace`) or WS_LINE
// (WS without \r and \n, Python's `[^\S\r\n]`). eval/pii/parity.ornek.json, made by Python,
// holds the two copies equal over every separator. Every pattern runs in linear time: bounded
// repeats only, no nested quantifiers.

import type { PiiKind } from "@hq/contracts";

export type Found = { kind: PiiKind; start: number; end: number };

/** The most spans one text keeps (the contract's `piiSpans` limit). */
export const MAX_SPANS = 500;

// Python's white space: the characters of `\s` in a str pattern, and of `str.isspace()`.
export const WS_CHARS =
  "\\t\\n\\x0b\\x0c\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const WS = `[${WS_CHARS}]`;
const WS_LINE = `[${WS_CHARS.replace("\\n", "").replace("\\r", "")}]`;
const WS_ALL = new RegExp(WS, "gu");
const WS_ONE = new RegExp(`^${WS}$`, "u");
/** Python's `"".join(text.split())`. */
export const compactOf = (text: string) => text.replace(WS_ALL, "");

const ALNUM = /[\p{L}\p{N}]/u;
const isSpace = (c: string) => WS_ONE.test(c);
const isAlnumAt = (text: string, i: number): boolean => {
  const cp = text.codePointAt(i);
  return cp !== undefined && ALNUM.test(String.fromCodePoint(cp));
};

// --- IBAN: two letters, two digits, 11 to 30 more, compact or in groups of 4 ---------------

const IBAN = new RegExp(
  `(?<![\\p{L}\\p{N}])[A-Z]{2}[0-9]{2}(?:${WS}?[A-Z0-9]{4}){2,7}(?:${WS}?[A-Z0-9]{1,3})?`,
  "gu",
);

// IBAN length by country code, as the SWIFT IBAN Registry publishes them (same table as
// personal.py: no banks, no bank codes).
const IBAN_LENGTH: Record<string, number> = Object.fromEntries(
  (
    "AD:24 AE:23 AL:28 AT:20 AZ:28 BA:20 BE:16 BG:22 BH:22 BI:27 BR:29 BY:28 CH:21 CR:22 " +
    "CY:28 CZ:24 DE:22 DJ:27 DK:18 DO:28 EE:20 EG:29 ES:24 FI:18 FK:18 FO:18 FR:27 GB:22 " +
    "GE:22 GI:23 GL:18 GR:27 GT:28 HR:21 HU:28 IE:22 IL:23 IQ:23 IS:26 IT:27 JO:30 KW:30 " +
    "KZ:20 LB:28 LC:32 LI:21 LT:20 LU:20 LV:21 LY:25 MC:27 MD:24 ME:22 MK:19 MN:20 MR:27 " +
    "MT:31 MU:30 NI:28 NL:18 NO:15 OM:23 PK:24 PL:28 PS:29 PT:25 QA:29 RO:24 RS:22 RU:33 " +
    "SA:24 SC:31 SD:18 SE:24 SI:19 SK:24 SM:27 SO:23 ST:25 SV:28 TL:23 TN:24 TR:26 UA:29 " +
    "VA:22 VG:24 XK:20 YE:30"
  )
    .split(" ")
    .map((item) => {
      const [code, n] = item.split(":");
      return [code as string, Number(n)] as const;
    }),
);

function ibanOk(compact: string): boolean {
  if (IBAN_LENGTH[compact.slice(0, 2)] !== compact.length) return false;
  const moved = compact.slice(4) + compact.slice(0, 4);
  let rest = 0;
  for (const c of moved) {
    for (const d of String(Number.parseInt(c, 36))) rest = (rest * 10 + Number(d)) % 97;
  }
  return rest === 1;
}

function ibanSpans(body: string): Found[] {
  const found: Found[] = [];
  let pos = 0;
  for (;;) {
    IBAN.lastIndex = pos;
    const m = IBAN.exec(body);
    if (m === null) break;
    const text = m[0];
    const at = m.index;
    // A following capital word can join the match: try it shorter, by whole trailing groups,
    // down to 15 characters.
    const ends: number[] = [];
    for (let i = text.length - 1; i > 0; i--) if (isSpace(text.charAt(i))) ends.push(i);
    pos = at + 1; // on failure, every later start is tried too
    for (const cut of [text.length, ...ends]) {
      const compact = compactOf(text.slice(0, cut));
      if (compact.length < 15) break;
      const after = at + cut >= body.length ? "" : body.charAt(at + cut);
      if ((after === "" || !isAlnumAt(body, at + cut)) && ibanOk(compact)) {
        found.push({ kind: "iban", start: at, end: at + cut });
        pos = at + cut;
        break;
      }
    }
  }
  return found;
}

// --- T.C. kimlik no: 11 digits, two check digits ---------------------------------------------

const TC = new RegExp(
  `(?<![\\p{L}\\p{N}+])(?:[1-9][0-9]{10}|[1-9][0-9]{2}${WS_LINE}[0-9]{3}${WS_LINE}[0-9]{3}${WS_LINE}[0-9]{2})(?![0-9])`,
  "gu",
);

function tcOk(digits: string): boolean {
  const d = Array.from(digits, Number) as number[];
  const at = (i: number) => d[i] as number;
  const d10 = (7 * (at(0) + at(2) + at(4) + at(6) + at(8)) - (at(1) + at(3) + at(5) + at(7))) % 10;
  const sum = d.slice(0, 10).reduce((a, b) => a + b, 0);
  // JavaScript's % keeps the sign of the dividend; Python's does not.
  return at(9) === (d10 + 10) % 10 && at(10) === sum % 10;
}

function tcSpans(body: string): Found[] {
  const found: Found[] = [];
  for (const m of body.matchAll(TC)) {
    if (tcOk(compactOf(m[0]))) {
      found.push({ kind: "tc_kimlik", start: m.index, end: m.index + m[0].length });
    }
  }
  return found;
}

// --- Phone: trunk 0, +90 or 0090, then 10 national digits starting 2 to 5 --------------------

const SEP = `(?:${WS}|[.-])`;
const PHONE = new RegExp(
  `(?<![\\p{L}\\p{N}+])(?:\\(0[2-5][0-9]{2}\\)|(?:\\+90|0090|0)(?:${WS_LINE}|[.-])?(?:\\([2-5][0-9]{2}\\)|[2-5][0-9]{2}))${SEP}?[0-9]{3}${SEP}?[0-9]{2}${SEP}?[0-9]{2}(?![0-9])`,
  "gu",
);

function phoneSpans(body: string): Found[] {
  const found: Found[] = [];
  for (const m of body.matchAll(PHONE)) {
    const whole = m[0];
    let national = whole.replace(/[^0-9]/gu, "");
    if (national.startsWith("0090")) national = national.slice(4);
    else if (
      national.startsWith("90") &&
      whole.replace(new RegExp(`^${WS}+`, "u"), "").startsWith("+")
    )
      national = national.slice(2);
    else if (national.startsWith("0")) national = national.slice(1);
    const first = national.charAt(0);
    if (national.length === 10 && first >= "2" && first <= "5") {
      found.push({ kind: "phone", start: m.index, end: m.index + whole.length });
    }
  }
  return found;
}

// --- E-mail ------------------------------------------------------------------------------------

const EMAIL =
  /(?<![\p{L}\p{N}_.%+-])[\p{L}\p{N}_.%+-]{1,64}@(?:[\p{L}\p{N}](?:[\p{L}\p{N}]|-){0,62}\.){1,8}[\p{L}\p{No}\p{Nl}]{2,24}(?![\p{L}\p{N}_-])/gu;

const dotsOk = (part: string) =>
  part !== "" && !part.startsWith(".") && !part.endsWith(".") && !part.includes("..");

function emailSpans(body: string): Found[] {
  if (!body.includes("@")) return [];
  const found: Found[] = [];
  for (const m of body.matchAll(EMAIL)) {
    let text = m[0];
    let n = text.length;
    while (n > 0 && (text.charAt(n - 1) === "." || text.charAt(n - 1) === ",")) n--;
    text = text.slice(0, n);
    const cut = text.indexOf("@");
    if (dotsOk(text.slice(0, cut)) && dotsOk(text.slice(cut + 1))) {
      found.push({ kind: "email", start: m.index, end: m.index + text.length });
    }
  }
  return found;
}

// --- Plate: province 01 to 81, then one of the six legal letter-and-digit shapes ---------------

const PLATE = new RegExp(
  `(?<![\\p{L}\\p{N}_])(?:0[1-9]|[1-7][0-9]|8[01])${WS_LINE}(?:([A-Z])${WS_LINE}?[0-9]{4,5}|([A-Z]{2})${WS_LINE}?[0-9]{3,4}|([A-Z]{3})${WS_LINE}?[0-9]{2,3})(?![\\p{L}\\p{N}_])`,
  "gu",
);
// Words that are never on a plate: units and currencies. Not a list of plates or provinces.
const NOT_A_PLATE = new Set(
  "TL TRY YTL USD EUR GBP KDV ADT AY GB MB TB KB KG KM CM MM LT GR KW KWH HP FT ML MT TON PCS SET ADET".split(
    " ",
  ),
);

function plateSpans(body: string): Found[] {
  const found: Found[] = [];
  for (const m of body.matchAll(PLATE)) {
    const letters = m[1] ?? m[2] ?? m[3] ?? "";
    if (!NOT_A_PLATE.has(letters)) {
      found.push({ kind: "plate", start: m.index, end: m.index + m[0].length });
    }
  }
  return found;
}

// --- Card: 13 to 19 digits, whole or in groups split by one space or dash, Luhn check ----------

const CARD = /(?<![\p{L}\p{N}_+-])[0-9]{13,19}(?![\p{L}\p{N}_])/gu;
// A whole run of groups of 1 to 6 digits split by one kind of separator. A card is searched for
// inside the run, a window of at most 7 groups at a time.
const RUN = new RegExp(
  `(?<![\\p{L}\\p{N}_+-])[0-9]{1,6}(?<sep>-|${WS_LINE})[0-9]{1,6}(?:\\k<sep>[0-9]{1,6})*(?![\\p{L}\\p{N}_])`,
  "gu",
);
const MAX_GROUPS = 7;

/** A known issuer range with a length that issuer uses. */
function issuerOk(digits: string): boolean {
  const n = digits.length;
  if (digits.startsWith("4")) return n === 13 || n === 16 || n === 19; // Visa
  const two = Number(digits.slice(0, 2));
  const four = Number(digits.slice(0, 4));
  if (n === 16 && ((two >= 51 && two <= 55) || (four >= 2221 && four <= 2720))) return true; // Mastercard
  if (n === 15 && (digits.startsWith("34") || digits.startsWith("37"))) return true; // American Express
  if (n === 16 && digits.startsWith("9792")) return true; // Troy
  if (
    n >= 16 &&
    n <= 19 &&
    (digits.startsWith("6011") || digits.startsWith("65") || digits.startsWith("62"))
  )
    return true; // Discover, UnionPay
  return false;
}

/** 13 to 19 digits, a known issuer range and length, and the Luhn check. */
function cardOk(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19 || !issuerOk(digits)) return false;
  let total = 0;
  const reversed = Array.from(digits).reverse();
  for (let i = 0; i < reversed.length; i++) {
    let n = Number(reversed[i]);
    if (i % 2 === 1) n = n > 4 ? n * 2 - 9 : n * 2;
    total += n;
  }
  return total % 10 === 0;
}

function cardSpans(body: string): Found[] {
  const found: Found[] = [];
  for (const m of body.matchAll(CARD)) {
    if (cardOk(m[0])) found.push({ kind: "card", start: m.index, end: m.index + m[0].length });
  }
  for (const m of body.matchAll(RUN)) found.push(...cardInRun(m.index, m[0]));
  return found;
}

/**
 * Cards in a run of digit groups: from each group, the longest window that passes. A window has
 * at most 7 groups and 13 to 19 digits, so each group costs at most 7 tries and the whole run
 * stays linear. After a card the search goes on past its last group.
 */
function cardInRun(base: number, run: string): Found[] {
  const groups: [number, number][] = [];
  for (const g of run.matchAll(/[0-9]+/gu)) groups.push([g.index, g.index + g[0].length]);
  const found: Found[] = [];
  let i = 0;
  while (i < groups.length) {
    let hit: number | null = null;
    const first = groups[i] as [number, number];
    if ("234569".includes(run.charAt(first[0]))) {
      let total = 0;
      for (let j = i; j < Math.min(i + MAX_GROUPS, groups.length); j++) {
        const g = groups[j] as [number, number];
        total += g[1] - g[0];
        if (total > 19) break;
        if (total >= 13) {
          const digits = run.slice(first[0], g[1]).replace(/[^0-9]/gu, "");
          if (cardOk(digits)) hit = j; // keep going: a longer window that passes wins
        }
      }
    }
    if (hit === null) {
      i += 1;
    } else {
      found.push({
        kind: "card",
        start: base + first[0],
        end: base + (groups[hit] as [number, number])[1],
      });
      i = hit + 1;
    }
  }
  return found;
}

const FINDERS = [ibanSpans, tcSpans, phoneSpans, emailSpans, plateSpans, cardSpans];

/**
 * Every span that any of the six finders marks in `text`, as each finder returns it: spans of two
 * finders may overlap, and none is dropped. For a scrub that must leave nothing of a value that
 * touches another (src/share/scrub.ts). The mask and a passage's `pii` keep using
 * findIdentifiers, which keeps one kind for a place.
 */
export function findAllSpans(text: string): Found[] {
  return FINDERS.flatMap((finder) => finder(text));
}

// --- Values that touch ------------------------------------------------------------------------
//
// Each finder wants a boundary on each side of a value: no letter or digit may touch it. So two
// values written with no space between them ("0528 123 45 67ornek@example.com") hide each other:
// one is cut short, or neither is found. findIdentifiers does not lean on those boundaries alone:
//   1. At each place p where two characters touch and a value may end on the left and begin on
//      the right, it cuts the text at p. A value that ends at p, followed by a value that starts
//      at p (or a run of values, each whole on its own, ending in one that starts where the text
//      lets it), are values that touch. Both sides must be values, so a long number is not cut
//      into a card and a leftover.
//   2. Where two values overlap, the earlier kind wins; a loser that reaches past every winner
//      joins the winner it overlaps, so no character any finder marked is left out.
//   3. It runs again over the text with every value found blanked, until a pass finds nothing.
//      A pass that still finds something after MAX_PASSES passes marks the whole text.
// personal.py does the same steps in the same order. Its windows and distances count code
// points, so here they do too: the steps work on code point offsets and give UTF-16 ones back.

/** Passes over one text before the whole text is marked. Each pass marks at least one value. */
export const MAX_PASSES = 8;
/** The longest e-mail address the touching search looks for (the longest a mail system takes). */
const LONGEST = 254;
/** A window for the values other than an e-mail: the longest, an IBAN in groups, is 43. */
const NEAR = 48;
const FAR = LONGEST + 2;
/** An e-mail starts at most 64 characters before its @. */
const LOCAL = 65;
/** Values in a run of touching values, each whole on its own, taken in one pass. */
const LONGEST_RUN = 8;
/** What stands in a value's place for the next pass: not a letter, a digit or white space. */
const BLANK = "\u2022";
const KIND_ORDER: Record<PiiKind, number> = {
  iban: 0,
  tc_kimlik: 1,
  phone: 2,
  email: 3,
  plate: 4,
  card: 5,
};

const isDigit = (c: string) => c >= "0" && c <= "9" && c.length === 1;
const isCap = (c: string) => c >= "A" && c <= "Z" && c.length === 1;

/** A text seen by code points: each code point, and where each starts in UTF-16 units. */
class Points {
  readonly chars: string[];
  readonly unit: Int32Array;
  private readonly cp: Int32Array;
  constructor(readonly text: string) {
    this.chars = Array.from(text);
    this.unit = new Int32Array(this.chars.length + 1);
    this.cp = new Int32Array(text.length + 1);
    for (let i = 0; i < this.chars.length; i++) {
      const at = (this.unit[i] as number) + (this.chars[i] as string).length;
      this.unit[i + 1] = at;
      this.cp[at] = i + 1;
    }
  }
  get length(): number {
    return this.chars.length;
  }
  /** The text from code point a to code point b. */
  slice(a: number, b: number): string {
    return this.text.slice(this.unit[a], this.unit[b]);
  }
  /** The spans of every finder over the text from code point a to b, in code points from a. */
  spans(a: number, b: number): Found[] {
    const base = this.unit[a] as number;
    return findAllSpans(this.slice(a, b)).map((s) => ({
      kind: s.kind,
      start: (this.cp[base + s.start] as number) - a,
      end: (this.cp[base + s.end] as number) - a,
    }));
  }
}

/** Values that touch another value (see 1. above), in code points, in the order found. */
function touching(t: Points): Found[] {
  const n = t.length;
  const chars = t.chars;
  // Counts before each place (digits, capitals), the last @, white space and dot before each
  // place, the first @ and white space at or after it, and where each run of digits starts.
  const digits = new Int32Array(n + 1);
  const caps = new Int32Array(n + 1);
  const lastAt = new Int32Array(n + 1).fill(-1);
  const lastWs = new Int32Array(n + 1).fill(-1);
  const lastDot = new Int32Array(n + 1).fill(-1);
  const runStart = new Int32Array(n);
  const space = new Uint8Array(n);
  let ats = 0;
  for (let i = 0; i < n; i++) {
    const c = chars[i] as string;
    const digit = isDigit(c);
    space[i] = isSpace(c) ? 1 : 0;
    if (c === "@") ats++;
    digits[i + 1] = (digits[i] as number) + (digit ? 1 : 0);
    caps[i + 1] = (caps[i] as number) + (isCap(c) ? 1 : 0);
    lastAt[i + 1] = c === "@" ? i : (lastAt[i] as number);
    lastWs[i + 1] = space[i] === 1 ? i : (lastWs[i] as number);
    lastDot[i + 1] = c === "." ? i : (lastDot[i] as number);
    runStart[i] =
      digit && i > 0 && isDigit(chars[i - 1] as string) ? (runStart[i - 1] as number) : i;
  }
  if (ats === 0 && (digits[n] as number) < 4) return [];
  const nextAt = new Int32Array(n + 1).fill(n);
  const nextWs = new Int32Array(n + 1).fill(n);
  for (let i = n - 1; i >= 0; i--) {
    nextAt[i] = chars[i] === "@" ? i : (nextAt[i + 1] as number);
    nextWs[i] = space[i] === 1 ? i : (nextWs[i + 1] as number);
  }
  const digitIn = (a: number, b: number) =>
    (digits[Math.min(n, b)] as number) > (digits[Math.max(0, a)] as number);
  const capIn = (a: number, b: number) =>
    (caps[Math.min(n, b)] as number) > (caps[Math.max(0, a)] as number);

  /** An e-mail may end at p: a letter before p, an @ at most 254 before it with no white space
   * between, and a dot between the two. */
  const mailEnd = (p: number): boolean => {
    const left = chars[p - 1] as string;
    const at = lastAt[p] as number;
    const letter = (left.codePointAt(0) as number) > 0x7f || /^[A-Za-z]$/.test(left);
    return (
      letter &&
      at >= 0 &&
      p - at <= LONGEST &&
      (lastWs[p] as number) < at &&
      (lastDot[p - 1] as number) > at
    );
  };
  /** An e-mail may start at p: an @ after p, at most 64 on, with no white space between. */
  const mailStart = (p: number): boolean => {
    const at = nextAt[p] as number;
    return p < at && at < n && at - p < LOCAL && (nextWs[p] as number) > at;
  };
  /** A value may end at p. A value with its own start (not `cut`) that ends in a digit ends in a
   * run of digits as long as the end of a value is: 1 to 7 (its last groups) or 10 to 19 (a value
   * written whole), unless it may be an IBAN, which starts with two capitals. A value after a cut
   * (the next in a run of values that touch) may start inside a run of digits. */
  const leftOk = (p: number, cut: boolean): boolean => {
    const left = chars[p - 1] as string;
    if (isDigit(left)) {
      const length = p - (runStart[p - 1] as number);
      return cut || length <= 7 || (length >= 10 && length <= 19) || capIn(p - NEAR, p);
    }
    if (isCap(left) && digitIn(p - NEAR, p)) return true;
    return mailEnd(p);
  };
  /** A value may start at p. */
  const rightOk = (p: number): boolean => {
    const right = chars[p] as string;
    return (
      isDigit(right) ||
      ((isCap(right) || right === "+" || right === "(") && digitIn(p, p + NEAR)) ||
      mailStart(p)
    );
  };

  // The places to look at, between two characters that are not white space: `points`, where a
  // value with its own start may end and another may start, and `cuts`, where the next value of
  // a run may start.
  const cuts = new Set<number>();
  const points: number[] = [];
  for (let p = 1; p < n; p++) {
    if (space[p - 1] === 1 || space[p] === 1 || !rightOk(p)) continue;
    if (leftOk(p, true)) {
      cuts.add(p);
      if (leftOk(p, false)) points.push(p);
    }
  }
  if (points.length === 0) return [];

  // The finders over a window of the text around p, never the whole text. A span that touches a
  // cut edge of a window is not taken: it is longer than any value, and the cut gave it a
  // boundary the text does not have.
  const endsAt = (p: number): Found[] => {
    const from = Math.max(0, p - (mailEnd(p) ? FAR : NEAR));
    return t
      .spans(from, p)
      .filter((s) => s.end === p - from && (from === 0 || s.start > 0))
      .map((s) => ({ kind: s.kind, start: from + s.start, end: p }));
  };
  const startsAt = (p: number): Found[] => {
    const to = Math.min(n, p + (mailStart(p) ? FAR : NEAR));
    return t
      .spans(p, to)
      .filter((s) => s.start === 0 && (to === n || s.end < to - p))
      .map((s) => ({ kind: s.kind, start: p, end: p + s.end }));
  };
  const whole = (p: number, q: number): Found | null => {
    for (const s of t.spans(p, q)) {
      if (s.start === 0 && s.end === q - p) return { kind: s.kind, start: p, end: q };
    }
    return null;
  };

  // The values that start at p and run on, touching, to one that ends where the text lets it.
  const runs = new Map<number, Found[] | null>();
  const runFrom = (p: number, depth: number): Found[] | null => {
    const known = runs.get(p);
    if (known !== undefined) return known;
    // So many whole values in a row: take the run so far; the next pass goes on from its end.
    if (depth >= LONGEST_RUN) return [];
    let found: Found[] | null = startsAt(p);
    if (found.length === 0) {
      found = null;
      const reach = mailStart(p) ? LONGEST : NEAR;
      for (let q = p + 1; q <= Math.min(n - 1, p + reach); q++) {
        if (!cuts.has(q)) continue;
        const first = whole(p, q);
        if (first === null) continue;
        const rest = runFrom(q, depth + 1);
        if (rest !== null) {
          found = [first, ...rest];
          break;
        }
      }
    }
    runs.set(p, found);
    return found;
  };

  const out: Found[] = [];
  for (const p of points) {
    const left = endsAt(p);
    if (left.length === 0) continue;
    const right = runFrom(p, 0);
    if (right !== null) out.push(...left, ...right);
  }
  return out;
}

/** The values of one pass, in code points, sorted by start, never overlapping (2. above). */
function onePass(t: Points): Found[] {
  const touch = touching(t).sort(
    (a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.start - b.start || a.end - b.end,
  );
  const taken = new Uint8Array(t.length);
  const kept: Found[] = [];
  const lost: Found[] = [];
  for (const span of [...touch, ...t.spans(0, t.length)]) {
    if (taken.subarray(span.start, span.end).includes(1)) {
      lost.push(span);
    } else {
      taken.fill(1, span.start, span.end);
      kept.push(span);
    }
  }
  // A loser that reaches past the winners joins the winner it overlaps.
  const wider = lost.filter((s) => taken.subarray(s.start, s.end).includes(0));
  if (wider.length === 0) return kept.sort((a, b) => a.start - b.start);
  const rank = new Map<Found, number>(kept.map((s, i) => [s, i]));
  const joined = (group: Found[]): Found => {
    if (group.length === 1) return group[0] as Found;
    let first: Found | undefined;
    for (const s of group) {
      const r = rank.get(s);
      if (r !== undefined && (first === undefined || r < (rank.get(first) as number))) first = s;
    }
    return {
      kind: (first as Found).kind,
      start: Math.min(...group.map((s) => s.start)),
      end: Math.max(...group.map((s) => s.end)),
    };
  };
  const out: Found[] = [];
  let group: Found[] = [];
  let reach = -1;
  for (const s of [...kept, ...wider].sort((a, b) => a.start - b.start || a.end - b.end)) {
    if (group.length > 0 && s.start >= reach) {
      out.push(joined(group));
      group = [];
    }
    group.push(s);
    reach = group.length > 1 ? Math.max(reach, s.end) : s.end;
  }
  out.push(joined(group));
  return out;
}

/** The text with each value's code points blanked, so the next pass sees a boundary there. */
function blanked(t: Points, spans: Found[]): string {
  let out = "";
  let at = 0;
  for (const s of spans) {
    out += t.slice(at, s.start) + BLANK.repeat(s.end - s.start);
    at = s.end;
  }
  return out + t.slice(at, t.length);
}

/**
 * Every personal identifier in `text`, sorted by start, never overlapping, at most 500. When two
 * finders mark the same place, the earlier kind wins (iban, tc_kimlik, phone, email, plate,
 * card). Values that touch with no space between them are found too (see "Values that touch"
 * above). Offsets are UTF-16 indexes into `text`, start included, end not. `limit` is the 500 of
 * a passage's `pii`; the mask passes Infinity, because a value left unmasked leaves the machine.
 */
export function findIdentifiers(text: string, limit = MAX_SPANS): Found[] {
  const first = new Points(text);
  let work = first;
  const spans: Found[] = [];
  let pass = 0;
  for (; pass < MAX_PASSES; pass++) {
    const found = onePass(work);
    if (found.length === 0) break;
    spans.push(...found);
    work = new Points(blanked(work, found));
  }
  let out = spans;
  if (pass === MAX_PASSES && onePass(work).length > 0) {
    let lead = spans[0] as Found;
    for (const s of spans) if (s.start < lead.start) lead = s;
    out = [{ kind: lead.kind, start: 0, end: first.length }];
  }
  return out
    .sort((a, b) => a.start - b.start)
    .slice(0, limit)
    .map((s) => ({
      kind: s.kind,
      start: first.unit[s.start] as number,
      end: first.unit[s.end] as number,
    }));
}
