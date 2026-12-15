// Small words and numbers of the Ask screen.

import type { RecordKind } from "@hq/contracts";
import { isEngineName } from "../ui/words.js";
import { plain, yorumLines } from "./clean.js";
import type { Answer, Step } from "./types.js";
import { NOT_KNOWN } from "./types.js";

/** 6800 becomes "6,8". */
export const seconds = (ms: number) => (ms / 1000).toFixed(1).replace(".", ",");

const DONE: Record<string, string> = {
  found: "Arandı",
  read: "Okundu",
  checked: "Alıntılar kontrol edildi",
};

/**
 * The Answerer's own steps (events.md verbs), as a production build reads them. Their targets are
 * the engine's names ("meaning:question"), so they show without one (call).
 */
const ENGINE: Record<string, string> = {
  asked: "Model soruldu",
  ran: "Anlam arandı",
  sent: "Kaynaklar seçildi",
  answered: "Cevap yazıldı",
  timed: "Süre ölçüldü",
  skipped: "Atlandı",
  stopped: "Durdu",
  failed: "Olmadı",
  extra: "Ek kaynak eklendi",
  split: "Soru bölündü",
};

/**
 * C2.4: the steps a customer reads. Only the ones that say what happened to their question, in plain words; the
 * engine's own steps (a model asked, a time measured) are ours and are left out.
 */
const THEIRS: Record<string, string> = {
  found: "Arandı",
  ran: "Arandı",
  read: "Okundu",
  sent: "Kaynaklar seçildi",
  answered: "Cevap yazıldı",
  checked: "Denetlendi",
  extra: "Ek kaynak eklendi",
  split: "Soru bölündü",
  stopped: "Durdu",
  failed: "Olmadı",
};
export const theirStepText = (step: Step): string | null => THEIRS[step.verb] ?? null;

/** "2026-12-03" becomes "03.12.2026". */
export const dayTr = (day: string) => {
  const [y, m, d] = day.slice(0, 10).split("-");
  return y && m && d ? `${d}.${m}.${y}` : day;
};

/** The possessive ending after a number, as Turkish reads it aloud: 1'i, 2'si, 6'sı, 10'u, 40'ı. */
export function ofNumber(n: number): string {
  const ones = ["ı", "i", "si", "ü", "ü", "i", "sı", "si", "i", "u"];
  const tens = ["", "u", "si", "u", "ı", "si", "ı", "i", "i", "ı"];
  if (n % 10 !== 0) return `${n}'${ones[n % 10]}`;
  if (n === 0) return "0'ı";
  if (n % 100 !== 0) return `${n}'${tens[(n / 10) % 10]}`;
  return n % 1000 === 0 ? `${n}'i` : `${n}'ü`;
}

const MONTH_AT = [
  "Ocak'ta",
  "Şubat'ta",
  "Mart'ta",
  "Nisan'da",
  "Mayıs'ta",
  "Haziran'da",
  "Temmuz'da",
  "Ağustos'ta",
  "Eylül'de",
  "Ekim'de",
  "Kasım'da",
  "Aralık'ta",
];
/** The first day of the month after "today" (YYYY-MM-DD), as a customer reads it: "1 Ocak'ta". */
export const nextMonthAt = (today: string) => `1 ${MONTH_AT[Number(today.slice(5, 7)) % 12]}`;

/** How many sources, for a customer: "2 dosya" when all are files, else "2 kaynak". */
export const theirSourceCount = (answer: Answer) =>
  `${answer.sources.length} ${answer.sources.every((s) => s.kind === "file") ? "dosya" : "kaynak"}`;

/** One unfolded step: "Arandı · 40 kaynak tarandı". */
export function stepText(step: Step): string {
  const engine = step.verb === "read" && step.target === "answer" ? "Okundu" : ENGINE[step.verb];
  if (engine !== undefined) return engine;
  const word = DONE[step.verb] ?? "Adım";
  // An engine name ("passages") is not a word a person reads (call).
  return step.target && !isEngineName(step.target) ? `${word} · ${step.target}` : word;
}

export const FLAG_WORDS = {
  wrong: "Bilgi yanlış",
  missing: "Bilgi eksik",
  badly_told: "Kötü anlatım",
} as const;

/**
 * Bilinen and Yorum, as ask.md section 8 asks: a sentence with no fact id is never a fact, so it
 * may only go under Yorum. Yorum shows only short plain sentences (./clean.ts): fragments cut around
 * a citation, headings, code and markdown are left out, and so is uncited text lifted from a source.
 * A turn that found nothing says the refusal string and nothing else.
 */
