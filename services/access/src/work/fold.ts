// The one Turkish case rule. Quote finding (quote.ts), name matching (match.ts), the leak guard
// (exam/guard.ts) and the Answerer's word search (data/answer.ts) all take it from here, so the
// rule is written once. Each keeps its own extra steps (quote marks, accents, punctuation) on top.
//
// In Turkish "I" is the capital of "ı" and "İ" the capital of "i". A database with no language
// setting only changes A to Z, and one set to English turns "I" into "i", so the stored text is
// folded in the query itself with the same letter pairs (as parameters, see foldSql below), and
// the words the Sort step gives are folded here. Both sides come out the same, whatever the
// database's language setting.

/** Capital Turkish letters, and the lower case each one becomes. Same order, one for one. */
export const CAPITALS = "İIŞĞÜÖÇÂÎÛ";
export const SMALLS = "iışğüöçâîû";

/** The Turkish small letters that become plain Latin ones (for translate), one for one. */
export const LATIN_FROM = "ışğüöçâîû";
export const LATIN_TO = "isguocaiu";

/** Turkish lower case: İ becomes i, I becomes ı. */
export const lower = (text: string): string => text.toLocaleLowerCase("tr");

/** The case rule for search: composed letters (NFC), then Turkish lower case. */
export const fold = (text: string): string => lower(text.normalize("NFC"));

/**
 * Plain Latin letters, for the places that are generous on purpose (the name compare, the guard):
 * ı becomes i, and accents go. Expects text that is already lower case.
 */
export const latin = (lowered: string): string =>
  lowered.replace(/ı/g, "i").normalize("NFD").replace(/\p{M}/gu, "");

/**
 * The fold in SQL, for a column or an expression of text: `foldSql("c.body", 8, 9)` gives
 * `lower(translate(c.body, $8, $9))`. The letter pairs (CAPITALS and SMALLS) travel as the two
 * parameters, never in the text of the statement (CLAUDE.md rule 5). The `lower` after `translate`
 * only meets A to Z, which every database changes the same way. (A capital that is not Turkish,
 * such as É in SOCIÉTÉ, is lowered by the code but not by a database with no language setting.)
 */
export const foldSql = (expression: string, from: number, to: number): string =>
  `lower(translate(normalize(${expression}, NFC), $${from}, $${to}))`;

/**
 * The same in SQL for plain Latin letters, on text that is already folded:
 * `latinSql(foldSql(...), 10, 11)`. It does what `latin` does for the Turkish letters
 * (LATIN_FROM and LATIN_TO are the two parameters).
 */
export const latinSql = (folded: string, from: number, to: number): string =>
  `translate(${folded}, $${from}, $${to})`;

/**
 * Curly and angle quote marks. With no language setting PostgreSQL's text parser takes them for
 * letters, so the word after a mark is stored with it and never found. Text that becomes words
 * (a fact on the database side, a question in code) has each of them turned into a space first,
 * the same marks both sides.
 */
export const MARKS = "\u201c\u201d\u201e\u00ab\u00bb\u2018\u2019";
export const MARK_SPACES = " ".repeat(MARKS.length);

/** In code: the marks become spaces. */
export const unmark = (text: string): string =>
  [...text].map((c) => (MARKS.includes(c) ? " " : c)).join("");

/** In SQL: `unmarkSql(expr, 12, 13)`, the two parameters being MARKS and MARK_SPACES. */
export const unmarkSql = (expression: string, from: number, to: number): string =>
  `translate(${expression}, $${from}, $${to})`;
