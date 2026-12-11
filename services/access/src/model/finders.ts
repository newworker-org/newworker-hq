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
//
// Glued values: a value is found when a letter, a digit or a sign touches it, by its own grammar
// and check, never by a word boundary alone. An IBAN ends where its country's length ends, so
// letters or digits may touch it on either side. A T.C. number, a phone and a card are digits, so
// only another digit (or a "+") touching them hides them: letters and signs do not. An e-mail
// address takes at most 64 characters before its @, and anything may follow its last letter. A
// plate keeps its boundaries: a province and a few letters inside a word are too common.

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

/** A test of one character (one code point) against a class, read from a table for ASCII. */
function charClass(re: RegExp): (c: string) => boolean {
  const ascii = new Uint8Array(128);
  for (let i = 0; i < 128; i++) ascii[i] = re.test(String.fromCharCode(i)) ? 1 : 0;
  return (c) => {
    const k = c.charCodeAt(0);
    return k < 128 ? ascii[k] === 1 : re.test(c);
  };
}

const isSpace = charClass(WS_ONE);

// --- IBAN: two letters, two digits, then as many more as its country's IBAN holds, compact or
// in groups of 4 ---------------------------------------------------------------------------------

// Upper, lower or mixed case: the case is folded before the length lookup and the mod 97 check,
// and the span keeps the characters as written.
const IBAN_START = /[A-Za-z]{2}[0-9]{2}/gu;
const IBAN_COMPACT = /[A-Za-z0-9]{1,30}/uy;
const isIbanChar = (c: string | undefined) =>
  c !== undefined &&
  ((c >= "A" && c <= "Z") || (c >= "a" && c <= "z") || (c >= "0" && c <= "9")) &&
  c.length === 1;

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

/** The same table by the two letters' place, A to Z each, in either case: 0 where none. */
const IBAN_LENGTH_AT = new Uint8Array(26 * 26);
for (const [code, n] of Object.entries(IBAN_LENGTH)) {
  IBAN_LENGTH_AT[(code.charCodeAt(0) - 65) * 26 + code.charCodeAt(1) - 65] = n;
}
const letterAt = (text: string, i: number) => {
  const k = text.charCodeAt(i) | 32; // a capital read as its small letter
  return k >= 97 && k <= 122 ? k - 97 : -1;
};
/** The length of an IBAN whose two country letters, in any case, are at `at`; undefined when no
 * country has one. Read from the codes: no copy, no case change. */
const ibanLength = (text: string, at: number): number | undefined => {
  const a = letterAt(text, at);
  const b = letterAt(text, at + 1);
  if (a < 0 || b < 0) return undefined;
  return IBAN_LENGTH_AT[a * 26 + b] || undefined;
};

const isUpperAscii = (k: number) => k >= 65 && k <= 90;
const isLowerAscii = (k: number) => k >= 97 && k <= 122;
/** The letters after the check digits are written in one style, every run of letters alike: all
 * capitals ("NWBK"), all small ("nwbk"), each run a capitalised word ("Nwbk", as autocorrect
 * writes it) or each run the other way round ("nWBK", caps lock on). Letters of random case
 * glued to digits are a run of words and numbers, not an IBAN. One loop, nothing made. */
const casesOk = (body: string) => {
  let up = true;
  let low = true;
  let title = true;
  let inverted = true;
  let inRun = false;
  for (let i = 0; i < body.length; i++) {
    const k = body.charCodeAt(i);
    const big = isUpperAscii(k);
    if (!big && !isLowerAscii(k)) {
      inRun = false;
      continue;
    }
    up &&= big;
    low &&= !big;
    // The first letter of a run, then the rest.
    title &&= inRun ? !big : big;
    inverted &&= inRun ? big : !big;
    inRun = true;
  }
  return up || low || title || inverted;
};

/** The exact length for the country and mod 97 decide, in any case. A candidate written glued
 * together (`glued`) must also keep one style of letters (casesOk): random case glued to digits
 * is a run of words and numbers. One written in groups of four is found in any case. */
function ibanOk(written: string, glued: boolean): boolean {
  if (ibanLength(written, 0) !== written.length) return false;
  let rest = 0;
  // Read from the fifth character on, then the first four: the check needs no moved copy.
  for (let j = 4; j < written.length + 4; j++) {
    let k = written.charCodeAt(j < written.length ? j : j - written.length);
    if (k >= 97) k -= 32; // a small letter counts as its capital
    // A digit is itself; a capital is two digits, A 10 to Z 35.
    rest = k <= 57 ? (rest * 10 + (k - 48)) % 97 : (rest * 100 + (k - 55)) % 97;
  }
  // The style of the letters last: it is read only where the check holds.
  return rest === 1 && (!glued || casesOk(written.slice(4)));
}

