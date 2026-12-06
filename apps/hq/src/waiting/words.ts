// Every fixed word of Bekleyen (the waiting list on Bugün), in one place. Plain Turkish, no codes.

import type { QueueItemKind, RejectReason } from "@hq/contracts";
import type { FailureCode } from "../api/client.js";

/** What a button says, by the decision word of the contract (DECISIONS_OF). */
export const DECISION_WORD: Record<string, string> = {
  approve: "Onayla",
  dismiss: "Reddet",
  keep_old: "Eskisi kalsın",
  take_new: "Yenisi geçsin",
  both_true: "İkisi de doğru",
  right: "Doğru",
  wrong: "Yanlış",
};

/** The five reasons of a "no", in the order of the contract (REJECT_REASONS). */
export const REASON_WORD: Record<RejectReason, string> = {
  misread: "Yanlış okundu",
  outdated: "Eski",
  wrong_thing: "Yanlış şeye bağlı",
  keep_private: "Gizli kalmalı",
  not_needed: "Gereksiz",
};

/** The choice of the list. "other" is every kind that has no chip of its own. */
export const KIND_FILTERS = ["all", "clash", "approve", "score", "other"] as const;
export type KindFilter = (typeof KIND_FILTERS)[number];
export const FILTER_WORD: Record<KindFilter, string> = {
  all: "Tümü",
  clash: "Çelişki",
  approve: "Onay",
  score: "Kontrol örneği",
  other: "Diğer",
};

/** The word on the mark of a line. */
export const KIND_WORD = (kind: QueueItemKind): string =>
  kind === "clash"
    ? FILTER_WORD.clash
    : kind === "approve"
      ? FILTER_WORD.approve
      : kind === "score"
        ? FILTER_WORD.score
        : FILTER_WORD.other;

export const W = {
  empty: "Sizi bekleyen iş yok.",
  emptyKind: "Bu türde sizi bekleyen iş yok.",
  more: "Daha fazla",
  moreLoading: "Yükleniyor.",
  filterName: "Tür",
  brainFilter: "Beyin",
  allBrains: "Tüm Beyinler",
  list: "Sizi bekleyen",
  reasonName: "Neden",
  fixBody: "Doğrusu ne?",
  fixShort: "Kısa hâli",
  send: "Gönder",
  openFact: "Bilgiyi aç",
  openSource: "Kaynağı aç",
  openOlder: "Eski dosyayı aç",
  openNewer: "Yeni dosyayı aç",
  showAll: "Tümünü göster",
  separate: "Ayrı karar ver",
  back: "Gruba geri koy",
  groupDecided: "karara bağlandı",
  groupDecidedNote: (n: number) =>
    `Bu grup karara bağlandı. Açık kalan ${n.toLocaleString("tr-TR")} iş tek tek karara bağlanır.`,
  showFact: "Bilgiyi göster",
  moreNone: "Yeni iş çıkmadı. Daha fazlası olabilir, tekrar deneyin.",
  othersOwn: (n: number) => `${n.toLocaleString("tr-TR")} işi siz yazdınız; başka biri onaylamalı.`,
  readFailed: "Bilgi okunamadı.",
  reading: "Okunuyor.",
  fromTo: "doğru olduğu tarih",
  sourceName: "Kaynak",
  groupTooMany: "En fazla 100 iş ayrı bırakılabilir.",
  groupOnItsOwn: "Ayrı karar",
  undo: "Geri al",
  holdNote: "10 saniye içinde kaydedilecek.",
  sending: "Kaydediliyor.",
  unsent: "Bu karar kaydedilmedi. Seçimleriniz duruyor; yeniden gönderin.",
  newName: "Yeni",
  oldName: "Eski",
  noDate: "tarihsiz",
  dateUnread: "okunamadı",
  validFor: "Doğru olduğu tarih",
  oldUnknown: "Eski bilgi burada henüz gösterilemiyor; eski dosyayı açıp bakın.",
  moreOlder: (n: number) => `+${n.toLocaleString("tr-TR")} eski bilgi daha`,
  mixedNew: "Bu grupta yeni bilgi iki dosyadan da geliyor.",
  fileNew: "Yeni",
  fileOld: "Eski",
  examples: "Örnekler",
  pairsName: "Yeni ve eski bilgi",
  onlyN: (n: number) => `${n.toLocaleString("tr-TR")} iş`,
} as const;

/** A file's title cut at 40 letters for a button. */
export const cutTitle = (title: string, max = 40): string =>
  Array.from(title).length > max
    ? `${Array.from(title)
        .slice(0, max - 1)
        .join("")}…`
    : title;

/**
 * "N iş sizi bekliyor." With the service's `total` N is that exact number. Without it N is the loaded count,
 * and a plus while more wait on the next page.
 */
export const heading = (n: number, more: boolean, total?: number): string =>
  total !== undefined && total > 0
    ? `${total.toLocaleString("tr-TR")} iş sizi bekliyor.`
    : n === 0
      ? more
        ? W.moreLoading
        : W.empty
      : `${n.toLocaleString("tr-TR")}${more ? "+" : ""} iş sizi bekliyor.`;

/** The sentence of each refusal. Null: this code has none of its own. */
export function refusal(code: FailureCode): string {
  switch (code) {
    case "already_decided":
      return "Bu iş zaten karara bağlandı.";
    case "not_allowed":
      return "Kendi yazdığınızı onaylayamazsınız.";
    case "brain_archived":
      return "Bu Beyin arşivde.";
    case "bad_request":
      return "Bu karar kabul edilmedi.";
    case "not_found":
      return "Bu iş bulunamadı.";
    default:
      return "Karar kaydedilemedi. Tekrar deneyin.";
  }
}

export const CHANGE_SET_SOON = "Bu değişiklik daha sonra onaylanabilecek.";

/** How long ago, in words a founder reads at a glance: "şimdi", "5 dk", "3 sa", "2 gün", then the day. */
export function age(moment: string, now: Date = new Date()): string {
  const secs = Math.max(0, (now.getTime() - new Date(moment).getTime()) / 1000);
  if (secs < 60) return "şimdi";
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins} dk`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} sa`;
  const days = Math.floor(hours / 24);
  return days < 30 ? `${days} gün` : `${Math.floor(days / 30)} ay`;
}
