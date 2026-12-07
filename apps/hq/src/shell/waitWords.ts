// Every word of "waiting" on the screen, in one place. A wait note's reason is a code; the person reads this.

/** Why work waits, said short: "Sırada: model bekleniyor." */
export const REASON_WORDS = {
  model_down: "model bekleniyor",
  cap: "çalışma sınırı doldu",
  no_room: "bu ayın bütçesi doldu",
  held_back: "kişisel veri modele gönderilmiyor",
} as const;

/** The feed itself is lost: the one line, whole. */
export const OFFLINE_WORDS = "Bağlantı yok, yeniden deniyor.";

/** What waits, with its reason when there is one: "Sırada." or "Sırada: model bekleniyor." */
export function waitingWords(reason: keyof typeof REASON_WORDS | "offline" | null): string {
  if (reason === "offline") return OFFLINE_WORDS;
  return reason === null ? "Sırada." : `Sırada: ${REASON_WORDS[reason]}.`;
}
