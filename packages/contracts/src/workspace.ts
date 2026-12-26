// The customer's workspace: every answer and every order under /api/c/work (docs/contracts/workspace.md).
//
// One shell for everything newworker runs for a company. A team (the research team is the first) is one container in
// it: its words, its stages, its questions and its gates come from the team's own file, so nothing here or on a screen
// names what a team does. A second team needs no new shape.

import { z } from "zod";

const text = z.string();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const moment = z.string();
const count = z.number().int().nonnegative();
const usd = z.number().nonnegative();
const key = z.string().regex(/^[a-z][a-z0-9_-]{0,79}$/);

// ---------- who and what ----------

export const WORK_PRODUCTS = ["newmill", "newengine", "newshift", "newfleet", "newkeep"] as const;
/** manager: sets up and spends. decider: starts work and answers. viewer: reads. */
export const WORK_ROLES = ["manager", "decider", "viewer"] as const;
export const workRole = z.enum(WORK_ROLES);
export const workProduct = z.enum(WORK_PRODUCTS);

/** The five ways a call may be refused. Every refusal carries one, and a sentence where the person can do something. */
export const WORK_REFUSALS = [
  ...["not_signed_in", "not_open", "not_found", "bad_request", "not_yours"],
  ...["already_answered", "changed_since", "not_possible", "over_limit", "too_many"],
] as const;
export type WorkRefusal = (typeof WORK_REFUSALS)[number];
export const workRefused = z.object({ error: z.enum(WORK_REFUSALS), line: text.optional() });

/** A company a team works on, the way it stands in every row: its logo and its name. */
export const workFace = z.object({
  no: count,
  name: text,
  /** The address of its stored picture, or null: then the first letter stands in. */
  logo: text.nullable(),
  sector: text.nullable(),
});

const teamRef = z.object({ key, name: text, product: workProduct });

/**
 * How a product stands in this company, whoever is signed in: at work, being set up, finished (a job that ended), or
 * not here. The hub's plan and the workspace say the same.
 */
export const WORK_PRODUCT_STATES = ["active", "building", "done", "none"] as const;
const productState = z.enum(WORK_PRODUCT_STATES).default("none");

export const workFrame = z.object({
  workspace: z.object({ name: text, logo: text.nullable(), timeZone: text }),
  person: z.object({ id: text, name: text, email: text, role: workRole, title: text.nullable() }),
  /** What this person may do. A button they may not press is not drawn, or says who may. */
  can: z.object({
    start: z.boolean(),
    decide: z.boolean(),
    configure: z.boolean(),
    manage: z.boolean(),
  }),
  sides: z.object({ hub: z.boolean(), panel: z.boolean() }),
  teams: z.array(teamRef.extend({ running: count, waits: count })),
  products: z.array(z.object({ key: workProduct, active: z.boolean(), state: productState })),
  /** What waits for an answer this person may give. What waits for others is not counted. */
  waits: count,
  /** The first set-up, until it is finished. */
  setup: z.object({ done: z.boolean(), step: count, of: count }),
});

// ---------- approvals ----------

/**
 * decision: what to do with a finished case. answer: a question only the company can answer. gate: a run stands at a
 * gate that asks. limit: a run reached its limit. memory: a team learned something and wants to keep it.
 */
export const WORK_ASKS = ["decision", "answer", "gate", "limit", "memory"] as const;

export const workOption = z.object({
  key,
  label: text,
  kind: z.enum(["main", "quiet", "danger"]),
  /** What happens then, in one sentence. */
  leads: text,
  needsReason: z.boolean(),
  /** What the person has to give with it: a text, or a number of dollars. */
  gives: z.enum(["text", "usd"]).nullable(),
});

export const workApproval = z.object({
  id: text,
  kind: z.enum(WORK_ASKS),
  team: teamRef,
  about: workFace.nullable(),
  run: z.object({ id: text, no: count }).nullable(),
  /** The question, whole, and why it is asked. */
  ask: text,
  why: text,
  /** What the team would do. Null: it has no view. */
  advice: text.nullable(),
  since: moment,
  due: day.nullable(),
  owner: text.nullable(),
  options: z.array(workOption).min(1),
  /** At most six facts, enough to decide without leaving. */
  facts: z.array(z.object({ label: text, value: text })).max(6),
  /** This person may answer it. False: `who` says who may ("Yönetici"). */
  mine: z.boolean().default(true),
  who: text.nullable().default(null),
});
export const workApprovals = z.object({
  open: z.array(workApproval),
  /** The last ones that were answered. */
  answered: z.array(
    z.object({
      id: text,
      kind: z.enum(WORK_ASKS),
      about: workFace.nullable(),
      ask: text,
      answer: text,
      reason: text.nullable(),
      by: text,
      at: moment,
      /** What the answer did, in one sentence: "Puan 73 oldu, sınır 65." */
      effect: text.nullable().default(null),
      /** What comes next, and by whom: "Örnek Defne aranacak. Sonucu 9 Ocak’ta sorulur." */
      next: text.nullable().default(null),
      /** Until when this person may take it back. Null: it cannot be taken back. */
      undoUntil: moment.nullable().default(null),
    }),
  ),
});
export const workAnswer = z.object({
  option: key,
  reason: z.string().trim().max(1000).optional(),
  text: z.string().trim().max(2000).optional(),
  usd: usd.max(1000).optional(),
});

