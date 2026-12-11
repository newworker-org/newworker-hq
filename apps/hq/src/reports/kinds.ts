// A report's number, kind and day as the Raporlar cards and the report window write them (plan 4, task P.2).

import type { ReportKind } from "../ui/parts/Card.js";
import { WORDS } from "./words.js";

export type Made = "research" | "files";

/** "Misafir sürümü", "İlk araştırma raporu" or "İlk okuma raporu" (by how the Brain was made), "Bizim görüşümüz". */
export function kindName(kind: ReportKind, made: Made): string {
  return kind === "first" ? WORDS.kind.first[made] : WORDS.kind[kind];
}

const DAY = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "Europe/Istanbul",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

/** A moment as gün.ay.yıl in Istanbul: "11.12.2026". */
export function dotDay(moment: string): string {
  return DAY.format(new Date(moment));
}

/** The words of a lead the service hid from a customer (auth/face.ts, HIDDEN_LEAD): nothing is drawn for it. */
export const HIDDEN_LEAD = "—";
