// Invented answers of the access service, in the shapes of @hq/contracts.
// The tests use them. Nothing here is real.

import type { BrainCard, brainReply, liveStep, meReply, monthReply } from "@hq/contracts";
import type { z } from "zod";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const me: z.input<typeof meReply> = {
  person: { id: uuid(1), name: "Örnek Kişi", email: "ornek.kisi@example.com", role: "founder" },
  own_brain: { slug: "ornek-hq", name: "Örnek HQ" },
};

function card(n: number, slug: string, name: string, rest: Partial<BrainCard> = {}): BrainCard {
  return {
    id: uuid(n),
    kind: "company",
    slug,
    name,
    state: "target",
    life: "active",
    sector: null,
    phase: null,
    next_meeting: null,
    claims: 0,
    gaps: 0,
    updated_at: "2026-11-20T09:00:00+03:00",
    ...rest,
  };
}

export const own = card(10, "ornek-sirket", "Örnek Şirket", {
  kind: "own",
  state: "ours",
  claims: 12,
  gaps: 3,
});

/** In the order the contract promises: our own Brain first, then by name. */
export const brains: BrainCard[] = [
  own,
  card(11, "ornek-arsiv", "Örnek Arşiv", { life: "archived" }),
  card(12, "ornek-danismanlik", "Örnek Danışmanlık", {
    sector: "Danışmanlık",
    next_meeting: "2026-12-03",
    claims: 11,
    share: { state: "draft", link_id: null, expires_at: null, opens: 0, last_opened_at: null },
  }),
  card(13, "ornek-enerji", "Örnek Enerji", {
    state: "prospect",
    sector: "Enerji",
    next_meeting: "2026-11-30",
    claims: 17,
    gaps: 5,
  }),
  card(14, "ornek-lojistik", "Örnek Lojistik", {
    state: "customer",
    sector: "Lojistik",
    next_meeting: "2026-12-08",
    claims: 23,
    gaps: 1,
  }),
  card(15, "ornek-sektor", "Örnek Sektör", { kind: "sector", state: "sector", claims: 4 }),
  card(16, "ornek-yapi", "Örnek Yapı", { sector: "İnşaat", claims: 9, gaps: 11 }),
];

const section = (code: string, name: string, color: string, pos: number, claims = 0) => ({
  code,
  name,
  color,
  us_only: code === "F",
  pos,
  claims,
});

/** One Brain. The sections are out of order on purpose: the page sorts them by "pos". */
export const brain: z.input<typeof brainReply> = {
  brain: brains[2] as BrainCard,
  summary: null,
  sections: [
    section("H", "Sorun", "#E57C84", 5),
    section("I", "Kimlik", "#E8A562", 1, 7),
    section("F", "Uyum", "#58C795", 6),
    section("B", "İş", "#C097E6", 2, 4),
    section("D", "Veri", "#6BA6F2", 4),
    section("P", "Kişiler", "#FFFFFF", 3),
  ],
};

export const created = card(17, "ornek-sigorta", "Örnek Sigorta", { sector: "Sigorta" });

/** The month for the top bar, as the preview has it. */
export const month: z.input<typeof monthReply> = {
  month: "2026-11",
  spent_usd: 37.59,
  cap_usd: 150,
};

type Step = z.input<typeof liveStep>;

/** One step as /api/live sends it. "at" is a moment in the browser's own time, 27 Nov 2026. */
export function step(seq: number, rest: Partial<Step> = {}): Step {
  return {
    seq,
    task_id: uuid(100),
    n: seq,
    brain_id: own.id,
    worker: "model-try",
    worker_version: null,
    kind: "tool",
    verb: "fetched",
    target: "https://ornek.example.com/",
    state: "ok",
    model: null,
    tokens_in: null,
    tokens_out: null,
    tokens_cache_read: null,
    tokens_cache_write: null,
    tokens_cache_write_1h: null,
    cost_usd: 0,
    ms: 300,
    claims: 0,
    error: null,
    at: new Date(2026, 10, 27, 14, 0, seq % 60).toISOString(),
    brain_slug: own.slug,
    brain_name: own.name,
    ...rest,
  };
}

