// An invented company card, in the shape of GET /api/brains/:slug/card. Development and tests read
// it until the route is merged and filled (queries.ts, cardQuery); a production build never holds it.
// Fields follow research standard section 7. Nothing here is real.

import type { CardField, CompanyCard, FieldState } from "@hq/contracts";

const f = (label: string, value: string | null, state: FieldState = "found"): CardField => ({
  label,
  value,
  state: value === null ? null : state,
});

export function sampleCard(name: string): CompanyCard {
  return {
    title: `${name} San. ve Tic. A.Ş.`,
    tags: ["Lojistik", "Karayolu taşıma", "Depolama", "Aile şirketi"],
    groups: [
      {
        key: "who",
        fields: [
          f("Kuruluş", "1987", "confirmed"),
          f("Adres", "Kocaeli, 3 depo", "confirmed"),
          f("Grup", "Örnek Holding"),
          f("Bağlantılar", "ornek.example"),
        ],
      },
      {
        key: "shape",
        fields: [
          f("Çalışan", "400 ile 450", "confirmed"),
          f("Ülke", "Türkiye, 14 ülkeye sefer"),
          f("Ciro", "Orta ölçek", "ours"),
          f("Büyüme", "İki yeni depo ilanı"),
        ],
      },
      {
        key: "what",
        fields: [
          f("Hizmet", "Kimyasal ve dökme yük taşıma", "confirmed"),
          f("Müşteri", "Kimya ve plastik üreticileri"),
          f("Sertifika", "ISO 9001, ADR belgesi"),
        ],
      },
      {
        key: "run",
        fields: [
          f("Bilgi işi", "Sevk irsaliyesi, teslim tutanağı, sözleşme", "ours"),
          f("Belge yükü", "Yüksek", "ours"),
          f("Araçlar", "240 araç, filo takip yazılımı"),
          f("Yapay zekâ", "Henüz yok"),
        ],
      },
    ],
    voice: f("Kendi sözleriyle", "Yükü zamanında ve eksiksiz teslim ederiz.", "found"),
    for_us: [
      { label: "Neden biz", value: "Sevk ve teslim yazışması çok" },
      { label: "Kim karar verir", value: "Örnek Kişi, genel müdür" },
    ],
  };
}