// ---------- runs and cases, as rows ----------

export const WORK_RUN_STATES = ["waiting", "running", "asks", "done", "stopped", "failed"] as const;

export const workRunRow = z.object({
  id: text,
  no: count,
  team: key,
  about: workFace.nullable(),
  /** "Ön bakış", "Tam dosya": what was ordered, in the team's words. */
  goal: text,
  state: z.enum(WORK_RUN_STATES),
  /** The stage it stands in, and how many are behind it. */
  stage: z.object({ name: text, n: count, of: count }),
  startedAt: moment.nullable(),
  endedAt: moment.nullable(),
  ms: count.nullable(),
  costUsd: usd,
  limitUsd: usd,
  by: text,
  /** Why it stands or stopped, in one sentence. */
  line: text.nullable(),
});

export const WORK_OUTCOMES = ["passed", "one_answer", "under_line", "stopped"] as const;
/** How much of what is said rests on checked sources. Counted, never felt. */
export const WORK_EVIDENCE = ["strong", "fair", "thin"] as const;

const stageRef = z.object({
  key,
  name: text,
  kind: z.enum(["new", "working", "waiting", "resting", "closed"]),
});
const evidence = z.object({
  level: z.enum(WORK_EVIDENCE),
  /** Places that were needed for this case, and how many of them were read. */
  read: count,
  required: count,
});

export const workCaseRow = workFace.extend({
  /** Something in it waits for a person: a decision, an answer, a gate or a run at its limit. These stand first. */
  asks: z.boolean().optional(),
  stage: stageRef,
  outcome: z.enum(WORK_OUTCOMES).nullable(),
  score: z.object({ value: z.number(), possible: z.number(), line: z.number() }).nullable(),
  evidence: evidence.nullable(),
  /** The strongest reason for or against, one line. */
  line: text.nullable(),
  lookedAt: moment.nullable(),
  owner: text.nullable(),
});
const facet = z.array(z.object({ key: text, name: text, n: count }));
export const workCases = z.object({
  total: count,
  page: count,
  pageSize: count,
  rows: z.array(workCaseRow),
  facets: z.object({ stage: facet, outcome: facet, sector: facet }),
});

// ---------- the team's own page ----------

/** One stage of the team's line of work: how many stand in it, and what its gate let through this month. */
export const workStage = z.object({
  key,
  name: text,
  /** What happens in it, one sentence. */
  does: text,
  now: count,
  seen: count,
  passed: count,
  gate: key.nullable(),
});

export const workTeam = z.object({
  team: teamRef.extend({
    /** What it does, one sentence. */
    about: text,
    words: z.object({ case: text, cases: text }),
    version: z.object({ n: count, publishedAt: moment, by: text }),
  }),
  stages: z.array(workStage),
  waits: z.array(workApproval),
  runs: z.array(workRunRow),
  month: z.object({
    files: count,
    filesPlanned: count.nullable(),
    costUsd: usd,
    limitUsd: usd.nullable(),
  }),
});

// ---------- the log ----------

export const workEvent = z.object({
  id: text,
  at: moment,
  /** A person's name, an agent's, or "Kural". */
  who: text,
  whoKind: z.enum(["person", "agent", "rule", "newworker"]),
  /** The whole sentence without the actor: "Örnek Kahve için araştırmayı başlattı". */
  line: text,
  kind: z.enum(["run", "gate", "decision", "config", "memory", "access", "output"]),
  team: key.nullable(),
  about: workFace.nullable(),
  /** Where it leads inside the workspace, as a path under it. */
  to: text.nullable(),
});
export const workLog = z.object({
  rows: z.array(workEvent),
  total: count,
  page: count,
  pageSize: count,
  facets: z.object({ who: facet, kind: facet, team: facet }),
});