export function parts(answer: Answer) {
  if (!answer.found) {
    return { bilinen: [], yorum: [] as string[], notKnown: true };
  }
  const allQuotes = answer.sources.flatMap((s) => (s.quote === null ? [] : [s.quote]));
  return {
    bilinen: answer.known
      .filter((k) => k.facts.length > 0 && k.sentence !== NOT_KNOWN)
      .map((k) => ({ ...k, sentence: plain(k.sentence) })),
    yorum: yorumLines(
      answer.known
        .filter((k) => k.facts.length === 0 && k.sentence !== NOT_KNOWN)
        .map((k) => k.sentence),
      answer.thinking,
      allQuotes,
    ),
    notKnown: false,
  };
}

/** "Bugün", "Dün", or "1 Aralık". */
export function dayWord(day: string, today: string): string {
  if (day === today) return "Bugün";
  const t = Date.parse(`${today}T00:00:00Z`);
  if (Date.parse(`${day}T00:00:00Z`) === t - 86_400_000) return "Dün";
  const [, month = 1, date = 1] = day.split("-").map(Number);
  return `${date} ${MONTHS[month - 1]}`;
}
const MONTHS = [
  "Ocak",
  "Şubat",
  "Mart",
  "Nisan",
  "Mayıs",
  "Haziran",
  "Temmuz",
  "Ağustos",
  "Eylül",
  "Ekim",
  "Kasım",
  "Aralık",
];

/** The text a copy puts on the clipboard: the answer with its sources. */
export function copyText(answer: Answer): string {
  const p = parts(answer);
  const lines = p.notKnown
    ? [NOT_KNOWN]
    : p.bilinen.map((k) => `${k.sentence} ${k.sources.map((n) => `[${n}]`).join("")}`.trim());
  if (p.yorum.length > 0) lines.push("", "Yorum:", ...p.yorum);
  if (answer.sources.length > 0) {
    lines.push("", ...answer.sources.map((s) => `[${s.n}] ${s.title}`));
  }
  return lines.join("\n");
}

/** The day a moment falls on in Istanbul, as "2026-12-03". */
export function dayOf(moment: string): string {
  return new Date(moment).toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
}

/** The kind of a source, in words (a call). */
export const KIND_WORDS: Record<RecordKind, string> = {
  web: "Web sayfası",
  file: "Dosya",
  note: "Not",
  registry: "Sicil kaydı",
  notice: "İlan",
  meeting: "Toplantı",
  own: "Kendi kaydımız",
};

const CAPS_MONTHS = [
  "Ocak",
  "Şubat",
  "Mart",
  "Nisan",
  "Mayıs",
  "Haziran",
  "Temmuz",
  "Ağustos",
  "Eylül",
  "Ekim",
  "Kasım",
  "Aralık",
];

/** The history's day labels, in sentence case (no CSS case change; SW5: no all-capitals labels). */
export function dayCaps(day: string, today: string): string {
  if (day === today) return "Bugün";
  if (Date.parse(`${day}T00:00:00Z`) === Date.parse(`${today}T00:00:00Z`) - 86_400_000)
    return "Dün";
  const [, month = 1, date = 1] = day.split("-").map(Number);
  return `${date} ${CAPS_MONTHS[month - 1]}`;
}

/** One group of the chat page's list of chats: its label and its chats, newest first. */
export type ChatGroup<T> = { label: string; items: T[] };

/**
 * The chat page's list by time: "Bugün", "Dün", "Son 7 gün" (two to seven days ago), then one group a month, by
 * name ("Kasım"; a month of another year carries its year). The day is the Istanbul day of the chat's last line.
 */
export function groupChats<T extends { last_at: string }>(
  chats: readonly T[],
  today: string,
): ChatGroup<T>[] {
  const t = Date.parse(`${today}T00:00:00Z`);
  const sorted = [...chats].sort((a, b) => b.last_at.localeCompare(a.last_at));
  const groups: ChatGroup<T>[] = [];
  for (const chat of sorted) {
    const day = dayOf(chat.last_at);
    const back = Math.round((t - Date.parse(`${day}T00:00:00Z`)) / 86_400_000);
    const [year = 0, month = 1] = day.split("-").map(Number);
    const label =
      back <= 0
        ? "Bugün"
        : back === 1
          ? "Dün"
          : back <= 7
            ? "Son 7 gün"
            : `${MONTHS[month - 1]}${year === Number(today.slice(0, 4)) ? "" : ` ${year}`}`;
    const last = groups.at(-1);
    if (last?.label === label) last.items.push(chat);
    else groups.push({ label, items: [chat] });
  }
  return groups;
}
