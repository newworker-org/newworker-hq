// Every fixed word of the change screens, and the sentence of each refusal (B10D). Plain Turkish.
// A set's own words never reach this file: its note is a file's title or a fixed code, shown as the sentence of the code.

import type { ChangeSetView } from "@hq/contracts";
import type { FailureCode } from "../api/client.js";

export const KIND_TITLE: Record<ChangeSetView["kind"], string> = {
  fix: "Düzeltme önerisi",
  replace_file: "Yeni sürüm önerisi",
  remove_file: "Kaldırılan dosya",
  resort_file: "Yeniden ayrılan dosya",
};

/** The sentence of each code a failed fix ends with (`change_set.note`). */
export const FAILED_WORD: Record<string, string> = {
  no_match: "Buna uyan bilgi bulunamadı.",
  too_many: "Bu istek 2.000'den fazla bilgiye dokunuyor. Bir alan seçip daraltın.",
  unclear: "Ne değişeceği anlaşılmadı. Yanlışı ve doğrusunu yazın.",
  cap: "Aylık sınır doldu; öneri hazırlanamadı.",
  error: "Öneri hazırlanamadı.",
  not_read: "Öneri hazırlanamadı.",
  out_of_reach: "Bu bilgiye artık ulaşılamıyor.",
};
export const failedWord = (note: string | null): string =>
  FAILED_WORD[note ?? ""] ?? FAILED_WORD.error ?? "";

/** The sentence of each refusal of a change call. */
export function refusalWord(code: FailureCode): string {
  switch (code) {
    case "already_decided":
      return "Bu değişiklik zaten karara bağlandı.";
    case "too_late":
      return "Geri alma süresi doldu.";
    case "brain_archived":
      return "Bu Beyin arşivde.";
    case "not_found":
      return "Bu değişiklik bulunamadı.";
    case "offline":
    case "no_answer":
      return "Bağlantı yok. Biraz sonra yeniden deneyin.";
    case "cross_site":
      return "Bu istek reddedildi; sayfayı yenileyip yeniden deneyin.";
    default:
      return "Bu işlem yapılamadı. Yeniden deneyin.";
  }
}

export const W = {
  changes: "Değişiklikler",
  change: "Değişiklik",
  noChanges: "Bu Beyinde henüz bir değişiklik yok.",
  reading: "Okunuyor.",
  readFailed: "Okunamadı.",
  again: "Yeniden dene",
  before: "Önce",
  after: "Sonra",
  nothingAfter: "Yerine bir şey yok.",
  showAll: (n: number) => `Tümünü göster (${n.toLocaleString("tr-TR")})`,
  hideAll: "Listeyi kapat",
  list: "Değişen bilgiler",
  whole: "Seçilen satırın tamamı",
  moreLines: "Daha fazla",
  details: "Ayrıntılar",
  undo: "Geri al",
  undoing: "Geri alınıyor",
  undoNote: "Geri alma bir kez yapılır.",
  more: "Daha eski değişiklikler",
  ownFile: "Dosya",
  forFile: "Bu dosyanın değişiklikleri",
  noneForFile: "Bu dosyada henüz bir değişiklik yok.",
  allChanges: "Tüm değişiklikler",
};

/** "7 Ara 11:21": the day and the time of a moment, in the browser's own time. */
export function dayTime(moment: string): string {
  const at = new Date(moment);
  const hh = String(at.getHours()).padStart(2, "0");
  const mm = String(at.getMinutes()).padStart(2, "0");
  return `${at.getDate()} ${DAYS[at.getMonth()]} ${hh}:${mm}`;
}

export type Tense = "will" | "did" | "would";
/** The tense of the counts: what will change, what changed, what would have changed. */
export function tenseOf(state: ChangeSetView["state"]): Tense {
  if (state === "applied" || state === "undoing") return "did";
  if (state === "undone" || state === "dismissed") return "would";
  return "will";
}
export const countWord = (n: number, kind: "replace" | "retire", tense: Tense): string => {
  const num = n.toLocaleString("tr-TR");
  if (kind === "replace")
    return `${num} bilgi ${tense === "will" ? "değişecek" : tense === "did" ? "değişti" : "değişecekti"}`;
  return `${num} bilgi ${tense === "will" ? "kaldırılacak" : tense === "did" ? "kaldırıldı" : "kaldırılacaktı"}`;
};

const DAYS = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
/** "5 Ara 2026", the day of a moment in the browser's own time. */
export function lastDay(moment: string): string {
  const at = new Date(moment);
  return `${at.getDate()} ${DAYS[at.getMonth()]} ${at.getFullYear()}`;
}

/** Whether the set can still be undone: applied, with its last day ahead. */
export const canUndo = (set: ChangeSetView, now = Date.now()): boolean =>
  set.state === "applied" && set.undo_until !== null && Date.parse(set.undo_until) > now;