export const workHome = z.object({
  waits: z.array(workApproval),
  teams: z.array(
    teamRef.extend({
      about: text,
      running: count,
      waits: count,
      month: workTeam.shape.month,
      last: z.object({ line: text, at: moment, to: text.nullable() }).nullable(),
    }),
  ),
  events: z.array(workEvent),
});

// ---------- one case, whole ----------

export const workClaim = z.object({
  no: count,
  text,
  part: z.object({ key, name: text }),
  question: z.object({ key, ask: text }).nullable(),
  /** sourced: it stands on a page. guess: the team's own reading. unknown: looked for and not found. */
  mark: z.enum(["sourced", "guess", "unknown"]),
  check: z.enum(["holds", "does_not_hold", "cannot_open", "unchecked"]),
  /** Why the checker says so. */
  because: text.nullable(),
  /** The words on the page, letter by letter. */
  quote: text.nullable(),
  source: z
    .object({
      name: text,
      address: text,
      kind: text,
      publishedOn: day.nullable(),
      readOn: day.nullable(),
      /** A (first hand) to F (cannot be judged). */
      grade: z.enum(["A", "B", "C", "D", "E", "F"]).nullable(),
    })
    .nullable(),
  /** 1 (confirmed by a second source) to 6 (cannot be judged). */
  certainty: z.number().int().min(1).max(6).nullable(),
  event: z.object({ name: text, on: day.nullable() }).nullable(),
  /** The parts of the score that rest on it. */
  carries: z.array(text),
  /** A claim that says the opposite. */
  against: z.array(count),
});

export const workGateResult = z.object({
  key,
  name: text,
  state: z.enum(["passed", "stopped", "asks", "skipped", "ahead"]),
  /** What was measured: "31 / 33 bulgu doğrulandı". */
  line: text,
  /** Who let it through: a rule, or a person. */
  by: text.nullable(),
  /** A person let it through although it had not held. It never looks like a pass. */
  waved: z.boolean().default(false),
  at: moment.nullable(),
});

export const workScorePart = z.object({
  key,
  name: text,
  points: z.number(),
  possible: z.number(),
  of: z.number(),
});

export const workIdea = z.object({
  text,
  service: text.nullable(),
  /** Why now, and why this company. */
  because: text,
  /** What could still break it. */
  couldBreak: text.nullable(),
  claims: z.array(count),
});

export const workCase = workFace.extend({
  team: teamRef,
  address: text.nullable(),
  otherNames: z.array(text),
  openedAt: moment,
  openedBy: text,
  lookedAt: moment.nullable(),
  stage: stageRef,
  /** What it waits for, with the answers a person may give. Null: nothing. */
  waits: workApproval.nullable(),
  outcome: z.enum(WORK_OUTCOMES).nullable(),
  /** The one sentence to remember. */
  verdict: text.nullable(),
  /** At most three. Each stands on claims. */
  reasons: z.array(z.object({ text, claims: z.array(count) })).max(3),
  /** The strongest reason against, by the agent that argues against. */
  against: z.object({ text, claims: z.array(count) }).nullable(),
  /** What would change the result, and by how many points. */
  unknown: z.object({ text, points: z.number().nullable() }).nullable(),
  /** The team's advice: which service, whom to call, the first sentence. */
  advice: z
    .object({
      service: text.nullable(),
      contact: z.object({ name: text, title: text, claims: z.array(count) }).nullable(),
      opening: text.nullable(),
      /** What to do now: who does what, by when. At most four. */
      steps: z
        .array(z.object({ what: text, who: text.nullable(), when: text.nullable() }))
        .max(4)
        .optional(),
      /** What is known about the money behind it, and who does this work for them today. Each stands on findings. */
      budget: z
        .object({ text, claims: z.array(count) })
        .nullable()
        .optional(),
      today: z
        .object({ text, claims: z.array(count) })
        .nullable()
        .optional(),
      /** What the team proposes, the best first: at most three. Each stands on findings. */
      ideas: z.array(workIdea).optional(),
      /** The ideas that fell, each with the reason. */
      refused: z
        .array(z.object({ text, service: text.nullable(), why: text, claims: z.array(count) }))
        .optional(),
    })
    .nullable(),
  score: z
    .object({
      value: z.number(),
      possible: z.number(),
      line: z.number(),
      parts: z.array(workScorePart),
    })
    .nullable(),
  gates: z.array(workGateResult),
  evidence: evidence.nullable(),
  runs: z.array(workRunRow),
  hasReport: z.boolean(),
});

export const workCaseClaims = z.object({
  parts: z.array(z.object({ key, name: text, n: count })),
  claims: z.array(workClaim),
});

