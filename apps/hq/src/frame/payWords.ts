// Paylaşım's words and small rules (the Brain window's third tab, sitting 1, A3): the words of the old share
// dialog that are still true, the time left of a link, and which room edition is shared.

import type { BrainCard } from "@hq/contracts";
import { trDay } from "../ui/dates.js";
import type { DisState } from "../ui/parts/BrainButton.js";

const DAY = 86_400_000;

const PAY_FOCUS = "hq:pay-focus";
let payFocusWanted = false;
/** Paylaş asks for the focus on the tab's link action: now if the tab stands, else when it mounts. */
export function askPayFocus() {
  payFocusWanted = true;
  window.dispatchEvent(new Event(PAY_FOCUS));
}
/** The tab takes the ask: true once if one is waiting. */
export function takePayFocus(): boolean {
  const was = payFocusWanted;
  payFocusWanted = false;
  return was;
}
export const PAY_FOCUS_EVENT = PAY_FOCUS;

/** The time left: "3 gün 4 sa", "3 gün" on the hour, "5 sa" in the last day (A1.4). */
export function chipTime(ms: number): string {
  const days = Math.floor(ms / DAY);
  const hours = Math.floor((ms % DAY) / 3_600_000);
  if (days === 0) return `${Math.max(hours, 1)} sa`;
  return hours === 0 ? `${days} gün` : `${days} gün ${hours} sa`;
}

/** The five day squares: one per day left (whole days up), at most five. */
export const daysLeft = (ms: number) => Math.max(0, Math.min(5, Math.ceil(ms / DAY)));

/** The chip's state, from the Brain's share state only (F3.2). Null: the Brain is not public. */
export function disOf(share: BrainCard["share"], now: number): DisState | null {
  if (!share) return null;
  if (share.state === "draft") return { state: "draft" };
  if (share.state === "ended") return { state: "over" };
  if (!share.expires_at) return { state: "open" };
  const ms = new Date(share.expires_at).getTime() - now;
  if (!(ms > 0)) return { state: "over" };
  return { state: "open", left: chipTime(ms), days: daysLeft(ms), last: ms < DAY };
}

type Edition = { id: string; edition: number; room: boolean; frozen: boolean; written_at: string };

/** The newest edition that is a room edition and frozen. `editions` comes newest first. */
export function shareable<E extends Edition>(editions: readonly E[]): E | null {
  for (const e of editions) if (e.room && e.frozen) return e;
  return null;
}

const two = (n: number) => String(n).padStart(2, "0");
const clock = (at: Date) => `${two(at.getHours())}:${two(at.getMinutes())}`;

/** "18 Ara 14:05", in the browser's own time. */
export function endsAt(moment: string): string {
  return `${trDay(moment)} ${clock(new Date(moment))}`;
}

/** "bugün 09:12", "dün 18:40", else "12 Ara 18:40": when a link was last opened. */
export function lastOpened(moment: string, now: number): string {
  const at = new Date(moment);
  const today = new Date(now);
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const back = Math.round((midnight(today) - midnight(at)) / DAY);
  if (back === 0) return `bugün ${clock(at)}`;
  if (back === 1) return `dün ${clock(at)}`;
  return `${trDay(moment)} ${clock(at)}`;
}

/** "123 456": the six digits in two groups of three, easier to read aloud. */
export function grouped(code: string): string {
  return /^\d{6}$/.test(code) ? `${code.slice(0, 3)} ${code.slice(3)}` : code;
}

export const PAY = {
  label: "Bağlantılar",
  newLink: "Yeni bağlantı",
  howMany: "Kaç gün",
  forWho: "Kimin için",
  seenLabel: "Kim ne gördü",
  seenNone: "Henüz kimse açmadı.",
  noName: "Adı verilmemiş bağlantı",
  seenOpen: "Sayfayı açtı",
  seenPart: {
    map: "Haritayı açtı",
    report: "Raporu açtı",
    card: "Şirket kartını açtı",
    questions: "Soruları açtı",
  } as Record<string, string>,
  /** How long a part stood in view: "40 sn", "6 dk". */
  stood: (seconds: number) => (seconds < 60 ? `${seconds} sn` : `${Math.round(seconds / 60)} dk`),
  forWhoHint: "ör. Örnek Yönetici · genel müdür",
  cancel: "Vazgeç",
  make: "Oluştur",
  address: "Bağlantı",
  code: "Kod",
  copy: "Kopyala",
  copied: "Kopyalandı",
  invite: "Daveti kopyala",
  done: "Tamam",
  extend: "Uzat",
  close: "Kapat",
  ask: "Kapatılsın mı?",
  never: "Henüz açılmadı",
  over: "süresi doldu",
  locked: "kilitlendi",
  draftChip: "Dış Beyin · taslak",
  draft: "Taslak Beyin onay bekliyor. Onaylanmadan bağlantı verilmez.",
  openDraft: "Taslağı aç",
  noAnswer: "HQ yanıt vermedi.",
  opened: (n: number) => `${n} kez açıldı`,
  /** F5.7: how many questions came through a link ("1 soru"). */
  questions: (n: number) => `${n} soru`,
  /** F5.7: a question in Kim ne gördü, its text as the service cut it (200 characters). */
  asked: (text: string) => (text.trim() === "" ? "Sordu" : `Sordu: “${text}”`),
  and: (last: string) => `son ${last}`,
  ends: (when: string) => `Bitiş ${when}`,
  invitation: (name: string, url: string, code: string) =>
    `${name} Dış Beyni: ${url} · Kod: ${code}`,
  made: {
    brain_archived: "Bu Beyin arşivde.",
    not_found: "Baskı bulunamadı.",
    bad_request: "Bu baskı paylaşılamaz: onaylı bir paylaşım baskısı değil.",
    not_allowed: "Bunu yalnız kurucu yapabilir.",
  } as Record<string, string>,
  extendFailed: {
    already_decided: "Bu bağlantı kaldırılmış; uzatılamaz.",
    not_found: "Bağlantı bulunamadı.",
    not_allowed: "Bunu yalnız kurucu yapabilir.",
  } as Record<string, string>,
  revokeFailed: {
    already_decided: "Bu bağlantı zaten kapatılmış.",
    not_found: "Bağlantı bulunamadı.",
    not_allowed: "Bunu yalnız kurucu yapabilir.",
  } as Record<string, string>,
};
