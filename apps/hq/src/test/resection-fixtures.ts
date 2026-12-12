// Invented re-sort previews for the tests and the pictures of S3.3. Every name starts with "Örnek".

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

const SHORT = [
  "Örnek Lojistik'in İzmir deposu 4.000 palet alır",
  "Örnek Gıda iki vardiya çalışır",
  "Örnek Şirket'in iç yönergesi aylık gözden geçirilir",
  "Örnek Sigorta yeni bir acente ağı kurdu",
  "Örnek Danışmanlık'ta 12 kişi çalışır",
  "Örnek Lojistik'in filosu 40 araçtır",
  "Örnek Gıda'nın tedarikçisi son teslimde gecikti",
  "Örnek Şirket'in sözleşmesi Aralık'ta biter",
  "Örnek Sigorta'nın acentelerinden biri şikâyetçi",
  "Örnek Danışmanlık yeni bir ofis açtı",
];

const example = (i: number, from: string, to: string) => ({
  claim_id: `00000000-0000-4000-8000-${(0x9000 + i + from.charCodeAt(0) * 16).toString(16).padStart(12, "0")}`,
  short: SHORT[i % SHORT.length] as string,
  body: `${SHORT[i % SHORT.length]}. Kaynak: Örnek sözleşme ${i + 1}.pdf, sayfa ${i + 2}. Bu satır, bilginin kendi cümlesidir ve iki satıra sığmayabilir.`,
  from,
  to,
});

/**
 * A ready set with `moves` facts leaving D (Operasyon): 60% into B, 25% into P (level 3), the rest into H (ours
 * only). The counts of the other sections stay as they were. `moves` 0 is a set that moves nothing.
 */
export function readySet(moves: number, over: Partial<ResectionLine> = {}): ResectionLine {
  const toP = Math.round(moves * 0.25);
  const toH = Math.round(moves * 0.15);
  const toB = moves - toP - toH;
  const into: Record<string, number> = { B: toB, P: toP, H: toH };
  const before: Record<string, number> = {
    I: 120,
    B: 340,
    D: Math.max(moves + 400, 520),
    N: 210,
    P: 95,
    Y: 160,
    H: 40,
    F: 22,
  };
  const outOf = (code: string) => (code === "D" ? moves : 0);
  const take = (from: string, to: string) =>
    Array.from({ length: Math.min(10, into[to] ?? 0) }, (_, i) => example(i, from, to));
  const counts = KIND.map(([code, name, color, us_only, floor]) => ({
    code,
    name,
    color,
    us_only,
    floor,
    before: before[code] as number,
    after: (before[code] as number) - outOf(code) + (into[code] ?? 0),
    out: outOf(code),
    in: into[code] ?? 0,
    examples_out:
      code === "D"
        ? Array.from({ length: Math.min(10, moves) }, (_, i) =>
            example(i, "D", ["B", "P", "H"][i % 3] as string),
          )
        : [],
    examples_in: code === "D" ? [] : take("D", code),
  }));
  return resectionReply.parse({
    resection: {
      id: DRAFT_ID,
      state: "ready",
      definitions: { D: "Örnek tanım: işin nasıl yürüdüğü, yalnız teslimat ve depo." },
      based_on: 1,
      sections_version: 1,
      stale: false,
      facts: before.D,
      est_usd: 0.42,
      cost_usd: 0.38,
      made_at: "2026-12-12T09:00:00Z",
      made_by: person,
      ready_at: "2026-12-12T09:06:00Z",
      seen: 987,
      skipped: 0,
      moves,
      counts,
      examples: counts[2]?.examples_out ?? [],
      ...over,
    },
  }).resection;
}

/** The draft before Önizle: priced, nothing read. */
export const draftSet = (over: Partial<ResectionLine> = {}): ResectionLine =>
  resectionReply.parse({
    resection: {
      ...readySet(0),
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

export const runningSet = (): ResectionLine => draftSet({ state: "running" });
