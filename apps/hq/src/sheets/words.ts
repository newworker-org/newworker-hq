// The fixed words of the three sheets (thing, bilgi, source) and the fix form, in one place.
// Plain Turkish (design/README.md, 1). A word the contract sends as a code is said here.

import type { ClaimKind, ClaimState } from "./types.js";

/** The sheets show at most this many rows of a group before "Tümü". */
export const FIRST_ROWS = 7;
/** The service sends at most this many bilgi of a thing (contract request 2 asks for the rest). */
export const THING_SHEET_CLAIMS = 200;
/** The short line of a bilgi is at most this long (replaceBody). */
export const SHORT_MAX = 48;

/** What a kind of bilgi is called as a group heading. */
export const KIND_GROUP: Record<ClaimKind, string> = {
  fact: "Bilgiler",
  quote: "Alıntılar",
  signal: "İşaretler",
  guess: "Tahminler",
  idea: "Fikirler",
  gap: "Eksikler",
  need: "İhtiyaçlar",
  ask: "İstekler",
  promise: "Verilen sözler",
  objection: "İtirazlar",
  decision: "Kararlar",
  lesson: "Dersler",
  wish: "Dilekler",
  relation: "Bağlar",
  target: "Hedefler",
};

/** Said only when a bilgi is not live. */
export const STATE_WORD: Partial<Record<ClaimState, string>> = {
  proposed: "Önerildi",
  closed: "Kapandı",
  superseded: "Eskidi",
  rejected: "Reddedildi",
};

export const VERDICT_WORD = {
  holds: "Denetçi: tutuyor",
  broken: "Denetçi: tutmuyor",
  not_sure: "Denetçi: emin değil",
} as const;

// The trust word and the state of a record are one word each, in ui/wordlist.ts.
export { RECORD_STATE_WORD, TRUST_WORD } from "../ui/wordlist.js";

