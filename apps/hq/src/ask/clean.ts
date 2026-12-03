// What Yorum may show. The stored "thinking" holds every text block of the reply that had no good
// citation, split into lines, and the Known sentences with no fact come under Yorum too (ask.md
// section 8). In a real reply many of those are not reasoning: markdown marks, a bullet whose cited
// piece was taken out, the half sentence on either side of a citation, a heading, or text lifted
// from a passage (even a line of YAML). This file keeps only short plain sentences of the Brain's
// own. Pure: the screen and the copy both read it, so they say the same.

/** Inline markdown marks out: bold, italics, code. Leading "#" and bullets out. */
export function plain(text: string): string {
  return text
    .replace(/^\s*#{1,6}\s+/, "")
    .replace(/^\s*[-*•]\s*/, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/(^|[\s(])\*(\S(?:.*?\S)?)\*(?=$|[\s.,;:!?)])/g, "$1$2")
    .replace(/\*\*/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** A heading: the whole line bold, or a markdown "#" line. A label is not a thought. */
function isHeading(line: string): boolean {
  const t = line.replace(/^\s*[-*•]\s*/, "").trim();
  return /^#{1,6}\s/.test(t) || /^\*\*[^*]+\*\*:?$/.test(t) || /^__[^_]+__:?$/.test(t);
}

/** Looks like code, YAML, a table or markup, not a sentence of ours. */
export function looksLikeCode(line: string): boolean {
  return (
    /[{}<>=|`\\[\]]/.test(line) ||
    /(^|\s)#\s?\S/.test(line) ||
    /^[a-z_][a-z0-9_]*\s*:/.test(line.trim()) ||
    // Table cells glued together ("20 haftaİlk toplantıdan"): a row of a table, not a sentence (call).
    /\p{Ll}\p{Lu}/u.test(line)
  );
}

const words = (text: string) => text.toLocaleLowerCase("tr").match(/[\p{L}\p{N}]+/gu) ?? [];

const trigrams = (ws: readonly string[]) =>
  ws.length < 3 ? [ws.join(" ")] : ws.slice(2).map((w, i) => `${ws[i]} ${ws[i + 1]} ${w}`);

/** How much of a line must stand word for word, in order, in a quote to count as lifted (call). */
const LIFTED = 0.75;

/** A line lifted from a source: most of its runs of three words stand in one of the quotes. */
export function isLifted(line: string, quotes: readonly string[]): boolean {
  const own = words(line);
  if (own.length === 0) return false;
  const grams = trigrams(own);
  return quotes.some((q) => {
    const theirs = words(q);
    if (theirs.length === 0) return false;
    const set = new Set(trigrams(theirs));
    if (own.length < 3) return ` ${theirs.join(" ")} `.includes(` ${own.join(" ")} `);
    return grams.filter((g) => set.has(g)).length / grams.length >= LIFTED;
  });
}

/** Fewer words than this is a fragment (call). */
const MIN_WORDS = 3;

/**
 * One line as a sentence of Yorum, or null. A whole clause that leads into a quote ("… içindir:")
 * keeps its words and ends with a period (call). A line that starts in lower case continues a
 * sentence cut by a citation; a line with no end mark is the other half. Neither is reasoning.
 */
export function asSentence(raw: string): string | null {
  if (isHeading(raw)) return null;
  let line = plain(raw);
  if (line === "" || looksLikeCode(line)) return null;
  if (words(line).length < MIN_WORDS) return null;
  if (!/^["'“‘(«]?[\p{Lu}\p{N}%$€₺]/u.test(line)) return null;
  if (/:$/.test(line)) line = `${line.slice(0, -1).trimEnd()}.`;
  if (!/[.!?…]["'”’)»]?$/u.test(line)) return null;
  return line;
}

const REFUSED = /^Doğrulanamadı:\s*/u;

/**
 * Yorum's lines: the Known sentences with no fact, then the stored thinking, each cleaned, with
 * fragments and repeats left out, and uncited thinking lifted from a source left out. "Doğrulanamadı: …" keeps its word in front.
 */
export function yorumLines(
  noFact: readonly string[],
  thinking: readonly string[],
  allQuotes: readonly string[],
): string[] {
  const out: string[] = [];
  const add = (line: string | null) => {
    if (line !== null && !out.includes(line)) out.push(line);
  };
  // A Known sentence with no fact was cited and passed the quote check: it stays, cleaned (ask.md: "shown as
  // Yorum"). Only uncited thinking is tested for text lifted from a source.
  for (const k of noFact) add(asSentence(k));
  for (const raw of thinking) {
    const refused = REFUSED.exec(raw.trim());
    const body = refused ? raw.trim().slice(refused[0].length) : raw;
    const line = asSentence(body);
    if (line === null || isLifted(line, allQuotes)) continue;
    add(refused ? `Doğrulanamadı: ${line}` : line);
  }
  return out;
}
