// Invented work for the walk (e2e/walk.ts) and the tests: open jobs, what waits for a person, a clash
// between two facts with both sources, and a pinned Brain. Shapes of @hq/contracts. Nothing here is real.
//
// Times are counted back from `now`, so a job that has not moved for 20 minutes reads "Takıldı · 20 dk"
// on any day. The money adds up: the four jobs cost 0,21 $ together (0,12 + 0,05 + 0,04 + 0).

import type { brainTeamsReply, claimSheet, jobLine, queueLine, thingSheet } from "@hq/contracts";
import type { z } from "zod";
import { brains, me, step } from "./fixtures.js";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** The Brain the work happens in: Örnek Lojistik, a customer. */
export const WORK_BRAIN = { slug: "ornek-lojistik", name: "Örnek Lojistik" } as const;
const other = { slug: "ornek-enerji", name: "Örnek Enerji" } as const;
const meRef = { id: me.person.id, name: me.person.name };

/** Ids the walk and the tests name. */
export const IDS = {
  thing: uuid(9000),
  fact: uuid(9001),
  older: uuid(9002),
  fileNew: uuid(9101),
  fileOld: uuid(9102),
  group: uuid(9201),
  jobRunning: uuid(9301),
  jobApprove: uuid(9302),
  jobQuestion: uuid(9303),
  jobStuck: uuid(9304),
  itemClash: uuid(9401),
  itemApprove: uuid(9402),
  itemCap: uuid(9403),
  itemQuestion: uuid(9404),
} as const;

type Job = z.input<typeof jobLine>;
type Line = z.input<typeof queueLine>;

/** All the invented work as it stands at `now` (ms). */
export function work(now: number) {
  const ago = (min: number) => new Date(now - min * 60_000).toISOString();
  const job = (n: string, rest: Partial<Job> & Pick<Job, "worker" | "kind" | "state">): Job => ({
    id: n,
    brain: WORK_BRAIN,
    started_by: meRef,
    wait: null,
    why: null,
    at: null,
    stop_reason: null,
    ended_by: null,
    started_at: ago(30),
    ended_at: null,
    cost_usd: 0,
    result: null,
    ...rest,
  });
  const step = (n: number) => uuid(9500 + n);

  const jobs: Job[] = [
    // Running: a research round, its reader at 3 of 8 files, moved a minute ago.
    job(IDS.jobRunning, {
      worker: "research-plan",
      kind: "research",
      state: "running",
      started_at: ago(12),
      at: {
        step_id: step(1),
        worker: "reader",
        state: "running",
        since: ago(1),
        done: 3,
        total: 8,
      },
      cost_usd: 0.12,
    }),
    // Waits on an approval (onay): the sorter asks whether a fact may stand.
    job(IDS.jobApprove, {
      worker: "sorter",
      kind: "intake",
      state: "person",
      started_at: ago(95),
      wait: {
        step_id: step(2),
        reason: "approve",
        since: ago(40),
        until: ago(-7 * 24 * 60),
        item_id: IDS.itemApprove,
      },
      why: { step_id: step(2), reason: "person", since: ago(40), until: ago(-7 * 24 * 60) },
      at: {
        step_id: step(2),
        worker: "sorter",
        state: "waiting",
        since: ago(40),
        done: 1,
        total: 2,
      },
      cost_usd: 0.05,
    }),
    // Waits on a question (soru): the research plan asks how deep to go.
    job(IDS.jobQuestion, {
      worker: "research-plan",
      kind: "research",
      state: "person",
      brain: other,
      started_at: ago(70),
      wait: {
        step_id: step(3),
        reason: "question",
        since: ago(25),
        until: ago(-7 * 24 * 60),
        item_id: IDS.itemQuestion,
      },
      why: { step_id: step(3), reason: "person", since: ago(25), until: ago(-7 * 24 * 60) },
      at: {
        step_id: step(3),
        worker: "research-plan",
        state: "waiting",
        since: ago(25),
        done: 0,
        total: 1,
      },
      cost_usd: 0.04,
    }),
    // Stuck: an upload whose reader has not moved for 20 minutes; two of its files could not be read.
    job(IDS.jobStuck, {
      worker: "reader",
      kind: "upload",
      state: "running",
      started_at: ago(34),
      at: {
        step_id: step(4),
        worker: "reader",
        state: "running",
        since: ago(20),
        done: 5,
        total: 12,
      },
      cost_usd: 0,
      upload: { files: 12, at_rest: 5, needs_you: 0, problems: 2 },
    }),
  ];

  const line = (id: string, rest: Partial<Line> & Pick<Line, "kind" | "title">): Line => ({
    id,
    state: "open",
    created_at: ago(60),
    brain: WORK_BRAIN,
    points_at: null,
    ...rest,
  });
  const queue: Line[] = [
    line(IDS.itemClash, {
      kind: "clash",
      title: "Sözleşme ne zaman yenilenecek?",
      headline: "Sözleşme ne zaman yenilenecek?",
      created_at: ago(180),
      points_at: { type: "claim", id: IDS.fact },
      group_id: IDS.group,
      other_claim_ids: [IDS.older],
      match: {
        noun: "Yenileme tarihi",
        a: { name: "31.03.2027", source: "Örnek sözleşme 2026.pdf" },
        b: { name: "31.12.2026", source: "Örnek sözleşme 2024.pdf" },
      },
    }),
    line(IDS.itemApprove, {
      kind: "approve",
      title: "Örnek Lojistik 240 araçla çalışıyor.",
      headline: "Örnek Lojistik 240 araçla çalışıyor.",
      created_at: ago(40),
      points_at: { type: "claim", id: uuid(9003) },
    }),
    line(IDS.itemQuestion, {
      kind: "question",
      title: "Araştırma ne kadar derine insin?",
      brain: other,
      created_at: ago(25),
      points_at: { type: "task", id: IDS.jobQuestion },
      question: {
        question: "Araştırma ne kadar derine insin?",
        choices: [
          { key: "kisa", label: "Kısa tur · 0,40 $" },
          { key: "derin", label: "Derin tur · 1,60 $" },
        ],
        pick: "kisa",
        why: "Şirketin sitesi küçük; kısa tur yeter.",
        chosen: null,
      },
    }),
    line(IDS.itemCap, {
      kind: "spend",
      title: "Okuma bu ayın sınırına geldi.",
      created_at: ago(15),
      points_at: { type: "task", id: IDS.jobStuck },
      cap: { cap: "brain_month", raisable: true, waiting: 7 },
    }),
  ];

  return { jobs, queue };
}

