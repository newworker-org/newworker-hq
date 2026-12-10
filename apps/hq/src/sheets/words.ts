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
  history: "Geçmişi",
  whoSees: "Kim görür",
  learned: "Öğrenildiği gün",
  whyHand: "Bir kişi elle düzeltti; yenisi eskisinin yerine geçti.",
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
  handMade: "Bir kişi elle yazdı.",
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
