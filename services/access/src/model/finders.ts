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
//   3. Where a value it found touches a character that is not white space, blanking the value
//      gives that character a boundary it did not have. So it runs again, with every value found
//      blanked, over the text around those values, until a pass finds none that touches. If
//      MAX_PASSES passes still find one, the whole text is one value.
// The places it cuts at are only those where a value of some kind may end and another start:
// each kind has its head (where it may begin) and its length, so a page of plain numbers stays
// quick. personal.py does the same steps in the same order. Its windows and distances count code
// points, so here they do too: the steps work on code point offsets and give UTF-16 ones back.

/** Passes over one text before the whole text is marked. */
export const MAX_PASSES = 8;
/** The longest e-mail address the touching search looks for (the longest a mail system takes). */
const LONGEST = 254;
/** A window for the values other than an e-mail: the longest, an IBAN in groups, is 43. */
const NEAR = 48;
const FAR = LONGEST + 2;
/** An e-mail starts at most 64 characters before its @. */
const LOCAL = 65;
/** A later pass looks again only this far around each value of the pass before that touched a
 * character that is not white space: only there did blanking give a value a new boundary. */
const AROUND = 600;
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

const isDigit = (c: string | undefined) =>
  c !== undefined && c.length === 1 && c >= "0" && c <= "9";
const isCap = (c: string | undefined) => c !== undefined && c.length === 1 && c >= "A" && c <= "Z";
const isLineSpace = (c: string | undefined) =>
  c !== undefined && c !== "\r" && c !== "\n" && isSpace(c);
const isCardSep = (c: string | undefined) => c === "-" || isLineSpace(c);
const isProvince = (a: string | undefined, b: string | undefined) =>
  isDigit(a) && isDigit(b) && `${a}${b}` >= "01" && `${a}${b}` <= "81";