/** Where the IBAN whose country code is at `at` ends: after `length` capitals and digits, one
 * white space allowed before each group of 4. -1 when it is not one (shape or check). A white
 * space is one UTF-16 unit, as every character of WS is. */
function ibanEnd(body: string, at: number, length: number): number {
  const n = body.length;
  if ((sticky(IBAN_COMPACT, body, at + 4)?.[0].length ?? 0) >= length - 4) {
    // Written compact: no walk needed; the style of the letters counts.
    return ibanOk(body.slice(at, at + length), true) ? at + length : -1;
  }
  let q = at + 4;
  for (let count = 4; count < length; count++) {
    if (count % 4 === 0 && q + 1 < n && isSpace(body.charAt(q)) && isIbanChar(body[q + 1])) q++;
    if (q >= n || !isIbanChar(body[q])) return -1;
    q++;
  }
  // Written in groups (a space was taken, or the walk would have ended): any case.
  return ibanOk(compactOf(body.slice(at, q)), false) ? q : -1;
}

/** Each place with two capitals and two digits is read on for its country's length, whatever
 * touches it on either side: the length and the mod 97 check decide. At most 34 characters and 8
 * spaces are read from each place, so the time grows with the length of the text. */
function ibanSpans(body: string): Found[] {
  const found: Found[] = [];
  let pos = 0;
  for (;;) {
    IBAN_START.lastIndex = pos;
    const m = IBAN_START.exec(body);
    if (m === null) break;
    const at = m.index;
    const length = ibanLength(body, at);
    const end = length === undefined ? -1 : ibanEnd(body, at, length);
    if (end < 0) {
      pos = at + 1;
    } else {
      found.push({ kind: "iban", start: at, end });
      pos = end;
    }
  }
  return found;
}

// --- T.C. kimlik no: 11 digits, two check digits ---------------------------------------------

