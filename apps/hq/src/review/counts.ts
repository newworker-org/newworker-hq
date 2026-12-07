// The eleven counts of a review, from `counts` of GET batches/:id. A key that is missing is zero.

import { KINDS } from "./words.js";

export type Counts = Readonly<Record<string, number>>;

export const n = (counts: Counts, key: string): number => counts[key] ?? 0;

/**
 * Okunamayan: the sum of every upload:refused:<reason>, file:skipped, file:failed and file:needs_ocr
 * (api.md, "The kind `unread` of the review").
 */
export function unreadOf(counts: Counts): number {
  let sum = n(counts, "file:skipped") + n(counts, "file:failed") + n(counts, "file:needs_ocr");
  for (const [key, value] of Object.entries(counts)) {
    // A file the Brain already had is a repeat, never an unread one.
    if (key.startsWith("upload:refused:") && !SEEN_REASONS.includes(key.slice(15))) sum += value;
  }
  return sum;
}

/** The reasons that mean "the Brain already had this file". */
export const SEEN_REASONS = ["seen", "duplicate"];

/** Tekrar: the files the Brain already had, counted as seen or as refused for being a copy. */
export function repeatOf(counts: Counts): number {
  return (
    n(counts, "upload:seen") +
    SEEN_REASONS.reduce((a, r) => a + n(counts, `upload:refused:${r}`), 0)
  );
}

export type KindCount = { key: string; word: string; n: number };

export function eleven(counts: Counts): KindCount[] {
  return KINDS.map((k) => ({
    key: k.key,
    word: k.word,
    n:
      k.key === "unread"
        ? unreadOf(counts)
        : k.key === "upload:seen"
          ? repeatOf(counts)
          : n(counts, k.key),
  }));
}

/** The areas that hold live facts of this drop, largest first, then by code. */
export function areasOf(counts: Counts): { code: string; n: number }[] {
  const out: { code: string; n: number }[] = [];
  for (const [key, value] of Object.entries(counts)) {
    if (key.startsWith("area:") && value > 0) out.push({ code: key.slice(5), n: value });
  }
  return out.sort((a, b) => b.n - a.n || a.code.localeCompare(b.code));
}
