// An invented answer of GET /api/brains/:slug/map, in exactly its shape (types.ts).
// Development and tests read it until the map route is merged (page 5a, task 1). A production
// build never imports it (ask/production.test.ts holds that). Every name starts with "Örnek".
// About 40 things, 3,400 bilgi, six areas, ties and holes. Built by rule, never by chance.

import type { MapReply } from "./types.js";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const AREAS = [
  {
    code: "M",
    name: "Pazar",
    things: [
      "Örnek Kimya",
      "Örnek Gıda",
      "Örnek Enerji",
      "Örnek Yapı",
      "Örnek Lojistik",
      "Örnek Mobilya",
      "Örnek Otomotiv",
      "Örnek Cam",
      "Örnek Makine",
      "Örnek Kağıt",
    ],
    kind: "company",
  },
  {
    code: "R",
    name: "İlişkiler",
    things: [
      "Örnek Kurucu",
      "Örnek Danışman",
      "Örnek Temsilci",
      "Örnek Aday",
      "Örnek Yatırımcı",
      "Örnek Avukat",
    ],
    kind: "person",
  },
  {
    code: "O",
    name: "Teklifler",
    things: [
      "Örnek Teklif A",
      "Örnek Teklif B",
      "Örnek Teklif C",
      "Örnek Fiyat planı",
      "Örnek Sunum",
      "Örnek Sözleşme taslağı",
      "Örnek İndirim",
    ],
    kind: "offer",
  },
  {
    code: "D",
    name: "Teslim",
    things: [
      "Örnek Kurulum 1",
      "Örnek Kurulum 2",
      "Örnek Sınav",
      "Örnek Yükleme",
      "Örnek Ekip kurulumu",
      "Örnek Rapor",
    ],
    kind: "project",
  },
  {
    code: "C",
    name: "Katalog",
    things: [
      "Örnek Harita",
      "Örnek Sor",
      "Örnek Kaynaklar",
      "Örnek Paylaş",
      "Örnek Kurallar",
      "Örnek Ajan şeridi",
    ],
    kind: "product",
  },
  {
    code: "Y",
    name: "Para",
    things: ["Örnek Gelir", "Örnek Model gideri", "Örnek Bulut gideri", "Örnek Fatura"],
    kind: "money",
  },
];

// Counts that add up to 3,400: a few big things, many small ones.
const WEIGHTS = [
  420, 260, 200, 160, 130, 110, 95, 80, 70, 60, 55, 50, 45, 40, 36, 33, 30, 28, 26, 24,
];

function build(): MapReply {
  const things: MapReply["things"] = [];
  let n = 0;
  for (const area of AREAS) {
    for (const name of area.things) {
      const w = WEIGHTS[n % WEIGHTS.length] as number;
      things.push({
        id: uuid(1000 + n),
        name,
        section_code: area.code,
        kind: area.kind,
        claims: w,
        latest_at: n % 5 === 0 ? null : `2026-12-0${(n % 3) + 1}T10:00:00+03:00`,
        // Güven (C2): a share of each topic checked, set after the counts are scaled below.
        checked: n % 4,
      });
      n++;
    }
  }
  // Scale to 3,400 in all, and put what rounding leaves on the biggest thing.
  const raw = things.reduce((s, t) => s + t.claims, 0);
  for (const t of things) t.claims = Math.max(4, Math.round((t.claims * 3400) / raw));
  const sum = things.reduce((s, t) => s + t.claims, 0);
  (things[0] as MapReply["things"][number]).claims += 3400 - sum;
  // Güven: none, all, about half, and a tenth checked, in turn.
  for (const t of things) {
    const share = [0, 1, 0.5, 0.1][t.checked ?? 0] as number;
    t.checked = Math.round(t.claims * share);
  }

  // Ties: each thing to the next in its area, and every third to a thing of the next area.
  const ties = new Map<string, MapReply["ties"][number]>();
  const tie = (x: string, y: string, k: number) => {
    if (x === y) return;
    const [a, b] = x < y ? [x, y] : [y, x];
    const key = `${a}|${b}`;
    const old = ties.get(key);
    ties.set(key, { a, b, n: (old?.n ?? 0) + k });
  };
  let start = 0;
  AREAS.forEach((area, ai) => {
    const mine = things.slice(start, start + area.things.length);
    mine.forEach((t, j) => {
      const next = mine[(j + 1) % mine.length] as MapReply["things"][number];
      tie(t.id, next.id, 1 + (j % 3));
      if (j % 3 === 0) {
        const other = AREAS[(ai + 1) % AREAS.length];
        const otherStart = AREAS.slice(0, (ai + 1) % AREAS.length).reduce(
          (s, a) => s + a.things.length,
          0,
        );
        const target = things[otherStart + (j % (other?.things.length ?? 1))];
        if (target) tie(t.id, target.id, 1);
      }
    });
    start += area.things.length;
  });
  // People are tied to many: the founder to every company.
  for (const t of things.filter((x) => x.section_code === "M")) tie(uuid(1010), t.id, 2);

  const holes: MapReply["holes"] = [];
  const HOLES: Record<string, string[]> = {
    M: ["Ciro", "Rakipler", "Bölge payı", "Fuar takvimi", "Yeni pazar"],
    R: ["Karar veren", "Son görüşme"],
    O: ["Ödeme şartı", "Teslim süresi", "Garanti"],
    D: ["Sınav günü"],
    C: ["Sürüm notu", "Ölçüm"],
    Y: ["Aylık gider", "Tahsilat", "Bütçe sınırı", "Vergi"],
  };
  for (const area of AREAS) {
    (HOLES[area.code] ?? []).forEach((label, i) => {
      holes.push({ section_code: area.code, question_code: `${area.code}${i + 1}`, label });
    });
  }

  const tieList = [...ties.values()].sort((x, y) => (x.a + x.b < y.a + y.b ? -1 : 1));
  const sections = AREAS.map((a, i) => ({
    code: a.code,
    name: a.name,
    color: "data",
    pos: i + 1,
    us_only: false,
    claims: things.filter((t) => t.section_code === a.code).reduce((s, t) => s + t.claims, 0),
    holes: holes.filter((h) => h.section_code === a.code).length,
  }));
  return {
    brain: { slug: "ornek-hq", name: "Örnek HQ", kind: "own", phase: null },
    sections,
    things,
    ties: tieList,
    holes,
    total: { claims: 3400, ties: tieList.length, holes: holes.length },
  };
}

export const sampleMap: MapReply = build();

/**
 * The same Map with contract line B-S5: what waits on each topic (open questions, clashes, facts not yet
 * confirmed), a few hot ones, many quiet, some none. The pictures of Görünüm use it; `sampleMap` has none, so
 * the tests that name the old default keep it.
 */
export const heatMap: MapReply = {
  ...sampleMap,
  things: sampleMap.things.map((t, i) => {
    const w = [3, 1, 2, 0, 7, 1, 0, 3, 14, 0, 2, 5, 0, 1, 24, 0, 4, 0, 9, 2][i % 20] as number;
    const open = Math.ceil(w / 2);
    const clash = Math.floor(w / 4);
    return { ...t, attention: { open, clash, unconfirmed: w - open - clash } };
  }),
};
