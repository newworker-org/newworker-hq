// The source's exact words, marked inside their lines (designs/work-area.md 11b, Kanıt). The quote is
// found in the passage as it was read; personal data keeps its own mark beside it.

import { markSpans, type Span } from "./pii.js";

export type Mark = "quote" | "pii";
export type MarkedPiece = { text: string; mark: Mark | null };

/** Where the quote stands in the text, in code points, or null when the text does not hold it word for word. */
export function findQuote(text: string, quote: string): Span | null {
  const q = quote.trim();
  if (q === "") return null;
  const at = text.indexOf(q);
  if (at < 0) return null;
  const start = Array.from(text.slice(0, at)).length;
  return { start, end: start + Array.from(q).length };
}

/**
 * The text cut into plain pieces, the quote and the spans of personal data. Where personal data stands
 * inside the quote, the personal mark wins for those letters: who may see it matters more.
 */
export function markText(
  text: string,
  quote: Span | null,
  pii: readonly Span[] = [],
): MarkedPiece[] {
  const letters = Array.from(text);
  const kinds: (Mark | null)[] = letters.map(() => null);
  if (quote !== null)
    for (let i = Math.max(0, quote.start); i < Math.min(letters.length, quote.end); i++)
      kinds[i] = "quote";
  for (const piece of piiPlaces(text, pii))
    for (let i = piece.start; i < piece.end; i++) kinds[i] = "pii";
  const pieces: MarkedPiece[] = [];
  letters.forEach((letter, i) => {
    const last = pieces[pieces.length - 1];
    if (last !== undefined && last.mark === kinds[i]) last.text += letter;
    else pieces.push({ text: letter, mark: kinds[i] ?? null });
  });
  return pieces.length === 0 ? [{ text, mark: null }] : pieces;
}

/** The spans markSpans keeps (clamped, in order, no overlaps), as places in code points. */
function piiPlaces(text: string, spans: readonly Span[]): Span[] {
  const out: Span[] = [];
  let at = 0;
  for (const piece of markSpans(text, spans)) {
    const n = Array.from(piece.text).length;
    if (piece.marked) out.push({ start: at, end: at + n });
    at += n;
  }
  return out;
}
