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

/** One unfolded step: "Arandı · 40 kaynak tarandı". */
export function stepText(step: Step): string {
  const engine = step.verb === "read" && step.target === "answer" ? "Okundu" : ENGINE[step.verb];
  if (engine !== undefined) return engine;
  const word = DONE[step.verb] ?? "Adım";
  // An engine name ("passages") is not a word a person reads (call).
  return step.target && !isEngineName(step.target) ? `${word} · ${step.target}` : word;
}

/** What the working line says: the step that runs now, from the steps that are done. */
export function workingWord(steps: readonly Step[]): string {
  const last = steps.filter((s) => s.state === "ok").at(-1)?.verb;
  if (last === "checked") return "Alıntılar kontrol ediliyor";
  if (last === "read") return "Alıntılar kontrol ediliyor";
  if (last === "found" || last === "sent") return "Okunuyor";
  return "Aranıyor";
}

export const FLAG_WORDS = {
  wrong: "Bilgi yanlış",
  missing: "Bilgi eksik",
  badly_told: "Kötü anlatım",
} as const;

/**
 * Bilinen and Yorum, as ask.md section 8 asks: a sentence with no fact id is never a fact, so it
 * may only go under Yorum. Yorum shows only short plain sentences of the Brain's own (./clean.ts):
 * text lifted from a source, fragments cut around a citation, headings and markdown are left out.
 * A turn that found nothing says the refusal string and nothing else.
 */
export function parts(answer: Answer) {
  if (!answer.found) {
    return { bilinen: [], yorum: [] as string[], notKnown: true };
  }
  const quoteOf = (n: number) => answer.sources.find((s) => s.n === n)?.quote ?? null;
  const allQuotes = answer.sources.flatMap((s) => (s.quote === null ? [] : [s.quote]));
  return {
    bilinen: answer.known
      .filter((k) => k.facts.length > 0 && k.sentence !== NOT_KNOWN)
      .map((k) => ({ ...k, sentence: plain(k.sentence) })),
    yorum: yorumLines(
      answer.known
        .filter((k) => k.facts.length === 0 && k.sentence !== NOT_KNOWN)
        .map((k) => ({
          sentence: k.sentence,
          quotes: k.sources.flatMap((n) => quoteOf(n) ?? []),
        })),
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
  "OCAK",
  "ŞUBAT",
  "MART",
  "NİSAN",
  "MAYIS",
  "HAZİRAN",
  "TEMMUZ",
  "AĞUSTOS",
  "EYLÜL",
  "EKİM",
  "KASIM",
  "ARALIK",
];

/** The history's day labels are typed in capitals, as in the preview (no CSS case change). */
export function dayCaps(day: string, today: string): string {
  if (day === today) return "BUGÜN";
  if (Date.parse(`${day}T00:00:00Z`) === Date.parse(`${today}T00:00:00Z`) - 86_400_000)
    return "DÜN";
  const [, month = 1, date = 1] = day.split("-").map(Number);
  return `${date} ${CAPS_MONTHS[month - 1]}`;
}
