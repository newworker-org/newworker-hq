// Invented re-sort previews for the tests and the pictures of S3.3. Every name starts with "Örnek".
// One Brain a set: the facts read are the sum of the sections' "before", and the price is the same before and after.

import { type ResectionLine, resectionReply } from "@hq/contracts";

export const DRAFT_ID = "00000000-0000-4000-8000-0000000007a1";
const person = { id: "00000000-0000-4000-8000-000000000001", name: "Örnek Kurucu" };

const KIND = [
  ["I", "Kimlik", "data-2", false, 1],
  ["B", "Pazar", "data-3", false, 1],
  ["D", "Operasyon", "data-1", false, 1],
  ["N", "Ağ", "data-5", false, 1],
  ["P", "İnsanlar", "data-4", false, 3],
  ["Y", "Para ve kurallar", "data-6", false, 1],
  ["H", "Sorunlar", "grey-4", true, 1],
  ["F", "Uygunluk", "grey-5", true, 1],
] as const;

/** Facts a section holds now, by size of the Brain. small 1.507, mid 5.387, big 12.500. */
const SIZES = {
  small: { I: 120, B: 340, D: 520, N: 210, P: 95, Y: 160, H: 40, F: 22 },
  mid: { I: 640, B: 1420, D: 1900, N: 730, P: 310, Y: 280, H: 70, F: 37 },
  big: { I: 900, B: 2100, D: 6500, N: 1500, P: 600, Y: 700, H: 120, F: 80 },
} as const;
export type Size = keyof typeof SIZES;
export const factsOf = (size: Size) => Object.values(SIZES[size]).reduce((a, b) => a + b, 0);
/** 0,0006 $ a fact, to the cent. */
export const priceOf = (size: Size) => Math.round(factsOf(size) * 0.0006 * 100) / 100;

const POOL: [string, string][] = [
  [
    "İzmir deposu ayda 4.000 palet alır",
    "Örnek Lojistik'in İzmir deposu, ayda en çok 4.000 palet kabul eder; fazlası Manisa'ya gider.",
  ],
  [
    "İki vardiya çalışılır",
    "Örnek Gıda'nın üretim hattı sabah ve akşam olmak üzere iki vardiya çalışır.",
  ],
  [
    "İç yönerge aylık gözden geçirilir",
    "Örnek Şirket'te iş güvenliği yönergesi her ayın ilk haftası gözden geçirilir ve imzalanır.",
  ],
  [
    "Yeni bir acente ağı kuruldu",
    "Örnek Sigorta, Ege bölgesinde on iki acentelik yeni bir satış ağı kurduğunu duyurdu.",
  ],
  [
    "On iki kişi çalışır",
    "Örnek Danışmanlık'ın İstanbul ofisinde on iki kişi çalışır; ikisi yarı zamanlıdır.",
  ],
  [
    "Filo kırk araçtır",
    "Örnek Lojistik'in filosunda kırk araç var; on ikisi soğuk zincir için donatılmıştır.",
  ],
  [
    "Tedarikçi son teslimde gecikti",
    "Örnek Gıda'nın ambalaj tedarikçisi kasım teslimatını altı gün geciktirdi.",
  ],
  [
    "Sözleşme Aralık'ta biter",
    "Örnek Şirket'in kira sözleşmesi 31 Aralık'ta biter; yenileme için görüşme başlamadı.",
  ],
  [
    "Bir acente şikâyetçi",
    "Örnek Sigorta'nın acentelerinden biri komisyon ödemelerinin geciktiğini yazılı bildirdi.",
  ],
  [
    "Yeni bir ofis açıldı",
    "Örnek Danışmanlık, Ankara'da üç kişilik yeni bir ofis açtığını açıkladı.",
  ],
  [
    "Ödemeler 45 günde yapılır",
    "Örnek Gıda, tedarikçilerine ödemeleri fatura tarihinden 45 gün sonra yapar.",
  ],
  ["Müşteri sayısı 300'ü aştı", "Örnek Lojistik'in aktif müşteri sayısı yıl sonunda 300'ü aştı."],
];
let pool = 0;
const example = (from: string, to: string) => {
  const [short, body] = POOL[pool++ % POOL.length] as [string, string];
  return {
    claim_id: `00000000-0000-4000-8000-${(0x900000 + pool).toString(16).padStart(12, "0")}`,
    short,
    body,
    from,
    to,
  };
};

/** [from, to, how many]: the moves of a set. */
export type Flow = [string, string, number];
/** Both ways: 9 out of D and 3 into D. */
export const TWELVE: Flow[] = [
  ["D", "B", 5],
  ["D", "P", 2],
  ["D", "H", 2],
  ["B", "D", 2],
  ["N", "D", 1],
];
export const FOUR_THOUSAND: Flow[] = [
  ["D", "B", 2400],
  ["D", "P", 1000],
  ["D", "H", 600],
  ["B", "D", 300],
  ["N", "D", 100],
];

/** A ready set. `flows` are its moves; the facts and the price follow the size, the same as in the draft. */
export function readySet(
  flows: Flow[],
  size: Size = "small",
  over: Partial<ResectionLine> = {},
): ResectionLine {
  pool = 0;
  const before: Record<string, number> = SIZES[size];
  const sum = (f: (x: Flow) => boolean) => flows.filter(f).reduce((a, x) => a + x[2], 0);
  const moves = sum(() => true);
  const counts = KIND.map(([code, name, color, us_only, floor]) => {
    const out = sum((f) => f[0] === code);
    const into = sum((f) => f[1] === code);
    const list = (mine: (f: Flow) => boolean) => {
      const sel = flows.filter(mine);
      const total = sel.reduce((a, x) => a + x[2], 0);
      const out: ReturnType<typeof example>[] = [];
      // Ten, spread over the flows in turn, as the run read them.
      for (let i = 0; out.length < Math.min(10, total); i++) {
        const f = sel[i % sel.length] as Flow;
        out.push(example(f[0], f[1]));
      }
      return out;
    };
    return {
      code,
      name,
      color,
      us_only,
      floor,
      before: before[code] as number,
      after: (before[code] as number) - out + into,
      out,
      in: into,
      examples_out: list((f) => f[0] === code),
      examples_in: list((f) => f[1] === code),
    };
  });
  return resectionReply.parse({
    resection: {
      id: DRAFT_ID,
      state: "ready",
      definitions: { D: "Örnek tanım: işin nasıl yürüdüğü, yalnız teslimat ve depo." },
      based_on: 1,
      sections_version: 1,
      stale: false,
      facts: factsOf(size),
      est_usd: priceOf(size),
      cost_usd: priceOf(size),
      made_at: "2026-12-12T09:00:00Z",
      made_by: person,
      ready_at: "2026-12-12T09:06:00Z",
      seen: factsOf(size),
      skipped: 0,
      moves,
      counts,
      examples: [],
      ...over,
    },
  }).resection;
}

/** The draft before Önizle: priced, nothing read. */
export const draftSet = (size: Size = "small", over: Partial<ResectionLine> = {}): ResectionLine =>
  resectionReply.parse({
    resection: {
      ...readySet([], size),
      state: "draft",
      cost_usd: null,
      ready_at: null,
      seen: null,
      skipped: null,
      moves: null,
      counts: null,
      examples: [],
      ...over,
    },
  }).resection;

export const runningSet = (size: Size = "small"): ResectionLine =>
  draftSet(size, { state: "running" });
