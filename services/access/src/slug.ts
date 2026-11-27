// A Brain's slug, made from its name: small letters a to z, digits, single dashes between them.
// Turkish letters are folded (ı and İ to i, ş to s, ğ to g, ü to u, ö to o, ç to c), and every
// other accent is stripped. Anything else becomes a dash.

/** Letters that have no accent to strip, and so need their own plain form. */
const PLAIN: Readonly<Record<string, string>> = {
  ı: "i",
  ß: "ss",
  æ: "ae",
  œ: "oe",
  ø: "o",
  ł: "l",
  đ: "d",
  ð: "d",
  þ: "th",
};

/** The longest slug the contract allows. */
export const SLUG_MAX = 80;

/** The slug for a name. Empty when the name has no letter or digit left after folding. */
export function slugFromName(name: string): string {
  const folded = name
    // Small letters first, in Turkish: "I" becomes "ı" and "İ" becomes "i".
    .toLocaleLowerCase("tr")
    // Split each letter from its accents, then drop the accents (combining marks).
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(/[ıßæœøłđðþ]/g, (letter) => PLAIN[letter] ?? letter);
  return folded
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, SLUG_MAX)
    .replace(/-$/, "");
}
