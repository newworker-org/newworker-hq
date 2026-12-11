// The phases of a company Brain and what a Brain must have to leave each one. Only newworker sees
// and changes them: never the customer's view (Onlar), never a page a customer reads.
//
// Each phase has a list ("the gate"). An item is `auto` when the system can see it (it is ticked from
// a fact and says where the tick came from) or by hand (a person ticks it: "elle"). A full list says
// "ready"; a person still confirms the move. A move with items missing is allowed (the skip is
// written in Geçmiş, and the missing items follow the Brain as open items), and so is a move
// backwards (nothing is deleted). The exam gate (P4 to P5) needs no second founder (esad, 5 Dec).
//
// The words are the preview's. The ticks, the hand ticks and the move itself are the service's
// (docs/contracts/api.md, "Phases"); the screen reads and writes them through a PhaseSource
// (PhasePanel.tsx, usePhaseSource). Nothing here is invented as data.

import type { Phase } from "@hq/contracts";
import { PHASE_LIST, PHASE_WORD } from "./kind.js";

export type GateItem = { id: string; text: string; auto: boolean; exam?: boolean };

/** What a Brain must have to leave the phase. P5 is the last: it has no gate. */
export const GATES: Record<Exclude<Phase, "P5">, GateItem[]> = {
  P0: [
    { id: "p0-dis-beyin", text: "Dış Beyin onaylandı", auto: true },
    { id: "p0-gorusme", text: "Görüşme yapıldı", auto: false },
    { id: "p0-not", text: "Görüşme notu eklendi", auto: true },
  ],
  P1: [
    { id: "p1-siparis", text: "Sipariş formu imzalandı", auto: false },
    { id: "p1-veri", text: "Veri belgesi imzalandı", auto: false },
    { id: "p1-hesap", text: "Hesaplar açıldı", auto: true },
  ],
  P2: [{ id: "p2-paket", text: "İlk paket geldi", auto: true }],
  P3: [
    { id: "p3-yukleme", text: "Yükleme bitti", auto: true },
    { id: "p3-anladik", text: "“Anladığımız şu” sayfası onaylandı", auto: false },
    { id: "p3-sorular", text: "10 soru cevaplandı", auto: true },
  ],
  P4: [
    {
      id: "p4-sinav",
      text: "Sınav geçti: 20 soruda en az 12 doğru, uydurma yok, sızıntı yok",
      auto: true,
      exam: true,
    },
    { id: "p4-kabul", text: "Kabul imzalandı", auto: false },
  ],
};

/** What a move out of the phase does, in one line, or null. */
export const MOVE_NOTE: Partial<Record<Phase, string>> = {
  P1: "Paylaşım bağlantısı kapanır, hesaplar açılır.",
};

/** What each phase is, in one line, for Yol's "Şu an burada". */
export const PHASE_LINE: Record<Phase, string> = {
  P0: "Şirket bulundu. Dış Beyni hazırlanıyor; görüşme bekleniyor.",
  P1: "Görüşme yapıldı. Sipariş formu ve veri belgesi imzası bekleniyor.",
  P2: "Hesaplar açıldı. Şirketin ilk dosya paketi bekleniyor.",
  P3: "Dosyalar okunuyor. Anladıklarımız şirkete onaylatılıyor.",
  P4: "Beyin sınavda. Şirket kabul edince çalışmaya başlar.",
  P5: "Beyin çalışıyor.",
};

/** What happens when the Brain enters the phase, for Yol's "Geçince ne olur". P0 is never entered by a move forward. */
export const ON_ENTER: Record<Exclude<Phase, "P0">, string> = {
  P1: "Görüşme Geçmiş’e yazılır; sipariş ve veri belgesi imzası istenir.",
  P2: "Paylaşım bağlantısı kapanır, hesaplar açılır.",
  P3: "Gelen dosyalar okunup Beyne girer.",
  P4: "Sınav başlar: 20 soruda en az 12 doğru gerekir.",
  P5: "Ekipler bu Beyinde iş almaya başlar.",
};

/** A tick: who made it and when, as it is written beside the item. */
export type Tick = { by: "system" | "hand"; note: string };
export type Ticks = Readonly<Record<string, Tick>>;

/** A phase by its word ("Bulundu"); the number is never said on screen. */
export const phaseName = (p: Phase) => PHASE_WORD[p];
export const nextPhase = (p: Phase): Phase | null => PHASE_LIST[PHASE_LIST.indexOf(p) + 1] ?? null;

/** The items of the phase's gate that have no tick. */
export function missingOf(phase: Phase, ticks: Ticks): GateItem[] {
  if (phase === "P5") return [];
  return GATES[phase].filter((item) => ticks[item.id] === undefined);
}

/**
 * What a move from one phase to another leaves open: every item of every gate it crosses that has no
 * tick. A move backwards leaves none (nothing is deleted, nothing is missing).
 */
export function missingFor(from: Phase, to: Phase, ticks: Ticks): GateItem[] {
  const a = PHASE_LIST.indexOf(from);
  const b = PHASE_LIST.indexOf(to);
  if (b <= a) return [];
  return PHASE_LIST.slice(a, b).flatMap((p) => missingOf(p, ticks));
}
