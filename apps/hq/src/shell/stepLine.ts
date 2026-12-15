// One plain Turkish line for a step of /api/live (B3 of the screen walk of 7 Dec 2026).
//   "Fatura 1 okundu: 3 bilgi"   the file, question or company, then what was done, then what it gave.
// Never an id, never English, never a doubled word. A step whose detail has no mapping shows the step's
// own name alone: the raw detail is never printed. The one table of verbs covers every verb of
// docs/contracts/events.md plus the engine's own (a test walks the contract's list).

import type { LiveStep } from "./liveFeed.js";

/** The verbs of events.md, in the order the contract lists them. A test holds this list to the contract. */
export const CONTRACT_VERBS = [
  "queued",
  "found",
  "fetched",
  "read",
  "wrote",
  "guessed",
  "doubted",
  "checked",
  "flagged",
  "merged",
  "sorted",
  "asked",
  "scored",
  "learned",
  "briefed",
  "stopped",
  "skipped",
  "failed",
  "ran",
] as const;

/** What a step did, as a past-tense word. A verb the screen does not know is "işlem yapıldı". */
export const STEP_VERB_WORDS: Readonly<Record<string, string>> = {
  queued: "sıraya alındı",
  found: "arandı",
  fetched: "indirildi",
  read: "okundu",
  wrote: "yazıldı",
  guessed: "tahmin edildi",
  doubted: "şüpheyle işaretlendi",
  checked: "kontrol edildi",
  flagged: "işaretlendi",
  merged: "birleştirildi",
  sorted: "sıralandı",
  asked: "modele soruldu",
  scored: "puanlandı",
  learned: "öğrenildi",
  briefed: "özetlendi",
  stopped: "durduruldu",
  skipped: "atlandı",
  failed: "yapılamadı",
  ran: "çalıştı",
  // The engine's own verbs.
  answered: "cevap yazıldı",
  timed: "süre ölçüldü",
  sent: "kaynaklar seçildi",
  extra: "ek kaynak eklendi",
  split: "soru bölündü",
  repaired: "onarıldı",
  judged: "değerlendirildi",
  not_judged: "değerlendirilmedi",
  "not graded": "puanlanmadı",
  end_dates: "bitiş tarihleri bulundu",
  end_dates_applied: "bitiş tarihleri işlendi",
  replace_applied: "değişiklik uygulandı",
};

/** STEP_VERB_WORDS at the start of a line, written out: the code never changes the case of text (look.test.ts). */
const STEP_VERB_START: Readonly<Record<string, string>> = {
  queued: "Sıraya alındı",
  found: "Arandı",
  fetched: "İndirildi",
  read: "Okundu",
  wrote: "Yazıldı",
  guessed: "Tahmin edildi",
  doubted: "Şüpheyle işaretlendi",
  checked: "Kontrol edildi",
  flagged: "İşaretlendi",
  merged: "Birleştirildi",
  sorted: "Sıralandı",
  asked: "Modele soruldu",
  scored: "Puanlandı",
  learned: "Öğrenildi",
  briefed: "Özetlendi",
  stopped: "Durduruldu",
  skipped: "Atlandı",
  failed: "Yapılamadı",
  ran: "Çalıştı",
  answered: "Cevap yazıldı",
  timed: "Süre ölçüldü",
  sent: "Kaynaklar seçildi",
  extra: "Ek kaynak eklendi",
  split: "Soru bölündü",
  repaired: "Onarıldı",
  judged: "Değerlendirildi",
  not_judged: "Değerlendirilmedi",
  "not graded": "Puanlanmadı",
  end_dates: "Bitiş tarihleri bulundu",
  end_dates_applied: "Bitiş tarihleri işlendi",
  replace_applied: "Değişiklik uygulandı",
};

/**
 * What a step tried, as a noun, for a line whose verdict is said beside it (Sorunlar): "kayit.pdf
 * indirme" then "engellendi", never "indirildi" beside "olmadı". Every verb of STEP_VERB_WORDS has one.
 */