/** The clash group the clash line belongs to: the two files that disagree, on three pairs (F11.5: each row a switch). */
export const clashGroup = (now: number) => {
  const first = work(now).queue.find((l) => l.kind === "clash");
  const pair = (n: number, headline: string, neu: string, old: string) =>
    first && {
      ...first,
      ...(n === 0 ? {} : { id: uuid(7100 + n), title: headline, headline }),
      sides: [
        { body: neu, source: "Örnek sözleşme 2026.pdf", at: first.created_at },
        { body: old, source: "Örnek sözleşme 2024.pdf", at: first.created_at },
      ],
    };
  return {
    group: {
      id: IDS.group,
      records: [
        { id: IDS.fileNew, title: "Örnek sözleşme 2026.pdf" },
        { id: IDS.fileOld, title: "Örnek sözleşme 2024.pdf" },
      ],
      state: "open",
      decision: null,
      open: 3,
      created_at: new Date(now - 180 * 60_000).toISOString(),
    },
    items: [
      pair(0, "", "31.03.2027", "31.12.2026"),
      pair(1, "Ödeme süresi", "60 gün", "45 gün"),
      pair(2, "Teslim saatleri", "07:00–19:00", "08:00–18:00"),
    ].filter((x) => x !== undefined),
  };
};

type Claim = z.input<typeof claimSheet>;
const ref = (n: number, short: string, trust: "draft" | "checked" | "confirmed" = "draft") => ({
  id: uuid(5000 + n),
  kind: "fact" as const,
  short,
  trust,
});

