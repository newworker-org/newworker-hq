// Where a file is on its four steps: Geldi (stored), Okundu (text read), Ayrıldı (the Sorter
// labelled it), Anlaşıldı (bilgi written). One pure function, so the panel only draws.

import type { Item, Why } from "./useUpload.js";

export const STEPS = ["Geldi", "Okundu", "Ayrıldı", "Anlaşıldı"] as const;

export type Where = {
  /** How many steps are done, 0 to 4. */
  done: number;
  /** The step that is happening now (its index), or null when the file is at rest. */
  working: number | null;
  /** A line under the steps, or null. */
  note: string | null;
  /** The file waits for a person: yellow, "seni bekliyor". */
  needsYou: boolean;
  /** The file will not go further: refused, failed, or left out. */
  stopped: boolean;
  /** A failed call can be tried again. */
  retry: boolean;
};

const REFUSED: Record<Why, string> = {
  too_large: "50 MB'tan büyük, alınmadı.",
  never: "Bu klasör Beyne alınmaz.",
  not_taken: "Bu dosya Beyne alınmadı.",
  archived: "Bu Beyin arşivde, dosya alınmadı.",
  limit: "Bir bırakışta en çok 500 dosya alınır.",
};

export function whereIs(item: Item): Where {
  const rest = { working: null, needsYou: false, stopped: false, retry: false };
  switch (item.phase) {
    case "waiting":
      return { ...rest, done: 0, working: null, note: "Sırada.", stopped: false };
    case "sending":
      return { ...rest, done: 0, working: 0, note: null };
    case "seen":
      return { ...rest, done: 0, note: "Zaten Beyinde, atlandı.", stopped: true };
    case "refused":
      return { ...rest, done: 0, note: REFUSED[item.why ?? "not_taken"], stopped: true };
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
      if (!line) return { ...rest, done: 1, working: 1, note: null };
      switch (line.state) {
        case "received":
          return { ...rest, done: 1, working: 1, note: null };
        case "parsed":
          return { ...rest, done: 2, working: 2, note: null };
        case "sorted":
          return { ...rest, done: 3, working: 3, note: null };
        case "needs_you":
          return { ...rest, done: 3, note: "seni bekliyor", needsYou: true };
        case "read":
          return {
            ...rest,
            done: 4,
            note: line.claims > 0 ? `${line.claims} bilgi yazıldı.` : "Okundu, yeni bilgi çıkmadı.",
          };
        case "needs_ocr":
          return {
            ...rest,
            done: 1,
            note: "Taranmış sayfa. Metne çevrilmeyi bekliyor.",
            stopped: true,
          };
        case "skipped":
          return { ...rest, done: 1, note: "Okunamayan bir tür, atlandı.", stopped: true };
        case "failed":
          return { ...rest, done: 1, note: "Okunamadı.", stopped: true };
      }
      return { ...rest, done: 1, working: 1, note: null };
    }
  }
}
