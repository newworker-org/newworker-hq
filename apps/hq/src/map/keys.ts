// The words of the Map's keys for Durum, Yaş and Kaynak (B2). Apart from look.ts, which the share
// page loads: no HQ-only word may sit there (share.test T25).

/** Durum's entries, in look.ts STATE_TOKENS's order; the last is a dot whose fact was not read. */
export const STATE_STEPS = [
  "Onaylı",
  "Denetlendi",
  "AI yazdı",
  "Size soruluyor",
  "Çelişkide",
  "Sayı yok",
  "Yüklenmedi",
] as const;
/** Yaş's entries, in look.ts AGE_TOKENS's order. */
export const AGE_WORDS = ["Son 30 gün", "6 aya kadar", "6 aydan eski", "Tarihsiz"] as const;
/** Kaynak's entries, in look.ts SOURCE_TOKENS's order; the last is the quiet grey (a dot not read). */
export const SOURCE_STEPS = [
  "Şirket belgesi",
  "Açık web",
  "Toplantı notu",
  "Elle",
  "Diğer",
  "Yüklenmedi",
] as const;
export const NO_SOURCE = "Kaynak yok";
export const PICK_TOPIC = "Bir konu seçin";

// The words of the one panel at the top right of the Map. HQ words: never in look.ts.
export const VIEW_LINE = "Noktalar neye göre boyansın?";
export const VIEW_SENTENCE = {
  dikkat: "Neresinde ne kadar iş bekliyor.",
  alan: "Her alan kendi renginde.",
  durum: "Bilgiler ne kadar denetlendi.",
  yas: "Her konunun en yeni bilgisi ne zaman geldi.",
  kaynak: "Seçili konunun bilgileri nereden geldi.",
} as const;
export const KAYNAK_NO_TOPIC = "Önce haritada bir konu seçin; bilgileri kaynağına göre boyanır.";
export const NOT_READ = "Bu Beyin için henüz okunmadı.";
export const BLOCK_COLOUR = "Renk";
export const BLOCK_ONLY = "Yalnız göster";
export const BLOCK_LAYERS = "Katmanlar";
export const FILTER_OLD = "6 aydan eski";
export const LOOK_RESET = "Sıfırla";
export const NAMES_SENTENCE = "Büyükler: alanlar ve seçili alanın konuları.";
export const NAMES_WORD = { yok: "Yok", büyükler: "Büyükler", hepsi: "Hepsi" } as const;
export const TIES_SENTENCE = "İki bilgi arasındaki bağlar.";
export const NO_TIES = "Bu Beyinde henüz bağ yok.";
export const HOLES_SENTENCE = "Beynin henüz cevabını bilmediği sorular: boş halkalar.";
export const TOPICS_SENTENCE = "Küçük noktaları gizler; çok büyük Beyinler için.";
export const TOPICS_BIG = "Bu Beyin bu görünümle açıldı.";

// Dikkat and Yaş are a ramp (B5): the legend bar's two ends, and the chips of the quick card.
export const KEY_TODAY = "bugün";
export const KEY_NO_DATE = "Tarihsiz";

/** An age in days, in words: "bugün", "12 gün", "3 ay", "1 yıl". */
export function ageText(days: number): string {
  if (days < 1) return KEY_TODAY;
  if (days < 30) return `${Math.floor(days)} gün`;
  if (days < 365) return `${Math.floor(days / 30)} ay`;
  return `${Math.floor(days / 365)} yıl`;
}

/** The two ends of the legend bar: Dikkat "0" to the most that waits, Yaş "bugün" to the oldest. */
export function barEnds(view: "dikkat" | "yas", max: number): [string, string] {
  return view === "dikkat" ? ["0", max.toLocaleString("tr-TR")] : [KEY_TODAY, ageText(max)];
}

/** What Kaynak calls a record kind (the words of SOURCE_STEPS). */
export function sourceWord(kind: string | null | undefined): string | undefined {
  switch (kind) {
    case "file":
      return SOURCE_STEPS[0];
    case "web":
      return SOURCE_STEPS[1];
    case "meeting":
    case "note":
      return SOURCE_STEPS[2];
  }
  return undefined;
}

/** The chips of a quick card, only those that have a value: "Dikkat: 3 bekliyor · Yaş: 3 ay · Kaynak: Şirket belgesi". */
export function chipLine(c: { waiting?: number; days?: number; source?: string }): string {
  const out: string[] = [];
  if (c.waiting !== undefined && c.waiting > 0)
    out.push(`Dikkat: ${c.waiting.toLocaleString("tr-TR")} bekliyor`);
  if (c.days !== undefined) out.push(`Yaş: ${ageText(c.days)}`);
  if (c.source) out.push(`Kaynak: ${c.source}`);
  return out.join(" · ");
}