export const WORDS = {
  loading: "Yükleniyor.",
  gone: "Bu sayfa bulunamadı. Silinmiş ya da görmeye izniniz olmayabilir.",
  count: (n: number) => `${n.toLocaleString("tr-TR")} bilgi`,
  firstOnly: (n: number) => `ilk ${n.toLocaleString("tr-TR")} gösteriliyor`,
  loaded: "gösteriliyor",
  empty: "Bu konuda henüz bilgi yok.",
  all: (n: number) => `Tümü (${n.toLocaleString("tr-TR")})`,
  fewer: "Daha az",
  ties: "Bağlı olduğu",
  tieCount: "bağ",
  openCount: "açık soru",
  gaps: "Boşluklar",
  latestReport: "Son rapor",
  readAll: "Tümünü oku",
  readLess: "Kısalt",
  trueDuring: "Geçerli olduğu dönem",
  until: "bugüne kadar",
  noDates: "Dönemi belirtilmemiş",
  to: "–",
  source: "Kaynak",
  quote: "Alıntı",
  around: "Çevresindeki metin",
  page: (p: number, last?: number | null) =>
    last != null && last > p ? `s. ${p} – ${last}` : `s. ${p}`,
  marks: (n: number) => `${n.toLocaleString("tr-TR")} işaret`,
  fix: "Düzelt",
  edited: "Elle düzeltildi",
  written: "Elle yazıldı",
  old: "Önceki hâli",
  replaced: "Bu bilgi düzeltildi.",
  newer: "Yeni hâli",
  about: "Konu",
  personal: "Kişisel veri içerir: yalnızca 3. düzey ve üstü görür.",
  restsOn: "Dayandığı bilgiler",
  noPassage: "Bu bilginin kaynakta tuttuğu bir yer yok.",
  pages: "Metin",
  noText: "Bu kayıtta okunmuş metin yok.",
  claimsOf: "Bu kayda dayanan bilgiler",
  kind: "Tür",
  date: "Tarih",
  place: "Yer",
  state: "Durum",
  noClaims: "Bu kayda dayanan bilgi yok.",
  openThing: "Konuyu aç",
  moreClaims: "Daha fazla bilgi göster",
  moreText: "Metnin devamını göster",
  readingOn: "Yükleniyor.",
  readFailed: "Okunamadı. Yeniden deneyin.",
  // The fact's sheet in its new order (designs/work-area.md 11b).
  trust: "Güven",
  trustSteps: "Güven adımları",
  proof: "Kanıt",
  when: "Ne zaman",
  /** The "?" beside Güven, Kanıt and Ne zaman: what the word means, in one or two plain lines. */
  meaningOf: (word: string) => `${word} ne demek?`,
  meaning: {
    Güven:
      "Bu bilgiye ne kadar dayanabileceğiniz. Önce onaysızdır; denetçi çürütmeye çalışır, sonra bir kişi onaylar.",
    Kanıt: "Bilginin alındığı yer: belgenin kendi cümlesi ve sayfası.",
    "Ne zaman":
      "Bilginin hangi tarihten hangi tarihe kadar doğru olduğu. Öğrenildiği gün ayrıca yazılır.",
  } as Record<string, string>,
  // The thing's sheet, deeper (work-area-match WM3): its summary, key facts and open work.
  summary: "Özet",
  keyFacts: "Temel bilgiler",
  /** A key fact not known yet: an open question, shown as a hollow row. */
  unknown: "Bilinmiyor",
  ask: "Sor",
  openWork: "Açık işler",
  workClashes: "çelişki",
  workDrafts: "taslak",
  workUnanswered: "cevapsız soru",
  history: "Geçmişi",
  whoSees: "Kim görür",
  learned: "Öğrenildiği gün",
  whyHand: "Bir kişi elle düzeltti; yenisi eskisinin yerine geçti.",
  /** A hand fact that replaces nothing: it was written, not corrected. */
  whyWritten: "Bir kişi elle yazdı; henüz kimse onaylamadı.",
  whyConfirmed: "Bir kişi onayladı.",
  whyChecked: "Denetçi çürütmeye çalıştı, bilgi tuttu. Henüz bir kişi onaylamadı.",
  whyBroken: "Denetçi bilginin tutmadığını buldu. Bir kişinin bakması gerek.",
  whyNotSure: "Denetçi emin olamadı. Henüz bir kişi onaylamadı.",
  whyDraft: "Henüz denetlenmedi ve bir kişi onaylamadı.",
  clashing: "Çelişkili",
  personalMark: "Kişisel veri",
  clashWith: "Bununla çelişiyor",
  solve: "Çelişkiyi çöz",
  clashTitle: "Çelişki",
  handMade: "Bir kişi elle yazdı",
  /** The same row when the reader wrote it: the sheet names one person one way. */
  handMadeYou: "Siz elle yazdınız",
  /** Geçmişi names the reader so, as Güven's "Onaylayan: siz" does. */
  youInHistory: "Siz",
  stepWords: (at: number, of: number) => `${at} / ${of}`,
  stepLabel: (at: number, of: number) => `Konunun bilgileri: ${at} / ${of}`,
  stepLabelOpen: (at: number) => `Konunun bilgileri: ${at}`,
  prev: "Önceki bilgi",
  next: "Sonraki bilgi",
  readText: "Okunan metin",
  takenFrom: "Bu kaynaktan alınan bilgiler",
  openFact: "Bilgiyi aç",
  runName: "Sırayla bak",
  runStart: (n: number) => `Taslakları sırayla bak · ${n.toLocaleString("tr-TR")}`,
  runWords: (at: number, of: number) => `Sıra ${at} / ${of}`,
  runLabel: (at: number, of: number) => `Sırayla bak: ${at} / ${of}`,
  runLeave: "Sıradan çık",
  runDone: "Bitir",
  checkedCount: (n: number) => `${n.toLocaleString("tr-TR")} denetlendi`,
};