/** The state in words, and whether it is yellow (it needs the person, or it is alive). */
export function stateWord(set: ChangeSetView, now = Date.now()): { word: string; live: boolean } {
  switch (set.state) {
    case "proposed":
      return set.lines === 0
        ? { word: "Hazırlanıyor", live: true }
        : { word: "Onay bekliyor", live: true };
    case "approved":
      return { word: "Onaylandı", live: true };
    case "applying":
      return { word: "Uygulanıyor", live: true };
    case "applied":
      return {
        word:
          canUndo(set, now) && set.undo_until !== null
            ? `Uygulandı. 30 gün içinde geri alınabilir; son gün ${lastDay(set.undo_until)}.`
            : "Uygulandı.",
        live: false,
      };
    case "undoing":
      return { word: "Geri alınıyor", live: true };
    case "undone":
      return { word: "Geri alındı", live: false };
    case "dismissed":
      return { word: "Reddedildi", live: false };
    case "failed":
      return { word: failedWord(set.note), live: false };
  }
}

export const TELL = {
  open: "Düzeltici'ye anlat",
  title: "Düzeltici'ye anlat",
  stillWaiting: "Bu bilgi henüz onay bekliyor. Düzeltmeyi onaylarsanız yerine yenisi geçer.",
  fromFact: "Bu bilgiyi değiştirecek bir şey çıkmadı. Doğrusunu daha açık yazın.",
  field: "Ne yanlış, doğrusu ne?",
  count: (n: number, max: number) =>
    `${n.toLocaleString("tr-TR")} / ${max.toLocaleString("tr-TR")}`,
  area: "Alan",
  allAreas: "Tüm alanlar",
  ask: "Öneri iste",
  asking: "Gönderiliyor",
  working: "Düzeltici çalışıyor.",
  waitedLong: "Öneri henüz gelmedi. Değişiklikler'den bakabilirsiniz.",
  lookAgain: "Yeniden bak",
  onTheWay: "Öneri hazır olunca onay için Bekleyen'e düşer.",
  another: "Yeni bir istek yaz",
  cancel: "Vazgeç",
  empty: "Önce ne yanlış olduğunu yazın.",
  marker:
    "Metin [bilgi: ile başlayamaz. Bir bilgiyi düzeltmek için o bilginin sayfasından anlatın.",
  tooLong: (max: number) => `En çok ${max.toLocaleString("tr-TR")} karakter olabilir.`,
  refused: {
    bad_request: "İstek kabul edilmedi. Metni kontrol edin; yazdığınız duruyor.",
    brain_archived: "Bu Beyin arşivde.",
    too_many_fixes:
      "Bu Beyin için çok fazla düzeltme hazırlanıyor ya da bugün çok düzeltme istendi. Biri bitince ya da yarın yeniden deneyin. Yazdığınız duruyor.",
    not_found: "Bu Beyin bulunamadı.",
    offline: "Çevrimdışısınız. Yazdığınız duruyor.",
    cross_site: "Bu istek reddedildi; sayfayı yenileyip yeniden deneyin.",
  } as Record<string, string>,
  other: "Öneri istenemedi. Yazdığınız duruyor; yeniden deneyin.",
};

export const FILE = {
  menu: "Dosya işlemleri",
  more: "…",
  resort: "Yeniden ayır",
  replace: "Yeni sürüm",
  remove: "Kaldır",
  area: "Alan",
  move: "Taşı",
  moving: "Taşınıyor",
  moved: "Taşıma başladı. Bitince Değişiklikler'de görünür.",
  pickFile: "Yeni dosya",
  send: "Gönder",
  sending: "Gönderiliyor",
  tooBig: "2 GB'den büyük dosya gönderilemez.",
  reading: "Yeni sürüm okunuyor; bitince öneri Bekleyen'e düşer.",
  seen: "Bu dosya Beyinde zaten var; yeni sürüm olarak eklenmedi.",
  ordinary:
    "Dosya eklendi ama eskisinin yerine geçemedi; sıradan bir dosya olarak duruyor. Eskisi bu arada değişmiş olabilir.",
  cannot:
    "Bu dosya şu an yeni sürümle değiştirilemez. Eskisi kaldırılmış ya da üzerinde bir değişiklik sürüyor olabilir.",
  confirm: "Bu dosya ve bilgileri Beyinden kaldırılır. 30 gün içinde geri alabilirsiniz.",
  removeDo: "Kaldır",
  cancel: "Vazgeç",
  removed: "Dosya kaldırıldı. 30 gün içinde geri alabilirsiniz.",
  openChange: "Değişikliği aç",
  noArea: "Bir alan seçin.",
  noFile: "Bir dosya seçin.",
  other: "İşlem yapılamadı. Yeniden deneyin.",
  archived: "Bu Beyin arşivde.",
  refused: {
    bad_request: "Bu işlem kabul edilmedi.",
    not_found: "Dosya bulunamadı.",
    already_decided: "Bu dosya için bir değişiklik sürüyor ya da dosya zaten kaldırılmış.",
    brain_archived: "Bu Beyin arşivde.",
    offline: "Çevrimdışısınız.",
  } as Record<string, string>,
};
