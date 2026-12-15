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