export const workSignal = z.object({
  key,
  ask: text,
  points: z.number(),
  possible: z.number(),
  of: z.number(),
  answer: z.enum(["full", "half", "none", "unknown"]),
  because: text.nullable(),
  /** Why points that were proposed do not count. */
  heldBack: text.nullable(),
  claims: z.array(count),
  /** When it gives how much. */
  levels: z.array(
    z.object({ key: z.enum(["full", "half", "none"]), points: z.number(), when: text }),
  ),
});
export const workCaseScore = z.object({
  line: z.number(),
  value: z.number(),
  possible: z.number(),
  parts: z.array(workScorePart.extend({ signals: z.array(workSignal) })),
  rules: z.array(
    z.object({
      key,
      name: text,
      when: text,
      answer: z.enum(["yes", "no", "unknown"]),
      because: text.nullable(),
      effect: z.enum(["stop", "ask", "warn"]).nullable(),
      claims: z.array(count),
    }),
  ),
  /** The smallest changes that would move the result over or under the line. */
  moves: z.array(z.object({ text, points: z.number(), crosses: z.boolean() })),
});

export const workCaseQuestions = z.object({
  parts: z.array(
    z.object({
      key,
      name: text,
      questions: z.array(
        z.object({
          key,
          ask: text,
          must: z.boolean(),
          state: z.enum(["answered", "partly", "not_found", "not_asked", "company"]),
          answer: text.nullable(),
          claims: z.array(count),
          answeredOn: day.nullable(),
          freshDays: count.nullable(),
        }),
      ),
    }),
  ),
});

export const WORK_PLACE_STATES = [
  ...["read", "not_there", "shut", "did_not_open", "person", "not_needed", "not_reached"],
] as const;
export const workCasePlaces = z.object({
  families: z.array(
    z.object({
      key,
      name: text,
      places: z.array(
        z.object({
          key,
          name: text,
          state: z.enum(WORK_PLACE_STATES),
          reason: text.nullable(),
          pages: count,
          claims: count,
          on: day.nullable(),
        }),
      ),
    }),
  ),
  pages: z.array(
    z.object({
      address: text,
      host: text,
      title: text.nullable(),
      place: text.nullable(),
      state: z.enum(["read", "part", "shut", "failed", "empty"]),
      on: day,
      claims: count,
    }),
  ),
});

/** The report: a document in parts. Every line that states a fact carries the numbers of its claims. */
export const workReport = z.object({
  about: workFace,
  team: teamRef,
  title: text,
  at: moment,
  version: count,
  runNo: count.nullable(),
  outcome: z.enum(WORK_OUTCOMES).nullable(),
  verdict: text.nullable(),
  /** The answer first, in at most five lines. */
  summary: z.array(z.object({ text, claims: z.array(count) })),
  /** What the team proposes. It stands after the summary. Left out: nothing is proposed. */
  advice: workCase.shape.advice.optional(),
  score: workCase.shape.score,
  parts: z.array(
    z.object({
      key,
      name: text,
      lead: text.nullable(),
      /** What the part means for the reader's own company, one sentence. */
      means: text.nullable().optional(),
      lines: z.array(
        z.object({
          text,
          claims: z.array(count),
          mark: z.enum(["sourced", "guess", "unknown"]),
        }),
      ),
      table: z.object({ head: z.array(text), rows: z.array(z.array(text)) }).nullable(),
    }),
  ),
  claims: z.array(workClaim),
  method: z.object({
    questions: count,
    answered: count,
    pagesRead: count,
    pagesShut: count,
    claims: count,
    held: count,
    costUsd: usd,
    ms: count,
  }),
});

// ---------- one run, whole ----------

export const workRunStage = z.object({
  key,
  name: text,
  kind: z.enum(["work", "gate"]),
  state: z.enum(["done", "running", "asks", "ahead", "failed", "skipped", "stopped"]),
  /** Of a gate: a person let it through although it had not held. */
  waved: z.boolean().default(false),
  /** The agents that work in it. Code does the rest. */
  agents: z.array(text),
  /** What came out, one sentence. */
  line: text.nullable(),
  ms: count.nullable(),
  calls: count,
  searches: count,
  pages: count,
  costUsd: usd,
  /** Of a gate: what it looks at, and what it found. */
  checks: z.array(z.object({ text, value: text.nullable(), ok: z.boolean().nullable() })),
});
export const workRun = workRunRow.extend({
  teamName: text,
  version: count,
  changes: z.array(text),
  stages: z.array(workRunStage),
  waits: workApproval.nullable(),
  totals: z.object({
    searches: count,
    pages: count,
    shut: count,
    claims: count,
    held: count,
    dropped: count,
  }),
  can: z.object({ stop: z.boolean(), goOn: z.boolean() }),
});
export const workRunSteps = z.object({
  steps: z.array(
    z.object({
      n: count,
      at: moment,
      who: text,
      kind: z.enum(["order", "model", "search", "page", "picture", "hand_in", "note"]),
      state: z.enum(["ok", "failed", "skipped"]),
      line: text,
      address: text.nullable(),
      ms: count.nullable(),
      costUsd: usd,
    }),
  ),
});

