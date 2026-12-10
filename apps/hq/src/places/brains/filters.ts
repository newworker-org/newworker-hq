// What Beyinler lists and how it narrows. Pure: no fetching, so a press or a letter answers in one frame.

import type { BrainCard, Phase } from "@hq/contracts";
import { isClosedLife } from "@hq/contracts";

/** The Brains the table lists: not our own (it has its own row), not a closed one. */
export const listed = (brains: readonly BrainCard[]): BrainCard[] =>
  brains.filter((b) => b.kind !== "own" && !isClosedLife(b.life));

export type Narrow = {
  /** "none" is the Brains that have no phase. */
  phase: Phase | "none" | null;
  query: string;
  needMe: boolean;
  sector: string | null;
};

export const NO_NARROW: Narrow = { phase: null, query: "", needMe: false, sector: null };

/** Turkish case folding ("I" becomes "ı", "İ" becomes "i"), then ı becomes i: "it" finds "IT". */
export const fold = (text: string): string =>
  text.trim().toLocaleLowerCase("tr").replaceAll("ı", "i");

export const waitingOf = (b: BrainCard): number => b.waiting ?? 0;

/** The sectors present, in Turkish order, each once. */
export function sectorsOf(brains: readonly BrainCard[]): string[] {
  const all = new Set<string>();
  for (const b of brains) if (b.sector) all.add(b.sector);
  return [...all].sort((a, b) => a.localeCompare(b, "tr"));
}

export function narrow(brains: readonly BrainCard[], by: Narrow): BrainCard[] {
  const q = fold(by.query);
  return brains.filter(
    (b) =>
      (by.phase === null || (b.phase ?? "none") === by.phase) &&
      (q === "" || fold(b.name).includes(q)) &&
      (!by.needMe || waitingOf(b) > 0) &&
      (by.sector === null || b.sector === by.sector),
  );
}

const DAY = 86_400_000;

/** Whole days from a moment to now, never below 0. */
export function daysSince(moment: string, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - new Date(moment).getTime()) / DAY));
}

const AYLAR = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
const hhmm = (d: Date) =>
  `${String(d.getHours()).padStart(2, "0")}.${String(d.getMinutes()).padStart(2, "0")}`;

/** "bugün 02.00", "dün 13.10", then "27 Kas" (with the year when it is not this one). */
export function lastMove(moment: string, now: Date): string {
  const at = new Date(moment);
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (at.getTime() >= midnight) return `bugün ${hhmm(at)}`;
  if (at.getTime() >= midnight - DAY) return `dün ${hhmm(at)}`;
  const year = at.getFullYear() === now.getFullYear() ? "" : ` ${at.getFullYear()}`;
  return `${at.getDate()} ${AYLAR[at.getMonth()]}${year}`;
}
