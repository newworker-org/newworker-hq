// What the Brain frame needs to know of a Brain: which of the three kinds it is, its phase words
// and colours, and its tabs (frame round 3, preview/hq-frame-1/src.html).

import type { BrainCard, Phase } from "@hq/contracts";

export type { Phase };

/** Ours (no phase, always alive), public (P0 or P1, read from outside), a customer's (P2 to P5). */
export type FrameKind = "own" | "public" | "customer";

/** The phase words on screen (frame preview PNAME). */
export const PHASE_WORD: Record<Phase, string> = {
  P0: "Bulundu",
  P1: "Görüşüldü",
  P2: "Açıldı",
  P3: "Yükleniyor",
  P4: "Sınanıyor",
  P5: "Çalışıyor",
};

export const PHASE_LIST: readonly Phase[] = ["P0", "P1", "P2", "P3", "P4", "P5"];

/**
 * The phase colours. The app has no phase tokens, so each phase takes the nearest brand colour to
 * the preview's: P0 grey-5, P1 data-1, P2 data-3, P3 data-2, P5 data-5 are the preview's own colours;
 * P4's light green has no token, so it takes data-4. (call) Written out whole so Tailwind sees them.
 */
export const PHASE_FILL: Record<Phase, string> = {
  P0: "border-grey-5 bg-grey-5",
  P1: "border-data-1 bg-data-1",
  P2: "border-data-3 bg-data-3",
  P3: "border-data-2 bg-data-2",
  P4: "border-data-4 bg-data-4",
  P5: "border-data-5 bg-data-5",
};
export const PHASE_TEXT: Record<Phase, string> = {
  P0: "text-grey-5",
  P1: "text-data-1",
  P2: "text-data-3",
  P3: "text-data-2",
  P4: "text-data-4",
  P5: "text-data-5",
};

/**
 * The kind of frame a Brain gets. A company or sector Brain with no phase (an archived one) is
 * drawn as a public Brain without phase squares. (call)
 */
export function frameKind(brain: Pick<BrainCard, "kind" | "phase">): FrameKind {
  if (brain.kind === "own") return "own";
  if (brain.phase === "P0" || brain.phase === "P1" || brain.phase === null) return "public";
  return "customer";
}

/** The Brain's own tabs, by kind, as the preview draws them. Only Harita is built. */
export const TABS: Record<FrameKind, readonly string[]> = {
  own: ["Harita", "Kaynaklar", "Geçmiş"],
  public: ["Harita", "Rapor", "Kaynaklar", "Paylaş"],
  customer: ["Harita", "Kaynaklar", "Sözleşmeler", "Paylaş"],
};

/** The Brain menu's order: ours first, then customers by phase, then public Brains by phase. */
export function menuOrder(brains: readonly BrainCard[]): BrainCard[] {
  const rank = (b: BrainCard) => (b.phase === null ? -1 : PHASE_LIST.indexOf(b.phase));
  const group = (b: BrainCard) => ({ own: 0, customer: 1, public: 2 })[frameKind(b)];
  return brains
    .filter((b) => b.state !== "archived")
    .slice()
    .sort((a, b) => group(a) - group(b) || rank(b) - rank(a) || a.name.localeCompare(b.name, "tr"));
}