// ---------- the settings of a team ----------

const gateCheck = z.object({
  key,
  text,
  /** A number a person may change, with its bounds. Null: the check is yes or no. */
  min: z.number().nullable(),
  low: z.number().nullable(),
  high: z.number().nullable(),
  unit: text.nullable(),
});
export const WORK_ON_PASS = ["continue", "ask"] as const;
export const WORK_ON_FAIL = ["stop", "ask", "rest", "repair"] as const;
export const workGate = z.object({
  key,
  name: text,
  /** The stage it stands behind. */
  after: text,
  /** What it protects from, one sentence. */
  why: text,
  /** What has to hold, said whole with its numbers: "Gerekli yerlerin en az %90’ına bakılmış olmalı." */
  says: text.default(""),
  checks: z.array(gateCheck),
  onPass: z.enum(WORK_ON_PASS),
  onFail: z.enum(WORK_ON_FAIL),
  approver: workRole.nullable(),
  /** The choices this gate allows. Others are refused, so they are not offered. */
  mayPass: z.array(z.enum(WORK_ON_PASS)).default(["continue", "ask"]),
  mayFail: z.array(z.enum(WORK_ON_FAIL)).default(["stop", "ask", "rest", "repair"]),
  /** The company's safety stands on it: it can be read and not changed. */
  locked: z.boolean(),
});

export const workSettings = z.object({
  version: count,
  modes: z.array(z.object({ key, name: text, does: text, takes: z.enum(["one", "many", "none"]) })),
  depth: z.object({
    now: z.enum(["quick", "standard", "deep"]),
    choices: z.array(
      z.object({
        key: z.enum(["quick", "standard", "deep"]),
        name: text,
        does: text,
        questions: count,
        lookups: count,
      }),
    ),
  }),
  services: z.array(z.object({ key, name: text, says: text, on: z.boolean() })),
  questions: z.array(
    z.object({
      key,
      part: z.object({ key, name: text }),
      ask: text,
      /** Asked from this depth on. */
      depth: z.enum(["quick", "standard", "deep"]),
      must: z.boolean(),
      on: z.boolean(),
      /** Written by the company, beside the team's own. It never scores. */
      own: z.boolean(),
      freshDays: count.nullable(),
      sources: z.array(text),
      /** The signals that read its answer. */
      feeds: z.array(text),
      /** Only the company's own records hold the answer: the product that would open them. */
      needs: workProduct.nullable(),
    }),
  ),
  places: z.array(
    z.object({
      key,
      family: text,
      name: text,
      on: z.boolean(),
      state: z.enum(["reads", "permission", "person", "door", "off"]),
      reason: text.nullable(),
      required: z.boolean(),
    }),
  ),
  gates: z.array(workGate),
  score: z.object({
    line: z.number(),
    parts: z.array(
      z.object({
        key,
        name: text,
        points: z.number(),
        /** What the part asks, one sentence. */
        why: text,
        signals: z.array(
          z.object({
            key,
            ask: text,
            points: z.number(),
            half: z.number().nullable(),
            levels: workSignal.shape.levels,
          }),
        ),
      }),
    ),
  }),
  rules: z.array(
    z.object({
      key,
      name: text,
      when: text,
      on: z.boolean(),
      effect: z.enum(["stop", "ask", "warn"]),
    }),
  ),
  assumptions: z.array(
    z.object({
      key,
      about: text,
      says: text,
      from: text.nullable(),
      on: day.nullable(),
      state: z.enum(["guess", "confirmed", "rejected"]),
      by: text.nullable(),
      /** What rests on it: "Puan · Uygunluk". */
      carries: text.nullable(),
    }),
  ),
  /** Companies the team never works on, and the ones the company works for now. */
  never: z.array(z.object({ name: text, address: text.nullable(), why: text })),
  clients: z.array(z.object({ name: text, address: text.nullable() })),
  limits: z.object({
    runUsd: usd,
    monthUsd: usd.nullable(),
    files: count.nullable(),
    onLimit: z.enum(["ask", "stop"]),
    /** The most a run may ever cost, from our configuration. No draft, plan or raise goes over it. */
    mostUsd: usd.nullable().default(null),
  }),
  outputs: z.array(z.object({ key, name: text, does: text, on: z.boolean() })),
  agents: z.array(
    z.object({
      key,
      name: text,
      does: text,
      stage: text,
      /** How capable a model its work needs. The model's name is on the version's page. */
      model: text,
      /** What it may open or do. */
      tools: z.array(text),
    }),
  ),
});

