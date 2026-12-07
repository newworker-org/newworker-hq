// Every fixed word of the review page ("Bu yükleme Beyne ne kattı"), in one place. Plain Turkish.

import { OFFLINE_WORDS, REASON_WORDS } from "../shell/waitWords.js";

/** Why the summary waits, said short: "model bekleniyor". With no reason, nothing is said of it. */
const whyWaits = (reason: keyof typeof REASON_WORDS | "offline" | null): string | null =>
  reason === null ? null : reason === "offline" ? OFFLINE_WORDS : `${REASON_WORDS[reason]}.`;

/** The Sorter's fixed titles (data.md, "The Sorter's queue items"; TITLES in work/sorter-rules.ts). A test pins them. */
export const SORTER_TITLES = {
  clash: "Çelişki",
  touches_confirmed: "Onaylı bilgiye dokunuyor",
  area_money: "Riskli alan: Para ve kurallar",
  area_people: "Riskli alan: İnsanlar",
  low_confidence: "Düşük güven",
} as const;

/** The order of the waiting facts that are no clash (R7): by their fixed title; any other title comes last. */
export const APPROVE_ORDER: readonly string[] = [
  SORTER_TITLES.area_money,
  SORTER_TITLES.area_people,
  SORTER_TITLES.touches_confirmed,
  SORTER_TITLES.low_confidence,
];

export const W = {
  title: "Bu yükleme Beyne ne kattı",
  soFar: "Şimdiye kadar",
  done: "Bitti",
  lastSummary: (time: string) => `Son özet ${time}`,
  tabSummary: "Özet",
  tabFiles: (n: number) => `Dosyalar (${n.toLocaleString("tr-TR")})`,
  tabs: "Bölümler",
  understood: "Ne anladı",
  added: "Ne kattı",
  waiting: (n: number | string) =>
    `Seni bekleyen: ${typeof n === "number" ? n.toLocaleString("tr-TR") : n}`,
  waitingNone: "Seni bekleyen bir şey yok.",
  changes: "Önemli değişiklikler",
  firstFiles: "İlk dosyalar okunuyor.",
  /** No summary yet and nobody is on the drop: "Özet bekliyor: model bekleniyor." */
  summaryWaits: (reason: keyof typeof REASON_WORDS | "offline" | null) => {
    const why = whyWaits(reason);
    return why === null ? "Özet bekliyor." : `Özet bekliyor: ${why}`;
  },
  noFacts: "Bu yüklemeden bilgi çıkmadı.",
  noSentence: "Bu yükleme için özet yazılamadı.",
  more: "Devamı",
  less: "Daha az",
  notFound: "Bu yükleme bulunamadı.",
  readFailed: "Bu yükleme okunamadı.",
  offline: "Bağlantı yok.",
  retry: "Tekrar dene",
  facts: (n: number) => `${n.toLocaleString("tr-TR")} bilgi`,
  factsMore: (n: number) => `…ve ${n.toLocaleString("tr-TR")} bilgi daha`,
  sentenceFacts: "Bu cümlenin dayandığı bilgiler",
  totalLine: (files: number, pages: number, facts: number) =>
    `${files.toLocaleString("tr-TR")} dosya, ${pages.toLocaleString("tr-TR")} sayfa, ${facts.toLocaleString("tr-TR")} bilgi`,
  pii: (n: number) =>
    `${n.toLocaleString("tr-TR")} bölümde kişisel veri bulundu; yalnızca 3. düzey ve üstü görür.`,
  liveNoWait: (n: number) => `${n.toLocaleString("tr-TR")} bilgi onay beklemeden Beyne girdi.`,
  lookAtFiles: "Tek tek bakmak için Dosyalar'da bir dosyayı aç.",
  /** The drop's own number: facts of this drop that still wait for a decision and are not listed above. */
  moreWaiting: (n: number) =>
    `Bu yüklemeden ${n.toLocaleString("tr-TR")} bilgi daha onay bekliyor.`,
  openWaiting: "Bekleyen'de aç",
  totalUpdates: (n: number) => `Toplam ${n.toLocaleString("tr-TR")} güncelleme.`,
  before: "Önce",
  after: "Sonra",
  openFact: "Bilgiyi aç",
  openSource: "Kaynağı aç",
  spot: (n: number, looked: number) =>
    `Kontrol örneği: ${n.toLocaleString("tr-TR")} bilgi, ${looked.toLocaleString("tr-TR")} tanesine bakıldı`,
  spotResult: (right: number, wrong: number) =>
    `${right.toLocaleString("tr-TR")} doğru, ${wrong.toLocaleString("tr-TR")} yanlış`,
  spotNone: "Bakılacak kontrol örneği yok.",
  filterAll: "Tümü",
  filterWaiting: "Seni bekleyen",
  filterProblems: "Sorunlu",
  filters: "Dosya filtresi",
  filesEmpty: "Bu filtrede dosya yok.",
  moreFiles: "Daha fazla",
  fileList: "Dosyalar",
} as const;

/** The eleven kinds of change, in the contract's order, each with its key in `counts`. `unread` is a sum. */
export const KINDS = [
  { key: "change:clash", word: "Çelişki" },
  { key: "change:touches_confirmed", word: "Onaylı bilgiye dokunuyor" },
  { key: "change:risky_area", word: "Riskli alan" },
  { key: "change:low_confidence", word: "Düşük güven" },
  { key: "change:updated", word: "Güncellenen" },
  { key: "change:confirms", word: "Doğrulayan" },
  { key: "change:closes_gap", word: "Kapanan boşluk" },
  { key: "change:new_thing", word: "Yeni şey" },
  { key: "change:new_fact", word: "Yeni bilgi" },
  { key: "upload:seen", word: "Tekrar" },
  { key: "unread", word: "Okunamayan" },
] as const;

/** The kind of a document in plain Turkish (a test holds this map to the contract's DOC_KINDS). */
export const DOC_KIND_WORD: Record<string, string> = {
  report: "Rapor",
  web_page: "Web sayfası",
  long_document: "Uzun belge",
  meeting_note: "Toplantı notu",
  transcript: "Görüşme dökümü",
  offer: "Teklif",
  invoice: "Fatura",
  contract: "Sözleşme",
  cv: "Özgeçmiş",
  sheet: "Tablo",
  structured: "Yapılandırılmış veri",
  mail: "E-posta",
  other: "Diğer",
};

/** A file the Brain already had: its own state word, never a read file with 0 bilgi. */
export const SEEN_WORD = "Zaten vardı";

/** The state of a file in one word (steps.ts has Geldi, Okundu, Ayrıldı, Anlaşıldı). */
export const STATE_WORD: Record<string, string> = {
  received: "Geldi",
  parsed: "Okundu",
  sorted: "Ayrıldı",
  read: "Anlaşıldı",
  needs_you: "Seni bekliyor",
  needs_ocr: "Taranmış sayfa",
  skipped: "Atlandı",
  failed: "Okunamadı",
};
