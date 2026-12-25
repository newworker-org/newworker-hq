// The numbers of people in the words of a file. A register prints them beside the names of a board, a release beside its
// contact. No case of ours needs one, so they go before anybody reads the text, and the page keeps none. Pure.
//
// The finder is the one that guards our searches (src/model/finders.ts): identity numbers, IBANs, telephones, e-mail
// addresses, plates and cards. It knows whole numbers by their check digits. A register often prints only a part of one
// ("12*******34"), which no check digit proves, so these are found here. Every pattern looks at so many characters from each
// place and no more.

import { findIdentifiers } from "../model/finders.js";
import { MASK } from "../share/scrub.js";

/** A digit, or a sign that stands for one. */
const D = "[0-9*•●#xX]";
const NO = "(?:numara(?:s[ıIiİ])?|no)";
const I = "[ıIiİ]";
const LABEL = `(?:k${I}ml${I}k(?: kart${I})? ${NO}|t\\.? ?c\\.? ?(?:k${I}ml${I}k ?)?${NO}|tckn|pasaport(?: ${NO})?)`;
/** What stands behind "kimlik no" or in front of it is one, however little of it is printed. */
const AFTER = new RegExp(
  `((?<!\\p{L})${LABEL}[\\s:.…=(/-]{0,6})[a-z]?${D}{3,20}(?: ${D}{2,4}){0,4}`,
  "giu",
);
const BEFORE = new RegExp(`(?<!${D})${D}{3,20}(?= {0,3}\\(?${LABEL})`, "giu");
/** Eleven or so digits with some of them covered, in one piece or in groups. */
const COVERED = new RegExp(`(?<!${D})(?:${D}{9,14}|${D}{1,4}(?:[ -]${D}{2,4}){2,4})(?!${D})`, "gu");
const isCovered = (run: string) => {
  const signs = run.replace(/[0-9 -]/g, "").length;
  const digits = run.replace(/[^0-9]/g, "").length;
  return digits > 0 && signs >= 3 && digits + signs >= 9;
};

const parts = (text: string) =>
  text
    .replace(AFTER, `$1${MASK}`)
    .replace(BEFORE, MASK)
    .replace(COVERED, (run) => (isCovered(run) ? MASK : run));

/** The words without them. A sign stands where one stood. */
export function withoutNumbers(words: string): string {
  const text = parts(words);
  let out = "";
  let at = 0;
  for (const { start, end } of findIdentifiers(text, Number.POSITIVE_INFINITY)) {
    out += text.slice(at, start) + MASK;
    at = end;
  }
  return out + text.slice(at);
}

/** Whether an identity number stands in the words, or a part of one. */
export function hasIdentity(text: string): boolean {
  const open = text.replaceAll(MASK, " ");
  return parts(open) !== open || findIdentifiers(open).some((f) => f.kind === "tc_kimlik");
}
