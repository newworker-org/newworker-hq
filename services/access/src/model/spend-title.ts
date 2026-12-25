// Task F11.1 (gap 1 of the F10 card; esad's "Yes, all nine", 14 Dec 2026): the title a spend item stores in the
// Queue is Turkish, written here from fixed words. The model's or the database's own reason stays in the step's
// error and the item's payload, never in the title, because Bugün shows the title as it is.

/** Which rule refused the call. */
export type SpendWhy = "cap" | "no_route" | "no_price";

/** The cap that refused it, as the payload names it (model/index.ts). */
const CAP_WORDS: Record<string, string> = {
  worker: "ajanın sınırı doldu",
  run: "turun sınırı doldu",
  named_run: "adlı turun sınırı doldu",
  round: "araştırma turunun sınırı doldu",
  team: "ekibin sınırı doldu",
  ask_reserve: "Sor payı doldu",
  brain_month: "Beynin bu ayki payı doldu",
  month: "bu ayın sınırı doldu",
  total: "bu kopyanın toplam sınırı doldu",
};

const KIND_WORDS = {
  model: "Model çağrısı",
  meaning: "Anlam çağrısı",
  search: "Web araması",
} as const;

/**
 * "Model çağrısı yapılmadı: turun sınırı doldu." The cap when one is named, else the rule. At most 200 characters.
 */
export function spendTitle(
  kind: keyof typeof KIND_WORDS,
  why: SpendWhy,
  cap?: string | null,
): string {
  const because =
    why === "no_route"
      ? "bu iş için model seçilmemiş"
      : why === "no_price"
        ? "modelin bugün için fiyatı yok"
        : ((cap ? CAP_WORDS[cap] : undefined) ?? "harcama sınırı doldu");
  return `${KIND_WORDS[kind]} yapılmadı: ${because}.`.slice(0, 200);
}
