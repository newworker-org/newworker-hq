// Finds a person's name in running text, however it is written: large or small letters, with or without Turkish marks,
// and with an ending ("Örnek Kişi'nin", "Örnek Kişiyle"). For an erase, and to keep names out of what the writer says. Pure.

/** Letters that stand for each other when a name is typed without care. */
const ALIKE = ["cçCÇ", "gğGĞ", "iıİI", "oöOÖ", "sşSŞ", "uüûUÜÛ", "aâAÂ"];
const letter = (l: string) => {
  const alike = ALIKE.find((a) => a.includes(l)) ?? l.toLowerCase() + l.toUpperCase();
  return `[${alike.replace(/[\\\]^-]/g, "\\$&")}]`;
};
const words = (name: string) => name.normalize("NFC").match(/[\p{L}\p{N}]+/gu) ?? [];

/** The name in running text, with the ending that hangs on it. Null when there is no name to look for. */
export function nameInText(name: string): RegExp | null {
  const parts = words(name).map((w) => [...w].map(letter).join(""));
  if (parts.length === 0) return null;
  return new RegExp(`(?<![\\p{L}\\p{N}])${parts.join("[^\\p{L}\\p{N}]+")}\\p{L}*`, "gu");
}

export const hasName = (text: string, name: string): boolean =>
  nameInText(name)?.test(text.normalize("NFC")) ?? false;