export const STEP_NOUN_WORDS: Readonly<Record<string, string>> = {
  queued: "sıraya alma",
  found: "arama",
  fetched: "indirme",
  read: "okuma",
  wrote: "yazma",
  guessed: "tahmin",
  doubted: "şüphe işareti",
  checked: "kontrol",
  flagged: "işaretleme",
  merged: "birleştirme",
  sorted: "sıralama",
  asked: "model sorusu",
  scored: "puanlama",
  learned: "öğrenme",
  briefed: "özet",
  stopped: "durdurma",
  skipped: "atlama",
  failed: "işlem",
  ran: "çalışma",
  answered: "cevap yazma",
  timed: "süre ölçümü",
  sent: "kaynak seçimi",
  extra: "ek kaynak",
  split: "soru bölme",
  repaired: "onarım",
  judged: "değerlendirme",
  not_judged: "değerlendirme",
  "not graded": "puanlama",
  end_dates: "bitiş tarihleri",
  end_dates_applied: "bitiş tarihleri",
  replace_applied: "değişiklik",
};

/** STEP_NOUN_WORDS at the start of a line, written out. */
export const STEP_NOUN_START: Readonly<Record<string, string>> = {
  queued: "Sıraya alma",
  found: "Arama",
  fetched: "İndirme",
  read: "Okuma",
  wrote: "Yazma",
  guessed: "Tahmin",
  doubted: "Şüphe işareti",
  checked: "Kontrol",
  flagged: "İşaretleme",
  merged: "Birleştirme",
  sorted: "Sıralama",
  asked: "Model sorusu",
  scored: "Puanlama",
  learned: "Öğrenme",
  briefed: "Özet",
  stopped: "Durdurma",
  skipped: "Atlama",
  failed: "İşlem",
  ran: "Çalışma",
  answered: "Cevap yazma",
  timed: "Süre ölçümü",
  sent: "Kaynak seçimi",
  extra: "Ek kaynak",
  split: "Soru bölme",
  repaired: "Onarım",
  judged: "Değerlendirme",
  not_judged: "Değerlendirme",
  "not graded": "Puanlama",
  end_dates: "Bitiş tarihleri",
  end_dates_applied: "Bitiş tarihleri",
  replace_applied: "Değişiklik",
};

/** The state's own word when a step did not go through. It takes the place of the verb, so nothing is said twice. */
const STATE_WORDS: Readonly<Record<string, string>> = {
  failed: "yapılamadı",
  skipped: "atlandı",
  blocked: "engellendi",
};

/** STATE_WORDS at the start of a line, written out. */
const STATE_START: Readonly<Record<string, string>> = {
  failed: "Yapılamadı",
  skipped: "Atlandı",
  blocked: "Engellendi",
};

/** What the engine calls the thing a step worked on, in Turkish. */
const ENGINE_NAMES: Readonly<Record<string, string>> = {
  answer: "Cevap",
  question: "Soru",
  passages: "Kaynaklar",
  citation: "Alıntı",
  sentence: "Cümle",
  gap: "Eksik",
  fact: "Bilgi",
  split: "Soru",
  rewrites: "Soru",
  madeup: "Örnek soru",
  resort: "Dosyalar",
  "model:try": "Model denemesi",
  "meaning:question": "Soru",
  "meaning:passages": "Kaynaklar",
  "meaning:claim": "Bilgi",
  "meaning:fact": "Bilgi",
  "a web search held back": "Web araması",
};

type Detail = { name: string | null; tail: string | null };
const NONE: Detail = { name: null, tail: null };

const count = (n: string) => Number(n).toLocaleString("tr-TR");

/** An id or a code of the engine, never a name: "change_set:0b4c…", "record:a8e4… to:e527…", "claim:…". */
const ID_SHAPE = /^[a-z_]+:[0-9a-f-]{6,}/i;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-/i;
/** Plain English words an engine target is made of. */
const ENGLISH =
  /\b(things?|keys?|matches|lines?|of|round|pass|reads?|waiting|replace|record|judged|to)\b/i;

/**
 * What the detail of a step says: the name to put first, and a short tail. A file name, an address's
 * name or a question is data and shows as it is; a code or an English count is turned into Turkish or
 * left out.
 */
