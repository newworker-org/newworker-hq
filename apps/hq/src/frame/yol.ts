// Yol as the ruled preview words it (sitting 1, A3 and E): the six phases' names, the sentence under
// "Şu an burada", what each ask says, what passing does, and the road's history.
//
// The history is ONE function, `roadHistory`, so it can switch source when the fuller phase history
// read (F3.3) arrives. Today it is built from the newest 20 moves of GET phase and the ticks of the
// current gate (`at`, `by`). What those two cannot say: the ticks of a gate already passed (GET phase
// reads only the current gate), moves older than the newest 20, and when a Brain entered a phase it
// was first read in. Nothing here is invented: with no move to say it, a day is left empty.

import type { Phase, PhaseItem, PhaseMove } from "@hq/contracts";
import { trDay } from "../ui/dates.js";
import { PHASE_LIST } from "./kind.js";
import { GATES } from "./phases.js";

export type RoadWords = { name: string; line: string; next: string };

export const ROAD: Record<Phase, RoadWords> = {
  P0: {
    name: "Bulundu",
    line: "Açık kaynaklardan araştırıldı. Taslak Beyin kuruldu, şirket henüz bizi tanımıyor.",
    next: "Şirket kartı “görüşüldü” olur. Teklif hazırlanabilir.",
  },
  P1: {
    name: "Görüşüldü",
    line: "Şirketle konuşuldu. Sırada imzalar ve hesaplar var.",
    next: "Şirketin hesapları açılır. Kendi kapılarından girip dosya ekleyebilirler.",
  },
  P2: {
    name: "Açıldı",
    line: "Hesaplar açık. İlk dosya paketi bekleniyor.",
    next: "Okuma başlar. Harita dolmaya başlar.",
  },
  P3: {
    name: "Yükleniyor",
    line: "Dosyalar okunuyor, Beyin doluyor.",
    next: "Beyin sınava girer. 20 soruluk sınav açılır.",
  },
  P4: {
    name: "Sınanıyor",
    line: "Beyin sınavda. Şirket kabul edince çalışmaya başlar.",
    next: "Ekipler çalışmaya başlar. Aylık bakım işlemeye başlar.",
  },
  P5: {
    name: "Çalışıyor",
    line: "Beyin ve ekipleri her gün çalışıyor. Bundan sonrası bakım.",
    next: "",
  },
};

/** The asks as the preview words them, by gate item. */
export const ASK: Record<string, string> = {
  "p0-dis-beyin": "Dış Beyin onaylandı",
  "p0-gorusme": "Görüşme yapıldı",
  "p0-not": "Görüşme notu eklendi",
  "p1-siparis": "Sipariş formu imzalandı",
  "p1-veri": "Veri belgesi imzalandı",
  "p1-hesap": "Hesaplar açıldı",
  "p2-paket": "İlk paket geldi",
  "p3-yukleme": "Yükleme bitti",
  "p3-anladik": "“Anladığımız şu” sayfası onaylandı",
  "p3-sorular": "10 soru cevaplandı",
  "p4-sinav": "20 soruda en az 12 doğru",
  "p4-kabul": "Kabul imzalandı",
};

export const askText = (id: string): string => ASK[id] ?? id;

const DAY = 86_400_000;
/** Whole days from a moment to now (0 = today). */
export function daysSince(at: string, now = Date.now()): number {
  const a = new Date(at);
  const n = new Date(now);
  const d0 = new Date(a.getFullYear(), a.getMonth(), a.getDate()).getTime();
  const d1 = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
  return Math.max(0, Math.round((d1 - d0) / DAY));
}

/** The day under each passed phase: the newest forward move that left it. Phases with no such move say nothing. */
export function passedDays(moves: readonly PhaseMove[], upTo: Phase): (string | null)[] {
  return PHASE_LIST.slice(0, PHASE_LIST.indexOf(upTo)).map((p, i) => {
    const m = moves
      .filter((x) => x.from === p && PHASE_LIST.indexOf(x.to) > i)
      .sort((a, b) => b.at.localeCompare(a.at))[0];
    return m ? trDay(m.at) : null;
  });
}

/** "6 gündür" (or "bugün") under the current phase: since the newest move into it. Null when no move says. */
export function sinceWords(
  moves: readonly PhaseMove[],
  cur: Phase,
  now = Date.now(),
): string | null {
  const m = moves.filter((x) => x.to === cur).sort((a, b) => b.at.localeCompare(a.at))[0];
  if (!m) return null;
  const n = daysSince(m.at, now);
  return n === 0 ? "bugün" : `${n} gündür`;
}

export type HistoryRow = {
  at: string;
  day: string;
  what: string;
  who: "siz" | "sistem" | string;
  phase: Phase;
};

/**
 * The road's history, newest first: each move (it belongs to the phase it left) and each tick of the
 * current gate. `me` is the signed-in person's id: their own acts read "siz".
 */
export function roadHistory(
  moves: readonly PhaseMove[],
  items: readonly PhaseItem[],
  cur: Phase,
  me: string | null,
): HistoryRow[] {
  const who = (by: { id: string; name: string } | null) =>
    by === null ? "sistem" : by.id === me ? "siz" : by.name;
  const rows: HistoryRow[] = [];
  for (const m of moves) {
    const back = PHASE_LIST.indexOf(m.to) < PHASE_LIST.indexOf(m.from);
    rows.push({
      at: m.at,
      day: trDay(m.at),
      what: `${ROAD[m.to].name} aşamasına ${back ? "geri döndü" : "geçti"}${m.missing.length > 0 ? " · eksiklerle" : ""}`,
      who: who(m.by),
      phase: m.from,
    });
  }
  if (cur !== "P5") {
    for (const g of GATES[cur]) {
      const it = items.find((i) => i.id === g.id);
      if (!it?.tick) continue;
      rows.push({
        at: it.tick.at,
        day: trDay(it.tick.at),
        what: `${askText(g.id)} · işaretlendi`,
        who: who(it.tick.by),
        phase: cur,
      });
    }
  }
  return rows.sort((a, b) => b.at.localeCompare(a.at));
}
