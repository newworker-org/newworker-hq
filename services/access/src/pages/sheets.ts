// The pages inside one file: a PDF has several, and its text is one. Between two of them stands a sign that no text of a
// page has, so a quote may run over the end of a page, and code can still say on which one it stands. Pure.

import { even } from "./even.js";

/** Ends a page of a file (a "form feed", what a printer is told). */
export const SHEET = "\f";

/** The text with the number of each page in a line of its own, as an agent reads it. One page has no number. */
export function numbered(text: string): string {
  const sheets = text.split(SHEET);
  if (sheets.length === 1) return text;
  return sheets
    .map((words, i) =>
      words.trim() === ""
        ? `[page ${i + 1} of the file shows no words, so it may be a picture]`
        : `[page ${i + 1} of the file]\n${words}`,
    )
    .join("\n");
}

/** The page of the file on which a quote begins. Null: the file has one page, or the quote doesn't stand in it. */
export function sheetOf(text: string, quote: string): number | null {
  const sheets = text.split(SHEET).map(even);
  if (sheets.length === 1) return null;
  const words = even(quote);
  const on = sheets.findIndex((s) => s.includes(words));
  if (on >= 0) return on + 1;
  const over = sheets.findIndex((s, i) => even(`${s} ${sheets[i + 1] ?? ""}`).includes(words));
  return over < 0 ? null : over + 1;
}

/** The address of one page of a file. A browser opens the file there. */
export const atSheet = (address: string, sheet: number | null) =>
  sheet === null ? address : `${address.replace(/#.*$/, "")}#page=${sheet}`;
/** The page an address names (atSheet), or null. */
export const sheetIn = (address: string): number | null =>
  Number(/#page=([1-9]\d{0,4})$/.exec(address)?.[1] ?? 0) || null;