export function detailOf(verb: string, target: string | null): Detail {
  const text = target?.trim() ?? "";
  if (text === "") return NONE;
  if (verb === "timed" && text === "answer") return { name: "Cevap", tail: null };
  const known = ENGINE_NAMES[text];
  if (known !== undefined) return { name: known, tail: null };
  const things = /^(\d+) things?, (\d+) keys?, (\d+) match(?:es)?$/.exec(text);
  if (things) return { name: null, tail: `${count(things[3] ?? "0")} eşleşme` };
  const lines = /^(\d+) lines?$/.exec(text);
  if (lines) return { name: null, tail: `${count(lines[1] ?? "0")} satır` };
  const replaced = /^replace (\d+) of (\d+)$/.exec(text);
  if (replaced)
    return {
      name: null,
      tail: `${count(replaced[2] ?? "0")} satırdan ${count(replaced[1] ?? "0")}`,
    };
  const round = /^round pass (\d+)/.exec(text);
  if (round) return { name: `Araştırma turu ${round[1]}`, tail: null };
  if (/^report:/.test(text)) return { name: "Rapor", tail: null };
  if (/^claim:/.test(text)) return { name: "Bilgi", tail: null };
  if (/^record:/.test(text)) return { name: "Dosya", tail: null };
  if (/^change_set:/.test(text)) return { name: "Değişiklik", tail: null };
  if (/^meaning:/.test(text)) return { name: "Anlam", tail: null };
  if (ID_SHAPE.test(text) || UUID.test(text)) return NONE;
  // An address is data, but only its host is a name a person reads.
  const address = /^https?:\/\/([^/\s]+)/i.exec(text);
  if (address) return { name: address[1]?.replace(/^www\./, "") ?? null, tail: null };
  // A search's query is the question that was asked.
  if (verb === "found") return { name: text, tail: null };
  // A file's name: it has an extension, or it holds a capital, a digit or a Turkish letter or a space.
  if (/\.[A-Za-z0-9]{2,5}$/.test(text)) return { name: text, tail: null };
  // Engine codes are small ASCII letters, spaces, colons and underscores ("web search", "cap reached"):
  // never a name. A name has a capital, a digit or a Turkish letter.
  if (/^[a-z_: -]+$/.test(text) || ENGLISH.test(text)) return NONE;
  return { name: text, tail: null };
}

/** "Fatura 1 okundu: 3 bilgi". The step's own name alone when its detail has no mapping. */
export function stepLine(
  step: Pick<LiveStep, "verb" | "target" | "state" | "claims">,
  /** false: the line says what was tried, and the state is said beside it (Sorunlar), so it is never said twice. */
  withState = true,
): string {
  if (step.verb === "timed" && step.state === "ok") return "Cevap hazır";
  const { name, tail } = detailOf(step.verb, step.target);
  const done = withState
    ? (STATE_WORDS[step.state] ?? STEP_VERB_WORDS[step.verb] ?? "işlem yapıldı")
    : (STEP_NOUN_WORDS[step.verb] ?? "işlem");
  const start = withState
    ? (STATE_START[step.state] ?? STEP_VERB_START[step.verb] ?? "İşlem yapıldı")
    : (STEP_NOUN_START[step.verb] ?? "İşlem");
  const said = name === null ? start : `${name} ${done}`;
  const more =
    step.state === "ok" && step.claims > 0 ? `${count(String(step.claims))} bilgi` : tail;
  return more === null ? said : `${said}: ${more}`;
}

/** What a counted thing had done to it: facts are written, pages and files are read. */
const COUNT_DONE: Readonly<Record<string, string>> = {
  bilgi: "yazıldı",
  sayfa: "okundu",
  dosya: "okundu",
};

/**
 * A step's last line with its count (contract list 7, line 7): "14 bilgi yazıldı", "14 sayfa okundu". The count is of
 * the whole step (its log's facts), not of its last line, so the word comes from the unit, never from the last verb.
 * Without a count (the read gives one only when the step's log holds it), the step's word alone, as before.
 */
export function countedLine(last: { verb: string; count?: number; unit?: string }): string {
  const done = last.unit === undefined ? undefined : COUNT_DONE[last.unit];
  if (last.count === undefined || done === undefined || last.count <= 0)
    return STEP_VERB_WORDS[last.verb] ?? "işlem yapıldı";
  return `${last.count.toLocaleString("tr-TR")} ${last.unit} ${done}`;
}

/** The hour of a step in the browser's own time, "11:13", everywhere. */
export function hhmm(moment: string): string {
  const at = new Date(moment);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(at.getHours())}:${two(at.getMinutes())}`;
}

/** What a step cost, "0,06 $", and "< 0,01 $" under one cent. Nothing when it cost nothing. */
export function costWord(usd: number): string {
  if (!(usd > 0)) return "";
  if (usd < 0.01) return "< 0,01 $";
  const cents = Math.round(usd * 100);
  const text = `${Math.floor(cents / 100)},${String(cents % 100).padStart(2, "0")}`;
  return `${text} $`;
}
