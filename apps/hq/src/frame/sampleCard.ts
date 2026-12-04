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
    tags: ["Tekstil", "Üretici", "İhracat", "Aile şirketi"],
    groups: [
      {
        key: "who",
        fields: [
          f("Kuruluş", "1987", "confirmed"),
          f("Adres", "Bursa, 2 tesis", "confirmed"),
          f("Grup", "Örnek Holding"),
          f("Bağlantılar", "ornek.example"),
        ],
      },
      {
        key: "shape",
        fields: [
          f("Çalışan", "400 ile 450", "confirmed"),
          f("Ülke", "Türkiye, 14 ülkeye satış"),
          f("Ciro", "Orta ölçek", "ours"),
          f("Büyüme", "İki yeni hat ilanı"),
        ],
      },
      {
        key: "what",
        fields: [
          f("Ürün", "Örme kumaş", "confirmed"),
          f("Müşteri", "Hazır giyim markaları"),
          f("Sertifika", null),
        ],
      },
      {
        key: "run",
        fields: [
          f("Bilgi işi", "Sipariş, numune, kalite belgesi", "ours"),
          f("Belge yükü", "Yüksek", "ours"),
          f("Araçlar", null),
          f("Yapay zekâ", "Henüz yok"),
        ],
      },
    ],
    voice: f("Kendi sözleriyle", "Kumaşı zamanında ve aynı kalitede teslim ederiz.", "found"),
    for_us: [
      { label: "Neden biz", value: "Numune ve sipariş yazışması çok" },
      { label: "Kim karar verir", value: "Örnek Kişi, genel müdür" },
    ],
  };
}

/** How long the public Brain's view link still lives. No read gives it yet. (call) */
export const SAMPLE_LINK_LEFT = "4g 12s";
