// The words of the sheet (design/README.md 1: plain Turkish; fixed words only).

import type { SheetStyle, TopicKey } from "./types.js";

export const TOPIC_NAMES: Record<TopicKey, string> = {
  "sirket-ozeti": "Şirket özeti",
  kimlik: "Kimlik",
  pazar: "Pazar",
  operasyon: "Operasyon",
  ag: "Ağ",
  insanlar: "İnsanlar",
  "para-ve-kurallar": "Para ve kurallar",
  "bizim-gorusumuz": "Bizim görüşümüz",
  yukleme: "Yükleme raporu",
  "grup-ya-da-sey": "Grup ya da şey",
};

export const STYLE_NAMES: Record<SheetStyle, string> = {
  profil: "Profil",
  is: "İş",
  gorus: "Görüş",
};

export const WORDS = {
  dash: "–",
  readings: "Bağlantılar",
  reading: "okuma",
  changed: "Ne değişti",
  view: "Bizim görüşümüz",
  next: "Sıradaki adımlar",
  sources: "Kaynaklar",
  steps: "Adımlar",
  edition: (n: number) => `${n}. baskı`,
  facts: (n: number) => `${n.toLocaleString("tr")} bilgi`,
  sourceCount: (n: number) => `${n.toLocaleString("tr")} kaynak`,
  newest: (day: string) => `en yeni bilgi ${day}`,
  source: (n: number) => `Kaynak ${n}`,
  more: (n: number) => `${n} kaynak daha`,
  rest: "Kalan",
  /** The small line under a block's title: what kind of block it is. */
  what: {
    timeline: (n: number) => `Zaman çizgisi · ${n} olay`,
    share: (of: string) => `Pay · ${of}`,
    ranked: (n: number) => `Sıralı tablo · ${n} satır`,
    links: (shown: number, total: number) => `Bağ haritası · gerçek bağlar · ${shown} / ${total}`,
    quote: "Alıntı",
    areas: (total: number) => `Alanlar · ${total.toLocaleString("tr")} bilgi`,
  },
  linksLabel: (center: string, names: string[]) =>
    `${center} ve bağlı ${names.length} şey: ${names.join(", ")}`,
  barOf: "Oran",
} as const;
