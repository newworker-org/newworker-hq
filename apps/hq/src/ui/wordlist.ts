// One word for one state, said the same on every screen.

import type { ClaimTrust, RecordState } from "../sheets/types.js";

export const TRUST_WORD: Record<ClaimTrust, string> = {
  draft: "Onaysız",
  checked: "Denetlendi",
  confirmed: "Onaylı",
};

export const RECORD_STATE_WORD: Record<RecordState, string> = {
  received: "Geldi",
  parsed: "Okundu",
  needs_ocr: "Taranmış, okunamadı",
  sorted: "Ayrıldı",
  read: "Anlaşıldı",
  needs_you: "Sizi bekliyor",
  skipped: "Atlandı",
  failed: "Olmadı",
};