/** The two facts that disagree, each with its own file. */
export const facts: Record<string, Claim> = {
  [IDS.fact]: {
    claim: {
      id: IDS.fact,
      kind: "fact",
      short: "Sözleşme 31.03.2027'de yenilenecek",
      body: "Örnek Kimya ile sözleşme 31.03.2027'de yenilenecek.",
      state: "live",
      trust: "checked",
      created_at: "2026-12-09T10:00:00.000Z",
      about: { id: IDS.thing, name: "Örnek Kimya" },
      section_code: "B",
      true_from: "2026-03-05",
      true_to: null,
      quote: "Sözleşme 31 Mart 2027'de yenilenecektir.",
      passage: {
        id: uuid(7001),
        page: 4,
        page_last: 4,
        body: "Madde 9. Sözleşme 31 Mart 2027'de yenilenecektir. Taraflar bunu yazılı olarak kabul eder.",
        context: "Madde 9. Süre ve yenileme.",
      },
      source: { id: IDS.fileNew, title: "Örnek sözleşme 2026.pdf", kind: "file" },
      check_verdict: "holds",
      marks: 2,
    },
  },
  [IDS.older]: {
    claim: {
      id: IDS.older,
      kind: "fact",
      short: "Sözleşme 31.12.2026'da yenilenecek",
      body: "Örnek Kimya ile sözleşme 31.12.2026'da yenilenecek.",
      state: "live",
      trust: "draft",
      created_at: "2026-11-02T10:00:00.000Z",
      about: { id: IDS.thing, name: "Örnek Kimya" },
      section_code: "B",
      true_from: "2024-01-15",
      true_to: null,
      quote: "Sözleşme 31 Aralık 2026'da yenilenir.",
      passage: {
        id: uuid(7002),
        page: 3,
        page_last: 3,
        body: "Madde 7. Sözleşme 31 Aralık 2026'da yenilenir.",
        context: "Madde 7. Süre.",
      },
      source: { id: IDS.fileOld, title: "Örnek sözleşme 2024.pdf", kind: "file" },
      check_verdict: "not_sure",
      marks: 0,
    },
  },
};

/** The thing both facts are about, with fourteen facts and two holes. */
export const thing: z.input<typeof thingSheet> = {
  thing: {
    id: IDS.thing,
    name: "Örnek Kimya",
    type_key: "company",
    type_label: "Şirket",
    section_code: "B",
    kind: "company",
  },
  claims: [
    { id: IDS.fact, kind: "fact", short: "Sözleşme 31.03.2027'de yenilenecek", trust: "checked" },
    { id: IDS.older, kind: "fact", short: "Sözleşme 31.12.2026'da yenilenecek", trust: "draft" },
    ref(1, "Örnek Kimya 2019'da kuruldu", "confirmed"),
    ref(2, "Merkezi İzmir'de", "confirmed"),
    ref(3, "Yılda 18.000 ton taşıtıyor", "checked"),
    ref(4, "Üç depoyla çalışıyor", "checked"),
    ref(5, "Taşımaların %60'ı yurt içi"),
    ref(6, "Ödemeyi 60 günde yapıyor"),
    ref(7, "Satın alma ekibi 4 kişi", "checked"),
    ref(8, "Soğuk zincir istemiyor"),
    ref(9, "Tehlikeli madde taşıtıyor", "confirmed"),
    ref(10, "Yeni depo 2027'de açılacak"),
    ref(11, "Örnek Lojistik'le 2021'den beri çalışıyor", "checked"),
    ref(12, "Teklifleri yılda bir topluyor"),
  ],
  claims_next: null,
  ties: [
    {
      claim_id: uuid(5011),
      relation: "müşterisi",
      other: { id: uuid(9010), name: "Örnek Lojistik" },
    },
  ],
  open_questions: [
    { question_code: "B3", label: "Yıllık taşıma bütçesi ne kadar?" },
    { question_code: "B7", label: "Kararı kim veriyor?" },
  ],
  // Its latest report: the lead is two sentences, each citing the bilgi it rests on.
  report: {
    id: uuid(9801),
    scope: "thing",
    scope_key: IDS.thing,
    edition: 2,
    room: false,
    frozen: false,
    written_at: "2026-12-10T07:00:00.000Z",
    written_by: "reporter",
    body: {
      lead: {
        text: "Örnek Kimya, 2021'den beri Örnek Lojistik'in müşterisi ve yılda 18.000 ton taşıtıyor. Sözleşmenin yenileme tarihi iki belgede farklı yazıyor.",
        claims: [uuid(5011), uuid(5003), IDS.fact, IDS.older],
      },
      notable: [],
      people: [],
      changed: [],
      gaps: [],
      next: [],
    },
  },
};

/** Each fact's file, for the source window. */
export const records: Record<string, unknown> = {
  [IDS.fileNew]: {
    record: {
      id: IDS.fileNew,
      title: "Örnek sözleşme 2026.pdf",
      kind: "file",
      state: "read",
      url: null,
      path: "Örnek/sözleşme 2026.pdf",
      doc_date: "2026-03-05",
      claims: [
        {
          id: IDS.fact,
          kind: "fact",
          short: "Sözleşme 31.03.2027'de yenilenecek",
          trust: "checked",
        },
      ],
      pages: [
        {
          page: 4,
          page_last: 4,
          text: "Madde 9. Sözleşme 31 Mart 2027'de yenilenecektir. Taraflar bunu yazılı olarak kabul eder.",
        },
      ],
    },
  },
  [IDS.fileOld]: {
    record: {
      id: IDS.fileOld,
      title: "Örnek sözleşme 2024.pdf",
      kind: "file",
      state: "read",
      url: null,
      path: "Örnek/sözleşme 2024.pdf",
      doc_date: "2024-01-15",
      claims: [
        {
          id: IDS.older,
          kind: "fact",
          short: "Sözleşme 31.12.2026'da yenilenecek",
          trust: "draft",
        },
      ],
      pages: [{ page: 3, page_last: 3, text: "Madde 7. Sözleşme 31 Aralık 2026'da yenilenir." }],
    },
  },
};