/** The form. */
export const FORM = {
  title: "Bilgiyi düzelt",
  body: "Bilgi",
  short: "Kısa hali",
  shortCount: (n: number) => `${n} / ${SHORT_MAX}`,
  from: "Başlangıç günü",
  to: "Bitiş günü",
  save: "Kaydet",
  saving: "Kaydediliyor",
  cancel: "Vazgeç",
  nothing: "Değiştirdiğiniz bir şey yok.",
  rule: "Eskisi silinmez; yenisi onun yerine geçer.",
  badDates: "Bitiş günü başlangıçtan önce olamaz.",
  badDay: "Günü gün.ay.yıl olarak yazın, örneğin 31.03.2027.",
  dayHint: "gg.aa.yyyy",
  tooLong: "Kısa hali 48 karakteri geçemez.",
  shortEmpty: "Kısa hali boş olamaz.",
  shortFromBody: "Kısa hali yeni metinden yazılacak. İsterseniz kendiniz yazın.",
  bodyEmpty: "Bilgi boş olamaz.",
  bodyTooLong: (n: number) => `Bilgi en çok ${n.toLocaleString("tr-TR")} karakter olabilir.`,
  bodyCount: (n: number, max: number) =>
    `${n.toLocaleString("tr-TR")} / ${max.toLocaleString("tr-TR")}`,
  refused: {
    bad_request: "Kaydedilemedi. Bilgi bu arada değişmiş olabilir; yazdığınız duruyor.",
    brain_archived: "Bu Beyin arşivde; düzeltilemez.",
    not_found: "Bu bilgi bulunamadı. Yazdığınız duruyor.",
    cross_site: "Bu istek reddedildi; sayfayı yenileyip yeniden deneyin.",
    offline: "Çevrimdışısınız. Yazdığınız duruyor.",
  } as Record<string, string>,
  other: "Kaydedilemedi. Yazdığınız duruyor; yeniden deneyin.",
};

/** "2026-03-05" as "05.03.2026" (a call: the Turkish way of writing a day). */
export function dayWords(day: string): string {
  const [y, m, d] = day.split("-");
  return `${d}.${m}.${y}`;
}

/** The period a bilgi was true: "05.03.2026 – bugüne kadar". */
export function period(from: string | null, to: string | null): string {
  if (from === null && to === null) return WORDS.noDates;
  return `${from === null ? "" : dayWords(from)} ${WORDS.to} ${to === null ? WORDS.until : dayWords(to)}`.trim();
}

