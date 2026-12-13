// The words of the Map's keys for Güven and Kaynak (W4.4): the app's own trust and record-kind words.
// Apart from look.ts, which the share page loads.

import { KIND_WORDS } from "../ask/format.js";
import { TRUST_WORD } from "../ui/wordlist.js";
import { SOURCE_KINDS } from "./look.js";

/**
 * A selected topic's dots under Güven: each step of look.ts FACT_TRUST with its word. Checked and
 * confirmed share the top step, Denetlendi, as `checked` counts them at rest.
 */
export const FACT_TRUST_STEPS = [
  [0, TRUST_WORD.checked],
  [2, TRUST_WORD.draft],
] as const;
/** Kaynak's colours, in look.ts SOURCE_TOKENS's order: five kinds, then Diğer. */
export const SOURCE_STEPS = [...SOURCE_KINDS.map((k) => KIND_WORDS[k]), "Diğer"];
export const NO_SOURCE = "Kaynak yok";
export const PICK_TOPIC = "Bir konu seçin";
/** A selected topic's dot whose fact was not read. */
export const NOT_LOADED = "Yüklenmedi";

// The words of the two panels at the top right of the Map (F2). HQ words: never in look.ts.
export const VIEW_LINE = "Noktalar neye göre boyansın?";
export const VIEW_SENTENCE = {
  alan: "Her alan kendi renginde.",
  güven: "Ne kadarı denetlendi: koyu denetlendi, açık taslak.",
  tazelik: "Her konunun en yeni bilgisi ne zaman geldi.",
  kaynak: "Seçili konunun bilgileri nereden geldi.",
} as const;
export const KAYNAK_NO_TOPIC = "Önce haritada bir konu seçin; bilgileri kaynağına göre boyanır.";
export const NOT_READ = "Bu Beyin için henüz okunmadı.";
export const LAYERS_LINE = "Haritada ne görünsün?";
export const NAMES_SENTENCE = "Büyükler: alanlar ve seçili alanın konuları.";
export const NAMES_WORD = { yok: "Yok", büyükler: "Büyükler", hepsi: "Hepsi" } as const;
export const TIES_SENTENCE = "İki bilgi arasındaki bağlar.";
export const NO_TIES = "Bu Beyinde henüz bağ yok.";
export const HOLES_SENTENCE = "Beynin henüz cevabını bilmediği sorular: boş halkalar.";
export const TOPICS_SENTENCE = "Küçük noktaları gizler; çok büyük Beyinler için.";
export const TOPICS_BIG = "Bu Beyin bu görünümle açıldı.";
export const LAYERS_RESET = "Varsayılana dön";
