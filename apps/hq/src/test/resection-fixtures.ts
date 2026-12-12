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

const COMPANIES = [
  "Örnek Lojistik",
  "Örnek Gıda",
  "Örnek Şirket",
  "Örnek Sigorta",
  "Örnek Danışmanlık",
  "Örnek Tekstil",
];
const TOPICS: [string, string][] = [
  [
    "İzmir deposu ayda 4.000 palet alır",
    "deposu, ayda en çok 4.000 palet kabul eder; fazlası Manisa'ya gider.",
  ],
  ["iki vardiya çalışır", "üretim hattı sabah ve akşam olmak üzere iki vardiya çalışır."],
  [
    "iç yönergeyi aylık gözden geçirir",
    "iş güvenliği yönergesini her ayın ilk haftasında gözden geçirir ve imzalar.",
  ],
  [
    "yeni bir acente ağı kurdu",
    "Ege bölgesinde on iki acentelik yeni bir satış ağı kurduğunu duyurdu.",
  ],
  ["On iki kişiyle çalışır", "İstanbul ofisinde on iki kişi çalışır; ikisi yarı zamanlıdır."],
  ["filosu kırk araçtır", "filosunda kırk araç var; on ikisi soğuk zincir için donatılmıştır."],
  ["son teslimde gecikti", "ambalaj tedarikçisi kasım teslimatını altı gün geciktirdi."],
  [
    "kira sözleşmesi Aralık'ta biter",
    "kira sözleşmesi 31 Aralık'ta biter; yenileme için görüşme başlamadı.",
  ],
  [
    "bir acentesinden şikâyet aldı",
    "acentelerinden biri komisyon ödemelerinin geciktiğini yazılı bildirdi.",
  ],
  ["yeni bir ofis açtı", "Ankara'da üç kişilik yeni bir ofis açtığını açıkladı."],
  ["ödemeleri 45 günde yapar", "tedarikçilerine ödemeleri fatura tarihinden 45 gün sonra yapar."],
  ["müşteri sayısı 300'ü aştı", "aktif müşteri sayısı yıl sonunda 300'ü aştı."],
  ["gece teslimatı başlattı", "büyük şehirlerde gece teslimatını kasımda denemeye başladı."],
  [
    "bayi toplantısı yapar",
    "bayileriyle üç ayda bir toplantı yapar ve satış hedeflerini paylaşır.",
  ],
  ["stok sayımını yıl sonuna aldı", "stok sayımını bu yıl ocak yerine aralıkta yapacak."],
  ["yeni bir yazılıma geçti", "depo yönetimi için yeni bir yazılıma geçişi mart ayında tamamladı."],
  ["iki yeni araç aldı", "soğuk zincir için iki yeni araç aldı; teslimi şubatta bekliyor."],
  ["sigorta poliçesini yeniledi", "ürün sorumluluk poliçesini bir yıl için yeniledi."],
  ["eğitim programı başlattı", "yeni çalışanlar için iki haftalık bir eğitim programı başlattı."],
  ["ihracat belgelerini topladı", "Almanya ihracatı için gereken belgeleri nisanda tamamladı."],
];
/** A fact by number, no two alike: 6 companies by 20 topics. */
const fact = (i: number) => {
  const company = COMPANIES[i % COMPANIES.length] as string;
  const [title, rest] = TOPICS[Math.floor(i / COMPANIES.length) % TOPICS.length] as [
    string,
    string,
  ];
  const lower = title[0] === "O" && title.startsWith("On iki");
  return {
    short: lower ? `${company}: ${title}` : `${company} ${title}`,
    body: `${company}'in ${rest}`,
    source:
      i % 7 === 6
        ? null
        : { name: `Örnek sözleşme ${(i % 9) + 1}.pdf`, page: i % 5 === 4 ? null : (i % 11) + 1 },
  };
};
let seq = 0;
const claimId = (i: number) =>
  `00000000-0000-4000-8000-${(0x900000 + i).toString(16).padStart(12, "0")}`;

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
  seq = 0;
  const before: Record<string, number> = SIZES[size];
  const sum = (f: (x: Flow) => boolean) => flows.filter(f).reduce((a, x) => a + x[2], 0);
  const moves = sum(() => true);
  // The first ten moves of each flow, made once: a fact that leaves one section is the same fact that arrives in the other.
  const made = flows.map(([from, to, count]) =>
    Array.from({ length: Math.min(10, count) }, () => {
      const i = seq++;
      return { claim_id: claimId(i), ...fact(i), from, to };
    }),
  );
  /** Ten of the moves that match, spread over the flows in turn. */
  const first = (mine: (f: Flow) => boolean) => {
    const lists = made.filter((_, k) => mine(flows[k] as Flow));
    const out: (typeof made)[number] = [];
    for (let k = 0; out.length < 10 && lists.some((l) => l.length > k); k++)
      for (const l of lists)
        if (l[k] && out.length < 10) out.push(l[k] as (typeof made)[number][number]);
    return out;
  };
  const ours = new Set(KIND.filter((k) => k[3]).map((k) => k[0]));
  // A move out of an area only we see into one customers see: off until the founder ticks it.
  const group = (f: Flow) => ours.has(f[0] as never) && !ours.has(f[1] as never);
  const grouped = sum(group);
  const counts = KIND.map(([code, name, color, us_only, floor]) => {
    const out = sum((f) => f[0] === code);
    const into = sum((f) => f[1] === code);
    const outDefault = sum((f) => f[0] === code && !group(f));
    const inDefault = sum((f) => f[1] === code && !group(f));
    return {
      code,
      name,
      color,
      us_only,
      floor,
      before: before[code] as number,
      after: (before[code] as number) - out + into,
      after_default: (before[code] as number) - outDefault + inDefault,
      out,
      in: into,
      examples_out: first((f) => f[0] === code),
      examples_in: first((f) => f[1] === code),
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
      applied_at: null,
      undone_at: null,
      undo_until: null,
      out_of_ours:
        grouped === 0 ? null : { count: grouped, customer_sees: true, examples: first(group) },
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
      out_of_ours: null,
      ...over,
    },
  }).resection;

export const runningSet = (size: Size = "small"): ResectionLine =>
  draftSet(size, { state: "running" });

/** TWELVE and four moves out of H or F into sections the customer sees: the group the preview shows apart. */
export const WITH_GROUP: Flow[] = [
  ...TWELVE,
  ["H", "D", 1],
  ["H", "B", 1],
  ["F", "Y", 1],
  ["F", "N", 1],
];

/** What apply answers: the set, applied, with its day to take it back. */
export const appliedSet = (flows: Flow[] = TWELVE, over: Partial<ResectionLine> = {}) =>
  readySet(flows, "small", {
    state: "applied",
    applied_at: "2026-12-12T10:00:00Z",
    undo_until: "2027-01-11T10:00:00Z",
    ...over,
  });
/** What undo answers: the set, undone, and how many facts stayed where they are. */
export const undoneReply = (left = 0, flows: Flow[] = TWELVE) => ({
  resection: readySet(flows, "small", {
    state: "undone",
    applied_at: "2026-12-12T10:00:00Z",
    undone_at: "2026-12-13T10:00:00Z",
  }),
  left,
});
