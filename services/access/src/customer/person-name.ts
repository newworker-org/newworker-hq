// Finds a person's name in running text and in addresses, however it is written: large or small letters, with or without
// Turkish marks, and with an ending ("Örnek Kişi'nin", "Örnek Kişiyle"). For an erase, and to keep names out of what the
// writer says. When in doubt it takes too much: another person whose name begins the same is found too. Pure.

/** Letters that stand for each other when a name is typed without care. */
const ALIKE = ["cçCÇ", "gğGĞ", "iıİI", "oöOÖ", "sşSŞ", "uüûUÜÛ", "aâAÂ"];
const letter = (l: string) =>
  `[${ALIKE.find((a) => a.includes(l)) ?? l.toLowerCase() + l.toUpperCase()}]`;
/** The words of a name, each as the pattern of its letters. */
const patterns = (name: string) =>
  (name.normalize("NFC").match(/[\p{L}\p{N}]+/gu) ?? []).map((w) => [...w].map(letter).join(""));

const NOWHERE = /(?!)/gu;
const BEGINS = "(?<![\\p{L}\\p{N}])";
/** The name in running text, with the ending that hangs on it. */
function inText(name: string): RegExp {
  const words = patterns(name);
  if (words.length === 0) return NOWHERE;
  return new RegExp(`${BEGINS}${words.join("[^\\p{L}\\p{N}]+")}\\p{L}*`, "gu");
}
/** In an address its words may stand together, and other words around them. */
function inAddress(name: string): RegExp {
  const words = patterns(name);
  return words.length === 0 ? NOWHERE : new RegExp(words.join("[^\\p{L}\\p{N}]*"), "gu");
}

export const hasName = (text: string, name: string): boolean =>
  inText(name).test(text.normalize("NFC"));

/** The text without the name. "[…]" stands where it stood. */
export const blankName = (text: string, name: string): string =>
  hasName(text, name) ? text.normalize("NFC").replace(inText(name), "[…]") : text;

/**
 * Whether a word of the name stands in the text by itself, as a name does: with a large first letter. Many names are plain
 * words too, so nothing is blanked for it: a person looks. A word that "except" has too, the name of the company, is no sign.
 */
export function hasPartOf(text: string, name: string, except = ""): boolean {
  const common = patterns(except);
  const parts = patterns(name)
    .filter((w) => !common.includes(w))
    .map((w) => `${BEGINS}${w}(?![\\p{L}\\p{N}])`);
  return parts.some((p) =>
    [...text.normalize("NFC").matchAll(new RegExp(p, "gu"))].some(([w]) => /^\p{Lu}/u.test(w)),
  );
}

const decoded = (part: string) => {
  const plain = part.replaceAll("+", " ");
  try {
    return decodeURIComponent(plain).normalize("NFC");
  } catch {
    return plain;
  }
};

/** The address without what names the person: the site alone, or no site at all when its own name is theirs. */
export function blankAddress(address: string, name: string): string {
  const url = URL.parse(address);
  if (!url) return address;
  if (inAddress(name).test(decoded(url.host))) return "https://erased.invalid/";
  const rest = decoded(url.pathname + url.search + url.hash);
  return inAddress(name).test(rest) ? `${url.protocol}//${url.host}/` : address;
}
