// One letter-for-letter fold for the look-alikes (task B1b). The result has the same length as the
// text, so a place found in the folded text is the same place in the real text. Turkish capitals
// first (İ to i, I to ı), then the Turkish letters become plain Latin ones. Pure.

const PLAIN: Record<string, string> = {
  ı: "i",
  ş: "s",
  ğ: "g",
  ü: "u",
  ö: "o",
  ç: "c",
  â: "a",
  î: "i",
  û: "u",
};

export function flat(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] as string;
    const low = ch.toLocaleLowerCase("tr");
    const one = low.length === 1 ? low : ch;
    out += PLAIN[one] ?? one;
  }
  return out;
}

/** Every letter is a capital (at least two letters): the new name then goes in capitals too. */
export const isAllCaps = (s: string): boolean => {
  const letters = s.match(/\p{L}/gu) ?? [];
  return letters.length >= 2 && s === s.toLocaleUpperCase("tr") && s !== s.toLocaleLowerCase("tr");
};

export const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