/** A person's acts on a fact (W5.3, contract lines C3 and C4). */
export const ACT_WORDS = {
  confirm: "Onayla",
  wrong: "Yanlış",
  old: "Eski: bir güne kadar doğruydu",
  move: "Başka konuya taşı",
  more: "Daha",
  undo: "Geri al",
  cancel: "Vazgeç",
  remove: "Kaldır",
  makeOld: "Eski yap",
  why: "Neden yanlış?",
  reasonName: {
    misread: "Kaynak yanlış okunmuş",
    source_wrong: "Kaynağın kendisi yanlış",
    no_longer_true: "Artık doğru değil",
  },
  reasonWhat: {
    misread:
      "Kaynakta böyle yazmıyor. Bilgi kaldırılır; sonra doğrusunu Düzelt ile yazabilirsiniz.",
    source_wrong: "Belge böyle diyor ama doğru değil. Bilgi kaldırılır.",
    no_longer_true:
      "Bir zamanlar doğruydu. Kaldırılmaz, eski olur; hangi güne kadar doğru olduğunu yazarsınız.",
  },
  untilDay: "Hangi güne kadar doğruydu",
  dayHint: "gg.aa.yyyy",
  badDay: "Günü gün.ay.yıl olarak yazın, örneğin 31.03.2027.",
  moveTo: "Hangi konuya taşınsın",
  findTopic: "Konu adı yazın",
  topics: "Konular",
  noTopic: "Bu adla bir konu yok.",
  touch: "Bu neye dokunur",
  touchNone: "Henüz hiçbir cevap ya da rapor bunu kullanmıyor.",
  touchAnswers: (n: number) => `${n.toLocaleString("tr-TR")} cevap yeniden yazılır`,
  touchReports: (n: number) => `${n.toLocaleString("tr-TR")} rapor işaretlenir`,
  touchCard: (n: number) => `şirket kartında ${n.toLocaleString("tr-TR")} alan değişir`,
  touchOutputs: (n: number) => `${n.toLocaleString("tr-TR")} çıktı işaretlenir`,
  touchFacts: (n: number) => `${n.toLocaleString("tr-TR")} bilgi buna dayanıyor`,
  touchItems: (n: number) => `Bekleyen'de ${n.toLocaleString("tr-TR")} açık karar`,
  rests: "Buna dayananlar",
  restAnswers: (n: number) => `${n.toLocaleString("tr-TR")} cevap`,
  restLines: (n: number) => `${n.toLocaleString("tr-TR")} rapor satırı`,
  restCard: (n: number) => `şirket kartında ${n.toLocaleString("tr-TR")} alan`,
  restOutputs: (n: number) => `${n.toLocaleString("tr-TR")} çıktı`,
  restFacts: "Buna dayanan bilgiler",
  restHidden: (n: number) => `${n.toLocaleString("tr-TR")} tanesi sizin göremediğiniz yerde.`,
  confirmed: "Onaylandı",
  you: "siz",
  confirmedBy: (who: string | null, day: string) => `Onaylayan: ${who ?? "bir kişi"} · ${day}`,
  misread: "kaynak yanlış okunmuş",
  sourceWrong: "kaynağın kendisi yanlış",
  wrongLine: (why: string) => `Yanlış: ${why}`,
  noLongerLine: (day: string) => `Artık doğru değil: ${day} tarihine kadar doğruydu`,
  closed: "Eski",
  closedLine: (day: string) => `Eski: ${day} tarihine kadar doğruydu`,
  movedLine: (from: string, to: string) => `${from} konusundan ${to} konusuna taşındı`,
  moved: "Başka bir konuya taşındı",
  undone: "Geri alındı",
  doneSay: (line: string) => `${line}.`,
  inQueue: "Bu bilgi Bekleyen'de bir karar bekliyor. Onayla ve Yanlış oradan verilir.",
  openItem: "Bekleyen'de aç",
  removedNote: "Kaldırılan bilgi geçmişte durur.",
  refusedConfirm: "Onaylanamadı. Bilgi bu arada değişmiş olabilir. Sayfa yeniden okundu.",
  /** An act's refusal, by the contract's code (C3). */
  refusedBy: {
    own_fact:
      "Onaylanamadı. Kendi yazdığınız bilgiyi yalnız kendi girişinizle, kendiniz basarak onaylayabilirsiniz. Sayfayı yenileyip yeniden deneyin.",
    in_queue: "Onaylanamadı. Bekleyen'de bunun için açık bir karar var; oradan verin.",
    not_live: "Bu işlem yapılamadı: bilgi artık geçerli değil. Sayfa yeniden okundu.",
    no_change: "Bu zaten böyle. Sayfa yeniden okundu.",
    brain_archived: "Bu Beyin arşivde; bilgisi değiştirilemez.",
  } as Partial<Record<string, string>>,
  // Onayla on one's own fact: what it changes, before it lands (his ruling of 10 Dec, 11:36 PM).
  change: "Bu onay ne değiştirir",
  adds: "Yeni bir bilgi ekler. Hiçbir bilginin yerine geçmez.",
  topicLine: (name: string) => `Konu: ${name}`,
  noTopicLine: "Bir konuya bağlı değil.",
  replacesWhat: "Şu bilginin yerine geçer:",
  oldOne: "Eskisi",
  oldUnread: "Eski bilgi okunamadı.",
  newOne: "Yenisi",
  onOld: (parts: string) => `Eskisine dayananlar: ${parts}.`,
  nothingOnOld: "Eskisine dayanan bir şey yok.",
  fixReports: (n: number) => `${n.toLocaleString("tr-TR")} rapor`,
  fixFacts: (n: number) => `${n.toLocaleString("tr-TR")} bilgi`,
  refused: "Bu işlem yapılamadı: bilgi bu arada değişmiş olabilir. Sayfa yeniden okundu.",
  cannotUndo: "Geri alınamadı: bilgi bu arada değişti.",
  badDayRange: "Bu gün olmaz: bilginin başladığı günden önce ya da bugünden sonra.",
  gone: "Bu bilgi artık görünmüyor.",
  failed: "Gönderilemedi. Bağlantıyı denetleyip yeniden deneyin.",
} as const;
