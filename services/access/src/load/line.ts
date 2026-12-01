// A line of context in front of a passage (task S3). Built by code from what is stored, no model call.
// The line goes only into the text that is given a meaning. The stored passage text does not change, and the
// quote check still reads the true text. Text read from a file is data: it is cut and copied, never obeyed.

import { titleLine } from "../data/title-facts.js";

/** The name of this way of making the text, put in the share headers so old and new never mix. */
export const LINE_BUILD = "line-1";
/** The longest line, in characters. */
export const LINE_MAX = 240;
const SEP = " > ";
const DOT = " · ";
/** Where the paper's own company line is looked for: the first characters of its first passage. */
export const COMPANY_WINDOW = 600;

export type LineParts = {
  /** record.title */
  title: string;
  /** passage.context: the file's title, then the headings above the passage, joined with " > ". */
  context: string | null;
  /** The body of the record's first passage (its title line and company line are looked for in it). */
  firstBody: string | null;
  /** record.doc_date as YYYY-MM-DD, and how it was found. Only "stated" is used. */
  docDate: string | null;
  dateBasis: string | null;
};

const letters = (s: string) => (s.match(/\p{L}/gu) ?? []).length;
/** A title that is a code or a date and says nothing: under 8 letters. */
export const isCodeTitle = (title: string) => letters(title) < 8;

export const GOLD_FORMS =
  "A\\.?\\s?Ş\\.?|Anonim Şirketi|Limited Şirketi|Ltd\\.?(?:\\s?Şti\\.?)?|Holding|GmbH|Inc\\.?|San\\.? ve Tic\\.?";
export const BODY_FORMS =
  "Üniversitesi|ÜNİVERSİTESİ|Bakanlığı|BAKANLIĞI|Belediyesi|BELEDİYESİ|Başkanlığı|BAŞKANLIĞI|Kurumu|KURUMU|Müdürlüğü|MÜDÜRLÜĞÜ|Kurulu|KURULU";
export const WORD = "\\p{Lu}[\\p{L}\\p{N}'’.&-]*";
// One to five capitalised words, then a company form (or, second choice, a body form).
const COMPANY = new RegExp(`((?:${WORD}\\s+){1,5}(?:${GOLD_FORMS}))(?![\\p{L}])`, "u");
const BODY = new RegExp(`((?:${WORD}\\s+){0,4}(?:${BODY_FORMS}))(?![\\p{L}])`, "u");

/**
 * Whose paper it is, when the paper itself says so near its top: the first company name (a name ending in A.Ş.,
 * Ltd. Şti., Anonim Şirketi and the like), else the first body (a university, ministry, municipality, institution),
 * in the first COMPANY_WINDOW characters of the text. Null when there is none. Code only.
 */
export function companyLine(text: string | null): string | null {
  if (!text) return null;
  const top = text
    .slice(0, COMPANY_WINDOW)
    .replace(/^[\s#]+/gm, "")
    .replace(/\s+/g, " ");
  const m = COMPANY.exec(top) ?? BODY.exec(top);
  return m ? (m[1] as string).trim() : null;
}

/** The segments of a context, the file's title first. */
const segments = (context: string | null) =>
  (context ?? "")
    .split(SEP)
    .map((s) => s.trim())
    .filter((s) => s !== "");

/** The whole line cut at a boundary of whole characters. */
function cut(line: string, max: number): string {
  if (line.length <= max) return line;
  let out = "";
  for (const { segment } of new Intl.Segmenter("tr", { granularity: "grapheme" }).segment(line)) {
    if (out.length + segment.length > max - 1) break;
    out += segment;
  }
  return `${out.trimEnd()}…`;
}

/**
 * The line for one passage, or null when no part is known. Parts in order: the file's title (the title line of
 * the first passage when record.title is a code), the headings, whose paper it is (when the paper says so and the
 * words are not in the title already), the date (only a date the paper itself states). A missing part, and its
 * separator, is left out. Over LINE_MAX the middle headings go first, then the line is cut.
 */
export function passageLine(
  p: LineParts,
  options: { leaveOutCompany?: boolean } = {},
): string | null {
  const parts = segments(p.context);
  let title = parts[0] ?? p.title.trim();
  if (isCodeTitle(title) || title === "") {
    const real = p.firstBody ? titleLine(p.firstBody) : null;
    title = real ?? title;
  }
  const headings = parts.slice(1);
  // The measure's second form (task S3): a title that is itself the company line, and the company part, are left out.
  if (options.leaveOutCompany && companyLine(title) !== null) title = "";
  const company = options.leaveOutCompany ? null : companyLine(p.firstBody);
  const tail: string[] = [];
  if (company && !title.toLowerCase().includes(company.toLowerCase())) tail.push(company);
  if (p.dateBasis === "stated" && p.docDate) tail.push(p.docDate);
  const build = (h: string[]) =>
    [[title, ...h].filter((s) => s !== "").join(SEP), ...tail].filter((s) => s !== "").join(DOT);
  let line = build(headings);
  // Drop the middle headings, keeping the one nearest the passage.
  let kept = headings;
  while (line.length > LINE_MAX && kept.length > 1) {
    kept = [kept[kept.length - 1] as string];
    line = build(kept);
  }
  line = cut(line, LINE_MAX);
  return line === "" ? null : line;
}

/** The text the meaning model is given: the line, a new line, the body. No line: the body alone. */
export const lineText = (line: string | null, body: string) =>
  line === null ? body : `${line}\n${body}`;