/**
 * Only what differs from the published version. The same shape changes the team for good (a draft) and for one start
 * (a plan), so a person learns it once.
 */
export const workPatch = z
  .object({
    depth: z.enum(["quick", "standard", "deep"]),
    services: z.record(key, z.boolean()),
    questions: z.record(key, z.boolean()),
    ownQuestions: z.array(z.object({ key, ask: z.string().trim().min(8).max(300) })).max(10),
    places: z.record(key, z.boolean()),
    gates: z.record(
      key,
      z
        .object({
          onPass: z.enum(WORK_ON_PASS),
          onFail: z.enum(WORK_ON_FAIL),
          approver: workRole,
          checks: z.record(key, z.number()),
        })
        .partial(),
    ),
    line: z.number().min(1).max(100),
    /** The full points of a signal. All of them together stay 100. */
    points: z.record(key, z.number().min(0).max(100)),
    rules: z.record(key, z.boolean()),
    assumptions: z.record(
      key,
      z.object({
        state: z.enum(["guess", "confirmed", "rejected"]),
        says: z.string().trim().min(3).max(500).optional(),
      }),
    ),
    never: z.array(z.object({ name: text, address: text.nullable(), why: text })).max(500),
    clients: z.array(z.object({ name: text, address: text.nullable() })).max(500),
    limits: z
      .object({
        runUsd: usd.max(1000),
        monthUsd: usd.max(100000).nullable(),
        onLimit: z.enum(["ask", "stop"]),
      })
      .partial(),
    outputs: z.record(key, z.boolean()),
  })
  .partial()
  .strict();

export const workConfig = z.object({
  /** What is in use now. */
  live: workSettings,
  /** What somebody is changing, and has not published. */
  draft: z
    .object({ patch: workPatch, changes: z.array(text), by: text, at: moment, rev: count })
    .nullable(),
  versions: z.array(
    z.object({
      n: count,
      at: moment,
      by: text,
      note: text.nullable(),
      changes: z.array(text),
      files: count,
      live: z.boolean(),
    }),
  ),
});
export const workDraftIn = z.object({ patch: workPatch, rev: count.nullable() });
/** The draft tried on finished cases: nothing is read or paid again, only counted again. */
export const workTry = z.object({
  /** Finished files it was tried on. */
  cases: count,
  moved: z.array(
    z.object({
      about: workFace,
      before: z.object({ value: z.number(), outcome: z.enum(WORK_OUTCOMES) }),
      after: z.object({ value: z.number(), outcome: z.enum(WORK_OUTCOMES) }),
    }),
  ),
  /** What cannot be known without a new run. */
  notCounted: z.array(text),
  /** What an outcome among the moved ones means, in a sentence: "Bir yanıt eksik" says nothing to a first reader. */
  means: z.array(text).default([]),
});
export const workPublishIn = z.object({ note: z.string().trim().min(3).max(300), rev: count });

// ---------- a start ----------

export const workPlanIn = z.object({
  mode: key,
  about: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(200),
        address: z.string().trim().max(500).nullable(),
      }),
    )
    .max(200),
  patch: workPatch,
});
/** What would happen, before anything is paid. */
export const workPlan = z.object({
  cases: z.array(
    z.object({
      name: text,
      address: text.nullable(),
      state: z.enum(["ready", "known", "never", "no_address", "client"]),
      line: text.nullable(),
      about: workFace.nullable(),
    }),
  ),
  stages: z.array(z.object({ name: text, line: text, asks: z.boolean() })),
  questions: count,
  places: count,
  changes: z.array(text),
  calls: z.object({ low: count, high: count }),
  minutes: z.object({ low: count, high: count }),
  costUsd: z.object({ low: usd, high: usd }),
  limitUsd: usd,
  monthLeftUsd: usd.nullable(),
  /** What a person should know before the start. "stops": it cannot start like this. */
  notes: z.array(z.object({ kind: z.enum(["stops", "warns"]), text })),
});
export const workStarted = z.object({
  runs: z.array(z.object({ id: text, no: count, about: workFace })),
});

// ---------- what a team makes, and how it does ----------

export const workOutputs = z.object({
  rows: z.array(
    z.object({
      about: workFace,
      title: text,
      outcome: z.enum(WORK_OUTCOMES).nullable(),
      verdict: text.nullable(),
      at: moment,
      version: count,
      runNo: count.nullable(),
      claims: count,
      held: count,
      decision: text.nullable(),
    }),
  ),
});

