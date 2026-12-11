// Every sentence of the research start window, and the three depths.

import { RESEARCH_QUESTIONS, type researchDepth } from "@hq/contracts";
import type { z } from "zod";

export type Depth = z.infer<typeof researchDepth>;

/**
 * The questions are the contract's. The cap in dollars is the mirror of config/budgets.yaml
 * (run:light, run:standard, run:deep): the service has no read for it, and start.test.ts pins it.
 */
export const DEPTHS: Record<Depth, { word: string; questions: number; cap: number }> = {
  light: { word: "Hafif", questions: RESEARCH_QUESTIONS.light, cap: 3 },
  standard: { word: "Standart", questions: RESEARCH_QUESTIONS.standard, cap: 12 },
  deep: { word: "Derin", questions: RESEARCH_QUESTIONS.deep, cap: 40 },
};
export const DEPTH_ORDER = ["light", "standard", "deep"] as const;

export const MAX_ROWS = 8;
export const NOTE_MAX = 4000;
export const NOTE_COUNT_FROM = 3600;
/** The card field the web address is sent as. */
export const WEB_LABEL = "Web sitesi";

export const words = {
  openNew: "Yeni araştırma",
  openBrain: "Araştır",
  headNew: "Yeni araştırma",
  headBrain: (name: string) => `Araştırma · ${name}`,
  close: "Kapat",
  name: "Şirketin adı",
  address: "Web adresi (isteğe bağlı)",
  addressHint: "ornek.com.tr",
  depth: "Derinlik",
  depthLine: (questions: number, cap: number) => `${questions} soru · en çok ${cap} $`,
  noRoom: "Bu ay yer yok",
  note: "Talimat (isteğe bağlı)",
  noteHint: "Neye bakılsın, neye bakılmasın?",
  fields: "Kart alanları (isteğe bağlı)",
  fieldName: "Alan",
  fieldValue: "Değer",
  addField: "Alan ekle",
  removeField: "Kaldır",
  removeFieldLabel: "Bu alanı kaldır",
  deck: "Sunum da hazırlansın",
  deckNeeds: "Sunum için Standart ya da Derin seçin.",
  start: "Başlat",
  starting: "Başlatılıyor",
  noName: "Bir ad verin.",
  taken: "Bu ad kullanılıyor.",
  badAddress: "Geçerli bir web adresi yazın.",
  twice: "Bu alan iki kez yazıldı.",
  confirmed: "Onaylı alan: değişmez.",
  noCap: "Aylık sınır tanımlı değil; tur başlamaz.",
  cap: (cap: string, room: string | null) =>
    `Bu tur en çok ${cap} $ harcar. Bu ay kalan: ${room === null ? "…" : `${room} $`}.`,
  headAgain: (name: string) => `Bir tur daha · ${name}`,
  again: "Bir tur daha",
  againNote: "Yeni tur açık sorulardan başlar; okunmuş sayfalar yeniden okunmaz.",
  running: "Bir tur sürüyor. Bitince yenisini başlatabilirsiniz.",
  runningStuck: "Bir tur takıldı. O bitmeden yenisi başlamaz.",
  stuck: "Takıldı",
  alreadyRunning: "Bir tur zaten sürüyor.",
  rounds: "Son turlar",
  noRounds: "Bu Beyinde henüz tur yok.",
  allRounds: (n: number) => `Tümü (${n.toLocaleString("tr-TR")})`,
  lastTwenty: "Son 20 tur gösterilir.",
  deckShort: "Sunum",
  roundCounts: (a: number, q: number, pages: number, claims: number, gaps: number) =>
    `${a.toLocaleString("tr-TR")}/${q.toLocaleString("tr-TR")} soru · ${pages.toLocaleString("tr-TR")} sayfa · ${claims.toLocaleString("tr-TR")} yeni bilgi · ${gaps.toLocaleString("tr-TR")} açık soru`,
  state: {
    queued: "Sırada",
    running: "Çalışıyor",
    waiting: "Bekliyor",
    done: "Bitti",
    failed: "Sorun çıktı",
    stopped: "Durduruldu",
    person: "Sizi bekliyor",
  },
  started: (word: string, questions: number) => `Araştırma başladı: ${word}, ${questions} soru.`,
  refused: {
    budget_reached: "Aylık sınır doldu; bu tur şimdi başlatılamaz.",
    brain_archived: "Bu Beyin arşivde.",
    card_unreadable: "Şirket kartı okunamıyor. Kart olduğu gibi bırakıldı; önce kartı düzeltin.",
    bad_request: "HQ bunu kabul etmedi. Alanları kontrol edin.",
    not_found: "Bu Beyin bulunamadı.",
    offline: "Çevrimdışısınız.",
    other: "HQ yanıt vermedi.",
    domain_taken: "Bu sitenin Beyni zaten var.",
    slug_taken: "Bu adla bir Beyin zaten var.",
  },
} as const;
