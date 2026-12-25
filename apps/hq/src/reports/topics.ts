// The ten topics of a briefing sheet: key and name. This MIRRORS config/report-topics/*.yaml (`key`, `name`) until the
// readiness read (R9) gives the app the names. When a topic file changes, change this map in the same commit.

export const TOPIC_NAMES: Record<string, string> = {
  ag: "Ağ",
  "bizim-gorusumuz": "Bizim görüşümüz",
  "grup-ya-da-sey": "Grup ya da tek şey",
  insanlar: "İnsanlar",
  kimlik: "Kimlik",
  operasyon: "Operasyon",
  "para-ve-kurallar": "Para ve kurallar",
  pazar: "Pazar",
  "sirket-ozeti": "Şirket özeti",
  yukleme: "Yükleme raporu",
};

/** A topic's name; a key the map does not know shows as the key. */
export const topicName = (key: string): string => TOPIC_NAMES[key] ?? key;