export const workPerformance = z.object({
  period: z.object({ from: day, to: day, name: text }),
  figures: z
    .array(
      z.object({
        key,
        name: text,
        value: text,
        /** The same for the period before, and which way is good. */
        before: text.nullable(),
        better: z.enum(["up", "down", "same"]).nullable(),
        /** How it is counted. */
        how: text,
        /** What it was counted from: "113 denetimin 111’i". */
        of: text.nullable().default(null),
      }),
    )
    .max(4),
  gates: z.array(
    z.object({
      key,
      name: text,
      seen: count,
      passed: count,
      stopped: count,
      asked: count,
      topReason: text.nullable(),
    }),
  ),
  cost: z.object({
    byStage: z.array(z.object({ name: text, usd })),
    byWeek: z.array(z.object({ from: day, usd, files: count })),
  }),
  /** The team's advice beside what people decided. */
  agreement: z.object({
    decided: count,
    same: count,
    rows: z.array(z.object({ advice: text, decision: text, n: count, same: z.boolean() })),
  }),
  sources: z.array(
    z.object({ family: text, pages: count, shut: count, claims: count, held: count }),
  ),
  tests: z.array(
    z.object({
      key,
      name: text,
      /** What it asks, one sentence. */
      asks: text,
      value: text.nullable(),
      target: text,
      ok: z.boolean().nullable(),
      on: day.nullable(),
    }),
  ),
});

// ---------- memory ----------

/** rule: do it like this. assumption: we believe it, confirm it. preference: how the company likes it. learned: seen in work. */
export const WORK_MEMORY_KINDS = ["rule", "assumption", "preference", "learned"] as const;
export const WORK_MEMORY_STATES = ["proposed", "active", "retired"] as const;
export const workMemoryRow = z.object({
  id: text,
  kind: z.enum(WORK_MEMORY_KINDS),
  text,
  state: z.enum(WORK_MEMORY_STATES),
  /** Null: every team reads it. */
  team: teamRef.nullable(),
  about: workFace.nullable(),
  from: text,
  why: text.nullable(),
  by: text,
  at: moment,
  /** In how many runs it was handed to the agents, and when last. */
  used: count,
  usedAt: moment.nullable(),
  /** It is a line of a team's own settings (what the team believes about the company): it is corrected there. */
  settings: z.object({ team: key, key }).nullable().default(null),
  history: z.array(z.object({ at: moment, by: text, line: text })),
});
export const workMemory = z.object({
  rows: z.array(workMemoryRow),
  facets: z.object({ kind: facet, state: facet, team: facet }),
});
export const workMemoryIn = z.object({
  kind: z.enum(WORK_MEMORY_KINDS),
  text: z.string().trim().min(3).max(500),
  team: key.nullable(),
  why: z.string().trim().max(300).optional(),
});
export const workMemoryChange = z.object({
  text: z.string().trim().min(3).max(500).optional(),
  state: z.enum(WORK_MEMORY_STATES).optional(),
  why: z.string().trim().max(300).optional(),
});

// ---------- the workspace itself ----------

/** A product of newworker in this workspace: at work, or what it would take over here, with this workspace's own counts. */
export const workProductPage = z.object({
  key: workProduct,
  active: z.boolean(),
  /** What it does, one sentence. */
  does: text,
  state: productState,
  teams: z.array(teamRef),
  /** What it needs and what comes out of it, a few words each. */
  takes: z.array(text),
  gives: z.array(text),
  /** The products it works with, and what passes between them. */
  works: z.array(z.object({ product: workProduct, text })),
  /** Where it would plug in here. Each counted from this workspace's own work. */
  points: z.array(z.object({ text, n: count.nullable(), to: text.nullable() })),
  asked: z.boolean(),
});
/** With the wish for a talk: what the person wants to say with it. */
export const workWish = z
  .object({ note: z.string().trim().max(1000).optional() })
  // A wish without a word is a wish too: the body may be left out.
  .default({});
export const workSystem = z.object({ products: z.array(workProductPage) });

/** A team that can be added. */
export const workCatalogue = z.object({
  teams: z.array(
    z.object({
      key,
      name: text,
      product: workProduct,
      about: text,
      takes: z.array(text),
      gives: z.array(text),
      state: z.enum(["installed", "available", "on_request"]),
      asked: z.boolean(),
    }),
  ),
});

