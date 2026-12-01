// Task P9: what a paper says about old and new, found by code from its own words. Pure. Text read from a file is
// data: it is searched, never obeyed.

import { fold } from "../work/fold.js";

/** doc_kind values that are periodic: one after another, never "replaced". */
export const PERIODIC_KINDS = new Set(["invoice", "meeting_note", "transcript", "mail", "cv"]);
/** A family larger than this links only by replace words that name the other paper. */
export const BIG_FAMILY = 5;

const letters = (s: string) => (s.match(/\p{L}/gu) ?? []).length;

/** The title with dates, numbers and version words taken off, folded. Null when under 8 letters are left. */
export function familyKey(title: string): string | null {
  const k = fold(title)
    .replace(/\b\d{1,4}[./-]\d{1,2}[./-]\d{1,4}\b/g, " ")
    .replace(/\b(v|ver|versiyon|surum|sürüm|rev|revizyon|no|nr)\.?\s*\d+(\.\d+)*\b/g, " ")
    .replace(/\b(taslak|guncel|yeni|eski|final)\b/g, " ")
    .replace(/\d+/g, " ")
    .replace(/[^\p{L}]+/gu, " ")
    .trim();
  return letters(k) < 8 ? null : k;
}

/** A version mark in the first text: "v2.1", "Rev. 3", "Sürüm 4". Answers its numbers, or null. */
export function versionMark(
  text: string,
): { numbers: number[]; index: number; length: number } | null {
  const m =
    /(?:\bv|\bver\.?|versiyon|s[uü]r[uü]m|\brev\.?|revizyon)\s*\.?\s*(\d+(?:\.\d+)*)/iu.exec(
      text.slice(0, 1500),
    );
  return m?.[1]
    ? { numbers: m[1].split(".").map(Number), index: m.index, length: m[0].length }
    : null;
}

