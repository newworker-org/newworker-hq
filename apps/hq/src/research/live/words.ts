// Every word of the live research screen (design 1, part 10). Plain Turkish, "siz".

import type { ROUND_STEPS, ROUND_WAITS, roundLive } from "@hq/contracts";
import type { z } from "zod";

export type Step = (typeof ROUND_STEPS)[number];
export type Wait = (typeof ROUND_WAITS)[number];
export type RoundLive = z.infer<typeof roundLive>;

/** The six steps of a round, in their order, as the foot names them. */
export const STEP_WORDS: Record<Step, string> = {
  list: "Liste",
  search: "Ara",
  read: "Oku",
  write: "Yaz",
  merge: "Birleştir",
  check: "Denetle",
};
export const STEP_ORDER: Step[] = ["list", "search", "read", "write", "merge", "check"];

const n = (x: number) => x.toLocaleString("tr-TR");

/** The top line's verb for each step (10.2): what the round does now. */
export const DOING: Record<Step, string> = {
  list: "Şu an listeliyor",
  search: "Şu an arıyor",
  read: "Şu an okuyor",
  write: "Şu an yazıyor",
  merge: "Şu an birleştiriyor",
  check: "Şu an denetliyor",
};

/** What follows the verb when the round names no page (10.2). */
export function doingTail(round: RoundLive): string {
  switch (round.step) {
    case "write":
      return `${n(round.counts.pages)} sayfadan bilgi çıkarıyor`;
    case "check":
      return `${n(round.counts.facts)} bilgi`;
    case "search":
      return round.pass > 0 ? `${round.pass}. tur soruları` : "ilk sorular";
    default:
      return "";
  }
}

export const words = {
  sitesHead: "Okunan siteler",
  more: (k: number) => `${n(k)} site daha`,
  blocked: "engellendi",
  none: "yok",
  pass: (p: number, of: number) => `tur ${p} / ${of}`,
  figures: (c: RoundLive["counts"]) => [
    [n(c.sites), "site"],
    [n(c.pages), "sayfa"],
    [n(c.facts), "bilgi"],
    [n(c.links), "bağ"],
  ],
  atCap: "Sınıra ulaştı",
  stop: "Durdur",
  stopped: "Durduruldu",
  queued: "Sırada",
  stuck: (min: number) => `Takıldı · ${n(min)} dk`,
  queuedAhead: (k: number) => `Sırada · önünde ${n(k)} iş var`,
  leaveQueue: "Sıradan çıkar",
  startsAt: (iso: string) => `Tahmini başlangıç ${clock(iso)}`,
  waitingSince: (iso: string) => `Bekleme başladı: ${clock(iso)}`,
  stuckWhy: "Normalde 5 dakikada başlar. Tekrar dene sırayı yeniden başlatır.",
  capStopped: "Sınıra ulaştı · tur durdu",
  personStopped: "Sizi bekliyor",
  oneAsk: "· 1 soru",
  answer: "Cevapla",
  raise: "Sınırı yükselt",
  closeRound: "Turu kapat",
  closeFailed: "Kapatılamadı. Bir daha deneyin.",
  retryFailed: "Başlatılamadı. Bir daha deneyin.",
  showFirst: (k: number) => `İlk ${n(k)}'yi göster`,
  retry: "Tekrar dene",
  page: (p: number) => `${n(p)}. sayfa`,
  thrown: (k: number) => `Denetçi ${n(k)} bilgiyi attı`,
  firstFact: "İlk bilgi bekleniyor",
};

/** The time as the screen writes it: "00:15", in the person's own zone. */
export const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });

/** Why a round that has not started waits (10.7), in one line. */
export function waitLine(w: NonNullable<RoundLive["waits"]>): string {
  switch (w.reason) {
    case "worker":
      return "İşçinin bir sonraki başlangıcını bekliyor";
    case "queue":
      return `Önünde ${n(w.ahead ?? 0)} iş var`;
    case "cap":
      return "Harcama sınırı doldu";
    case "person":
      return "Sizi bekliyor";
    case "model":
      return `Model bekleniyor${w.next_start ? ` · ${clock(w.next_start)}` : ""}`;
  }
}

/** Minutes since a moment, whole, at least 1. */
export const minutesSince = (iso: string, now: number) =>
  Math.max(1, Math.floor((now - new Date(iso).getTime()) / 60_000));
