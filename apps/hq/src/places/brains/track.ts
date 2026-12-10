// The six-phase track above Beyinler's table, the groups under it, and the words of "Sıradaki adım".

import type { BrainCard, Phase } from "@hq/contracts";
import { PHASE_LIST, PHASE_WORD } from "../../frame/kind.js";
import { GATES } from "../../frame/phases.js";
import { waitingOf } from "./filters.js";

export type Stop = { phase: Phase; word: string; count: number; waiting: number };

/** Per phase: how many Brains, and how many decisions wait in them. */
export function track(brains: readonly BrainCard[]): Stop[] {
  return PHASE_LIST.map((phase) => {
    const here = brains.filter((b) => b.phase === phase);
    return {
      phase,
      word: PHASE_WORD[phase],
      count: here.length,
      waiting: here.reduce((sum, b) => sum + waitingOf(b), 0),
    };
  });
}

/** The Brains with no phase: the track's last stop, so its counts add up to all the Brains. */
export function noPhase(brains: readonly BrainCard[]): { count: number; waiting: number } {
  const here = brains.filter((b) => !b.phase);
  return { count: here.length, waiting: here.reduce((sum, b) => sum + waitingOf(b), 0) };
}

/** `phase` is null for the Brains that have none (a sector Brain, a company not yet placed). */
export type Group = { phase: Phase | null; brains: BrainCard[]; waiting: number };

/** Groups in phase order, P0 to P5, then no phase. Inside a group the Brains that wait for me come first. */
export function groups(brains: readonly BrainCard[]): Group[] {
  const keys: (Phase | null)[] = [...PHASE_LIST, null];
  return keys
    .map((phase) => {
      const here = brains
        .filter((b) => (b.phase ?? null) === phase)
        .sort((a, b) => Number(waitingOf(b) > 0) - Number(waitingOf(a) > 0));
      return { phase, brains: here, waiting: here.reduce((sum, b) => sum + waitingOf(b), 0) };
    })
    .filter((g) => g.brains.length > 0);
}

/** "P1 · Görüşüldü". */
export const groupName = (phase: Phase | null): string =>
  phase === null ? "Aşaması yok" : `${phase} · ${PHASE_WORD[phase]}`;

export const OWNER_WORD = { us: "bizde", them: "onlarda", team: "ekipte" } as const;

/** The next step reads as work still to do, so this screen has its own words for each gate item.
 *  The phase panel's list keeps its done-form words ("Hesaplar açıldı"). */
const STEP_WORD: Record<string, string> = {
  "p0-dis-beyin": "Dış Beyin onayı",
  "p0-gorusme": "Görüşme",
  "p0-not": "Görüşme notu",
  "p1-siparis": "Sipariş formu imzası",
  "p1-veri": "Veri belgesi imzası",
  "p1-hesap": "Hesapların açılması",
  "p2-paket": "İlk dosya paketi",
  "p3-yukleme": "Yüklemenin bitmesi",
  "p3-anladik": "“Anladığımız şu” sayfasının onayı",
  "p3-sorular": "10 sorunun cevabı",
  "p4-sinav": "Sınav",
  "p4-kabul": "Kabul imzası",
};

const KNOWN = new Set(
  Object.values(GATES)
    .flat()
    .map((item) => item.id),
);

/** The Turkish words of a gate item as a task to do, from its id, or null for an id the screen does
 *  not know. */
export const gateWord = (id: string): string | null =>
  KNOWN.has(id) ? (STEP_WORD[id] ?? null) : null;
