// The live strip's words. A step is written by a worker with an English verb and an engine target
// ("answerer", "timed", "answer"): the screen says them in plain Turkish (Muhammed's ruling for 3c).
// Worker names follow the page structure (product/specs/structure: "Okuyucu", "Cevaplayıcı").

const WORKERS: Record<string, string> = {
  answerer: "Cevaplayıcı",
  reader: "Okuyucu",
  checker: "Denetçi",
  matcher: "Eşleştirici",
  "meaning-fill": "Anlam doldurucu",
  measurer: "Ölçücü",
  "model-try": "Model denemesi",
};

/** A worker by its card's name, in Turkish. One the screen does not know is "Çalışan" (call). */
export function workerWord(name: string): string {
  return WORKERS[name.trim().toLocaleLowerCase("en").replace(/\s+/g, "-")] ?? "Çalışan";
}

/** The verbs of events.md, and the Answerer's own, as short past-tense Turkish (calls). */
const VERBS: Record<string, string> = {
  queued: "sıraya alındı",
  found: "bulundu",
  fetched: "indirildi",
  read: "okundu",
  wrote: "yazıldı",
  guessed: "tahmin edildi",
  doubted: "şüpheyle işaretlendi",
  checked: "kontrol edildi",
  flagged: "işaretlendi",
  merged: "birleştirildi",
  sorted: "sıralandı",
  asked: "model soruldu",
  scored: "puanlandı",
  learned: "öğrenildi",
  briefed: "özetlendi",
  stopped: "durdu",
  skipped: "atlandı",
  failed: "olmadı",
  ran: "çalıştı",
  answered: "cevap yazıldı",
  timed: "süre ölçüldü",
  sent: "kaynaklar seçildi",
  extra: "ek kaynak eklendi",
  split: "soru bölündü",
  repaired: "onarıldı",
};

/** The engine's own names for what a step worked on. */
const TARGETS: Record<string, string> = {
  answer: "cevap",
  question: "soru",
  passages: "kaynaklar",
  citation: "alıntı",
  sentence: "cümle",
  gap: "eksik",
};

/** An engine name ("answer", "meaning:question"): never shown as it is. */
export const isEngineName = (target: string) => /^[a-z_]+(:[a-z_]+)?$/.test(target);

/**
 * What a step did, in words: "cevap hazır", "okundu · Örnek sözleşme.pdf". A file name or an
 * address is data and shows as it is; an engine name shows in Turkish, or not at all.
 */
export function stepWords(verb: string, target: string | null): string {
  if (verb === "timed" && target === "answer") return "cevap hazır";
  const word = VERBS[verb] ?? "bir adım";
  if (target === null || target === "") return word;
  const on = TARGETS[target] ?? (isEngineName(target) ? null : target);
  return on ? `${word} · ${on}` : word;
}

/** The team of each worker card (its "team:" line in the workers folder), by the worker's slug. */
const TEAM_OF: Record<string, string> = {
  answerer: "think",
  checker: "check",
  matcher: "check",
  "meaning-fill": "intake",
  measurer: "think",
  "model-try": "intake",
  reader: "read",
  replacer: "check",
};

/**
 * The team words on screen, by team code (worker.md). "Beyin ekibi" is frame round 3's own; the
 * others are plain words of ours. (call) Task 1's strip reuses this map.
 */
export const TEAM_WORDS: Record<string, string> = {
  plan: "Planlama ekibi",
  find: "Arama ekibi",
  read: "Okuma ekibi",
  check: "Denetim ekibi",
  think: "Düşünme ekibi",
  meet: "Görüşme ekibi",
  learn: "Öğrenme ekibi",
  intake: "Alım ekibi",
  brain: "Beyin ekibi",
};

/** "Denetim ekibi" for the Checker. A worker with no known team gives null. */
export function teamWord(worker: string): string | null {
  const team = TEAM_OF[worker.trim().toLocaleLowerCase("en").replace(/\s+/g, "-")];
  return team ? (TEAM_WORDS[team] ?? null) : null;
}
