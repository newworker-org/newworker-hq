// Every word of the report page. Plain Turkish; no money anywhere.

export const WORDS = {
  /** Raporlar (plan 4, task P.2). */
  list: "Raporlar",
  pdf: "PDF",
  pdfPrinting: "PDF hazırlanıyor",
  pdfWaiting: "PDF hazırlanıyor. Birazdan yeniden deneyin.",
  pdfFailed: "PDF alınamadı.",
  none: "Bu Beyinde henüz rapor yok.",
  number: (n: number) => `R-${String(n).padStart(4, "0")}`,
  kind: {
    guest: "Misafir sürümü",
    first: { research: "İlk araştırma raporu", files: "İlk okuma raporu" },
    our_view: "Bizim görüşümüz",
  },
  /** A report's head: its number and kind (the window's head, the page's title). */
  head: (number: string, kind: string) => (number === "" ? kind : `${number} · ${kind}`),
  title: (name: string) => `Rapor · ${name}`,
  edition: (n: number, day: string, writer: string) => `${n}. baskı · ${day} · ${writer}`,
  rewrite: "Yeniden yaz",
  prepare: "Rapor hazırla",
  writing: "Raporcu yazıyor.",
  noNewer: "Yeni baskı gelmedi. Biraz sonra yeniden deneyin.",
  empty: "Bu konuda henüz rapor yok.",
  more: "Devamı",
  old: (n: number) => `Bu eski bir baskı. En yenisi: ${n}. baskı.`,
  openNewest: "En yenisini aç",
  sections: {
    notable: "Öne çıkanlar",
    people: "İnsanlar",
    changed: "Ne değişti",
    next: "Sıradaki adımlar",
  },
  since: (n: number) => `${n}. baskıdan beri`,
  unknowns: "Bilmediklerimiz",
  holes: "Cevabı olmayan sorular",
  noUnknowns: "Şu an açık bir soru yok.",
  groups: "Gruplar",
  groupCount: (things: number, claims: number) =>
    `${things.toLocaleString("tr-TR")} adet · ${claims.toLocaleString("tr-TR")} bilgi`,
  otherGroups: (n: number) => `Diğer (${n.toLocaleString("tr-TR")})`,
  fewerGroups: "Daha az",
  editions: "Baskılar",
  editionCount: (n: number) => `${n.toLocaleString("tr-TR")} baskı`,
  row: (n: number, day: string) => `${n}. baskı · ${day}`,
  room: "Paylaşım baskısı",
  shown: "Gösterilen",
  all: (n: number) => `Tümü (${n.toLocaleString("tr-TR")})`,
  moreEditions: "Daha fazla",
  source: (i: number) => `Kaynak bilgi ${i}`,
  moreSources: (n: number) => `+${n}`,
  moreSourcesLabel: (n: number) => `Diğer ${n} kaynak bilgi`,
  next20: "Daha fazla",
  openThing: "Raporu aç",
  thingPage: "Rapor sayfası",
  openGroup: "Grubun raporunu aç",
  refused: {
    budget_reached: "Aylık sınır doldu; rapor şimdi yazılamaz.",
    brain_archived: "Bu Beyin arşivde.",
    other: "Rapor şimdi istenemedi. Biraz sonra yeniden deneyin.",
  },
} as const;

/** How many lines a section shows before "Tümü (N)", squares a line shows, and the poll and give-up times. */
export const LINES_FIRST = 7;
export const SQUARES = 5;
export const POLL_MS = 3000;
export const GIVE_UP_MS = 1_200_000;
export const EDITIONS_FIRST = 5;
export const EDITIONS_STEP = 50;
export const GROUPS_FIRST = 8;
export const MORE_STEP = 20;