const TC = new RegExp(
  `(?<![0-9+])(?:[1-9][0-9]{10}|[1-9][0-9]{2}${WS_LINE}[0-9]{3}${WS_LINE}[0-9]{3}${WS_LINE}[0-9]{2})(?![0-9])`,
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

/** A run of 12 to 14 digits: a T.C. number glued to a digit on one side or on both ("Sıra 1" read
 * against the T.C. column of a table). Every window of 11 digits in the run is checked; from the
 * first window that passes to the end of the last one is marked. Longer runs stay alone. */
const TC_GLUED = /(?<![0-9+])[0-9]{12,14}(?![0-9])/gu;

function tcAt(run: string, from: number): boolean {
  return run[from] !== "0" && tcOk(run.slice(from, from + 11));
}

function tcSpans(body: string): Found[] {
  const found: Found[] = [];
  for (const m of body.matchAll(TC)) {
    if (tcOk(compactOf(m[0]))) {
      found.push({ kind: "tc_kimlik", start: m.index, end: m.index + m[0].length });
    }
  }
  for (const m of body.matchAll(TC_GLUED)) {
    const run = m[0];
    let first = -1;
    let last = -1;
    for (let i = 0; i + 11 <= run.length; i++) {
      if (!tcAt(run, i)) continue;
      if (first < 0) first = i;
      last = i;
    }
    if (first >= 0)
      found.push({ kind: "tc_kimlik", start: m.index + first, end: m.index + last + 11 });
  }
  return found.sort((a, b) => a.start - b.start);
}

// --- Phone: trunk 0, +90 or 0090 (either may stand in brackets), then 10 national digits ---

const SEP = `(?:${WS}|[.-])`;
const PHONE = new RegExp(
  `(?<![0-9+])(?:\\(0[2-5][0-9]{2}\\)|(?:\\+90|0090|\\(\\+90\\)|\\(0090\\)|0)(?:${WS_LINE}|[.-])?(?:\\([2-5][0-9]{2}\\)|[2-5][0-9]{2}))${SEP}?[0-9]{3}${SEP}?[0-9]{2}${SEP}?[0-9]{2}(?![0-9])`,
  "gu",
);

/** The +90 form written without its plus, as WhatsApp exports and CRM fields hold it: 90, then
 * exactly 10 national digits starting 2 to 5, compact, with no digit or plus before and no digit
 * after. */
const PHONE_90 = /(?<![0-9+])90[2-5][0-9]{9}(?![0-9])/gu;

/** The same written spaced: 90, a space, dot or dash, then the 10 national digits starting 2 to
 * 5, grouped as a phone is ("90 528 123 45 67", "90 (528) 123 45 67"); also "(90) 528 ...", up to
 * 3 spaces after the 90, and a dot or dash with a space on each side ("90 - 528 ..."). A line
 * break after the 90 stays out on purpose: a 90 ending one line and a number starting the next are
 * too often two things. */
const PHONE_90_SPACED = new RegExp(
  `(?<![0-9+])(?:90(?:${WS_LINE}{1,3}|${WS_LINE}?[.-]${WS_LINE}?)|\\(90\\)(?:${WS_LINE}{1,3}|[.-])?)(?:\\([2-5][0-9]{2}\\)|[2-5][0-9]{2})${SEP}?[0-9]{3}${SEP}?[0-9]{2}${SEP}?[0-9]{2}(?![0-9])`,
  "gu",
);

function phoneSpans(body: string): Found[] {
  const found: Found[] = [];
  for (const re of [PHONE_90, PHONE_90_SPACED]) {
    for (const m of body.matchAll(re)) {
      found.push({ kind: "phone", start: m.index, end: m.index + m[0].length });
    }
  }
  for (const m of body.matchAll(PHONE)) {
    const whole = m[0];
    let national = whole.replace(/[^0-9]/gu, "");
    if (national.startsWith("0090")) national = national.slice(4);
    else if (
      national.startsWith("90") &&
      /^\(?\+/u.test(whole.replace(new RegExp(`^${WS}+`, "u"), ""))
    )
      national = national.slice(2);
    else if (national.startsWith("0")) national = national.slice(1);
    const first = national.charAt(0);
    if (national.length === 10 && first >= "2" && first <= "5") {
      found.push({ kind: "phone", start: m.index, end: m.index + whole.length });
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

// --- E-mail ------------------------------------------------------------------------------------

// The part after the @: up to 8 labels, each followed by a dot, then 2 to 24 letters. Sticky.
const DOMAIN = /(?:[\p{L}\p{N}](?:[\p{L}\p{N}]|-){0,62}\.){1,8}[\p{L}\p{No}\p{Nl}]{2,24}/uy;

const dotsOk = (part: string) =>
  part !== "" && !part.startsWith(".") && !part.endsWith(".") && !part.includes("..");

/** From each @: back over at most 64 characters an address's first part is written in (never
 * into the address before), forward over its domain. Anything may touch either end. The 64 are
 * counted in code points, as personal.py counts them. */
function emailSpans(body: string): Found[] {
  if (!body.includes("@")) return [];
  const found: Found[] = [];
  let done = 0;
  for (let a = body.indexOf("@"); a >= 0; ) {
    let first = a;
    for (let k = 0; k < 64 && first > done; k++) {
      const low = body.charCodeAt(first - 1);
      const wide = low >= 0xdc00 && low <= 0xdfff && first - 2 >= done;
      const c = wide ? body.slice(first - 2, first) : body.charAt(first - 1);
      if (!LOCAL_CHAR(c)) break;
      first -= c.length;
    }
    while (first < a && body.charAt(first) === ".") first++;
    DOMAIN.lastIndex = a + 1;
    const m = first < a ? DOMAIN.exec(body) : null;
    if (m !== null) {
      let end = a + 1 + m[0].length;
      while (end > a + 1 && (body.charAt(end - 1) === "." || body.charAt(end - 1) === ",")) end--;
      if (dotsOk(body.slice(first, a)) && dotsOk(body.slice(a + 1, end))) {
        found.push({ kind: "email", start: first, end });
        done = end;
      }
    }
    a = body.indexOf("@", Math.max(a + 1, done));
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

const CARD = /(?<![0-9+])[0-9]{13,19}(?![0-9])/gu;
// A whole run of groups of 1 to 6 digits split by one kind of separator. A card is searched for
// inside the run, a window of at most 7 groups at a time.
const RUN = new RegExp(
  `(?<![0-9+])[0-9]{1,6}(?<sep>-|${WS_LINE})[0-9]{1,6}(?:\\k<sep>[0-9]{1,6})*(?![0-9])`,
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
//   1. A chain is two values or more, each whole when read alone, written one after the other
//      with nothing between them, where the first starts where its finder lets a value start and
//      the last ends where its finder lets a value end. A value any finder found counts as such a
//      start and end too. Every chain is found, in one walk along the text: forward, the places a
//      chain can reach; back, the places from which a chain can reach its end. Only the few places
//      where a value can start are looked at, and each only once, so the time grows with the
//      length of the text, whatever the text holds. Both ends must be values, so a long number is
//      not cut into a card and a leftover.
//   2. Where two values overlap, the earlier kind wins; a loser that reaches past every winner
//      joins the winner it overlaps, so no character any finder marked is left out. A joined span
//      takes the kind of its longest part (the earlier kind, then the earlier start, on a tie).
//   3. Where a value it found touches a character that is not white space and not inside
//      another value of the pass, blanking the value
//      gives that character a boundary it did not have. So it runs again, with every value found
//      blanked, over the text around those values, until a pass finds none that touches. If
//      MAX_PASSES passes still find one, the whole text is one value.
// personal.py does the same steps in the same order. It counts in code points, so here the steps
// do too: they work on code point offsets and give UTF-16 ones back.

/** Passes over one text before the whole text is marked. */
export const MAX_PASSES = 8;
/** A later pass looks again only this far around each value of the pass before that touched a
 * character that is not white space: only there did blanking give a value a new boundary. */
const AROUND = 600;
/** What stands in a value's place for the next pass: not a letter, a digit or white space. */
const BLANK = "•";
const KIND_ORDER: Record<PiiKind, number> = {
  iban: 0,
  tc_kimlik: 1,
  phone: 2,
  email: 3,
  plate: 4,
  card: 5,
};
const KINDS = Object.keys(KIND_ORDER) as PiiKind[];
// The character before a value that hides its start from its finder (the finder's lookbehind),
// and the character after it that hides its end (the finder's lookahead).
// (Nothing hides an IBAN, and nothing after an e-mail address hides its end.)
const nothing = (_c: string) => false;
const BEFORE: Record<PiiKind, (c: string) => boolean> = {
  iban: nothing,
  tc_kimlik: charClass(/^[0-9+]$/u),
  phone: charClass(/^[0-9+]$/u),
  email: charClass(/^[\p{L}\p{N}_.%+-]$/u),
  plate: charClass(/^[\p{L}\p{N}_]$/u),
  card: charClass(/^[0-9+]$/u),
};
const AFTER: Record<PiiKind, (c: string) => boolean> = {
  iban: nothing,
  tc_kimlik: charClass(/^[0-9]$/u),
  phone: charClass(/^[0-9]$/u),
  email: nothing,
  plate: charClass(/^[\p{L}\p{N}_]$/u),
  card: charClass(/^[0-9]$/u),
};
// A place where a value other than an e-mail may start with its own boundary before it: the head
// of a T.C. number, a phone, a plate, an IBAN or a card (whole, or its first group). A head after
// a letter is a place too: BEFORE then says which kinds may start there.
const HEAD = new RegExp(
  `(?<![0-9])(?=` +
    `[1-9][0-9]{10}|[1-9][0-9]{2}${WS_LINE}[0-9]{3}${WS_LINE}[0-9]{3}${WS_LINE}[0-9]{2}` +
    `|\\(0[2-5]|(?:\\+90|0090|\\(\\+90\\)|\\(0090\\)|0)(?:${WS_LINE}|[.-])?\\(?[2-5]|90[2-5]|90(?:${WS_LINE}{1,3}|${WS_LINE}?[.-]${WS_LINE}?)\\(?[2-5]|\\(90\\)(?:${WS_LINE}{1,3}|[.-])?\\(?[2-5]` +
    `|(?:0[1-9]|[1-7][0-9]|8[01])${WS_LINE}[A-Z]` +
    `|[234569][0-9]{12}|[234569][0-9]{0,5}(?:-|${WS_LINE})[0-9])` +
    `|(?=[A-Za-z]{2}[0-9]{2})`,
  "gu",
);
const STARTS = new Set("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ+(");
/** A small letter starts a value only as an IBAN's head (two letters, two digits): only there is
 * it a place to look, so prose in small letters adds none. */
const isSmall = (c: string | undefined) =>
  c !== undefined && c.length === 1 && c >= "a" && c <= "z";
const LOCAL_CHAR = charClass(/^[\p{L}\p{N}_.%+-]$/u);
const LABEL_CHAR = charClass(/^[\p{L}\p{N}]$/u);
const TLD_CHAR = charClass(/^[\p{L}\p{No}\p{Nl}]$/u);
// Sticky: each is tried at one place of the text.
const TC_WHOLE = /[1-9][0-9]{10}/uy;
const TC_GROUPED = new RegExp(
  `[1-9][0-9]{2}${WS_LINE}[0-9]{3}${WS_LINE}[0-9]{3}${WS_LINE}[0-9]{2}`,
  "uy",
);
const PHONE_HEAD = new RegExp(
  `\\(0[2-5]|(?:\\+90|0090|\\(\\+90\\)|\\(0090\\)|0)(?:${WS_LINE}|[.-])?\\(?[2-5]|90[2-5]|90(?:${WS_LINE}{1,3}|${WS_LINE}?[.-]${WS_LINE}?)\\(?[2-5]|\\(90\\)(?:${WS_LINE}{1,3}|[.-])?\\(?[2-5]`,
  "uy",
);
const PLATE_HEAD = new RegExp(`(?:0[1-9]|[1-7][0-9]|8[01])${WS_LINE}[A-Z]`, "uy");
const IBAN_HEAD = /[A-Za-z]{2}[0-9]{2}/uy;

const isDigit = (c: string | undefined) =>
  c !== undefined && c.length === 1 && c >= "0" && c <= "9";
const isCardSep = (c: string | undefined) =>
  c === "-" || (c !== undefined && c !== "\r" && c !== "\n" && isSpace(c));
const sticky = (re: RegExp, text: string, at: number): RegExpExecArray | null => {
  re.lastIndex = at;
  return re.exec(text);
};

// No u flag: with it a pair is one code point and the class would not match it.
const SURROGATE = /[\uD800-\uDFFF]/;

/** A text seen by code points: each code point, and where each starts in UTF-16 units. */
class Points {
  readonly chars: string[];
  readonly unit: Int32Array;
  private readonly cp: Int32Array;
  constructor(readonly text: string) {
    // Without a surrogate every code point is one unit: split is several times faster than the
    // string iterator, and the two tables are the identity.
    const bmp = !SURROGATE.test(text);
    this.chars = bmp ? text.split("") : Array.from(text);
    this.unit = new Int32Array(this.chars.length + 1);
    this.cp = new Int32Array(text.length + 1);
    if (bmp) {
      for (let i = 0; i <= text.length; i++) {
        this.unit[i] = i;
        this.cp[i] = i;
      }
      return;
    }
    for (let i = 0; i < this.chars.length; i++) {
      const at = (this.unit[i] as number) + (this.chars[i] as string).length;
      this.unit[i + 1] = at;
      this.cp[at] = i + 1;
    }
  }
  get length(): number {
    return this.chars.length;
  }
  /** The code point that starts at UTF-16 unit u. */
  point(u: number): number {
    return this.cp[u] as number;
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

const anywhere = (_q: number) => true;

/** `piece`, read alone, is one value of the finder's kind, from its first character to its last. */
const whole = (finder: (body: string) => Found[], piece: string) =>
  finder(piece).some((s) => s.start === 0 && s.end === piece.length);

/** Where a value of each kind that starts at p ends, read alone (personal.py, _ENDS), with the
 * characters a value of that kind may start with. Only the ends that `keep` takes are checked. */
const ENDS: [PiiKind, string, (t: Points, p: number, keep: (q: number) => boolean) => number[]][] =
  [
    [
      "iban",
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz",
      (t, p, keep) => {
        // After as many letters and digits as its country's IBAN holds, one white space allowed
        // before each group of 4: the same reading as ibanSpans. Each of those characters is
        // one UTF-16 unit, so the end in units is the end in code points.
        const at = t.unit[p] as number;
        if (sticky(IBAN_HEAD, t.text, at) === null) return [];
        const length = ibanLength(t.text, at);
        if (length === undefined) return [];
        const end = ibanEnd(t.text, at, length);
        if (end < 0) return [];
        const q = p + (end - at);
        return keep(q) ? [q] : [];
      },
    ],
    [
      "tc_kimlik",
      "123456789",
      (t, p, keep) => {
        for (const re of [TC_WHOLE, TC_GROUPED]) {
          const m = sticky(re, t.text, t.unit[p] as number);
          if (m !== null && keep(p + m[0].length) && tcOk(compactOf(m[0])))
            return [p + m[0].length];
        }
        return [];
      },
    ],
    [
      "phone",
      "(+09",
      (t, p, keep) => {
        // After its 11th, 12th or 14th digit (0, +90, 90 or 0090 and ten more), within the 24
        // characters a phone is written in ("(90)   (528) 123 45 67" is 22).
        if (sticky(PHONE_HEAD, t.text, t.unit[p] as number) === null) return [];
        const out: number[] = [];
        let digits = 0;
        for (let q = p; q < Math.min(t.length, p + 24); q++) {
          const c = t.chars[q] as string;
          if (!(isDigit(c) || ".()+-".includes(c) || isSpace(c))) break;
          if (!isDigit(c)) continue;
          digits++;
          if (
            (digits === 11 || digits === 12 || digits === 14) &&
            keep(q + 1) &&
            whole(phoneSpans, t.slice(p, q + 1))
          )
            out.push(q + 1);
        }
        return out;
      },
    ],
    [
      "plate",
      "012345678",
      (t, p, keep) => {
        if (sticky(PLATE_HEAD, t.text, t.unit[p] as number) === null) return [];
        const out: number[] = [];
        for (let q = p + 8; q <= Math.min(t.length, p + 10); q++) {
          if (keep(q) && whole(plateSpans, t.slice(p, q))) out.push(q);
        }
        return out;
      },
    ],
    [
      "card",
      "234569",
      (t, p, keep) => {
        // 13 to 19 digits written whole, or groups of 1 to 6 digits split by one separator, at
        // most 7 groups, holding 13 to 19 digits (the last group may be the first digits of a
        // longer run, which the next value goes on from).
        const ch = t.chars;
        if (!"234569".includes(ch[p] as string)) return [];
        const n = t.length;
        // A run is read at most 20 digits on, and a group 7: no card needs more to be told apart.
        let end = p;
        while (end < Math.min(n, p + 20) && isDigit(ch[end])) end++;
        const out: number[] = [];
        if (end - p >= 13) {
          for (let q = p + 13; q <= Math.min(p + 19, end); q++) {
            if (keep(q) && cardOk(t.slice(p, q))) out.push(q);
          }
          return out;
        }
        if (end - p > 6 || end + 1 >= n || !isCardSep(ch[end])) return out;
        const sep = ch[end];
        let digits = t.slice(p, end);
        let next = end;
        for (let g = 0; g < MAX_GROUPS - 1; g++) {
          if (next >= n || ch[next] !== sep) break;
          const a = next + 1;
          let b = a;
          while (b < Math.min(n, a + 7) && isDigit(ch[b])) b++;
          if (b === a) break;
          for (let k = 1; k <= Math.min(6, b - a); k++) {
            const total = digits.length + k;
            if (total >= 13 && total <= 19 && keep(a + k) && cardOk(digits + t.slice(a, a + k)))
              out.push(a + k);
          }
          if (b - a > 6) break;
          digits += t.slice(a, b);
          if (digits.length >= 19) break;
          next = b;
        }
        return out;
      },
    ],
  ];

/** The values of every chain (see 1. above), in code points. `found` is what the finders found. */
function touching(t: Points, found: Found[]): Found[] {
  const n = t.length;
  const chars = t.chars;
  const hasAt = t.text.includes("@");
  const ibanAt = (q: number) =>
    isSmall(chars[q]) && sticky(IBAN_HEAD, t.text, t.unit[q] as number) !== null;
  if (!hasAt) {
    let digits = 0;
    for (const c of chars) if (isDigit(c)) digits++;
    if (digits < 4) return [];
  }

  const domains = new Map<number, number[]>();
  /** Where an e-mail whose @ is at a may end, read alone: up to 8 labels of letters, digits and
   * dashes, each followed by a dot, then 2 to 24 letters. */
  const domainEnds = (a: number): number[] => {
    const known = domains.get(a);
    if (known !== undefined) return known;
    const out: number[] = [];
    let labels = 0;
    let length = 0;
    let letters = true;
    for (let i = a + 1; i < n; i++) {
      const c = chars[i] as string;
      if (c === ".") {
        if (length === 0 || labels === 8) break;
        labels++;
        length = 0;
        letters = true;
      } else if (LABEL_CHAR(c) || (c === "-" && length > 0)) {
        length++;
        if (length > 63) break;
        letters = letters && TLD_CHAR(c);
        if (labels > 0 && letters && length >= 2 && length <= 24) out.push(i + 1);
      } else break;
    }
    domains.set(a, out);
    return out;
  };

  // Where an e-mail may start: each place of the run of characters an address's first part is
  // written in, at most 64 before its @. The run's first place is a start with its own boundary.
  const mailFrom = new Int32Array(n + 1).fill(-1);
  const todo = new Uint8Array(n + 1);
  if (hasAt) {
    for (let a = 0; a < n; a++) {
      if (chars[a] !== "@") continue;
      let first = a;
      while (first > 0 && a - first < 64 && LOCAL_CHAR(chars[first - 1] as string)) first--;
      for (let i = first; i < a; i++) mailFrom[i] = a;
      if (
        first < a &&
        (first === 0 || !LOCAL_CHAR(chars[first - 1] as string)) &&
        domainEnds(a).length > 0
      ) {
        todo[first] = 1;
      }
    }
  }
  for (const m of t.text.matchAll(HEAD)) todo[t.point(m.index)] = 1;

  /** A value may start at q (with no boundary before it). */
  const canStart = (q: number) =>
    q < n && (STARTS.has(chars[q] as string) || ibanAt(q) || (mailFrom[q] as number) >= 0);
  /** A value of this kind may end at q with its own boundary after it. */
  const endsFree = (q: number, kind: PiiKind) => q >= n || !AFTER[kind](chars[q] as string);

  // A place that a chain reaches (a value ends there that starts where a chain may start), and
  // a place from which a chain reaches its end. A value a finder found is both.
  const reach = new Uint8Array(n + 1);
  const goes = new Uint8Array(n + 1);
  for (const s of found) {
    reach[s.end] = 1;
    todo[s.end] = 1;
    goes[s.start] = 1;
  }

  // Forward: every place where a value may start, in order, with the values that start there.
  // A place no chain reaches keeps only the values that start with their own boundary and are
  // followed by a place where another may start: no other could be part of a chain.
  // Kept flat, with no array or object made per place: the places in order (nodeP), and the
  // values and e-mail ends of node i at [valFrom[i], valFrom[i + 1]) and [mailAt[i], mailAt[i +
  // 1]) of valQ/valKind and mailQ. A text of 100 KB has tens of thousands of places.
  const nodeP: number[] = [];
  const valFrom: number[] = [0];
  const mailAt: number[] = [0];
  const valQ: number[] = [];
  const valKind: PiiKind[] = [];
  const mailQ: number[] = [];
  for (let p = todo.indexOf(1); p >= 0 && p < n; p = todo.indexOf(1, p + 1)) {
    const reached = reach[p] === 1;
    const before = p > 0 ? (chars[p - 1] as string) : "";
    const v0 = valQ.length;
    const m0 = mailQ.length;
    const c = chars[p] as string;
    if (STARTS.has(c) || ibanAt(p)) {
      const keep = reached ? anywhere : canStart;
      // A card in groups may start at any group of a run (cardInRun).
      const inRun = p > 1 && isCardSep(before) && isDigit(chars[p - 2]);
      for (const [kind, firsts, ends] of ENDS) {
        if (!firsts.includes(c)) continue;
        if (!reached && before !== "" && BEFORE[kind](before) && !(kind === "card" && inRun)) {
          continue;
        }
        for (const q of ends(t, p, keep)) {
          valQ.push(q);
          valKind.push(kind);
          reach[q] = 1;
          todo[q] = 1;
        }
      }
    }
    const a = mailFrom[p] as number;
    if (
      a >= 0 &&
      (reached || before === "" || !BEFORE.email(before)) &&
      domainEnds(a).length > 0 &&
      dotsOk(t.slice(p, a))
    ) {
      for (const q of domainEnds(a)) {
        if (!reached && !canStart(q)) continue;
        mailQ.push(q);
        reach[q] = 1;
        todo[q] = 1;
      }
    }
    if (valQ.length > v0 || mailQ.length > m0) {
      nodeP.push(p);
      valFrom.push(valQ.length);
      mailAt.push(mailQ.length);
    }
  }

  // Back: from each place, does a chain reach its end?
  const on = (q: number, kind: PiiKind) => goes[q] === 1 || endsFree(q, kind);
  for (let i = nodeP.length - 1; i >= 0; i--) {
    const p = nodeP[i] as number;
    if (goes[p] === 1) continue;
    for (let j = valFrom[i] as number; j < (valFrom[i + 1] as number); j++) {
      if (on(valQ[j] as number, valKind[j] as PiiKind)) goes[p] = 1;
    }
    for (let j = mailAt[i] as number; j < (mailAt[i + 1] as number); j++) {
      if (on(mailQ[j] as number, "email")) goes[p] = 1;
    }
  }

  // The values on a chain: those that a chain reaches, or that start one, and from whose end a
  // chain goes on; and those that a chain reaches and that end with their own boundary. Given
  // by kind in KIND_ORDER, each kind by start then end: the places are walked in order, and each
  // finder in ENDS gives its ends in order, so no sort is needed.
  const byKind: Found[][] = KINDS.map(() => []);
  for (let i = 0; i < nodeP.length; i++) {
    const p = nodeP[i] as number;
    const reached = reach[p] === 1;
    for (let j = valFrom[i] as number; j < (valFrom[i + 1] as number); j++) {
      const q = valQ[j] as number;
      const kind = valKind[j] as PiiKind;
      if (goes[q] === 1 || (reached && endsFree(q, kind))) {
        (byKind[KIND_ORDER[kind]] as Found[]).push({ kind, start: p, end: q });
      }
    }
    let last = -1;
    for (let j = mailAt[i] as number; j < (mailAt[i + 1] as number); j++) {
      const q = mailQ[j] as number;
      if (goes[q] === 1 || (reached && endsFree(q, "email"))) last = q;
    }
    if (last >= 0)
      (byKind[KIND_ORDER.email] as Found[]).push({ kind: "email", start: p, end: last });
  }
  return byKind.flat();
}

/** Some place of the span holds `v` in `taken`: a plain loop, with no view made per span. */
function holds(taken: Uint8Array, s: Found, v: number): boolean {
  for (let i = s.start; i < s.end; i++) if (taken[i] === v) return true;
  return false;
}

/** The values of one pass, in code points, sorted by start, never overlapping (2. above). */
function onePass(t: Points): Found[] {
  const found = t.spans(0, t.length);
  // Already by kind, then start, then end (touching).
  const touch = touching(t, found);
  const taken = new Uint8Array(t.length);
  const kept: Found[] = [];
  const lost: Found[] = [];
  for (const span of [...touch, ...found]) {
    if (holds(taken, span, 1)) {
      lost.push(span);
    } else {
      taken.fill(1, span.start, span.end);
      kept.push(span);
    }
  }
  // A loser that reaches past the winners joins the winner it overlaps.
  const wider = lost.filter((s) => holds(taken, s, 0));
  if (wider.length === 0) return kept.sort((a, b) => a.start - b.start);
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

/** One span over a group of overlapping spans, of the kind of its longest part (on a tie, the
 * earlier kind, then the earlier start): parts of one kind keep it. */
function joined(group: Found[]): Found {
  let longest = group[0] as Found;
  if (group.length === 1) return longest;
  for (const s of group) {
    const d = s.end - s.start - (longest.end - longest.start);
    const k = KIND_ORDER[s.kind] - KIND_ORDER[longest.kind];
    if (d > 0 || (d === 0 && (k < 0 || (k === 0 && s.start < longest.start)))) longest = s;
  }
  return {
    kind: longest.kind,
    start: Math.min(...group.map((s) => s.start)),
    end: Math.max(...group.map((s) => s.end)),
  };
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

/** The spans of `found` that touch a character that is not white space and lies outside every
 * span of `found`: blanking the span gives that character a boundary it did not have, so the next
 * pass may find more. A neighbour inside another span of the same pass is blanked too, which
 * frees nothing between them, so it does not count. */
function touchingOnes(t: Points, found: Found[]): Found[] {
  const cover = new Uint8Array(t.length);
  for (const s of found) cover.fill(1, s.start, s.end);
  const free = (i: number) => {
    const c = t.chars[i];
    return c !== undefined && cover[i] !== 1 && !isSpace(c);
  };
  return found.filter((s) => free(s.start - 1) || free(s.end));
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
/** An id written as a UUID: 8-4-4-4-12 hex digits with a version digit 1 to 8 and a variant
 * digit 8, 9, a or b (what gen_random_uuid() makes), no hex digit touching either end. The markers
 * matter: a card written 4-4-4-4 fits a plain 8-4-4-4-12 shape, and must stay found. The digit
 * groups inside it can pass a card or T.C. check by chance (about 1 in 1,500 random ids), so
 * nothing inside one is a personal value. */
const UUID =
  /(?<![0-9A-Fa-f])[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[1-8][0-9A-Fa-f]{3}-[89ABab][0-9A-Fa-f]{3}-[0-9A-Fa-f]{12}(?![0-9A-Fa-f])/gu;

export function findIdentifiers(text: string, limit = MAX_SPANS, passes = MAX_PASSES): Found[] {
  // Values that touch are found too: see "Values that touch" above.
  const first = new Points(text);
  const n = first.length;
  const ids = Array.from(text.matchAll(UUID), (m): [number, number] => [
    m.index,
    m.index + m[0].length,
  ]);
  // A span that lies wholly inside a UUID is not a value (personal.py, `_outside_ids`).
  const outsideIds = (spans: Found[]): Found[] =>
    ids.length === 0
      ? spans
      : spans.filter((s) => {
          const a = first.unit[s.start] as number;
          const b = first.unit[s.end] as number;
          return !ids.some(([lo, hi]) => lo <= a && b <= hi);
        });
  let found = outsideIds(onePass(first));
  const spans: Found[] = [...found];
  let work = first;
  let touched = touchingOnes(work, found);
  for (let pass = 1; pass < passes && touched.length > 0; pass++) {
    work = new Points(blanked(work, found));
    found = [];
    for (const [low, high] of around(touched, n)) {
      // A stretch over the whole text is the text itself: no second copy to read.
      const part = low === 0 && high === n ? work : new Points(work.slice(low, high));
      const lifted = onePass(part).map((s) => ({
        kind: s.kind,
        start: low + s.start,
        end: low + s.end,
      }));
      for (const s of outsideIds(lifted)) {
        if ((low > 0 && s.start === low) || (high < n && s.end === high)) continue;
        found.push(s);
      }
    }
    spans.push(...found);
    touched = touchingOnes(work, found);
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