/** Python's `[^\W_]`: a letter or a number, of any script. */
const isAlnum = (c: string | undefined) => c !== undefined && ALNUM.test(c);
const STARTS_A_CARD = "234569";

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
  const at = (i: number) => chars[i];
  // The last @, white space and dot before each place, the first @ and white space at or after
  // it, and the digits before each place.
  const lastAt = new Int32Array(n + 1).fill(-1);
  const lastWs = new Int32Array(n + 1).fill(-1);
  const lastDot = new Int32Array(n + 1).fill(-1);
  const digits = new Int32Array(n + 1);
  const space = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const c = chars[i] as string;
    space[i] = isSpace(c) ? 1 : 0;
    lastAt[i + 1] = c === "@" ? i : (lastAt[i] as number);
    lastWs[i + 1] = space[i] === 1 ? i : (lastWs[i] as number);
    lastDot[i + 1] = c === "." ? i : (lastDot[i] as number);
    digits[i + 1] = (digits[i] as number) + (isDigit(c) ? 1 : 0);
  }
  const hasAt = (lastAt[n] as number) >= 0;
  if (!hasAt && (digits[n] as number) < 4) return [];
  const nextAt = new Int32Array(n + 1).fill(n);
  const nextWs = new Int32Array(n + 1).fill(n);
  for (let i = n - 1; i >= 0; i--) {
    nextAt[i] = chars[i] === "@" ? i : (nextAt[i + 1] as number);
    nextWs[i] = space[i] === 1 ? i : (nextWs[i + 1] as number);
  }
  const digitsIn = (a: number, b: number) =>
    (digits[Math.min(n, b)] as number) - (digits[Math.max(0, Math.min(n, a))] as number);
  const isWs = (i: number) => space[i] === 1;

  /** An e-mail may end at p: a letter before p, an @ at most 254 before it with no white space
   * between, and a dot between the two. */
  const mailEnd = (p: number): boolean => {
    const left = chars[p - 1] as string;
    if (!hasAt || ((left.codePointAt(0) as number) <= 0x7f && !/^[A-Za-z]$/.test(left))) {
      return false;
    }
    const a = lastAt[p] as number;
    return (
      a >= 0 && a >= p - LONGEST && (lastWs[p] as number) < a && (lastDot[p - 1] as number) > a
    );
  };
  /** An e-mail may start at p: an @ after p, at most 64 on, with no white space between. */
  const mailStart = (p: number): boolean => {
    if (!hasAt || chars[p] === "@") return false;
    const a = nextAt[p] as number;
    return a > p && a < n && a < p + LOCAL && (nextWs[p] as number) > a;
  };
  /** The end of the stretch from i of characters `ok` takes, at most `longest` on. */
  const stretch = (i: number, longest: number, ok: (c: string) => boolean): number => {
    let e = i;
    while (e < Math.min(n, i + longest) && ok(chars[e] as string)) e++;
    return e;
  };
  const phoneChar = (c: string) => isDigit(c) || ".()+-".includes(c) || isSpace(c);
  const ibanChar = (c: string) => isDigit(c) || isCap(c) || isSpace(c);
  const tcAt = (i: number): boolean => {
    if (!"123456789".includes(at(i) ?? "x")) return false;
    let whole = true;
    for (let k = 1; k <= 10; k++) if (!isDigit(at(i + k))) whole = false;
    if (whole) return true;
    for (let k = 1; k <= 13; k++) {
      const c = at(i + k);
      if (k === 3 || k === 7 || k === 11 ? !isLineSpace(c) : !isDigit(c)) return false;
    }
    return true;
  };
  const plateHeadAt = (i: number) =>
    isProvince(at(i), at(i + 1)) && isLineSpace(at(i + 2)) && isCap(at(i + 3));
  const ibanHeadAt = (i: number) =>
    isCap(at(i)) && isCap(at(i + 1)) && isDigit(at(i + 2)) && isDigit(at(i + 3));
  /** The phone pattern's start: (0 and an area digit, or +90, 0090 or 0, a separator or none,
   * then ( or none and an area digit. */
  const phoneHeadAt = (i: number): boolean => {
    const area = (j: number) => "2345".includes(at(j) ?? "x");
    if (at(i) === "(" && at(i + 1) === "0" && area(i + 2)) return true;
    for (const lead of ["+90", "0090", "0"]) {
      if (t.slice(i, Math.min(n, i + lead.length)) !== lead) continue;
      const j = i + lead.length;
      const tails = [j];
      const sep = at(j);
      if (sep !== undefined && (isLineSpace(sep) || sep === "." || sep === "-")) tails.push(j + 1);
      for (const k of tails) if (area(k) || (at(k) === "(" && area(k + 1))) return true;
    }
    return false;
  };
  /** A card may start at p: 13 digits or more whole, or groups of 1 to 6 digits split by one
   * separator holding 13 digits or more (the last group may run on into the next value). */
  const cardAfter = (p: number): boolean => {
    if (!STARTS_A_CARD.includes(at(p) ?? "x")) return false;
    let end = p;
    while (end < n && isDigit(at(end))) end++;
    if (end - p >= 13) return true;
    if (end - p > 6 || end >= n || !isCardSep(at(end))) return false;
    const sep = at(end);
    let total = end - p;
    let groups = 1;
    while (groups < MAX_GROUPS && end < n && at(end) === sep) {
      const start = end + 1;
      end = start;
      while (end < n && isDigit(at(end))) end++;
      if (end === start) return false;
      total += Math.min(end - start, 6);
      groups++;
      if (total >= 13) return true;
      if (end - start > 6) return false;
    }
    return false;
  };
  /** A value may start at p: the head of a value of some kind stands there (without the
   * boundary before it, which the cut gives), or an e-mail may start there. */
  const rightOk = (p: number): boolean => {
    if (cardAfter(p)) return true;
    if ("0+(".includes(at(p) as string) && digitsIn(p, stretch(p, 20, phoneChar)) >= 10) {
      return true;
    }
    return tcAt(p) || plateHeadAt(p) || ibanHeadAt(p) || mailStart(p);
  };

  // Where a value with its own start may end: as far from its head as a value of its kind is
  // long (personal.py, _HEADS and _card_ends).
  const ends = new Uint8Array(n + 1);
  const mark = (from: number, to: number) => {
    for (let q = Math.max(0, from); q <= Math.min(n, to); q++) ends[q] = 1;
  };
  for (let s = 0; s < n; s++) {
    const before = at(s - 1);
    const free = !isAlnum(before) && before !== "+";
    // A T.C. number that touches what follows.
    if (free && tcAt(s)) {
      const grouped = !isDigit(at(s + 3));
      const end = s + (grouped ? 14 : 11);
      if (end < n && !isWs(end)) mark(end, end);
    }
    if (free && phoneHeadAt(s)) {
      const last = stretch(s, 20, phoneChar);
      if (digitsIn(s, last) >= 10) mark(s + 11, last);
    }
    if (!isAlnum(before) && before !== "_" && plateHeadAt(s)) mark(s + 8, s + 10);
    if (!isAlnum(before) && ibanHeadAt(s)) mark(s + 15, stretch(s, 43, ibanChar));
    // A card: written whole, or the first group of a card in groups.
    if (!isDigit(before) && STARTS_A_CARD.includes(at(s) ?? "x")) {
      let end = s;
      while (end < n && isDigit(at(end))) end++;
      if (end - s >= 13) mark(s + 13, Math.min(s + 19, end));
      if (end - s <= 6 && isCardSep(at(end)) && isDigit(at(end + 1))) {
        const sep = at(end);
        let total = end - s;
        let next = end;
        for (let k = 0; k < MAX_GROUPS - 1; k++) {
          if (next >= n || at(next) !== sep) break;
          const a = next + 1;
          let b = a;
          while (b < n && isDigit(at(b))) b++;
          if (b === a) break;
          mark(a + Math.max(1, 13 - total), a + Math.min(6, b - a, 19 - total));
          total += b - a;
          if (b - a > 6 || total >= 19) break;
          next = b;
        }
      }
    }
  }

  /** The next value of a run may start at p, after one that ends there. */
  const cutOk = (p: number): boolean => {
    const left = at(p - 1);
    return !isWs(p - 1) && !isWs(p) && (isDigit(left) || isCap(left) || mailEnd(p)) && rightOk(p);
  };

  // The places to look at, between two characters that are not white space, where a value with
  // its own start may end and another may start: where a head reaches, or an e-mail may end.
  const points: number[] = [];
  for (let p = 1; p < n; p++) {
    if (isWs(p - 1) || isWs(p)) continue;
    if ((ends[p] === 1 || mailEnd(p)) && rightOk(p)) points.push(p);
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
        if (!cutOk(q)) continue;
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

  // A value of a run that ends where it touches the next character, where a value may start, is
  // a place to look at too: the finders do not see that value end there, as it has no boundary
  // before it, so it is taken as the value on the left. Each place is looked at once, after every
  // place before it: the runs found before it have all named their values that end there.
  const todo = new Uint8Array(n + 1);
  for (const p of points) todo[p] = 1;
  const given = new Map<number, Found[]>();
  const more = (values: Found[]): void => {
    for (const s of values) {
      // The value may also end sooner, where it touches a value that starts there: a value with
      // its own start has those places among the points, this one has none.
      const reach = mailStart(s.start) ? LONGEST : NEAR;
      for (let e = s.start + 1; e <= Math.min(n - 1, s.start + reach); e++) {
        let short: Found | null;
        if (e === s.end) short = s;
        else if (cutOk(e)) short = whole(s.start, e);
        else continue;
        if (short === null || isWs(e) || !rightOk(e)) continue;
        const named = given.get(e);
        if (named) named.push(short);
        else given.set(e, [short]);
        todo[e] = 1;
      }
    }
  };

  const out: Found[] = [];
  for (let p = 1; p < n; p++) {
    if (todo[p] !== 1) continue;
    const left = endsAt(p);
    left.push(...(given.get(p) ?? []));
    if (left.length === 0) continue;
    const right = runFrom(p, 0);
    if (right !== null) {
      out.push(...left, ...right);
      more(right);
    }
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

/** The stretches of text within AROUND of the spans, merged where they meet. */
function around(spans: Found[], n: number): [number, number][] {
  const out: [number, number][] = [];
  for (const s of [...spans].sort((a, b) => a.start - b.start)) {
    const low = Math.max(0, s.start - AROUND);
    const high = Math.min(n, s.end + AROUND);
    const last = out[out.length - 1];
    if (last !== undefined && low <= last[1]) last[1] = Math.max(last[1], high);
    else out.push([low, high]);
  }
  return out;
}

/** The span touches a character that is not white space: blanking it gives that character a
 * boundary it did not have, so the next pass may find more. */
function touches(t: Points, s: Found): boolean {
  const before = t.chars[s.start - 1];
  const after = t.chars[s.end];
  return (before !== undefined && !isSpace(before)) || (after !== undefined && !isSpace(after));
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

/**
 * Every personal identifier in `text`, sorted by start, never overlapping, at most 500. When two
 * finders mark the same place, the earlier kind wins (iban, tc_kimlik, phone, email, plate,
 * card). Offsets are UTF-16 indexes into `text`, start included, end not. `limit` is the 500 of
 * a passage's `pii`; the mask passes Infinity, because a value left unmasked leaves the machine.
 * `passes` is for tests: how many passes before the whole text is one value.
 */
export function findIdentifiers(text: string, limit = MAX_SPANS, passes = MAX_PASSES): Found[] {
  // Values that touch are found too: see "Values that touch" above.
  const first = new Points(text);
  const n = first.length;
  let found = onePass(first);
  const spans: Found[] = [...found];
  let work = first;
  let touched = found.filter((s) => touches(work, s));
  for (let pass = 1; pass < passes && touched.length > 0; pass++) {
    work = new Points(blanked(work, found));
    found = [];
    for (const [low, high] of around(touched, n)) {
      for (const s of onePass(new Points(work.slice(low, high)))) {
        if ((low > 0 && s.start === 0) || (high < n && s.end === high - low)) continue;
        found.push({ kind: s.kind, start: low + s.start, end: low + s.end });
      }
    }
    spans.push(...found);
    touched = found.filter((s) => touches(work, s));
  }
  let out = spans;
  if (touched.length > 0) {
    let lead = spans[0] as Found;
    for (const s of spans) if (s.start < lead.start) lead = s;
    out = [{ kind: lead.kind, start: 0, end: n }];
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