/** The teams of Örnek Lojistik and what each can start. */
export const brainTeams: z.input<typeof brainTeamsReply> = {
  teams: [
    { key: "arastirma", mark: "AR", name: "Araştırma", starts: ["research"], open_jobs: 1 },
    { key: "toplanti", mark: "TO", name: "Toplantı", starts: ["meeting"], open_jobs: 0 },
    { key: "sunum", mark: "SU", name: "Sunum", starts: ["deck"], open_jobs: 0 },
    { key: "beyin", mark: "BE", name: "Beyin ekibi", starts: ["upload"], open_jobs: 2 },
  ],
};

/** What the strip and the bar read of each team at the HQ: Araştırma and Beyin ekibi at work. */
export const teams = {
  teams: [
    {
      key: "arastirma",
      mark: "AR",
      name: "Araştırma",
      working: 2,
      waiting_for_person: 1,
      stopped: 0,
      running: 1,
      queued: 0,
    },
    {
      key: "toplanti",
      mark: "TO",
      name: "Toplantı",
      working: 0,
      waiting_for_person: 0,
      stopped: 0,
      running: 0,
      queued: 0,
    },
    {
      key: "sunum",
      mark: "SU",
      name: "Sunum",
      working: 0,
      waiting_for_person: 0,
      stopped: 0,
      running: 0,
      queued: 0,
    },
    {
      key: "beyin",
      mark: "BE",
      name: "Beyin ekibi",
      working: 2,
      waiting_for_person: 1,
      stopped: 0,
      running: 1,
      queued: 0,
    },
  ],
};

/** One pinned Brain, as the bar's "Sabitle" keeps it in this browser (shell/pins.ts). */
export const pins = [
  {
    kind: "brain",
    id: brains[4]?.id ?? "",
    name: WORK_BRAIN.name,
    to: `/brains/${WORK_BRAIN.slug}`,
  },
];

/** The newer fact's Geçmişi: the checker's word stands; one person confirmed it once, then took it back. */
export const acts = {
  acts: [
    {
      id: uuid(9601),
      act: "confirm" as const,
      reason: null,
      true_to: null,
      from_thing: null,
      to_thing: null,
      by: { id: me.person.id, name: me.person.name },
      at: "2026-12-09T11:20:00.000Z",
      undone: { by: { id: me.person.id, name: me.person.name }, at: "2026-12-09T11:24:00.000Z" },
      undoable: false,
    },
  ],
};

/** What rests on the newer fact: two answers, one report, one card field. */
export const rests = {
  rests: {
    answers: {
      used: 2,
      seen: 3,
      mine: [
        { id: uuid(9701), question: "Sözleşme ne zaman bitiyor?", at: "2026-12-10T08:30:00.000Z" },
      ],
    },
    reports: [
      {
        id: uuid(9801),
        scope: "thing",
        scope_key: IDS.thing,
        edition: 2,
        room: false,
        written_at: "2026-12-10T07:00:00.000Z",
        used: true,
        frozen: false,
        lines: 1,
      },
    ],
    outputs: [],
    card_fields: [{ group: "Biçim", label: "Sözleşme" }],
    facts: [],
    hidden: 0,
    fix: { answers: 2, reports: 1, outputs: 0, card_fields: 1, facts: 0, items: 1 },
  },
};

/**
 * What /api/live sends at `now`: the running round's reader read its third file a few seconds ago, so
 * the band says "1 iş sürüyor" as the strip's tile says "Çalışıyor · 3/8". The stuck upload wrote nothing.
 */
export function liveSteps(now: number) {
  const at = new Date(now - 4_000).toISOString();
  return [
    step(1, {
      task_id: IDS.jobRunning,
      brain_id: brains[4]?.id ?? null,
      brain_slug: WORK_BRAIN.slug,
      brain_name: WORK_BRAIN.name,
      worker: "reader",
      kind: "action",
      verb: "read",
      target: "Örnek Kimya hakkında.html",
      claims: 3,
      cost_usd: 0.01,
      at,
    }),
  ];
}