/** A few steps of one run, oldest first, as the service sends them. The model call costs $0.000007. */
export const steps: Step[] = [
  step(1, { kind: "note", verb: "queued", target: null }),
  step(2, {
    kind: "model",
    verb: "read",
    target: null,
    model: "ornek-model",
    tokens_in: 20,
    tokens_out: 10,
    cost_usd: 0.000007,
  }),
  step(3, {
    brain_id: brains[2]?.id ?? null,
    brain_slug: "ornek-danismanlik",
    brain_name: "Örnek Danışmanlık",
    worker: "analyst",
    kind: "action",
    verb: "wrote",
    target: "Annual report 2025",
    claims: 2,
    cost_usd: 0.42,
  }),
];

/** R3.2, GET /api/research/plan: each depth's questions and cap, and 24 questions over 8 areas, in a round's order. */
const AREAS: [string, string][] = [
  ["I", "Kimlik"],
  ["B", "Pazar"],
  ["D", "Operasyon"],
  ["N", "Ağ"],
  ["P", "İnsanlar"],
  ["Y", "Para ve kurallar"],
  ["H", "Sorunlar"],
  ["F", "Uygunluk"],
];
const QUESTION_TEXTS = [
  "Şirketin tam unvanı ve kuruluş yılı ne?",
  "Başlıca müşteri grupları kimler?",
  "Kaç tesisi ya da ofisi var, nerede?",
  "Hangi tedarikçilerle çalışıyor?",
  "Şirketin ortakları kimler?",
  "Son iki yılın cirosu ne?",
  "Son bir yılda hangi şikâyetler öne çıktı?",
  "Hangi belgelere ve izinlere sahip?",
  "Hangi markaları ve ürünleri var?",
  "En yakın rakipleri kimler?",
  "Üretim ya da hizmet nasıl yürüyor?",
  "Hangi kurumlarla ortaklığı var?",
  "Yönetimde kimler var?",
  "Kâr ve borç durumu nasıl?",
  "Hangi işlerde gecikme yaşıyor?",
  "Hangi kurallara uymak zorunda?",
  "Şirket hangi sektörde ve hangi işte?",
  "Pazar payı ne kadar?",
  "Hangi yazılımları ve araçları kullanıyor?",
  "Hangi derneklerin üyesi?",
  "Kaç kişi çalışıyor?",
  "Hangi teşvikleri ve destekleri aldı?",
  "Hangi davalar ya da cezalar var?",
  "Verileri nasıl koruyor?",
];
export const researchPlan = {
  depths: {
    light: { questions: 6, passes: 2, cap_usd: 3 },
    standard: { questions: 14, passes: 3, cap_usd: 12 },
    deep: { questions: 24, passes: 4, cap_usd: 40 },
  },
  questions: Array.from({ length: 24 }, (_, i) => {
    const [area, area_name] = AREAS[i % 8] as [string, string];
    return {
      key: `${area}${Math.floor(i / 8) + 1}`,
      area,
      area_name,
      text: QUESTION_TEXTS[i] as string,
    };
  }),
};
/** The keys the plan line lists, and so sends as `only`, for a depth of `researchPlan`. */
export const planKeys = (depth: keyof typeof researchPlan.depths) =>
  researchPlan.questions.slice(0, researchPlan.depths[depth].questions).map((q) => q.key);

/** GET /api/batches (F5.2): the newest drops across the Brains, for SON YÜKLEMELER at the HQ. */
const recentDrop = (
  n: number,
  slug: string,
  name: string,
  files: number,
  added: number,
  bad: number,
) => ({
  id: uuid(900 + n),
  hint: null,
  files,
  bytes: null,
  pages: null,
  made_at: `2026-12-1${n}T15:40:00.000Z`,
  made_by: null,
  brain: { slug, name },
  facts_added: added,
  unreadable: bad,
});
export const recentBatches = {
  batches: [
    recentDrop(2, "ornek-danismanlik", "Örnek Danışmanlık", 110, 96, 14),
    recentDrop(1, "ornek-sirket", "Örnek Şirket", 3, 12, 0),
    recentDrop(0, "ornek-danismanlik", "Örnek Danışmanlık", 38, 31, 2),
  ],
};
