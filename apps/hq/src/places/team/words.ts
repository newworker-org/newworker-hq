// The team page's words (designs/4-agent-area.md, step 4c). The team file and the cards are written for
// the code, in English (config/teams.yaml, workers/*.yaml); the screen says them in plain Turkish. A word
// the screen does not know is left out, never shown as the code writes it.

/** The conditions a team file writes on `next`, `loop` and `branch`. */
const WHEN: Record<string, string> = {
  report_asked: "rapor istendiyse",
  gaps_left: "eksik kaldıysa",
  deck_ticked: "sunum istendiyse",
};
/** A condition in words; one the screen does not know is "bir koşulla". */
export const whenWord = (when: string): string => WHEN[when] ?? "bir koşulla";

/** What a card reads and writes: the tables, in the words the HQ uses for them. */
const TABLE: Record<string, string> = {
  record: "Kaynak",
  passage: "Parça",
  claim: "Bilgi",
  fact: "Bilgi",
  thing: "Şey",
  thing_match: "Eşleşme",
  relation: "Bağ",
  gap: "Eksik",
  question: "Soru",
  report: "Rapor",
  output: "Çıktı",
  change_set: "Değişiklik",
  quote: "Alıntı",
  decision: "Karar",
};
/** The tables in words, each once, unknown ones left out. */
export const tableWords = (tables: readonly string[]): string[] => [
  ...new Set(tables.flatMap((t) => (TABLE[t] ? [TABLE[t]] : []))),
];

/** A card's tools (its skills). */
const TOOL: Record<string, string> = {
  search_web: "Web'de arar",
};
export const toolWords = (tools: readonly string[]): string[] =>
  tools.flatMap((t) => (TOOL[t] ? [TOOL[t]] : []));

/**
 * What an agent does, in one Turkish line. A stand-in: the cards write `does` in English, and a Turkish
 * line in the card itself is a follow-up (hand-off). An agent not listed shows no line.
 */
const DOES: Record<string, string> = {
  "research-plan":
    "Beynin bilmediğinden bir araştırma planlar, arar, okunacak sayfaları seçer ve açık kalan için geri döner.",
  reader:
    "Bir kaynağı okur ve bilgileri yazar; her birini tam alıntısı ve parçasıyla. Emin olmadığı eksik olur.",
  checker: "Her taslak bilgiyi çürütmeye çalışır: tutuyor, çürük ya da emin değil. Bilgi yazmaz.",
  matcher:
    "Aynı kişiyi, şirketi ya da projeyi iki kez yazılmış bulur. Yalnız kesin bir anahtarla kendisi birleştirir; gerisini size önerir.",
  "research-close":
    "Araştırmayı kapatır: şirket kartını Beynin denetlenmiş bilgilerinden doldurur, her değerin dayandığı bilgiyi yazar.",
  reporter:
    "Beynin, bir grubun ya da bir şeyin tek sayfalık raporunu denetlenmiş bilgilerden yazar. Her cümle kaynağını taşır.",
  grader:
    "Bir çıktıyı kartının ölçütlerine göre madde madde puanlar, her biri için nedenini yazar.",
  sorter:
    "Yeni bilgileri sıralar. Çelişki, düşük güven, kişi ve para bilgisi ile onaylı bir bilgiye değişiklik Bugün'de sizi bekler.",
};
export const doesWord = (worker: string): string | null => DOES[worker] ?? null;

export const W = {
  jobs: "İşler",
  flow: "Akış",
  start: "Başlat",
  noJobs: "Bu ekibin bu Beyinde henüz işi yok.",
  allBrains: "Bütün Beyinlerde",
  noJobsAnywhere: "Bu ekibin henüz hiçbir Beyinde işi yok.",
  more: "Daha eski işler",
  planned: "Henüz kurulmadı",
  /** A step the record service does, said by what it does. */
  record: (worker: string) =>
    worker === "fetcher"
      ? "Sayfaları indirir"
      : worker === "parser"
        ? "Dosyaları açar"
        : "Kendiliğinden çalışır",
  reads: "Okur",
  writes: "Yazar",
  cap: "Bir işte en çok",
  tools: "Beceriler",
  noTools: "Ek becerisi yok",
  readsNone: "Hiçbir şey okumaz",
  writesNone: "Hiçbir şey yazmaz",
  comesBack: (from: string) => `${from} buraya döner`,
  close: "Kapat",
  noCard: "Bu adımın kartı okunamadı.",
  backTo: (step: string, when: string, times: string) =>
    `${step} adımına döner · ${when} · ${times}`,
  goesTo: (step: string, when: string) => `${step} adımına geçer · ${when}`,
  branch: (team: string | null, when: string) =>
    `${team === null ? "Başka bir ekibe" : `${team} ekibine`} geçer · ${when}`,
  /**
   * A loop's limit as passes, the way the research window says depth: the first pass plus the loops
   * (config/teams.yaml holds the loops one fewer than config/research.yaml's passes).
   */
  times: (limit: number | { light: number; standard: number; deep: number }) =>
    typeof limit === "number"
      ? `en çok ${limit + 1} geçiş`
      : `hafif ${limit.light + 1}, standart ${limit.standard + 1}, derin ${limit.deep + 1} geçiş`,
  gate: (what: string) => `Siz karar verirsiniz · ${what}`,
} as const;
