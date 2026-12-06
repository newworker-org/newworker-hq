// Spans of personal data in a text. Offsets count code points (the record service counts Python
// string indexes), so a letter outside the Basic Multilingual Plane is one step, never two.

export type Span = { start: number; end: number };
export type Piece = { text: string; marked: boolean };

/**
 * Splits a text into plain and marked pieces. A span is clamped to the text; one that is empty, backwards,
 * outside the text or that overlaps an earlier span is skipped. Spans may come in any order.
 */
export function markSpans(text: string, spans: readonly Span[] | undefined): Piece[] {
  const letters = Array.from(text);
  const ordered = [...(spans ?? [])].sort((a, b) => a.start - b.start || a.end - b.end);
  const pieces: Piece[] = [];
  let at = 0;
  for (const s of ordered) {
    const start = Math.max(0, s.start);
    const end = Math.min(letters.length, s.end);
    if (!(start < end) || start < at) continue;
    if (start > at) pieces.push({ text: letters.slice(at, start).join(""), marked: false });
    pieces.push({ text: letters.slice(start, end).join(""), marked: true });
    at = end;
  }
  if (at < letters.length) pieces.push({ text: letters.slice(at).join(""), marked: false });
  return pieces.length === 0 ? [{ text, marked: false }] : pieces;
}
