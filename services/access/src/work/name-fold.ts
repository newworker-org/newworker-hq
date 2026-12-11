// One way to fold a name or a short text for comparing (task R1.3). Shared: the twin finder before the Checker uses it
// here, and the find-or-make of things may take it too, so two spellings of one name fold the same in both places.
// Pure: no database, no clock.
//
// Folded: Turkish lower case (İ and ı, fold.ts), plain Latin letters (no accents), curly quote marks gone, and words
// only, one space between them. "ÖRNEK YAPI A.Ş." and "Örnek Yapı A.Ş." give "ornek yapi a s".

import { fold, latin, unmark } from "./fold.js";

/** A name or a text in the one form names are compared in: folded, plain Latin letters, words only. */
export const nameText = (text: string): string =>
  latin(fold(unmark(text)))
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w !== "")
    .join(" ");

/** The words of nameText. */
export const nameWords = (text: string): string[] => {
  const t = nameText(text);
  return t === "" ? [] : t.split(" ");
};

/**
 * The name with no space at all: the form the database side can make too (namePackedSql), for a first, generous
 * lookup. Code then compares nameText on what comes back.
 */
export const namePacked = (text: string): string => nameText(text).replaceAll(" ", "");

/** What namePackedSql drops: anything that is not a plain small Latin letter or a digit. A parameter, never SQL text. */
export const NOT_PACKED = "[^a-z0-9]+";
