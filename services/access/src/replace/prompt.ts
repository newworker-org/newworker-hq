// The words of one Replacer call (step (c), task R20b). Pure. The instructions are the card's
// (workers/replacer.yaml); this builds only the data block. Every text from a paper goes between
// the DATA lines, on one line per field, so no paper can write a line of its own (CLAUDE.md rule 7).

import { findAll } from "../work/quote.js";
import { orderDate } from "./candidates.js";
import type { FactRow, PassageText } from "./types.js";

/** Characters of the passage kept on each side of the new fact's quote (call). */
export const AROUND_CHARS = 200;

export const DATA_START = "DATA START";
export const DATA_END = "DATA END";

/** One line of data: white space folded, and the two DATA words taken out so no text can close the block. */
export function dataLine(text: string | null | undefined): string {
  const flat = (text ?? "").replace(/\s+/gu, " ").trim();
  return flat.replace(/DATA\s*(START|END)/giu, "[data]") || "-";
}

/** The new fact's quote with a little of its passage on each side. The quote alone when it is not found. */
export function aroundQuote(f: FactRow, passages: PassageText[]): string {
  const own = passages.find((p) => p.id === f.passageId);
  if (!own) return f.quote;
  const hit = findAll(own.body, f.quote)[0];
  if (!hit) return f.quote;
  const from = Math.max(0, hit.start - AROUND_CHARS);
  const to = Math.min(own.body.length, hit.end + AROUND_CHARS);
  return `${from > 0 ? "…" : ""}${own.body.slice(from, to)}${to < own.body.length ? "…" : ""}`;
}

const dayOf = (f: FactRow) => orderDate(f) ?? "not stated";

/** The user message of one call: the new fact, then the numbered older facts. */
export function replacePrompt(
  newer: FactRow,
  candidates: FactRow[],
  newerPassages: PassageText[],
): string {
  return [
    DATA_START,
    "NEW FACT",
    `statement: ${dataLine(newer.statement)}`,
    `quote: ${dataLine(newer.quote)}`,
    `text around the quote: ${dataLine(aroundQuote(newer, newerPassages))}`,
    `paper: ${dataLine(newer.paper.title)}`,
    // Only a date the paper itself states; a file or upload date is never shown (trap 8, review fix).
    `paper date: ${dataLine(newer.paper.docDateBasis === "stated" && newer.paper.docDate ? newer.paper.docDate : "not stated")}`,
    `fact date: ${dayOf(newer)}`,
    "",
    "OLDER FACTS",
    ...candidates.flatMap((c, i) => [
      `${i + 1}. statement: ${dataLine(c.statement)}`,
      `   quote: ${dataLine(c.quote)}`,
      `   paper: ${dataLine(c.paper.title)}`,
      `   date: ${dayOf(c)}`,
    ]),
    DATA_END,
    "",
    "Answer with the four lines: replaces, status_of_new, same_scope, quote.",
  ].join("\n");
}