export function compareVersions(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

/**
 * Replace phrases (whole phrases, never one word). "(Değişik: <date>" is the legal form. A phrase that only says
 * "cancelled" counts only with a named paper (`names`: the other paper's title or number, folded by the caller).
 */
const STRONG: RegExp[] = [
  /y[uü]r[uü]rl[uü]kten kald[ıi]r[ıi]lm[ıi][sş]t[ıi]r/giu,
  /yerine ge[cç]mek [uü]zere/giu,
  /yerine ge[cç]er/giu,
  /\(de[gğ]i[sş]ik\s*:\s*\d/giu,
  /\bsupersedes\b/giu,
  /\breplaces (?:the )?(?:previous|earlier|old)\b/giu,
];
const WEAK: RegExp[] = [/iptal edilmi[sş]tir/giu, /\breplaces\b/giu, /\bin place of\b/giu];

export type ReplaceHit = { quote: string; start: number; end: number; namesOther: boolean };

/** The sentence around a hit, as exact text of the body. */
export function sentenceAround(
  body: string,
  at: number,
  to: number,
): { quote: string; start: number; end: number } {
  let s = at;
  while (s > 0 && !/[.!?\n]/.test(body[s - 1] ?? "")) s--;
  let e = to;
  while (e < body.length && !/[.!?\n]/.test(body[e] ?? "")) e++;
  if (e < body.length) e++;
  const raw = body.slice(s, e);
  const lead = raw.length - raw.trimStart().length;
  const quote = raw.trim();
  return { quote, start: s + lead, end: s + lead + quote.length };
}

/** Replace phrases in a passage body. `otherTitle` and `otherDate` (YYYY-MM-DD) say what "names the other paper" means. */
export function replaceHits(
  body: string,
  otherTitle: string | null,
  otherDate: string | null,
): ReplaceHit[] {
  const out: ReplaceHit[] = [];
  const key = otherTitle ? familyKey(otherTitle) : null;
  const dateForms = otherDate ? dateForm(otherDate) : [];
  const run = (res: RegExp[], strong: boolean) => {
    for (const re of res) {
      for (const m of body.matchAll(new RegExp(re.source, re.flags))) {
        const s = sentenceAround(body, m.index, m.index + m[0].length);
        if (s.quote.split(/\s+/).length < 3) continue;
        const f = fold(s.quote);
        const names =
          (key !== null && f.includes(key)) || dateForms.some((d) => s.quote.includes(d));
        if (!strong && !names) continue;
        out.push({ ...s, namesOther: names });
      }
    }
  };
  run(STRONG, true);
  run(WEAK, false);
  return out;
}

/** The ways a date may be written in Turkish papers: 12.03.2025 and 12/03/2025. */
export function dateForm(iso: string): string[] {
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return [];
  return [`${d}.${m}.${y}`, `${d}/${m}/${y}`];
}

export type PaperInfo = {
  recordId: string;
  title: string;
  docKind: string | null;
  /** record.doc_date only when the paper states it. */
  statedDate: string | null;
  version: number[] | null;
  /** The sentence of the first passage that holds the version mark, with its place (a proof when no replace words). */
  markProof?: ReplaceHit | null;
};

/** Old and new by the paper's own marks: the stated date, else the version. Null when they do not say. */
export function orderPair(
  a: PaperInfo,
  b: PaperInfo,
): { older: PaperInfo; newer: PaperInfo; by: "date" | "version" } | null {
  if (a.statedDate && b.statedDate && a.statedDate !== b.statedDate) {
    return a.statedDate < b.statedDate
      ? { older: a, newer: b, by: "date" }
      : { older: b, newer: a, by: "date" };
  }
  if (a.version && b.version) {
    const c = compareVersions(a.version, b.version);
    if (c !== 0)
      return c < 0 ? { older: a, newer: b, by: "version" } : { older: b, newer: a, by: "version" };
  }
  return null;
}

/** Share of the smaller word set that is in both. 1 = the same words. */
export function overlap(a: readonly string[], b: readonly string[]): number {
  const sa = new Set(a);
  const sb = new Set(b);
  if (sa.size === 0 || sb.size === 0) return 0;
  let n = 0;
  for (const w of sa) if (sb.has(w)) n++;
  return n / Math.min(sa.size, sb.size);
}
/** The least overlap of top words for one family (call: to be set on the 70 files, made questions only). */
export const MIN_OVERLAP = 0.3;

export type PairVerdict =
  | {
      link: true;
      older: PaperInfo;
      newer: PaperInfo;
      by: "date" | "version" | "words";
      proof: ReplaceHit | null;
    }
  | { link: false; why: string; askModel?: boolean };

/**
 * The decision for two papers of one family, before the owner and who-sees checks (those are in the data module).
 * `hitsInNewer` are the replace phrases found in the newer-or-either paper; `familySize` the records in the family.
 */
export function decidePair(args: {
  a: PaperInfo;
  b: PaperInfo;
  words: number;
  hitsA: ReplaceHit[];
  hitsB: ReplaceHit[];
  familySize: number;
}): PairVerdict {
  const { a, b } = args;
  if (PERIODIC_KINDS.has(a.docKind ?? "") || PERIODIC_KINDS.has(b.docKind ?? ""))
    return { link: false, why: "periodic" };
  if (args.words < MIN_OVERLAP) return { link: false, why: "words differ" };
  const ordered = orderPair(a, b);
  const named = [
    ...args.hitsA.map((h) => ({ h, in: a })),
    ...args.hitsB.map((h) => ({ h, in: b })),
  ].filter((x) => x.h.namesOther);
  if (args.familySize > BIG_FAMILY) {
    // Replace words naming the other paper, in the newer one, and nothing else.
    const hit = named.find((x) => !ordered || x.in === ordered.newer);
    if (!hit) return { link: false, why: "big family, no named replace words" };
    const newer = hit.in;
    const older = newer === a ? b : a;
    if (ordered && ordered.newer !== newer) return { link: false, why: "words and dates disagree" };
    return { link: true, older, newer, by: "words", proof: hit.h };
  }
  if (ordered) {
    const inNewer = ordered.newer === a ? args.hitsA : args.hitsB;
    if (ordered.by === "version") {
      return {
        link: true,
        older: ordered.older,
        newer: ordered.newer,
        by: "version",
        proof: inNewer[0] ?? ordered.newer.markProof ?? null,
      };
    }
    // A newer date alone is not enough: the newer paper must also say it replaces something.
    // Only a hit that names the other paper (its title or date) counts: "yürürlükten kaldırılmıştır" alone may be
    // about any other regulation.
    if (inNewer.some((h) => h.namesOther))
      return {
        link: true,
        older: ordered.older,
        newer: ordered.newer,
        by: "date",
        proof: inNewer.find((h) => h.namesOther) ?? null,
      };
    return { link: false, why: "date only", askModel: true };
  }
  const hit = named[0];
  if (hit)
    return { link: true, older: hit.in === a ? b : a, newer: hit.in, by: "words", proof: hit.h };
  return { link: false, why: "no order", askModel: true };
}
