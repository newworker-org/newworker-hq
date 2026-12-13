// The words of a team's window (sitting 1, B5). Turkish, as the ruled preview draws them.

import type { TEAM_OUTPUT_FATES } from "@hq/contracts";

export const tw = {
  now: "Şimdi",
  made: "Yaptıkları",
  working: "Çalışıyor",
  ready: "Hazır",
  asks: "Sizi bekliyor",
  paused: "Duraklatıldı",
  gate: "Onayınız",
  gateLine: "siz onaylamadan dışarı çıkmaz",
  noJob: "Şu an iş yok.",
  last: "Son yaptıkları",
  all: (n: number) => `Hepsi · ${n.toLocaleString("tr-TR")}`,
  openJob: "İşi aç",
  forWhom: (name: string) => `${name} için`,
  stepOf: (a: number, of: number) => `${a}/${of} adım`,
  pausedBy: (who: string) => `${who} duraklattı.`,
  asking: "Kararınızı bekliyor",
  last30: "Son 30 gün",
  jobs: "iş",
  approved: "onaylandı",
  rejected: "reddedildi",
  waiting: "bekliyor",
  none: "Bu ekip henüz bir iş bitirmedi.",
  more: "Daha fazla göster",
  readFail: "Okunamadı.",
  retry: "Yeniden deneyin.",
  noId: "İş",
  untitled: "Çıktı",
} as const;

/** What became of an output, in a word. `none` is no word from a person; `corrected` is never given today. */
export const FATE_WORD: Record<(typeof TEAM_OUTPUT_FATES)[number], string> = {
  approved: "Onaylandı",
  corrected: "Düzeltilip onaylandı",
  rejected: "Reddedildi",
  waiting: "Bekliyor",
  none: "Karar verilmedi",
};
