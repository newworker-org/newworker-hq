// Where a file is on its four steps: Geldi (stored), Okundu (text read), Ayrıldı (the Sorter
// labelled it), Anlaşıldı (bilgi written). One pure function, so the panel only draws.

import { OFFLINE_WORDS, REASON_WORDS } from "../shell/waitWords.js";
import { atRest, type Item, type Why } from "./useUpload.js";

export const STEPS = ["Geldi", "Okundu", "Ayrıldı", "Anlaşıldı"] as const;

/** What each step does to a file, under its name on the flow window's road. */
export const STEP_LINE = [
  "olduğu gibi saklanır",
  "metin ve tablolar okunur",
  "bilgilere ayrılır, her biri kaynağıyla",
  "Beyindekiyle karşılaştırılır",
] as const;

/** The gate under the fourth step: a person decides here. */
export const STEP_GATE = "emin olunmayan size sorulur";

export type Where = {
  /** How many steps are done, 0 to 4. */
  done: number;
  /** The step that is happening now (its index), or null when the file is at rest. */
  working: number | null;
  /** A line under the steps, or null. */
  note: string | null;
  /** The file waits for a person: yellow, "sizi bekliyor". */
  needsYou: boolean;
  /** The file will not go further: refused, failed, or left out. */
  stopped: boolean;
  /** A failed call can be tried again. */
  retry: boolean;
};

const REFUSED: Record<Why, string> = {
  too_large: "2 GB'tan büyük, alınmadı.",
  never: "Bu klasör Beyne alınmaz.",
  not_taken: "Bu dosya Beyne alınmadı.",
  archived: "Bu Beyin arşivde, dosya alınmadı.",
  not_opened: "Açılmadı.",
  unsupported: "Bu dosya türü okunmuyor, gönderilmedi.",
  full: "Depolama dolu: bu dosya eklenmedi.",
};

/** What a reason code of the Brain says, in words. Codes not listed read as "other". */
const REASONS: Record<string, string> = {
  never_load: "Bu klasör Beyne alınmaz.",
  too_large: "Çok büyük, alınmadı.",
  hash_mismatch: "Dosya yolda değişmiş, tutmadı. Yeniden ekle.",
  damaged: "Dosya bozuk, okunamadı.",
  password: "Dosya parolalı, okunamadı.",
  needs_ocr: "Taranmış sayfa. Metne çevrilmeyi bekliyor.",
  no_text: "İçinde okunacak metin yok.",
  unsupported: "Bu dosya türü okunmuyor.",
  duplicate: "Aynısı zaten Beyinde.",
  seen: "Zaten Beyinde, atlandı.",
  timeout: "Okuma zamanında bitmedi.",
  other: "Bir sorun çıktı.",
};
export const reasonWords = (code: string | undefined): string | null =>
  code === undefined ? null : (REASONS[code] ?? REASONS.other ?? null);

/**
 * What the feed says of the Brain: is a runner on it now, and if not, why work waits (a wait note's reason,
 * or "offline" when the feed is lost). Left out, a file in the pipe shows as working.
 */
export type WaitIn = {
  working: boolean;
  reason: keyof typeof REASON_WORDS | "offline" | null;
};

/** "Sırada." alone, or with the reason. The reader of files needs no model: only a lost feed is named. */
function queued(step: "received" | "parsed" | "sorted", wait: WaitIn): string {
  if (wait.reason === "offline") return OFFLINE_WORDS;
  if (step === "received" || wait.reason === null) return "Sırada.";
  return `Sırada: ${REASON_WORDS[wait.reason]}.`;
}

/** `stalled`: we stopped asking, so a step that was moving is shown still. */
export function whereIs(item: Item, stalled = false, wait?: WaitIn): Where {
  const rest = { working: null, needsYou: false, stopped: false, retry: false };
  switch (item.phase) {
    case "hashing":
      return { ...rest, done: 0, working: null, note: "Hazırlanıyor." };
    case "waiting":
      return { ...rest, done: 0, working: null, note: "Sırada.", stopped: false };
    case "sending":
      return { ...rest, done: 0, working: 0, note: null };
    case "stopped":
      return {
        ...rest,
        done: 0,
        note: "Durdu: devam etmek için dosyayı yeniden seç.",
        stopped: true,
      };
    case "halted":
      return { ...rest, done: 0, note: "Durduruldu.", stopped: true };
    case "seen":
      return { ...rest, done: 0, note: "Zaten Beyinde, atlandı.", stopped: true };
    case "refused":
      return {
        ...rest,
        done: 0,
        note: item.detail ?? reasonWords(item.reason) ?? REFUSED[item.why ?? "not_taken"],
        stopped: true,
      };
    case "failed":
      return {
        ...rest,
        done: 0,
        note: item.code === "offline" ? "Bağlantı yok. Dosya gitmedi." : "Dosya gitmedi.",
        stopped: true,
        retry: true,
      };
    case "kept": {
      const line = item.line;
      if (stalled && line?.state !== "needs_you" && !atRest(line)) {
        return {
          ...rest,
          done: line?.state === "sorted" ? 3 : line?.state === "parsed" ? 2 : 1,
          note: "Bekliyor. Sayfa artık sormuyor.",
        };
      }
      const idle = wait !== undefined && !wait.working;
      if (!line)
        return idle
          ? { ...rest, done: 1, note: queued("received", wait) }
          : { ...rest, done: 1, working: 1, note: null };
      switch (line.state) {
        case "received":
          return idle
            ? { ...rest, done: 1, note: queued("received", wait) }
            : { ...rest, done: 1, working: 1, note: null };
        case "parsed":
          return idle
            ? { ...rest, done: 2, note: queued("parsed", wait) }
            : { ...rest, done: 2, working: 2, note: null };
        case "sorted":
          return idle
            ? { ...rest, done: 3, note: queued("sorted", wait) }
            : { ...rest, done: 3, working: 3, note: null };
        case "needs_you":
          return { ...rest, done: 2, note: "sizi bekliyor", needsYou: true };
        case "read":
          return {
            ...rest,
            done: 4,
            note:
              (line.claims > 0 ? `${line.claims} bilgi yazıldı.` : "Okundu, yeni bilgi çıkmadı.") +
              (item.dateDoubted ? " Dosyanın tarihine güvenilmedi, tarihsiz kaldı." : ""),
          };
        case "needs_ocr":
          return {
            ...rest,
            done: 1,
            note: "Taranmış sayfa: metni okunamadı.",
            stopped: true,
          };
        case "skipped":
          return {
            ...rest,
            done: 1,
            note:
              reasonWords(line.reason) ?? "Atlandı: başka bir Beyne gitti ya da türü okunmuyor.",
            stopped: true,
          };
        case "failed":
          return {
            ...rest,
            done: 1,
            note: reasonWords(line.reason) ?? "Okunamadı.",
            stopped: true,
          };
      }
      return idle
        ? { ...rest, done: 1, note: queued("received", wait) }
        : { ...rest, done: 1, working: 1, note: null };
    }
  }
}
