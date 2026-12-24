// HTML that escapes whatever is put into it, so a word from a web page or from a person can never become part of the page.

export class Html {
  constructor(readonly text: string) {}
}
export type Part = Html | string | number | null | undefined | false | readonly Part[];

const ESCAPED: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
export const write = (p: Part): string => {
  if (p === null || p === undefined || p === false) return "";
  if (p instanceof Html) return p.text;
  if (typeof p === "object") return p.map(write).join("");
  return String(p).replace(/[&<>"']/g, (c) => ESCAPED[c] ?? c);
};
/** Text that is HTML or CSS already. Only for our own. */
export const raw = (text: string) => new Html(text);
/** Everything put into it is escaped, unless it was made by html itself. */
export const html = (words: TemplateStringsArray, ...parts: Part[]) =>
  new Html(words.map((w, i) => w + write(parts[i])).join(""));
