// How a past drop is named in the Ekle panel: when it was made, its first file, and how many more.

import { trDay } from "../ui/dates.js";

const two = (n: number) => String(n).padStart(2, "0");

/** "7 Ara 11:21", the day and time of a moment in the browser's own time. */
export function dropWhen(moment: string): string {
  const at = new Date(moment);
  return `${trDay(moment)} ${two(at.getHours())}:${two(at.getMinutes())}`;
}

/** "7 Ara 11:21 · Fatura 1.pdf ve 43 dosya". Until the first file is known: "7 Ara 11:21 · 44 dosya". */
export function dropWords(moment: string, first: string | undefined, files: number | null): string {
  const when = dropWhen(moment);
  if (first === undefined) {
    return files === null ? when : `${when} · ${files.toLocaleString("tr-TR")} dosya`;
  }
  const more = (files ?? 1) - 1;
  return `${when} · ${first}${more > 0 ? ` ve ${more.toLocaleString("tr-TR")} dosya` : ""}`;
}

export const HALF_DONE = "Yarım kaldı";
/** A drop that has not moved for this long is not reopened after a reload. */
export const REOPEN_WITHIN_MS = 10 * 60 * 1000;

/**
 * A drop with a file still marked as being sent, made over 10 minutes ago, and not settled: its sending was cut
 * (a reload or a closed tab) and it is never reopened in the Ekle panel. It is called "Yarım kaldı" in the list.
 */
export function halfDone(
  settled: boolean,
  counts: Readonly<Record<string, number>>,
  madeAt: string,
  now: number,
): boolean {
  return (
    !settled && (counts["upload:sending"] ?? 0) > 0 && now - Date.parse(madeAt) > REOPEN_WITHIN_MS
  );
}
