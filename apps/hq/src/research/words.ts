// Every sentence of the research start window, and the three depths.

import type { researchDepth } from "@hq/contracts";
import type { z } from "zod";

export type Depth = z.infer<typeof researchDepth>;

/**
 * A depth is named by what comes out of it (design page 1 part 4 step 2). How many questions it asks and what it may
 * spend are not here: the screen reads them from config through GET /api/research/plan (task R3.2).
 */
export const DEPTHS: Record<Depth, { word: string; gives: string }> = {
  light: { word: "Hafif", gives: "kimlik, açık listeler, dijital iz" },
  standard: { word: "Standart", gives: "+ sorular, ikinci okuma" },
  deep: { word: "Derin", gives: "+ ekip önerileri, eleştirmen" },
};
export const DEPTH_ORDER = ["light", "standard", "deep"] as const;

export const MAX_ROWS = 8;
export const NOTE_MAX = 4000;
export const NOTE_COUNT_FROM = 3600;
/** The card field the web address is sent as. */
export const WEB_LABEL = "Web sitesi";

export const words = {
  openNew: "Yeni Beyin",
  openBrain: "Araştır",
  headNew: "Yeni Beyin",
  headBrain: (name: string) => `Araştırma · ${name}`,
  close: "Kapat",
  name: "Şirketin adı",
  address: "Web adresi (isteğe bağlı)",
  addressHint: "ornek.com.tr",
  depth: "Derinlik",
  /** The plan line: "14 soru · 8 alan · en çok 12 $". */
  planLine: (questions: number, areas: number, cap: string) =>
    `${questions} soru · ${areas} alan · en çok ${cap} $`,
  /** The cap covers the checks too, and each pass gets its share. */
  perPass: (passes: number, each: string) =>
    `${passes} geçiş · geçiş başına yaklaşık ${each} $, denetim dahil`,
  questionsHead: "Sorular",
  noneTicked: "En az bir soru bırakın.",
  planLoading: "Plan okunuyor",
  planDown: "Plan okunamadı; tur başlamaz. Biraz sonra yeniden deneyin.",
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
  headAgain: (name: string) => `Bir tur daha · ${name}`,
  again: "Bir tur daha",
  againNote: "Yeni tur açık sorulardan başlar; okunmuş sayfalar yeniden okunmaz.",
  running: "Bir tur sürüyor. Bitince yenisini başlatabilirsiniz.",
  runningStuck: "Bir tur takıldı. O bitmeden yenisi başlamaz.",
  stuck: "Takıldı",
  waitsForYou: "Bu Beyinde bir tur sizi bekliyor.",
  answer: "Cevapla",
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