export const workUsage = z.object({
  month: z.object({ from: day, to: day, name: text }),
  teams: z.array(
    teamRef.extend({ runs: count, files: count, costUsd: usd, limitUsd: usd.nullable() }),
  ),
  byDay: z.array(z.object({ on: day, usd })),
  runs: z.array(workRunRow),
});

export const workPeople = z.object({
  people: z.array(
    z.object({
      id: text,
      name: text,
      title: text.nullable(),
      email: text.nullable(),
      role: workRole.nullable(),
      lastSeen: moment.nullable(),
      you: z.boolean(),
    }),
  ),
  invited: z.array(z.object({ id: text, name: text, email: text, role: workRole, until: moment })),
  roles: z.array(z.object({ key: workRole, name: text, may: z.array(text) })),
});
/** The answer to an invitation: the page of people, and whether the mail went out. An open one is replaced. */
export const workInvited = workPeople.extend({ sent: z.boolean() });
export const workInvite = z.object({
  name: z.string().trim().min(1).max(200),
  email: z.string().trim().min(3).max(254),
  role: workRole,
});

export const workConnections = z.object({
  rows: z.array(
    z.object({
      key,
      name: text,
      does: text,
      state: z.enum(["on", "off", "needs_you", "available"]),
      line: text.nullable(),
      product: workProduct.nullable(),
    }),
  ),
});

export const workSetup = z.object({
  done: z.boolean(),
  steps: z.array(z.object({ key, name: text, done: z.boolean() })),
  company: z.object({ name: text, address: text.nullable(), logo: text.nullable() }),
  team: teamRef.nullable(),
});

export type WorkRole = z.infer<typeof workRole>;
export type WorkProduct = z.infer<typeof workProduct>;
export type WorkFace = z.infer<typeof workFace>;
export type WorkFrame = z.infer<typeof workFrame>;
export type WorkApproval = z.infer<typeof workApproval>;
export type WorkApprovals = z.infer<typeof workApprovals>;
export type WorkAnswer = z.infer<typeof workAnswer>;
export type WorkOption = z.infer<typeof workOption>;
export type WorkRunRow = z.infer<typeof workRunRow>;
export type WorkCaseRow = z.infer<typeof workCaseRow>;
export type WorkCases = z.infer<typeof workCases>;
export type WorkStage = z.infer<typeof workStage>;
export type WorkTeam = z.infer<typeof workTeam>;
export type WorkEvent = z.infer<typeof workEvent>;
export type WorkLog = z.infer<typeof workLog>;
export type WorkHome = z.infer<typeof workHome>;
export type WorkClaim = z.infer<typeof workClaim>;
export type WorkGateResult = z.infer<typeof workGateResult>;
export type WorkCase = z.infer<typeof workCase>;
export type WorkCaseClaims = z.infer<typeof workCaseClaims>;
export type WorkCaseScore = z.infer<typeof workCaseScore>;
export type WorkSignal = z.infer<typeof workSignal>;
export type WorkCaseQuestions = z.infer<typeof workCaseQuestions>;
export type WorkCasePlaces = z.infer<typeof workCasePlaces>;
export type WorkReport = z.infer<typeof workReport>;
export type WorkRun = z.infer<typeof workRun>;
export type WorkRunStage = z.infer<typeof workRunStage>;
export type WorkRunSteps = z.infer<typeof workRunSteps>;
export type WorkGate = z.infer<typeof workGate>;
export type WorkSettings = z.infer<typeof workSettings>;
export type WorkPatch = z.infer<typeof workPatch>;
export type WorkConfig = z.infer<typeof workConfig>;
export type WorkTry = z.infer<typeof workTry>;
export type WorkPlanIn = z.infer<typeof workPlanIn>;
export type WorkPlan = z.infer<typeof workPlan>;
export type WorkStarted = z.infer<typeof workStarted>;
export type WorkOutputs = z.infer<typeof workOutputs>;
export type WorkPerformance = z.infer<typeof workPerformance>;
export type WorkMemoryRow = z.infer<typeof workMemoryRow>;
export type WorkMemory = z.infer<typeof workMemory>;
export type WorkMemoryIn = z.infer<typeof workMemoryIn>;
export type WorkMemoryChange = z.infer<typeof workMemoryChange>;
export type WorkSystem = z.infer<typeof workSystem>;
export type WorkProductPage = z.infer<typeof workProductPage>;
export type WorkCatalogue = z.infer<typeof workCatalogue>;
export type WorkUsage = z.infer<typeof workUsage>;
export type WorkPeople = z.infer<typeof workPeople>;
export type WorkInvite = z.infer<typeof workInvite>;
export type WorkConnections = z.infer<typeof workConnections>;
export type WorkSetup = z.infer<typeof workSetup>;
