// The shapes the HQ screen and the access service exchange under /api.
// The page that explains them is docs/contracts/api.md. Change both together.

import { z } from "zod";
import {
  brain,
  brainSection,
  person,
  piiSpan,
  reportBody,
  reportSheet,
  resection,
  runStep,
  SECTION_LETTER,
  section,
  shareLinkMadeFor,
} from "./tables.js";
import {
  ASK_BACK_MAX_CHOICES,
  BRAIN_UNITS,
  CARD_EDIT_GROUPS,
  CARD_FIELD_GROUPS,
  CARD_HISTORY_MAX,
  CARD_LABEL_MAX,
  CARD_TAG_MAX,
  CARD_VALUE_MAX,
  CHANGE_LINE_ACTIONS,
  CHANGE_LINE_STATES,
  CHANGE_SET_EXAMPLES,
  CHANGE_SET_KINDS,
  CHANGE_SET_MAX_LINES,
  CHANGE_SET_PAGE_LINES,
  CHANGE_SET_STATES,
  CLAIM_ACTS,
  CLAIM_KINDS,
  CLAIM_ORIGINS,
  CLAIM_SCOPES,
  CLAIM_STATES,
  CLAIM_TRUST,
  CLAIM_WRONG_REASONS,
  CLASH_DECISIONS,
  CLASH_GROUP_STATES,
  COPY_WHY,
  DANGER_ACTIONS,
  DATA_COLORS,
  DECISIONS_OF,
  FILE_FILTERS,
  FLAG_REASONS,
  GATE_OWNERS,
  GOLD_CASE_STATES,
  GRADE_SCORES,
  GRADE_WHY_MAX,
  GUEST_MONTH_USD_MAX,
  GUEST_QUESTIONS_MAX,
  GUEST_USD_MAX,
  HEALTH_WORDS,
  HISTORY_KINDS,
  HISTORY_PAGE,
  RUN_STEP_STATES as HISTORY_RESULTS,
  HISTORY_SOURCES,
  JOB_RESULT_KINDS,
  MARK_KINDS,
  MAX_FILE_BYTES,
  MEMBER_ROLES,
  OUTPUT_STATES,
  PACKAGE_LIFT_REASON_MAX,
  PACKAGE_PAPER_MAX,
  PHASE_GATE_ITEMS,
  PHASE_NOTE_MAX,
  PHASES,
  QUEUE_ITEM_KINDS,
  type QueueItemKind,
  R2_PARTS_MAX,
  REASON_CODES,
  RECORD_KINDS,
  RECORD_SHEET_FIRST,
  RECORD_STATES,
  REJECT_REASONS,
  REPORT_KINDS,
  REPORT_LIST_MAX,
  REPORT_SCOPES,
  REPORT_TITLE_MAX,
  REPORT_TOPIC_PATTERN,
  ROUND_EVENT_KINDS,
  RUBRIC_ITEMS_MAX,
  RUBRIC_ITEMS_MIN,
  RUBRIC_SAYS_MAX,
  RUBRIC_WEIGHT_MAX,
  RUN_STEP_STATES,
  SEEN_MAX_HASHES,
  SHARE_ANSWER_STATES,
  SHARE_PARTS,
  SHARE_QUESTION_MAX,
  SORT_REASONS,
  STORAGE_LEVELS,
  TALLY_KEY,
  TALLY_ROWS_MAX,
  TASK_KINDS,
  TASK_STATES,
  TASK_STOP_REASONS,
  TASK_WAIT_REASONS,
  TEAM_PAUSE_REASON_MAX,
  THING_KINDS,
  THING_SHEET_CLAIMS,
  UPLOAD_PART_BYTES,
  UPLOAD_STATES,
  WORKER_CARD_STATUSES,
} from "./values.js";

/** Every refusal has this shape. The screen decides from the code, never from the message. */
export const API_ERROR_CODES = [
  "not_signed_in",
  "not_on_the_list",
  "not_found",
  "bad_request",
  "slug_taken",
  "cross_site",
  "server_error",
  // Phase 2 (Ask, migration 0013)
  "model_down",
  "budget_reached",
  "not_allowed",
  "wrong_choice",
  "already_tapped",
  "not_a_question_back",
  // Phase 4 (v1, migrations 0016 to 0018)
  "too_large",
  "wrong_code",
  "locked",
  "already_decided",
  "brain_archived",
  // Phase 5 (contract PR 2, migrations 0019 to 0023)
  "never_load",
  "upload_closed",
  "parts_missing",
  "too_late",
  // Fixes after the review of 6 Dec: a part with no Content-Length (411); a stored company card that fails its schema (409).
  "length_required",
  "card_unreadable",
  // Phase 6 (contract PR 3)
  "too_many_fixes",
  "storage_full",
  // Contract PR 4 (C13): a room report whose facts are no longer room-safe (W6 need 6); a guest who asks too often (S4 need 2).
  "room_report_stale",
  "too_many_requests",
  // Contract yes of 10 Dec, line 23 (migration 0040): a note to, or an end of, a job that has already ended.
  "job_ended",
  // Contract line C3 (migration 0043): refusals of an act on a fact, and of its Geri al.
  "own_fact",
  "in_queue",
  "not_live",
  "no_change",
  "not_undoable",
  // Contract line CA3 (10 Dec): "Tekrar dene" on a job that is not stuck, or whose open steps a runner holds.
  "not_stuck",
  "held",
  // "Bu mu?" (task R3.1, 0051): the door is not built here; another Brain has this domain.
  "identity_down",
  // R3.2: GET /api/research/plan when config/research.yaml is not given to this service.
  "research_down",
  "domain_taken",
  // U2.1: a Brain's copy could not be made (no copy store, or the store failed). Nothing was kept, and no danger act
  // that needed it started ("Yedek alınamadı; işlem başlamadı.").
  "copy_failed",
  // S4.1: a danger act's typed name is not the Brain's name; nothing was asked.
  "wrong_name",
  // S4.1: a founder confirms their own danger request; nobody confirms their own act.
  "own_request",
  // C2.2 (0063): a founder's invitation refused (only a founder is told these; the Sahip's door answers 201).
  "already_member",
  "not_a_customer",
  "brain_closed",
  "already_invited",
  // C2.3 (plan 5, lead's yes of 11 Dec): every seat of the package is taken; `seats` comes with it. Both doors.
  "no_seat",
  // S6.1 (Alt gruplar in Alanlar): a merge refused. The pair was answered "Farklı" (or a merge of it undone) before; the
  // two are in two sections, or of two kinds; neither is a subgroup at the Brain's line (never two candidates).
  "refused_pair",
  "other_section",
  "other_kind",
  "no_subgroup",
  // Task F11.3 (gap 4 of the F10 card, migration 0087): a share link named with its right code that has closed (revoked,
  // past its end, or of an archived or deleted Brain). 410, "Bu bağlantı artık açık değil."
  "link_closed",
  // A customer's cases (24 Dec): a file or a new case that was not taken; `lines` says why, in the words of the commands. 422.
  "refused",
] as const;
export const apiError = z.object({
  error: z.enum(API_ERROR_CODES),
  message: z.string().optional(),
});
export type ApiError = z.infer<typeof apiError>;

const day = z.iso.date();
const moment = z.iso.datetime({ offset: true });

export const apiPerson = person.pick({ id: true, name: true, email: true, role: true });

/** Where the screen goes right after signing out, or null. Never another site. */
export const signOutReply = z.object({ next: z.string().startsWith("/").nullable() });

/** A slug is safe inside an address: small letters, digits, single dashes between them. */
export const slug = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  .max(80);

/** The one Brain of kind "own", for Home, or null when there is none. */
export const meReply = z.object({
  person: apiPerson,
  own_brain: z.object({ slug, name: z.string() }).nullable(),
});

/** Contract line F3.2: draft ("taslak"), open ("açık") and ended ("bitti"). "son gün" is the screen's work from expires_at. */
export const SHARE_STATES = ["draft", "open", "ended"] as const;

export const brainCard = brain
  .pick({ id: true, kind: true, name: true, state: true, sector: true, phase: true, life: true })
  .extend({
    slug,
    next_meeting: day.nullable(),
    claims: z.number().int().nonnegative(),
    gaps: z.number().int().nonnegative(),
    updated_at: moment,
    // Contract PR 3, change 17: the Brain's switch that holds back level 3 text. Sent by the switch's job.
    hold_level3: z.boolean().optional(),
    // Contract PR 3 (A3): the number the Map's `total.holes` gives, worked out the same way. Sent by the job that builds the read.
    holes: z.number().int().min(0).optional(),
    // Contract line C1 (10 Dec 2026), for Beyinler. All optional; sent by GET /api/brains.
    /** Files in the Brain's drops, in any state: the sum of its drops' `files` counts. */
    files: z.number().int().min(0).optional(),
    /** Open Bekleyen items of the Brain (`queue:open`), the count GET /api/queue gives for it. */
    waiting: z.number().int().min(0).optional(),
    /**
     * The first gate item of the Brain's phase not ticked yet, who owes it and since when (the Brain's newest tick, untick
     * or move, or when it was made). Null for our own Brain, a Brain with no phase, P5, and a gate all ticked.
     */
    next_step: z
      .object({ item: z.string(), owner: z.enum(GATE_OWNERS), since: moment })
      .nullable()
      .optional(),
    /** Contract line F3.6: the Brain's open clash items (`queue:open:clash`), the count GET /api/queue?state=open&kind=clash totals. */
    clashes: z.number().int().min(0).optional(),
    /** Contract line F3.6: jobs started today (Istanbul day) and what its steps cost today; `usd` null for a role that sees no money. */
    today: z
      .object({ jobs: z.number().int().min(0), usd: z.number().min(0).nullable() })
      .optional(),
    /** The health word and the rule that gave it (page 7). Null until the health rules are written. */
    health: z
      .object({ word: z.enum(HEALTH_WORDS), rule: z.string() })
      .nullable()
      .optional(),
    /**
     * Contract list 7, line 16, optional: for a Brain marked for deletion (life `to_be_deleted`), the first day the
     * hand erase may run (`brain.delete_after`) and who asked and when (its newest erase request not cancelled). Null
     * otherwise. No code marks a Brain for deletion yet, so both are null until then.
     */
    delete_after: day.nullable().optional(),
    delete_asked: z
      .object({ by: z.object({ id: z.guid(), name: z.string() }), at: moment })
      .nullable()
      .optional(),
    /**
     * Contract line F3.2: null when the Brain is not public, else its share state (api.md). Public is a Dış Beyin
     * (phase P0 or P1) with a room edition or a share link. Sent by GET /api/brains and GET /api/brains/:slug.
     */
    share: z
      .object({
        state: z.enum(SHARE_STATES),
        link_id: z.guid().nullable(),
        expires_at: moment.nullable(),
        opens: z.number().int().min(0),
        last_opened_at: moment.nullable(),
      })
      .nullable()
      .optional(),
    /**
     * Contract line F3.1 (13 Dec 2026), migration 0077: the Brain's colour square, one of the six data colours. Null
     * for our own Brain. Stored, so it never changes when the list changes. Sent by GET /api/brains and
     * GET /api/brains/:slug (and every other reply that carries a card).
     */
    color: z.enum(DATA_COLORS).nullable().optional(),
  });
export type BrainCard = z.infer<typeof brainCard>;

export const brainsReply = z.object({ brains: z.array(brainCard) });

// `color` is the Brain's own colour or its kind's (0039): a token name such as data-2. Read as text, so a screen
// built before 0039 and its samples still read.
export const sectionCount = section
  .pick({ code: true, name: true, us_only: true, pos: true })
  .extend({ color: z.string(), claims: z.number().int().nonnegative() });

export const brainReply = z.object({
  brain: brainCard,
  summary: z.string().nullable(),
  sections: z.array(sectionCount),
});

/** The states a new Brain may start in, by kind. "ours" is never one: the seed makes our own Brain. */
export const NEW_BRAIN_STATES = {
  company: ["target", "prospect", "customer"],
  sector: ["sector"],
} as const;

/** A web host as a Brain's identity keeps it (0051): small letters, no scheme, no "www.". */
export const domain = z
  .string()
  .max(253)
  .regex(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/)
  .refine((d) => !d.startsWith("www."), { message: "a domain has no www." });

/**
 * The identity a person confirmed at "Bu mu?" (0051, task R3.1), sent with a new company Brain. `legal_read_at` is the
 * address the legal name was read on; `legal_outside` the host of a page outside the site that writes the same name.
 */
export const brainIdentity = z
  .object({
    domain,
    legal_name: z.string().trim().min(1).max(300).nullable(),
    legal_read_at: z
      .string()
      .max(600)
      .regex(/^https?:\/\//)
      .nullable(),
    legal_outside: domain.nullable(),
    unit: z.enum(BRAIN_UNITS),
    since: day.nullable(),
  })
  .refine((i) => (i.legal_name === null) === (i.legal_read_at === null), {
    message: "a legal name says where it was read",
    path: ["legal_read_at"],
  })
  .refine((i) => i.legal_outside === null || i.legal_name !== null, {
    message: "only a legal name is confirmed outside",
    path: ["legal_outside"],
  });
export type BrainIdentity = z.infer<typeof brainIdentity>;

export const newBrain = z
  .object({
    name: z.string().trim().min(1).max(120),
    kind: z.enum(["company", "sector"]),
    state: brain.shape.state.optional(),
    sector: z.string().trim().min(1).max(80).optional(),
    // 0051: a company Brain made through "Bu mu?" carries the identity the person confirmed.
    identity: brainIdentity.optional(),
  })
  .refine(
    (b) =>
      b.state === undefined || (NEW_BRAIN_STATES[b.kind] as readonly string[]).includes(b.state),
    { message: "this kind of Brain cannot start in that state", path: ["state"] },
  )
  .refine((b) => b.identity === undefined || b.kind === "company", {
    message: "only a company Brain has an identity",
    path: ["identity"],
  });
export const newBrainReply = z.object({ brain: brainCard });

/**
 * "Bu mu?" (task R3.1): a name, a site, or both. The service reads the site (and at most three found by the name),
 * runs at most one web search, and calls no model.
 */
export const identityBody = z
  .object({
    name: z.string().trim().max(120).optional(),
    site: z.string().trim().max(300).optional(),
  })
  .refine((b) => (b.name ?? "") !== "" || (b.site ?? "") !== "", {
    message: "a name or a site",
    path: ["name"],
  });

/** One company "Bu mu?" shows. Text read from the web is data, cut to length. */
export const identityCandidate = z.object({
  domain,
  /** The address that was read: https://<domain>/ or where it led. */
  address: z.string().max(600),
  /** The site's title. */
  title: z.string().max(200).nullable(),
  /** The name the site gives itself (og:site_name, the organisation's name), else null. */
  name: z.string().max(200).nullable(),
  /** The sector, from config/identity.yaml's words, else null. */
  sector: z.string().max(80).nullable(),
  /** The letter mark: one capital letter. Never a picture from the site. */
  letter: z.string().min(1).max(2),
  /** The legal name with where it was read and the host outside the site that writes it too (null: none). */
  legal: z
    .object({
      name: z.string().max(300),
      read_at: z.string().max(600),
      outside: domain.nullable(),
    })
    .nullable(),
  /** The newest date the site shows: a dated line, or the copyright year (how "year"). */
  fresh: z.object({ date: day, how: z.enum(["date", "year"]) }).nullable(),
  /** "this company since", as read on the site (a founding year is its 1 January), else null. */
  since: day.nullable(),
  /** The site reads as a brand, a franchisor or a group: "Hangi birim?" is asked. */
  units: z.boolean(),
  /** The name typed is on the site (title, name, legal name or domain). */
  named: z.boolean(),
  /** A Brain already has this domain. */
  brain: z.object({ slug, name: z.string() }).nullable(),
});
export type IdentityCandidate = z.infer<typeof identityCandidate>;

/**
 * "one": the site given carries the name (or no name was given). "some": up to three to pick from. "none": bulunamadı.
 * `searched`: a web search was made (it costs `search_usd`, null for a role that may not see money).
 */
export const identityReply = z.object({
  found: z.enum(["one", "some", "none"]),
  candidates: z.array(identityCandidate).max(3),
  searched: z.boolean(),
  search_usd: z.number().nonnegative().nullable(),
});
export type IdentityReply = z.infer<typeof identityReply>;

/**
 * One run_step row as JSON: without the kept request and reply and without the call's id, plus
 * whose Brain it is.
 * "seq" is the step's number in the order steps were written. The screen keeps the highest
 * it has shown and drops a step it already has: the service sends a short overlap again,
 * because a step can be written late (see docs/contracts/events.md).
 */
export const liveStep = runStep
  .omit({ message: true, at: true, cost_usd: true, seq: true, call_id: true, reason: true })
  .extend({
    // Contract PR 2 (0019): the code the screens show for a stop (Sorunlar). Optional: the service sends it from the job that
    // next touches live.ts (B1b), so a step without it still parses.
    reason: z.enum(REASON_CODES).nullable().optional(),
    seq: z.number().int().positive(),
    at: moment,
    // Contract PR 4 (C13): null for a role that may not see money (api.md, money rule C10).
    cost_usd: z.number().nonnegative().nullable(),
    brain_slug: z.string().nullable(),
    brain_name: z.string().nullable(),
    // Contract PR 4 (C13): the file the step worked on, only when its level is at most the reader's; optional.
    file: z.object({ id: z.guid(), name: z.string() }).nullable().optional(),
    // The 1-hour cache writes. The access service sends it from task A1c on; until then it may
    // be left out, and the screen takes a missing one as empty.
    tokens_cache_write_1h: z.number().int().nullable().optional(),
    // Contract line F3.7: the step's job (its task's root_id) with the worker and kind of the job's first task; null
    // when the step has no task or the task has no root. Optional: an older answer still parses.
    job: z.object({ id: z.guid(), worker: z.string(), kind: z.string() }).nullable().optional(),
  });
/**
 * The cursor is text the screen only sends back and never reads (events.md, "Live"). "reset" true: the steps
 * are the latest ones, as with no cursor, and the screen replaces its whole list with them.
 */
export const liveReply = z.object({
  steps: z.array(liveStep),
  cursor: z.string(),
  reset: z.boolean(),
});
/**
 * The cursors the service takes: "<seq>.<count>.<task_id>.<n>" as it makes them, or digits only from an
 * older screen. The screen sends back only what it got, and asks with none when it holds anything else.
 */
export const LIVE_CURSOR =
  /^(?:[0-9]{1,18}|[0-9]{1,18}\.[0-9]{1,4}\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[0-9]{1,9})$/;

/**
 * The month's money for the top bar. "month" is the month the caps count, as YYYY-MM.
 * "spent_usd" is the sum of run_step.cost_usd of the steps written in it, never task.spent_usd
 * or task.held_usd (events.md, "Money", rule 7). "cap_usd" is the budget row "month", or null.
 */
export const monthReply = z.object({
  month: z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/),
  spent_usd: z.number().nonnegative(),
  cap_usd: z.number().nonnegative().nullable(),
  /**
   * Contract list 7, line 3, optional: dollars spent today (the steps since 00:00 Europe/Istanbul, the day
   * GET /api/live/today counts). Null for a role that may not see money.
   */
  today_usd: z.number().nonnegative().nullable().optional(),
});
export type MonthReply = z.infer<typeof monthReply>;

// ---------- Phase 2: Ask (migration 0013) ----------

const id = z.guid();
const who = z.object({ id, name: z.string() });
const count = z.number().int().min(0);
const turnNumber = z.number().int().min(1);
const choiceNumber = z.number().int().min(0).max(ASK_BACK_MAX_CHOICES);

export const askBody = z.object({
  question: z.string().trim().min(1).max(2000),
  conversation_id: id.optional(),
});
export const askReply = z.object({
  task_id: id,
  answer_id: id,
  conversation_id: id,
  turn: turnNumber,
});

/** From task.state. "stopped" is a task the money wrapper refused (a cap), never a person's stop. */
export const ANSWER_STATES = ["working", "ready", "failed", "stopped"] as const;

export const markView = z.object({
  id,
  kind: z.enum(MARK_KINDS),
  reason: z.enum(FLAG_REASONS).nullable(),
  answer_id: id.nullable(),
  claim_id: id.nullable(),
  by: who,
  at: moment,
  undone_at: moment.nullable(),
});

export const askBackView = z.object({
  question: z.string(),
  // 0 ("hepsi") to 5
  choices: z
    .array(z.object({ n: choiceNumber, label: z.string(), thing_id: id.nullable() }))
    .max(ASK_BACK_MAX_CHOICES + 1),
  picked: choiceNumber.nullable(),
  picked_at: moment.nullable(),
  /** Not tapped, and still the conversation's newest turn. */
  open: z.boolean(),
});

/** Where an answer source's date comes from (contract line F7.1). */
export const SOURCE_DATE_BASES = ["stated", "file"] as const;

/** [1] to [n] under an answer. */
export const answerSource = z.object({
  n: z.number().int().min(1),
  record_id: id,
  passage_id: id.nullable(),
  title: z.string(),
  kind: z.enum(RECORD_KINDS),
  quote: z.string().nullable(),
  /**
   * Contract line F7.1: where the passage stands in its paper ("s. 4", "s. 4-5"), from `passage.page` and
   * `page_last`; null when the paper has no pages (a web page, a typed note). `page_last` only when it runs on.
   */
  page: z.number().int().min(1).nullable().optional(),
  page_last: z.number().int().min(1).nullable().optional(),
  /**
   * Contract line F7.1: the paper's date. `stated` is the date the paper gives itself (`record.doc_date`);
   * `file` is the file's own date (`record.file_date`, a day in Europe/Istanbul) when it states none. Null when
   * neither is known; never the day we fetched or kept it.
   */
  date: day.nullable().optional(),
  date_basis: z.enum(SOURCE_DATE_BASES).nullable().optional(),
});

export const answerReply = z.object({
  answer: z.object({
    id,
    task_id: id,
    conversation_id: id.nullable(),
    turn: turnNumber.nullable(),
    question: z.string(),
    asked_by: who.nullable(),
    asked_at: moment,
    state: z.enum(ANSWER_STATES),
    known: z.array(
      z.object({
        n: count,
        sentence: z.string(),
        facts: z.array(id),
        sources: z.array(z.number().int().min(1)),
      }),
    ),
    thinking: z.array(z.string()),
    unchecked: z.array(z.string()),
    found: z.boolean(),
    sources: z.array(answerSource),
    ms_total: count.nullable(),
    oldest_fact: day.nullable(),
    level: z.number().int().min(1).max(4),
    seen: count,
    used: count,
    searched: count.nullable(),
    cost_usd: z.number().nonnegative(),
    from_kept: z.boolean(),
    kept: markView.nullable(),
    /** Worked out from claim.retired_at. */
    changed_at: moment.nullable(),
    /** The flags that stand. */
    flags: z.array(markView),
    /** Set when this turn asks back. */
    ask_back: askBackView.nullable(),
  }),
});

export const askStep = liveStep.pick({
  n: true,
  verb: true,
  target: true,
  state: true,
  model: true,
  ms: true,
  cost_usd: true,
  error: true,
  at: true,
});
export const stepsReply = z.object({ state: z.enum(TASK_STATES), steps: z.array(askStep) });

/** A tap on a question back: 0 is "hepsi", 1 to 5 a choice. The tap only stores the choice. */
export const pickBody = z.object({ n: choiceNumber });
export const pickReply = z.object({ ask_back: askBackView });

export const markBody = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("keep"), answer_id: id }),
  z
    .object({
      kind: z.literal("flag"),
      reason: z.enum(FLAG_REASONS),
      answer_id: id.optional(),
      claim_id: id.optional(),
    })
    .refine((b) => b.answer_id !== undefined || b.claim_id !== undefined, {
      message: "a flag names an answer, a fact, or both",
    }),
]);
export const markReply = z.object({ mark: markView });

export const conversationLine = z.object({
  id,
  day,
  started_at: moment,
  last_at: moment,
  turns: turnNumber,
  /** Never null since B-S4: only your own conversations are listed. Nullable so old clients do not break. */
  title: z.string().nullable(),
  mine: z.boolean(),
});
export const conversationsReply = z.object({
  conversations: z.array(conversationLine),
  next: moment.nullable(),
  total: count,
});

/** One turn in a list. Only turns are ever listed. */
export const turnLine = z.object({
  answer_id: id,
  conversation_id: id,
  turn: turnNumber,
  /** Never null since B-S4: only turns of your own conversations are read. Nullable so old clients do not break. */
  question: z.string().nullable(),
  asked_at: moment,
  state: z.enum(ANSWER_STATES),
  known: count,
  thinking: count,
  kept: z.boolean(),
  flagged: z.boolean(),
  changed: z.boolean(),
  asked_back: z.boolean(),
});
export const turnsReply = z.object({
  conversation: conversationLine,
  turns: z.array(turnLine),
  older: count,
});
export const answersReply = z.object({ answers: z.array(turnLine), next: moment.nullable() });
export const ANSWER_FILTERS = ["kept", "flagged", "thinking"] as const;

export const STARTER_FROM = [
  "most_used",
  "newest_source",
  "clash",
  "newest_gap",
  "most_checked",
] as const;
export const starter = z.object({
  text: z.string(),
  from: z.enum(STARTER_FROM),
  ref: z.object({ kind: z.enum(["thing", "record", "claim"]), id }),
});
export const startersReply = z.object({ starters: z.array(starter).max(5), empty: z.boolean() });

/** The frame's count line. */
export const countsReply = z.object({
  facts: count,
  checked: count,
  in_clash: count,
  latest_at: moment.nullable(),
  // Contract PR 3, change 7: the Brain's spot checks decided right and wrong (`tally_sum` `spot:right`, `spot:wrong`). Sent by the job that next touches GET counts.
  spot_right: count.optional(),
  spot_wrong: count.optional(),
});
/** "bugün N satır": the day in Europe/Istanbul, and the steps written since it began. */
export const todayReply = z.object({ day, lines: count });
/**
 * Contract list 7, line 1, GET /api/live/since-yesterday (Dünden beri): for each Brain with a Geçmiş line since
 * yesterday 00:00 Istanbul (`from`), and for the house (brain null), how many lines of each kind, and its three newest
 * lines, newest first. The screen words a line as Geçmiş does (kind, act, who, target). No cost here: no money in it.
 */
export const sinceYesterdayLine = z.object({
  at: moment,
  kind: z.enum(HISTORY_KINDS),
  act: z.string(),
  person: z.object({ id: z.guid(), name: z.string() }).nullable(),
  worker: z.string().nullable(),
  target: z.string().nullable(),
  /** A section's change: the section's name as the Brain shows it now (its letter is `target`). Null otherwise. */
  target_name: z.string().nullable().optional(),
  result: z.enum(RUN_STEP_STATES),
});
export const sinceYesterdayReply = z.object({
  from: moment,
  brains: z.array(
    z.object({
      brain: z.object({ id: z.guid(), slug, name: z.string() }).nullable(),
      lines: count,
      kinds: z.partialRecord(z.enum(HISTORY_KINDS), count),
      newest: z.array(sinceYesterdayLine).max(3),
      /**
       * Task F11.3 (gap 7 of the F10 card): the Brain's share links since `from`: page opens, guest questions and the
       * newest of either. Left out when there was neither. A Brain with only these is listed too (`lines` 0).
       */
      share: z.object({ opens: count, questions: count, last_at: moment }).optional(),
      /**
       * Task E4 (sheet 09), optional: files read since `from` that have live facts and no open question, newest
       * first, at most five: the Dünden beri line "<title> okundu · <live> bilgi canlı". A Brain with only these is
       * listed too (`lines` 0). `at` is when the file's first fact was written.
       */
      files: z
        .array(z.object({ record_id: z.guid(), title: z.string(), live: count, at: moment }))
        .max(5)
        .optional(),
    }),
  ),
});
export type SinceYesterdayReply = z.infer<typeof sinceYesterdayReply>;

// ---------- Phase 3: the Map and the frame (migration 0015) ----------

/** Where a company stands with us. Screen: P0 Bulundu ... P5 Çalışıyor. Our own Brain has null. */
export const phase = z.enum(PHASES);

/** GET /api/brains/:slug/map: areas, things as hubs, ties between things, and holes. Ids, names and counts only. */
export const mapReply = z.object({
  brain: z.object({
    slug,
    name: z.string(),
    kind: brain.shape.kind,
    phase: phase.nullable(),
  }),
  sections: z.array(
    section.pick({ code: true, name: true, pos: true, us_only: true }).extend({
      color: z.string(), // a token name since 0039, as in sectionCount

      claims: count,
      holes: count,
      // Contract PR 3 (A1, the Map at scale): every thing of the section that is not merged, listed or not, and what the
      // `per_area` cap left out of `things`. Optional: sent by the job that builds the read.
      things: count.optional(),
      rest: z.object({ things: count, claims: count }).optional(),
    }),
  ),
  things: z.array(
    z.object({
      id,
      name: z.string(),
      section_code: z.string(),
      kind: z.string(),
      claims: count,
      latest_at: moment.nullable(),
      // Contract line C2 (10 Dec 2026), optional: its live facts whose trust is checked or confirmed (the Güven view).
      checked: count.optional(),
    }),
  ),
  ties: z.array(z.object({ a: id, b: id, n: count.min(1) }).refine((t) => t.a < t.b)),
  holes: z.array(
    z.object({ section_code: z.string(), question_code: z.string(), label: z.string() }),
  ),
  // Contract PR 3 (A1): ties with an end left out of `things`, summed. `a` is the listed end, or `rest:<code>` when both
  // ends are left out; `section_code` is the left-out end's section. `total.ties` counts every tie, listed or not.
  rest_ties: z
    .array(
      z.object({
        a: z.union([id, z.string().regex(/^rest:[A-Za-z0-9_-]+$/)]),
        section_code: z.string(),
        n: count.min(1),
      }),
    )
    .optional(),
  total: z.object({ claims: count, ties: count, holes: count }),
});
export type MapReply = z.infer<typeof mapReply>;

/** Screen: Bulundu, Bizden, Onaylı. */
export const FIELD_STATES = ["found", "ours", "confirmed"] as const;
export const fieldState = z.enum(FIELD_STATES);
export type FieldState = z.infer<typeof fieldState>;
export const cardField = z.object({
  label: z.string(),
  value: z.string().nullable(),
  state: fieldState.nullable(),
  /** Contract PR 4 (C13, W6 need 1): the facts the value rests on, at most 5, written by research-close. Optional. */
  claims: z.array(id).max(5).optional(),
  /**
   * R4.2 (0071): on the card read only, never stored. For a value that holds a number and rests on facts: whom its
   * fact is about and the day it was true (YYYY-MM-DD). Such a value is shown only with both; without, it reads null.
   */
  scope: z.enum(CLAIM_SCOPES).optional(),
  as_of: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});
export type CardField = z.infer<typeof cardField>;
/** Screen: Kim, Biçim, Ne yapar, Nasıl çalışır. Research standard section 7. */
export const CARD_GROUPS = ["who", "shape", "what", "run"] as const;

/** The company card, as kept in brain.card. "for_us" is shown in the Biz view only. */
export const companyCard = z.object({
  title: z.string().nullable(),
  tags: z.array(z.string()),
  /**
   * Contract line F7.5 (0085): the tags a person added by hand, as written (each is in `tags` too). A research close
   * never drops one. Missing on a card no person has tagged. Never on a share link's card.
   */
  tags_ours: z.array(z.string()).optional(),
  /**
   * Contract line F7.5: the tags a person removed, case folded (tr-TR), the newest CARD_TAGS_GONE_MAX. A research close
   * never adds one again; a person may. Never on a share link's card.
   */
  tags_gone: z.array(z.string()).optional(),
  groups: z.array(z.object({ key: z.enum(CARD_GROUPS), fields: z.array(cardField) })),
  voice: cardField.nullable(),
  for_us: z.array(z.object({ label: z.string(), value: z.string() })),
});
export type CompanyCard = z.infer<typeof companyCard>;

/** GET /api/brains/:slug/card. */
export const cardReply = z.object({ phase: phase.nullable(), card: companyCard.nullable() });
export type CardReply = z.infer<typeof cardReply>;

/** Contract line F5.8: a hand-edited label or value, trimmed, of 1 to `max` characters, no control character. */
const cardText = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    // biome-ignore lint/suspicious/noControlCharactersInRegex: a text with a control character is refused
    .regex(/^[^\u0000-\u001f\u007f]*$/);
/**
 * Contract line F5.8 (his yes of 13 Dec 2026, 9:27 PM). PUT /api/brains/:slug/card/field: one field of the card set by
 * a person. `value: null` removes a field a person wrote; a found field may only be overwritten. `state` is ignored
 * for for_us, `label` for voice (it keeps its own).
 */
export const cardFieldBody = z
  .object({
    group: z.enum(CARD_FIELD_GROUPS),
    label: cardText(CARD_LABEL_MAX),
    value: cardText(CARD_VALUE_MAX).nullable(),
    state: z.enum(["ours", "confirmed"]),
  })
  .strict();
export const cardFieldReply = z.object({ card: companyCard });
/**
 * Contract line F7.5 (item 17 of the card of 14 Dec 2026, his "Yes to the six"; migration 0085). PUT
 * /api/brains/:slug/card/tag: a person adds a tag to the card or removes one, whoever wrote it. The reply is
 * cardFieldReply's.
 */
export const cardTagBody = z
  .object({ tag: cardText(CARD_TAG_MAX), op: z.enum(["add", "remove"]) })
  .strict();
/** Contract line F5.8. GET card/history: a person's edits of the card, newest first. */
export const cardEditView = z.object({
  at: moment,
  by: z.object({ id, name: z.string().nullable() }),
  group: z.enum(CARD_EDIT_GROUPS),
  label: z.string(),
  before: z.record(z.string(), z.unknown()).nullable(),
  after: z.record(z.string(), z.unknown()).nullable(),
});
export const cardHistoryReply = z.object({ edits: z.array(cardEditView).max(CARD_HISTORY_MAX) });

export type MarkView = z.infer<typeof markView>;
export type AskBackView = z.infer<typeof askBackView>;
export type ConversationLine = z.infer<typeof conversationLine>;
export type TurnLine = z.infer<typeof turnLine>;
export type AnswerState = (typeof ANSWER_STATES)[number];

// ---------- Phase 4: v1 (migrations 0016 to 0018) ----------
// The calls of the v1 contracts C2 to C12. docs/contracts/api.md, "Phase 4: v1", says what each answers and refuses.
// Money fields are null for any role but founder and engineer (C10), and for every share link.

/** An amount of money in dollars, or null when the asker's role may not see money. */
const money = z.number().nonnegative().nullable();

// C2. One file per call: these are the fields of the multipart body, besides the file itself.
export const uploadFields = z.object({
  batch_id: id,
  path: z.string().max(1000),
  /** The file's own modification time, in milliseconds since 1970: it feeds record.file_date. */
  last_modified: z.number().int().nonnegative(),
  doc_kind: z.literal("transcript").optional(),
  /** Contract PR 2 (0023): this file is a new version of that record. After it is read, the Reader proposes a `replace_file` set. */
  replaces: id.optional(),
});
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
export const uploadReply = z.union([
  z.object({ id, state: z.enum(RECORD_STATES) }),
  z.object({ skipped: z.literal("seen") }),
]);
// Dosyalar (contract lines D-F1 to D-F9; api.md, "Dosyalar"). A file's reading level and its marks.
/** D-F8. Screen words: Listelendi, Aranabilir, Okunuyor, Okundu. Worked out from the record's passages and its Reader task. */
export const FILE_READ_LEVELS = ["listed", "searchable", "reading", "read"] as const;
export type FileReadLevel = (typeof FILE_READ_LEVELS)[number];
/** D-F6. The marks of a file. The first three are a fault (Sorun); the last three a warning (Uyarı). */
export const FILE_HEALTH = [
  "failed",
  "needs_ocr",
  "partial",
  "no_facts",
  "no_date",
  "pii",
] as const;
export const FILE_FAULTS = ["failed", "needs_ocr", "partial"] as const;
/** The pages a `partial` mark lists at most. */
export const FILE_HEALTH_PAGES_MAX = 50;
/** D-F6. One mark. `pages` only on `partial`: the pages that were not read, at most 50. */
export const fileHealth = z.object({
  code: z.enum(FILE_HEALTH),
  pages: z.array(z.number().int().min(1)).max(FILE_HEALTH_PAGES_MAX).optional(),
});
export type FileHealth = z.infer<typeof fileHealth>;
/** One line of a drop. Screen words: Geldi, Okundu, Ayrıldı, Anlaşıldı. */
export const fileLine = z.object({
  id,
  name: z.string(),
  state: z.enum(RECORD_STATES),
  doc_kind: z.string().nullable(),
  claims: count,
  needs_you: z.boolean(),
  // Contract PR 2 (0022). Optional: a reply of PR 135 still parses.
  /** The upload of this file, when it has one (a drop made before F1 has none). */
  upload_id: id.optional(),
  /** A REASON_CODES code: the upload's when it was refused, `seen` (contract PR 3) for a file the Brain already had, else the record's `meta.reason`. */
  reason: z.enum(REASON_CODES).optional(),
  /** One line on what the file holds, written after it is read. */
  summary: z.string().max(240).optional(),
  bytes: z.number().int().min(0).optional(),
  pages: z.number().int().min(0).optional(),
  // Contract PR 4 (C13, SL1b): the record's level and who set it (`record.sorted_by`, null while unsorted). Optional.
  level: z.number().int().min(1).max(4).optional(),
  level_by: z.enum(["rule", "model", "hand"]).nullable().optional(),
  /** Contract line F5.3: the distinct areas of the file's live facts, most facts first, then code. Empty when it gave none. */
  sections: z.array(z.string()).optional(),
  // Dosyalar (D-F1, D-F6, D-F8), sent by GET files/tree and GET files/search. Optional: GET files?batch= does not send them.
  /** The folder the file stands in: '' at the top. */
  path: z.string().max(1000).optional(),
  mime: z.string().nullable().optional(),
  created_at: moment.optional(),
  /** Who added it, or null (a file a worker kept). A customer's face names our people "newworker". */
  created_by: who.nullable().optional(),
  /** Its live links (live facts of kind `relation` written from it). */
  links: count.optional(),
  health: z.array(fileHealth).optional(),
  /** D-F8. Named `read_level` because `level` is the file's sensitivity (contract PR 4, SL1b). */
  read_level: z.enum(FILE_READ_LEVELS).optional(),
});
/** Contract PR 4 (C13, SL1b): POST files/:id/level. A person sets a file's level; the reply says it is theirs. */
export const fileLevelBody = z.object({ level: z.number().int().min(1).max(4) });
export const fileLevelReply = z.object({
  level: z.number().int().min(1).max(4),
  level_by: z.literal("hand"),
});
/** `next` is the cursor of the next page of lines, or left out on the last page. */
export const filesReply = z.object({ files: z.array(fileLine), next: z.string().optional() });

// C3. The sheets behind a dot.
/** A cursor is text the screen only sends back and never reads. */
export const OPAQUE_CURSOR = /^[A-Za-z0-9_.~-]{1,200}$/;
const cursor = z.string().regex(OPAQUE_CURSOR);
/** The spans of personal data in one passage: `[{ kind, start, end }]`, offsets into the passage's `body`. */
export const piiSpans = z.array(piiSpan).max(500);
const claimRef = z.object({
  id,
  kind: z.enum(CLAIM_KINDS),
  short: z.string(),
  trust: z.enum(CLAIM_TRUST),
});
const sourceRef = z.object({ id, title: z.string(), kind: z.enum(RECORD_KINDS) });

/** The latest report of a scope, as the sheets and the Reports call give it. */
export const reportView = z.object({
  id,
  scope: z.enum(REPORT_SCOPES),
  scope_key: z.string(),
  edition: z.number().int().min(1),
  room: z.boolean(),
  frozen: z.boolean(),
  written_at: moment,
  written_by: z.string(),
  /** The old form, or since D-R1 (0090) the sheet (`form: "sheet"`): tell them apart with isReportSheet. */
  body: z.union([reportBody, reportSheet]),
  /** P.1 (0062): the Brain's number of a whole-Brain report (R-0001), else null. Optional: older readers omit it. */
  number: z.number().int().min(1).nullable().optional(),
  /** P.1 (0062): REPORT_KINDS of a whole-Brain report, else null. */
  kind: z.enum(REPORT_KINDS).nullable().optional(),
  /** D-R2 (0090): the topic key of a sheet, null for the old form. Optional: older readers omit it. */
  topic: z.string().regex(REPORT_TOPIC_PATTERN).nullable().optional(),
});
export type ReportView = z.infer<typeof reportView>;
export const reportEdition = z.object({
  id,
  edition: z.number().int().min(1),
  room: z.boolean(),
  frozen: z.boolean(),
  written_at: moment,
  written_by: z.string(),
});
export const reportsReply = z.object({
  latest: reportView.nullable(),
  editions: z.array(reportEdition),
});
export const reportReply = z.object({ report: reportView });
/**
 * P.1: one line of Raporlar, every whole-Brain report of a Brain. `title` is the report's lead line (at most
 * REPORT_TITLE_MAX characters). `pdf` (P.3, 0065) is the address of its printed file once the worker loop kept it
 * (`printed_at` set), else null; `printing` is true while a frozen report waits for its file ("PDF hazırlanıyor").
 */
export const reportListLine = z.object({
  id,
  number: z.number().int().min(1),
  kind: z.enum(REPORT_KINDS),
  written_at: moment,
  title: z.string().max(REPORT_TITLE_MAX),
  frozen: z.boolean(),
  pdf: z.string().nullable(),
  printing: z.boolean(),
  /** D-R2 (0090): the topic key of a sheet, null for the old form. */
  topic: z.string().regex(REPORT_TOPIC_PATTERN).nullable(),
  /**
   * D-R2 (0090): a sheet's headline on one line, cut as `title` is (REPORT_TITLE_MAX, "…"); null for the old form. A
   * customer's is empty when it rests on a fact only we see, as `title` is.
   */
  headline: z.string().max(REPORT_TITLE_MAX).nullable(),
});
export type ReportListLine = z.infer<typeof reportListLine>;
/** How a Brain was made, which names its first report: by a research round, or from a customer's files. */
export const BRAIN_MADE = ["research", "files"] as const;
/**
 * P.1: `GET reports` with no scope. Newest first, at most REPORT_LIST_MAX. `made` names the first report ("İlk
 * araştırma raporu" or "İlk okuma raporu"): `research` once a research round was ever started in the Brain.
 */
export const reportListReply = z.object({
  reports: z.array(reportListLine).max(REPORT_LIST_MAX),
  made: z.enum(BRAIN_MADE),
});
export type ReportListReply = z.infer<typeof reportListReply>;
export const reportAsk = z.object({
  scope: z.enum(REPORT_SCOPES),
  key: z.string().max(200).optional(),
});

export const thingSheet = z.object({
  thing: z.object({
    id,
    name: z.string(),
    type_key: z.string().nullable(),
    type_label: z.string().nullable(),
    section_code: z.string(),
    kind: z.enum(THING_KINDS),
  }),
  claims: z.array(claimRef).max(THING_SHEET_CLAIMS),
  /** Contract PR 3, change 6: the cursor for `GET things/:id/claims`, or null when the first page held every live fact. Sent by the job that builds the paging. */
  claims_next: cursor.nullable().optional(),
  ties: z.array(
    z.object({ claim_id: id, relation: z.string(), other: z.object({ id, name: z.string() }) }),
  ),
  open_questions: z.array(z.object({ question_code: z.string(), label: z.string() })),
  report: reportView.nullable(),
});
export const claimSheet = z.object({
  claim: z.object({
    id,
    kind: z.enum(CLAIM_KINDS),
    short: z.string(),
    body: z.string(),
    state: z.enum(CLAIM_STATES),
    trust: z.enum(CLAIM_TRUST),
    /** Contract PR 4 (C13): when the Brain learned it. Optional. */
    created_at: moment.optional(),
    // Contract PR 3, change 5 (and A2): all optional, sent by the job that next touches sheets.ts.
    /** Where the fact came from; `hand` is a person's fix, shown as "Elle düzeltildi". */
    origin: z.enum(CLAIM_ORIGINS).optional(),
    /** The fact this one stands in for, or null. */
    replaces: id.nullable().optional(),
    /** The newest fact whose `replaces` is this one (read through `claim_replaced_by`, change 6), or null. */
    replaced_by: id.nullable().optional(),
    /** The thing it is about, or null. */
    about: z.object({ id, name: z.string() }).nullable().optional(),
    section_code: z.string(),
    true_from: day.nullable(),
    true_to: day.nullable(),
    quote: z.string().nullable(),
    passage: z
      .object({
        id,
        page: z.number().int().nullable(),
        /** Contract PR 2 (0022): the last page a passage that runs onto later pages reaches. */
        page_last: z.number().int().nullable().optional(),
        body: z.string(),
        context: z.string().nullable(),
        /** Contract PR 3, change 5: spans of personal data, offsets into `body`. A passage with a span is level 3 or more. */
        pii: piiSpans.optional(),
      })
      .nullable(),
    source: sourceRef.nullable(),
    check_verdict: z.enum(["holds", "broken", "not_sure"]).nullable(),
    marks: count,
    /** C3: true when the asker wrote this fact, so Onayla is not offered (it would answer 409 own_fact; Yanlış stays open to the writer). Optional. */
    mine: z.boolean().optional(),
  }),
});
export const recordSheet = z.object({
  record: z.object({
    id,
    title: z.string(),
    kind: z.enum(RECORD_KINDS),
    state: z.enum(RECORD_STATES),
    url: z.string().nullable(),
    path: z.string().nullable(),
    doc_date: day.nullable(),
    claims: z.array(claimRef),
    pages: z.array(
      z.object({
        page: z.number().int().nullable(),
        /** Contract PR 2 (0022): the last page of a passage that runs onto later pages. */
        page_last: z.number().int().nullable().optional(),
        text: z.string(),
        /** Contract PR 3, change 5: spans of personal data, offsets into this page's `text`. */
        pii: piiSpans.optional(),
      }),
    ),
    /** Contract PR 3, change 6: the cursor for `GET records/:id/pages`, or null when the first page held every passage. Sent by the job that builds the paging. */
    pages_next: cursor.nullable().optional(),
  }),
});
/** POST claims/:id/replace. */
export const replaceBody = z
  .object({
    body: z.string().trim().min(1).max(4000),
    short: z.string().trim().min(1).max(48).optional(),
    true_from: day.optional(),
    true_to: day.optional(),
  })
  .refine((b) => !b.true_from || !b.true_to || b.true_to >= b.true_from, {
    message: "true_to is before true_from",
  });
export const replaceReply = z.object({ claim: claimRef.extend({ replaces: id }) });

// C5. A research round.
export const RESEARCH_DEPTHS = ["light", "standard", "deep"] as const;
export const researchDepth = z.enum(RESEARCH_DEPTHS);
/**
 * A question a round may ask, by its key: a question's code ("B3"), or "gap-" and eight hex signs for a gap the Brain
 * left open (task R3.2). How many a depth asks is in config/research.yaml, read through GET /api/research/plan.
 */
export const questionKey = z.string().regex(/^([A-Z][0-9]{1,3}|gap-[0-9a-f]{8})$/);
export const researchBody = z
  .object({
    depth: researchDepth,
    note: z.string().trim().min(1).max(20000).optional(),
    card: z.record(z.string(), z.string().nullable()).optional(),
    make_deck: z.boolean().optional(),
    // R3.2: the questions the person left ticked on the plan line. Given, the round asks only these.
    only: z.array(questionKey).min(1).max(100).optional(),
  })
  .refine((b) => !b.make_deck || b.depth !== "light", {
    message: "a deck needs the standard or the deep round",
  });
/** What a round's parent task holds. Ids only (rule 8): the note is a record. */
export const researchInput = z.object({
  depth: researchDepth,
  note_record_id: id.nullable(),
  make_deck: z.boolean(),
  /** R3.2: the ticked questions, when the person unticked any. */
  only: z.array(questionKey).max(100).optional(),
});
/**
 * R3.2, GET /api/research/plan?brain=<slug>: what each depth asks and may spend (config/research.yaml and the budget
 * rows run:<depth>, a cap that covers the whole round, its checks included), and the questions a round would take,
 * in its order: a Brain's own, or for a new company those of its kind. The screen draws the plan line from it.
 */
export const researchPlanDepth = z.object({
  questions: count,
  passes: z.number().int().positive(),
  cap_usd: z.number().nonnegative(),
});
export const researchPlanReply = z.object({
  depths: z.object({
    light: researchPlanDepth,
    standard: researchPlanDepth,
    deep: researchPlanDepth,
  }),
  questions: z
    .array(
      z.object({
        key: questionKey,
        area: z.string(),
        area_name: z.string(),
        text: z.string(),
      }),
    )
    .max(100),
});
export type ResearchPlanReply = z.infer<typeof researchPlanReply>;
/**
 * Contract list 7, line 2, GET /api/suggestions (Önerilen): at most a few next steps, read only, for founders and
 * engineers (each carries a cost). `kind`: round (a research round of `depth`), card (a round of `depth` to fill the
 * company card's unknown fields, `fields` of them), reread (`files` files that could not be read). `cost_usd` is the
 * depth's cap for a round or a card (`cost_kind` "at_most": the screen says "en fazla 12 $"), or for a reread the files
 * times the Brain's mean read step (`cost_kind` "about"); null when the Brain has no read step yet.
 */
export const SUGGESTION_KINDS = ["round", "card", "reread"] as const;
export const suggestionLine = z.object({
  kind: z.enum(SUGGESTION_KINDS),
  brain: z.object({ id, slug, name: z.string() }),
  title: z.string(),
  depth: researchDepth.nullable(),
  open_questions: count,
  fields: count.nullable(),
  files: count.nullable(),
  cost_usd: z.number().nonnegative().nullable(),
  cost_kind: z.enum(["at_most", "about"]).nullable(),
});
export type SuggestionLine = z.infer<typeof suggestionLine>;
export const suggestionsReply = z.object({ lines: z.array(suggestionLine).max(10) });
export type SuggestionsReply = z.infer<typeof suggestionsReply>;
export const taskStarted = z.object({ task_id: id });
/** Contract PR 4 (C13, W5C): POST research answers 202 and says whether a round of the Brain was already open. */
export const researchStarted = taskStarted.extend({ already_open: z.boolean().optional() });
export const researchRound = z.object({
  task_id: id,
  depth: researchDepth,
  state: z.enum(TASK_STATES),
  started_at: moment,
  questions_asked: count,
  questions_answered: count,
  pages_read: count,
  new_claims: count,
  gaps_left: count,
  /**
   * R4.2 (0071, list 3 line 8): of the questions the round ended without, how many were looked for and not there
   * ("bakıldı, yok") and how many a place refused ("engellendi"). Zeros until the round ends. Optional.
   */
  looked_none: count.optional(),
  looked_blocked: count.optional(),
  make_deck: z.boolean(),
  cost_usd: money,
  /** Contract PR 4 (C13, W6 need 4): the round's close, when it has one. Optional. */
  close: z
    .object({ state: z.enum(TASK_STATES), report_id: id.nullable() })
    .nullable()
    .optional(),
});
export const researchReply = z.object({ rounds: z.array(researchRound) });

// R2.1 (contract list 5, L1 to L7; migration 0068): one research round as it runs. GET
// /api/brains/:slug/research/:id/live?after=<cursor>, asked every 2 s by the Brain's Map page. Not in FACE: a
// customer's session gets 403. Money (cost and cap) only to roles that see money, else null.
/** L1: the round's steps, in their order (Liste, Ara, Oku, Yaz, Birleştir, Denetle). */
export const ROUND_STEPS = ["list", "search", "read", "write", "merge", "check"] as const;
/** L2: what a round that has not started waits for. */
export const ROUND_WAITS = ["worker", "queue", "cap", "person", "model"] as const;
/** L4: a site's state: being read, done, blocked (every page failed or was refused), looked and nothing there. */
export const ROUND_SITE_STATES = ["reading", "done", "blocked", "none"] as const;
/** Text read from the web (a host, an address) is cut to this many characters in this read. */
export const ROUND_TEXT_CUT = 80;
/** The most events one answer holds. */
export const ROUND_EVENTS_MOST = 200;
const webText = z.string().max(ROUND_TEXT_CUT);
export const roundLive = z.object({
  task_id: id,
  depth: researchDepth,
  state: z.enum(TASK_STATES),
  started_at: moment,
  /** L1: the step running now; null before the round starts and after it ends. */
  step: z.enum(ROUND_STEPS).nullable(),
  /** L1: the pass and how many the depth allows ("tur 2 / 3"); 0 before the first pass. */
  pass: count,
  passes: count,
  /** L2: why a round that has not started waits, and since when. `stuck` past twice the normal wait. */
  waits: z
    .object({
      reason: z.enum(ROUND_WAITS),
      ahead: count.nullable(),
      next_start: moment.nullable(),
      since: moment,
      stuck: z.boolean(),
    })
    .nullable(),
  /** L3: what is read now (step read or write): host, the address after the host, and which page of that site. */
  now: z.object({ host: webText, address: webText, page: count }).nullable(),
  /**
   * L4, L7: counts from the tables, never held back. Facts the second reader threw out are not counted. Contract list
   * X5: `passed` and `thrown`, the facts Denetle let stand and threw out (round events passed and thrown).
   */
  counts: z.object({
    sites: count,
    pages: count,
    facts: count,
    links: count,
    passed: count.optional(),
    thrown: count.optional(),
  }),
  /** L6: the money against the cap. Null for a role that sees no money. */
  cost_usd: money,
  cap_usd: money,
});
export const roundSite = z.object({
  host: webText,
  pages: count,
  facts: count,
  state: z.enum(ROUND_SITE_STATES),
  last_read_at: moment.nullable(),
});
/**
 * L5: one event, in the order written. A fact names its topic, area and question (when it answers one) and its host; a
 * topic its area and name; a link its two topics; passed and thrown their fact. Ids from the sealed tables, read with
 * the Brain named; a fact or topic that is gone since is left out.
 */
export const roundEventLine = z.object({
  seq: z.string().regex(/^[0-9]+$/),
  at: moment,
  kind: z.enum(ROUND_EVENT_KINDS),
  claim_id: id.nullable(),
  topic_id: id.nullable(),
  to_topic_id: id.nullable(),
  area: z.string().nullable(),
  question: z.string().nullable(),
  host: webText.nullable(),
  name: webText.nullable(),
});
export const roundLiveReply = z.object({
  round: roundLive,
  /** L4: newest read first; the one being read on top. */
  sites: z.array(roundSite),
  events: z.array(roundEventLine).max(ROUND_EVENTS_MOST),
  /** Text the screen only sends back. */
  cursor: z.string(),
  /** The cursor's event is gone (a restore): the screen draws what stands and goes on from `cursor`. */
  reset: z.boolean(),
  /**
   * Task F11.7 (gap 7 of the F10 card), only with ?open=1: the questions of the round's newest pass that nothing has
   * closed yet ("AÇIK KALAN 3 SORU"), in the pass's order, each as the plan line names it. Empty before the first pass.
   */
  open_questions: z
    .array(
      z.object({ key: questionKey, area: z.string(), area_name: z.string(), text: z.string() }),
    )
    .max(100)
    .optional(),
});

// C6. Teams and their window.
export const teamLine = z.object({
  key: z.string(),
  mark: z.string().length(2),
  name: z.string(),
  working: count,
  waiting_for_person: count,
  stopped: count,
  // Contract PR 3 (A3): `working` keeps its meaning for old screens. `running`: tasks in the state `running` whose lease
  // has not run out (a runner holds them). `queued`: tasks `queued` or `waiting` with no open item, not held.
  // Then the rail says "N çalışıyor · M sırada". Optional: sent by the job that builds the read.
  running: count.optional(),
  queued: count.optional(),
});
export const teamsReply = z.object({ teams: z.array(teamLine) });
/**
 * Contract line CA1: one team of a Brain (GET /api/brains/:slug/teams). `starts` is the team's starts_on, as
 * config/teams.yaml writes it: the jobs the team can start. `open_jobs`: this Brain's open jobs whose first task's
 * worker is one of the team's steps.
 */
/** 0053 (A1.3): a team paused in a Brain ("Duraklatıldı"): the one line of reason, who paused it and when. */
export const teamPauseView = z.object({
  reason: z.string(),
  by: z.object({ id, name: z.string() }),
  at: moment,
});
/**
 * Contract list 6, A2-R1: one step of a team's flow, as config/teams.yaml writes it, for the team page's Akış.
 * `next` null: the next step in the list (the last has none). `planned`: its worker has no card yet. `service`:
 * the record service does it. `limit` is one number, or one for each research depth.
 */
export const teamStepView = z.object({
  id: z.string(),
  worker: z.string(),
  planned: z.boolean(),
  service: z.literal("record").nullable(),
  next: z.object({ to: z.string(), when: z.string().nullable() }).nullable(),
  loop: z
    .object({
      to: z.string(),
      when: z.string(),
      limit: z.union([
        z.number().int().positive(),
        z.object({
          light: z.number().int().positive(),
          standard: z.number().int().positive(),
          deep: z.number().int().positive(),
        }),
      ]),
    })
    .nullable(),
  branch: z.object({ team: z.string(), when: z.string() }).nullable(),
  gate: z.object({ item: z.string(), label: z.string() }).nullable(),
  /**
   * Contract line F7.3, optional: the agent's name on the team's road ("Okuyucu") and one sentence on what the step
   * does in this team, both in plain Turkish from config/teams.yaml; null when the file gives none.
   */
  name: z.string().nullable().optional(),
  line: z.string().nullable().optional(),
});
export const brainTeamLine = z.object({
  key: z.string(),
  mark: z.string().length(2),
  name: z.string(),
  starts: z.array(z.string()),
  open_jobs: count,
  /** A2-R1, optional: the team's one line on what it does (config/teams.yaml `line`); null when the file has none. */
  line: z.string().nullable().optional(),
  /** A2-R1, optional: the team's steps in file order. */
  steps: z.array(teamStepView).optional(),
  /** A2-R1, optional: how many of this team's jobs in this Brain wait for a person now. */
  waiting: count.optional(),
  /** A2-R1, optional: the job that has waited for a person longest, and since when; null when none waits. */
  oldest_waiting: z.object({ job_id: id, since: moment }).nullable().optional(),
  /** A2-R1, optional: when this team's newest job in this Brain started; null when it has none. */
  last_job_at: moment.nullable().optional(),
  /** 0053 (A1.3), optional: set while the team is paused in this Brain; null when it runs. */
  paused: teamPauseView.nullable().optional(),
  /**
   * F5.9, optional: how long one of this team's jobs takes, from its done jobs of the last 90 days in every Brain
   * (median, rounded up to a whole minute, at least 1; `jobs` is how many it came from). Null with fewer than 5.
   */
  takes: z
    .object({ minutes: z.number().int().min(1), jobs: z.number().int().min(5) })
    .nullable()
    .optional(),
});
/** 0053 (A1.3): POST /api/brains/:slug/teams/:team/pause asks one line of reason. */
export const teamPauseBody = z.object({
  reason: z.string().trim().min(1).max(TEAM_PAUSE_REASON_MAX),
});
/** 0053: the team's state in the Brain after pause or resume. */
export const teamPauseReply = z.object({ paused: teamPauseView.nullable() });
export const brainTeamsReply = z.object({ teams: z.array(brainTeamLine) });
export const taskLine = z.object({
  id,
  worker: z.string(),
  kind: z.enum(TASK_KINDS),
  state: z.enum(TASK_STATES),
  brain: z.object({ slug, name: z.string() }).nullable(),
  started_at: moment,
  ended_at: moment.nullable(),
  cost_usd: money,
});
export const teamTasksReply = z.object({ tasks: z.array(taskLine), next: moment.nullable() });

// Jobs (contract yes of 10 Dec, lines 22 and 23; migration 0040). A job is a first task and every task below it.
/**
 * Where a job stands, worked out from its steps: `person` when a step waits for a person, else `running` when a step
 * is held by a runner, else `queued` while a step is queued or waiting for its money; once nothing is open, the first
 * task's own state (`done`, `failed` or `stopped`).
 */
export const JOB_STATES = ["queued", "running", "person", "done", "failed", "stopped"] as const;
/** The most steps one job read returns, first made first. `more` says there were more. */
export const JOB_STEPS_MAX = 500;
export const JOB_NOTE_MAX = 2000;
/** The most notes one job keeps; the next is refused (409 too_many_requests). */
export const JOB_NOTES_MAX = 50;
export const jobWait = z.object({
  step_id: id,
  reason: z.enum(TASK_WAIT_REASONS),
  since: moment,
  until: moment,
  item_id: id.nullable(),
});
/**
 * A1.2: why an open job does not run now, in one word, and since when. `person`: a step waits for a person (`wait`
 * says on what). `money`: a follow-up waits for its money (task state `waiting`, never a person). The loop's own wait
 * notes on the step (run_step note, verb `skipped`): `model_down` no model, `cap` the money cap, `no_room` the month
 * has no room, `held_back` the Brain holds level 3 back, `paused` its worker or team is paused. `later`: the step asked
 * to come back later (until `until`). `turn`: it is due and waits its turn in line.
 */
export const JOB_WHY_REASONS = [
  "person",
  "money",
  "model_down",
  "cap",
  "no_room",
  "held_back",
  "paused",
  "later",
  "turn",
] as const;
/**
 * A1.2: the step an open job waits on (the one that has waited longest), why, since when it waits (its wait began, or
 * its last log line that was not a wait note) and, for `person` and `later`, until when.
 */
export const jobWhy = z.object({
  step_id: id,
  reason: z.enum(JOB_WHY_REASONS),
  since: moment,
  until: moment.nullable(),
});
/** Contract list 7, line 7: what a step's count counts: pages, facts or files. */
export const STEP_COUNT_UNITS = ["sayfa", "bilgi", "dosya"] as const;
export const jobStep = z.object({
  id,
  parent_id: id.nullable(),
  worker: z.string(),
  kind: z.enum(TASK_KINDS),
  state: z.enum(TASK_STATES),
  wait_reason: z.enum(TASK_WAIT_REASONS).nullable(),
  stop_reason: z.enum(TASK_STOP_REASONS).nullable(),
  started_at: moment,
  ended_at: moment.nullable(),
  /**
   * Its last log line: what it did last and when (run_step). Null before its first. Contract list 7, line 7, optional:
   * `count` and `unit` say how much the step did, only when its log holds a count (today the facts it wrote, unit
   * `bilgi`); absent otherwise, never guessed.
   */
  last: z
    .object({
      verb: z.string(),
      at: moment,
      count: count.optional(),
      unit: z.enum(STEP_COUNT_UNITS).optional(),
    })
    .nullable(),
  cost_usd: money,
});
export const jobNoteView = z.object({
  id,
  by: z.object({ id, name: z.string() }),
  body: z.string(),
  at: moment,
});
/**
 * Where an open job stands: its newest open step (`worker`, `state`), how many tasks of that worker in the job are
 * done of how many, and `since`: the last time the job moved (its newest log line or newest task). A job whose
 * `since` is old is stuck; the limit per step lives in config, the read only tells the truth. Null once it ended.
 */
export const jobAt = z.object({
  step_id: id,
  worker: z.string(),
  state: z.enum(TASK_STATES),
  since: moment,
  done: count,
  total: count,
});
/** 0042 (C6). What a job made: open it with GET batches/:id, GET reports/:id or the output's read. */
export const jobResult = z.object({ kind: z.enum(JOB_RESULT_KINDS), id });
/**
 * 0042 (C6). Where an upload job's drop stands, from its counts (one keyed read): its files, how many are at rest,
 * how many wait for a person, how many had a problem (refused, failed, unreadable). Contract list 7, line 6: the facts
 * written from its files that are live (`facts:live`) and that wait in Bekleyen (`facts:proposed`); optional, so a
 * screen's older samples still read. The server always sends them.
 */
export const jobUpload = z.object({
  files: count,
  at_rest: count,
  needs_you: count,
  problems: count,
  facts_added: count.optional(),
  facts_waiting: count.optional(),
  /**
   * Contract line F3.4 (esad's yes of 13 Dec 2026, 2:32 PM), optional: `changed` (Değişen) is `change:updated`,
   * `unreadable` (Okunamayan) the review's kind `unread`, `links_added` ("yeni bağ") is `links:live`, and `steps` the
   * files at each of the four steps, Geldi · Okundu · Ayrıldı · Anlaşıldı (api.md, "An upload's result in numbers").
   */
  changed: count.optional(),
  unreadable: count.optional(),
  links_added: count.optional(),
  steps: z.object({ arrived: count, read: count, sorted: count, understood: count }).optional(),
});
/**
 * Contract list 7, line 8. What a job is about: `company` a research round's company (the Brain's legal name, else its
 * name), `meeting` or `file` the title of the record its first task names, `drop` a drop (`files` its file count).
 */
export const JOB_SUBJECT_KINDS = ["company", "meeting", "file", "drop"] as const;
export const jobSubject = z.object({
  kind: z.enum(JOB_SUBJECT_KINDS),
  /** The record's id for `meeting` and `file`; null for the rest. */
  id: id.nullable(),
  name: z.string().nullable(),
  files: count.nullable(),
});
export const jobView = z.object({
  id,
  worker: z.string(),
  kind: z.enum(TASK_KINDS),
  brain: z.object({ slug, name: z.string() }).nullable(),
  /** Who started it; null when it started by itself (a schedule or an event). */
  started_by: z.object({ id, name: z.string() }).nullable(),
  state: z.enum(JOB_STATES),
  /** The oldest step that waits for a person, when one does. */
  wait: jobWait.nullable(),
  /** A1.2, optional: why the job waits and since when, while it is open and no step of it runs; null otherwise. */
  why: jobWhy.nullable().optional(),
  /** Where it stands now; null once it ended. */
  at: jobAt.nullable(),
  stop_reason: z.enum(TASK_STOP_REASONS).nullable(),
  ended_by: z.object({ id, name: z.string() }).nullable(),
  started_at: moment,
  ended_at: moment.nullable(),
  cost_usd: money,
  /**
   * Contract line F7.2, optional: the one cap the money wrapper holds the whole job to, beside `cost_usd` ("0,77 / 2 $").
   * Only a research round has one: its root's `budget_usd`, set from its depth when it starts. Null for any other job
   * (each of its steps keeps its own cap) and for a role that may not see money.
   */
  cap_usd: money.optional(),
  steps: z.array(jobStep),
  more: z.boolean(),
  notes: z.array(jobNoteView),
  /** 0042 (C6), optional: what the job made, once known; null before. An upload job names its drop from the start. */
  result: jobResult.nullable().optional(),
  /** 0042 (C6), optional: only on an upload job, where its drop stands. */
  upload: jobUpload.optional(),
  /** Contract list 7, line 8, optional: what the job is about; null when its first task's input names nothing. */
  subject: jobSubject.nullable().optional(),
});
export const jobReply = z.object({ job: jobView });
/** GET /api/jobs: a job without its steps and notes. */
export const jobLine = jobView.omit({ steps: true, more: true, notes: true });
export const jobsReply = z.object({ jobs: z.array(jobLine) });
/**
 * Contract list 6, A2-R2: GET /api/brains/:slug/teams/:key/jobs, one team's jobs in one Brain (by the worker of each
 * job's first task), finished ones too, newest first. `next` and `next_id`: the `before` and `before_id` of the
 * next page (a job made in the same moment as the last one is on the next page), null at the end.
 */
export const teamJobsReply = z.object({
  jobs: z.array(jobLine),
  next: moment.nullable(),
  next_id: id.nullable(),
});
/**
 * Contract line F3.5 (his yes of 13 Dec 2026, 2:32 PM): what became of a team's finished work.
 * `fate` is what stored rows say: `approved` and `rejected` are a person's word on the job's gate (or an approved
 * output), `waiting` is a gate still open, `none` is no word from a person (also a gate that ran out). `corrected`
 * is in the list for the day a row keeps an edit; nothing stores one today, so it is never given.
 */
export const TEAM_OUTPUT_FATES = ["approved", "corrected", "rejected", "waiting", "none"] as const;
export const teamOutput = z.object({
  job_id: id,
  /** What the job made. `code` is R-0001 for a numbered report, null for an output (it has no number) and a drop. */
  result: z
    .object({
      kind: z.enum(JOB_RESULT_KINDS),
      id,
      code: z.string().nullable(),
      title: z.string().nullable(),
    })
    .nullable(),
  /** The job's subject, as `JobLine.subject`. */
  for: z.object({ kind: z.string(), name: z.string().nullable() }).nullable(),
  fate: z.enum(TEAM_OUTPUT_FATES),
  /** When the person decided; null while waiting, with no word, and for an output approved with no gate (no time kept). */
  decided_at: moment.nullable(),
  by: z.object({ id, name: z.string() }).nullable(),
  ended_at: moment.nullable(),
  /** Null for a role that may not see money. */
  cost_usd: z.number().nullable(),
});
export const teamOutputsReply = z.object({
  outputs: z.array(teamOutput),
  counts: z.object({
    jobs: count,
    approved: count,
    corrected: count,
    rejected: count,
    waiting: count,
  }),
  next: moment.nullable(),
  next_id: id.nullable(),
});
/** GET /api/queues: per worker, what waits and since when (only workers with something waiting). */
export const queueWait = z.object({
  worker: z.string(),
  queued: count,
  queued_since: moment.nullable(),
  money: count,
  money_since: moment.nullable(),
  person: count,
  person_since: moment.nullable(),
});
/**
 * Contract line S1.6 (13 Dec 2026): the strip's "iş sürüyor" and "sırada" count jobs, by root task, not tasks.
 * `running`: jobs with a step running now. `waiting`: jobs not running with a step queued and due or waiting for its
 * money; `waiting_since`: the oldest of those waits. A job that waits only for a person is in neither.
 */
export const queueJobs = z.object({
  running: count,
  waiting: count,
  waiting_since: moment.nullable(),
});
export const queuesReply = z.object({
  queues: z.array(queueWait),
  jobs: queueJobs,
  /** Contract line CA2: how many open jobs are stuck, by the rule "Tekrar dene" uses. Optional. */
  stuck: count.optional(),
});
export const jobNoteBody = z.object({ body: z.string().trim().min(1).max(JOB_NOTE_MAX) });
export const jobNoteReply = z.object({ note: jobNoteView });
/** POST /api/jobs/:id/end: how many of its steps it stopped. */
export const jobEndReply = z.object({
  job: z.object({ id, state: z.literal("stopped"), stopped: count }),
});
/** Contract line CA3. POST /api/jobs/:id/retry ("Tekrar dene"): how many of its steps went back in line. */
export const jobRetryReply = z.object({ job: z.object({ id, put_back: count }) });
export const traceStep = z.object({
  n: z.number().int().min(1),
  station: z.string(),
  verb: z.string(),
  state: z.enum(["ok", "failed", "skipped", "blocked"]),
  target: z.string().nullable(),
  ms: z.number().int().nonnegative().nullable(),
  claims: count,
  cost_usd: money,
  at: moment,
  // Contract PR 2 (0019): the code of a stop. Optional: B1b's trace job sends it.
  reason: z.enum(REASON_CODES).nullable().optional(),
});
export const taskTrace = z.object({
  task: z.object({
    id,
    worker: z.string(),
    kind: z.enum(TASK_KINDS),
    state: z.enum(TASK_STATES),
    handover: z.string().nullable(),
    brain: z.object({ slug, name: z.string() }).nullable(),
    steps: z.array(traceStep),
    /** Contract PR 2 (0023): the grade of a final output, sent by T7. */
    grade: z
      .object({
        total: z.number().min(0).max(1),
        passed: z.boolean(),
        scores: z.array(z.unknown()),
      })
      .nullable()
      .optional(),
  }),
});
export const teamMessageView = z.object({
  id,
  team: z.string(),
  /** Null when the team speaks. */
  by: who.nullable(),
  body: z.string(),
  task_id: id.nullable(),
  at: moment,
});
export const teamMessagesReply = z.object({
  messages: z.array(teamMessageView),
  next: moment.nullable(),
});
export const teamMessageBody = z.object({
  body: z.string().trim().min(1).max(2000),
  confirm: z.boolean().optional(),
});
/** A message that would start a task asks first, and shows the depth and the cap. */
export const teamMessageReply = z.union([
  z.object({ message: teamMessageView, task_id: id.optional() }),
  z.object({ confirm: z.object({ depth: researchDepth, cap_usd: money }) }),
]);
export const cardVersion = z.object({
  n: z.number().int().min(1),
  status: z.enum(WORKER_CARD_STATUSES),
  created_at: moment,
  created_by: who.nullable(),
  card: z.record(z.string(), z.unknown()),
});
export const cardsReply = z.object({ cards: z.array(cardVersion) });
/**
 * Contract list 6, A2-R3: GET /api/workers/:worker/card, the agent card of a step in plain fields, from the current
 * card: what it does, what it reads and writes, its cost cap per task (null for a role that does not see money), and
 * the tools it may use (its skills).
 */
export const agentCardReply = z.object({
  card: z.object({
    worker: z.string(),
    name: z.string(),
    does: z.string(),
    reads: z.array(z.string()),
    writes: z.array(z.string()),
    cap_usd: money,
    tools: z.array(z.string()),
  }),
});
export const newCardBody = z.object({ card: z.record(z.string(), z.unknown()) });
export const testBody = z.object({ card_n: z.number().int().min(1) });
export const pausedReply = z.object({ paused: z.boolean() });
export const analysisWeek = z.object({
  week: day, // the Monday that starts it
  runs: count,
  well: count,
  stops: z.array(z.object({ station: z.string(), reason: z.string(), n: count })),
  cost_usd: money,
  /** Contract PR 2 (0023): final outputs graded that week, and how many passed. Sent by T7. */
  graded: count.optional(),
  passed: count.optional(),
});
export const analysisReply = z.object({ weeks: z.array(analysisWeek) });
export const ANALYSIS_WEEKS_MAX = 52;

// C7. Bekleyen.
/**
 * Contract line E4 (esad, 14 Dec 2026): what a file asks, one summary for a file. The Sorter's open items of a file
 * (kinds `approve` and `clash` with `payload.reasons`, and `score` spot checks) are no longer lines of their own in
 * GET /api/queue with no `kind`: they come as one `file` line per file. A decision is still made on each item.
 */
export const fileAsk = z.object({
  record_id: id,
  /** The file's folder path (`record.path`), or null. */
  folder: z.string().nullable(),
  /** The file's live facts. */
  live_facts: count,
  /** Open Sorter items of the file: waiting facts, clashes and spot checks. */
  questions: count,
  /** The waiting facts by their first reason; `low_confidence` also holds the old area reasons. */
  by_reason: z.object({
    clash: count,
    touches_confirmed: count,
    low_confidence: count,
    not_compared: count,
  }),
  /** Open spot checks (kind `score`). */
  spot_checks: count,
  /** The open item ids, oldest first, for the decision window. */
  item_ids: z.array(id),
  /** A dry count of "Hepsini onayla": waiting facts that would go live, and older live facts that would retire. */
  would: z.object({ live: count, retire: count }),
});
/** Contract line E4: an upload with questions in more than one file, one line that groups its file lines. */
export const uploadAsk = z.object({
  /** The batch id the files carry (`record.batch_id`). */
  id,
  /** When the upload was made (`batch.made_at`). */
  at: moment,
  /** Files of the upload that were read, and their live facts. */
  files: count,
  live_facts: count,
  /** The files that ask, each with its title. */
  rows: z.array(fileAsk.extend({ title: z.string() })).min(2),
});
export const QUEUE_LINE_KINDS = [...QUEUE_ITEM_KINDS, "file", "upload"] as const;
export const queueLine = z.object({
  id,
  kind: z.enum(QUEUE_LINE_KINDS),
  title: z.string(),
  state: z.enum(["open", "done", "dismissed"]),
  created_at: moment,
  brain: z.object({ slug, name: z.string() }).nullable(),
  points_at: z
    .object({
      type: z.enum([
        "claim",
        "record",
        "task",
        "report",
        "output",
        "brain_type",
        "worker_card",
        "thing_match",
        // Contract PR 2: a clash group (part 3) and a change set (part 6).
        "clash_group",
        "change_set",
      ]),
      id: z.string(),
    })
    .nullable(),
  // Contract PR 2 (part 3): the clash group a clash item belongs to. Optional: B8 sends it.
  group_id: id.nullable().optional(),
  // Contract PR 3, change 6 (and A2): a `clash` or `approve` item's older facts, copied from `payload.other_claim_ids` of the Sorter. Left out on other kinds.
  other_claim_ids: z.array(id).max(5).optional(),
  // Contract PR 4 (C13): what was packed into `title` with U+001F, as fields. Optional; `title` stays.
  // Each part is sent only when its level is at most the reader's (api.md, "Fields added"); else it is left out.
  headline: z.string().optional(),
  group: z.string().optional(),
  match: z
    .object({
      noun: z.string(),
      a: z.object({ name: z.string(), source: z.string().nullable() }),
      b: z.object({ name: z.string(), source: z.string().nullable() }),
    })
    .optional(),
  /** A1.1 (0049): on a `question` item, what the step asks (questionPayload). Left out on other kinds. */
  question: z
    .object({
      question: z.string(),
      choices: z.array(z.object({ key: z.string(), label: z.string() })),
      pick: z.string(),
      why: z.string(),
      chosen: z.string().nullable(),
    })
    .optional(),
  /**
   * A1.1: on a `spend` item, the cap that stopped the work, whether a new number lifts it (RAISABLE_CAPS) and how many
   * steps wait on it. Left out on other kinds. Contract list 7, line 5, optional: `cap_usd`, the cap in dollars, and
   * `spent_usd`, what was spent or held against it when the work stopped, as the money wrapper wrote them on the card;
   * null when the card holds none, and always null for a role that may not see money.
   */
  cap: z
    .object({
      cap: z.string().nullable(),
      raisable: z.boolean(),
      waiting: count,
      cap_usd: z.number().nonnegative().nullable().optional(),
      spent_usd: z.number().nonnegative().nullable().optional(),
      /**
       * Task F11.7 (gap 7 of the F10 card), optional: the job the cap stopped (the stopped task's `root_id`, or the task
       * itself when it is a first task), with its first task's worker and kind; null when the item points at no task.
       * The card reads the job's steps from GET jobs/:id and, for a research round (worker `research-plan`), "Tur 3 / 3",
       * the counts and the open questions from GET brains/:slug/research/:id/live?open=1.
       */
      job: z.object({ id, worker: z.string(), kind: z.string() }).nullable().optional(),
    })
    .optional(),
  /**
   * Contract list 7, line 4: on a `clash` item, its two sides: its own (new) fact first, then the first of its older
   * facts (`other_claim_ids`), each `{ body, source, at }`: the fact's text, the title of the file or page it rests on
   * (null when none), and when it was written. Left out on other kinds, and when either fact is not found.
   */
  sides: z
    .tuple([
      z.object({ body: z.string(), source: z.string().nullable(), at: moment }),
      z.object({ body: z.string(), source: z.string().nullable(), at: moment }),
    ])
    .optional(),
  /**
   * 0060 (contract list 7, line 14): on an `allowance` item, which share of the Brain's month allowance its spend
   * passed (80 or 100, in percent) and the month (its first day). No dollars here. Left out on other kinds.
   */
  allowance: z
    .object({
      level: z.union([z.literal(80), z.literal(100)]),
      month: day,
      /**
       * Task F11.3 (gap 8): the target of "Paket ve para'yı aç" read now, so the card and the window draw the month's bar
       * ("9,80 / 12 $"): the Brain's spend this month and its allowance (the package in force plus this month's lifts),
       * as GET package counts them. Only on an open line of the current month whose Brain has a package; null for a
       * role that may not see money. Optional.
       */
      spent_usd: z.number().nonnegative().nullable().optional(),
      allowance_usd: z.number().nonnegative().nullable().optional(),
    })
    .optional(),
  /**
   * 0072 (plan 6, S4.1b): on a `danger` item, the request that waits for a second founder: its act and who asked.
   * Left out on other kinds. Onayla and Reddet go to the danger routes with `request_id`.
   */
  danger: z
    .object({
      request_id: id,
      action: z.enum(DANGER_ACTIONS),
      asked_by: z.object({ id, name: z.string() }),
    })
    .optional(),
  /** 0072: on a `danger_day` item, the day the Brain's wait ended (`delete_after`). Left out on other kinds. */
  danger_day: day.optional(),
  /**
   * Task F11.3 (gap 5 of the F10 card): the team whose job asked (config/teams.yaml: the team whose first step is the
   * worker of the job's first task), as `{ key, name }`; null when the item names no job or the job is no team's.
   * Optional: old servers leave it out.
   */
  team: z.object({ key: z.string(), name: z.string() }).nullable().optional(),
  /**
   * F11.3 (gap 5): the area of the fact a line names (`points_at.type` claim), `{ code, name }`, the name the Brain gives
   * the section now. Left out on lines that name no fact.
   */
  area: z.object({ code: z.string(), name: z.string() }).optional(),
  /**
   * F11.3 (gap 6, SPEC F 2d): which approval an `approve` item is. `team_output`: a team's output waits at its gate
   * (payload `team_gate`; "Onay, ekip çıktısı"). `draft_brain`: a draft Brain's room edition waits before its link
   * (payload `report_id`, `points_at` the report; "Onay, taslak Beyin"). Left out on every other line.
   */
  approval: z.enum(["team_output", "draft_brain"]).optional(),
  /** Contract line E4: on a `file` line, what the file asks (`id` is the file's record id). Left out on other kinds. */
  file: fileAsk.optional(),
  /** Contract line E4: on an `upload` line, the upload and the files that ask (`id` is the batch id). */
  upload: uploadAsk.optional(),
  /**
   * Task F11.6 (gap 5 of the F10 card, the values of a question card): where in its team the step that asks stands,
   * "Toplantı ekibi · adım 3 / 5". `n` is the place of the asking task's worker among the steps of `team`
   * (config/teams.yaml), from 1; `m` the team's steps. Only on a `question` or `approve` line that names a team whose
   * steps hold that worker; left out otherwise. Optional.
   */
  step: z.object({ n: z.number().int().min(1), m: z.number().int().min(1) }).optional(),
  /**
   * Task F11.6 (gap 5): the four figures of "Onay, taslak Beyin", read from the room edition the item names: `facts`
   * the facts it cites ("125 Bilgi"), `topics` the things those facts are about ("20 Konu"), `unknowns` the questions of
   * the areas a share link may show that none of those facts answers ("35 Bilinmeyen"), and `number` the edition's
   * report number (R-0003). Only on an `approve` line with `approval` `draft_brain`. Optional.
   */
  draft: z
    .object({
      facts: z.number().int().min(0),
      topics: z.number().int().min(0),
      unknowns: z.number().int().min(0),
      number: z.number().int().min(1).nullable(),
    })
    .optional(),
});
/** Contract line E4: GET /api/queue/file/:record_id, the questions of one file, for the decision window. */
export const FILE_ASK_REASONS = [
  "clash",
  "touches_confirmed",
  "low_confidence",
  "spot_check",
] as const;
export const fileAskItem = z.object({
  /** The queue item id: the decision is made on it (POST /api/queue/:id/decide). */
  id,
  kind: z.enum(["approve", "clash", "score"]),
  reason: z.enum(FILE_ASK_REASONS),
  /** The new sentence (the waiting fact's body). */
  new: z.string(),
  /** The old sentence with its file and page, where there is one. */
  old: z
    .object({
      sentence: z.string(),
      file: z.string().nullable(),
      page: z.number().int().nullable(),
    })
    .nullable(),
  /** The agent's pick: the new sentence for a clash or a touch of a confirmed fact; none for a doubt or a spot check. */
  pick: z.enum(["old", "new"]).nullable(),
  /** The Checker's one line, on a doubt (`low_confidence`) and a spot check. */
  note: z.string().nullable(),
});
export const fileAskReply = z.object({
  record_id: id,
  title: z.string(),
  brain: z.object({ slug, name: z.string() }),
  items: z.array(fileAskItem),
});
/** Contract line E4: POST /api/queue/file/:record_id/decide ("Hepsini onayla"): what changed. */
export const fileDecideReply = z.object({
  decided: count,
  went_live: count,
  retired: count,
});
/** A1.1 (0049, R10): a choice's key: lower-case letters, digits and "_", 1 to 32. */
export const QUESTION_CHOICE_KEY = /^[a-z0-9_]{1,32}$/;
/** A1.1: the highest new cap a "spend" card takes, in dollars. */
export const SPEND_CAP_MAX_USD = 10_000;
const questionChoice = z.object({
  key: z.string().regex(QUESTION_CHOICE_KEY),
  label: z.string().trim().min(1).max(200),
});
/**
 * A1.1 (0049; R10, contract list 3 line 17): what a step asks a person, the payload of a `question` item. One shape: the
 * question, two to six choices (keys differ), the agent's pick among them and its reason. `chosen` is written once, by
 * the person's answer.
 */
export const questionPayload = z
  .object({
    question: z.string().trim().min(1).max(500),
    choices: z.array(questionChoice).min(2).max(6),
    pick: z.string().regex(QUESTION_CHOICE_KEY),
    why: z.string().trim().min(1).max(500),
    chosen: z.string().regex(QUESTION_CHOICE_KEY).optional(),
  })
  .superRefine((q, ctx) => {
    const keys = q.choices.map((c) => c.key);
    if (new Set(keys).size !== keys.length) {
      ctx.addIssue({ code: "custom", path: ["choices"], message: "two choices share a key" });
    }
    if (!keys.includes(q.pick)) {
      ctx.addIssue({
        code: "custom",
        path: ["pick"],
        message: "the pick is not one of the choices",
      });
    }
    if (q.chosen !== undefined && !keys.includes(q.chosen)) {
      ctx.addIssue({
        code: "custom",
        path: ["chosen"],
        message: "the choice is not one of the choices",
      });
    }
  });
export type QuestionPayload = z.infer<typeof questionPayload>;
/** Contract PR 4 (C13, R4): the payload of "Bu site bu şirketin mi?", an approve item on a record. */
export const siteItemPayload = z.object({ site: z.string().min(1).max(253) });
/** Contract PR 4 (C13, W6 need 6): the payload of a room report's approve item. */
export const roomReportPayload = z.object({ report_id: id });
/** Contract PR 4 (C13): GET find?q=&limit=8, for Git search. */
export const findReply = z.object({
  things: z.array(z.object({ id, name: z.string(), section_code: z.string() })).max(8),
  records: z.array(z.object({ id, title: z.string().nullable() })).max(8),
});
export const queueReply = z.object({
  items: z.array(queueLine),
  next: moment.nullable(),
  /** Contract PR 3, change 6: the open items the same query pages through, `before` left aside (api.md, C7). Sent by the queue job. */
  total: count.optional(),
  /** Contract line E4: the lines the screen counts. With no `kind` the Sorter's open items stand as one `file` line a file (one `upload` line for several files of one upload), so this is the open items less the Sorter's, plus those lines. With a `kind` it equals `total`. `total` stays the number of open items. */
  lines: count.optional(),
  /** Contract PR 2: the id of the last item, so a page never skips items that share a millisecond. Send it back as `before_id`. */
  next_id: id.nullable().optional(),
});
/** Every decision word a kind of item takes (DECISIONS_OF): approve, dismiss, keep_old, take_new, both_true, right, wrong. */
export const DECISION_WORDS = [
  ...new Set(Object.values(DECISIONS_OF).flatMap((words) => words as readonly string[])),
] as [string, ...string[]];
/**
 * The body of the decide call, before the kind of the item is known. Contract PR 2 adds `reason` (REJECT_REASONS, optional
 * here). `decideBodyFor` holds the rules that depend on the kind: the decisions it takes, and when a reason is needed.
 */
export const decideBody = z.object({
  decision: z.enum(DECISION_WORDS),
  reason: z.enum(REJECT_REASONS).optional(),
  note: z.string().trim().max(2000).optional(),
  /**
   * Contract PR 2 (0023). What the worker should have written, on `dismiss` of a waiting fact or `wrong` on a spot check: it makes a
   * gold case for the fact's worker in the same piece of work. Left out: the case says it should have written nothing.
   */
  fix: z
    .object({
      body: z.string().trim().min(1).max(4000),
      short: z.string().trim().min(1).max(48).optional(),
    })
    .optional(),
  /** A1.1 (0049): on a `question` item, the key of the choice the person picks (questionPayload.choices). */
  choice: z.string().regex(QUESTION_CHOICE_KEY).optional(),
  /**
   * A1.1: on `approve` of a `spend` item ("Sınırı yükselt"), the new cap in dollars. Needed when steps wait on the cap
   * (RAISABLE_CAPS), above the cap that stopped them; refused anywhere else.
   */
  cap_usd: z.number().positive().finite().max(SPEND_CAP_MAX_USD).optional(),
  /**
   * Task F11.2 (gap 9 of the F10 card, esad's "Yes, all nine", 14 Dec 2026): on `both_true` of a clash ("İkisi de
   * doğru"), the day the new fact is true from ("Yenisi hangi tarihten beri doğru?"). The new fact's `true_from`
   * becomes this day, `date_basis` `stated`. Refused on any other decision.
   */
  true_from: day.optional(),
});
/**
 * The decide body for one kind of item (api.md C7). `fact` is true for a waiting fact (kind `approve` with a claim: the
 * Sorter's item), the only `approve` item whose "dismiss" rejects a fact and so needs a reason. A decision the kind does not
 * take, a reason that is missing where it is needed, and a reason where none belongs are all refused (`400 bad_request`).
 */
export const decideBodyFor = (kind: QueueItemKind, fact = kind === "approve") =>
  decideBody.superRefine((body, ctx) => {
    const takes = DECISIONS_OF[kind] as readonly string[];
    if (!takes.includes(body.decision)) {
      ctx.addIssue({
        code: "custom",
        path: ["decision"],
        message: `a ${kind} item does not take ${body.decision}`,
      });
      return;
    }
    const needs =
      (kind === "score" && body.decision === "wrong") || (fact && body.decision === "dismiss");
    if (needs && body.reason === undefined) {
      ctx.addIssue({ code: "custom", path: ["reason"], message: "a reason is needed" });
    }
    if (!needs && body.reason !== undefined) {
      ctx.addIssue({ code: "custom", path: ["reason"], message: "a reason is not taken here" });
    }
    if (!needs && body.fix !== undefined) {
      ctx.addIssue({ code: "custom", path: ["fix"], message: "a fix is not taken here" });
    }
    if (kind === "question" && body.choice === undefined) {
      ctx.addIssue({ code: "custom", path: ["choice"], message: "a choice is needed" });
    }
    if (kind !== "question" && body.choice !== undefined) {
      ctx.addIssue({ code: "custom", path: ["choice"], message: "a choice is not taken here" });
    }
    if (body.cap_usd !== undefined && !(kind === "spend" && body.decision === "approve")) {
      ctx.addIssue({ code: "custom", path: ["cap_usd"], message: "a new cap is not taken here" });
    }
    if (body.true_from !== undefined && !(kind === "clash" && body.decision === "both_true")) {
      ctx.addIssue({
        code: "custom",
        path: ["true_from"],
        message: "a day is taken on both_true only",
      });
    }
  });
export const decideReply = z.object({ item: queueLine });

/**
 * Contract PR 2 (B3). What the Sorter keeps in `queue_item.payload` (data.md, "The Sorter's queue items"): ids and fixed
 * codes only, never a fact's words. A waiting fact's item (kind `clash` when "clash" is among the reasons, else `approve`).
 */
export const sortItemPayload = z.object({
  claim_id: id,
  record_id: id,
  task_id: id,
  reasons: z
    .array(z.enum(SORT_REASONS))
    .min(1)
    .max(SORT_REASONS.length)
    .refine((r) => new Set(r).size === r.length, { message: "a reason once" }),
  /** The older facts it clashes with, at most 5. */
  other_claim_ids: z.array(id).max(5),
  /** The area (section) code of the fact. */
  area: z.string().min(1).max(8),
});
/** A spot check (kind `score`): a live fact a person looks at, picked by the Sorter. */
export const spotCheckPayload = z.object({
  claim_id: id,
  record_id: id,
  batch_id: id,
  task_id: id,
  area: z.string().min(1).max(8),
});

/**
 * Counts kept by the database (contract PR 2, part 4). A summary of a batch is its `tally_sum` rows, read in one keyed
 * statement: at most TALLY_ROWS_MAX rows, whatever the drop's size. A Brain's read has no fixed cap (see TALLY_ROWS_MAX).
 * A key not listed is zero.
 */
export const tallyKey = z.string().regex(TALLY_KEY).max(80);
export const tallyRow = z.object({ key: tallyKey, n: z.number().int().min(0) });
/** The rows of one batch. */
export const tallyRows = z.array(tallyRow).max(TALLY_ROWS_MAX);

// C8. Toplantı.
export const meetingBody = z.object({
  title: z.string().trim().min(1).max(200),
  day,
  text: z.string().min(1).max(200000),
});
export const meetingReply = z.object({ task_id: id, record_id: id });

// C9. The deck, as Bekleyen and the Brain's page list it.
export const outputView = z.object({
  id,
  kind: z.literal("deck"),
  title: z.string(),
  version: z.number().int().min(1),
  state: z.enum(OUTPUT_STATES),
  created_at: moment,
});

// C11. The share link with a code, and the prospect's page.
/** A share code as the visitor types it: six letters or digits. The database keeps only its hash. */
export const shareCode = z.string().trim().min(4).max(64);
export const linkBody = z.object({
  report_id: id,
  sections: z
    .array(z.string().regex(/^[A-Z]$/))
    .min(1)
    .optional(),
  days: z.number().int().min(1).max(30).optional(),
  /** Contract line F5.5: "Kimin için", trimmed, 1 to 80 characters, no control character. Optional for old callers. */
  made_for: z.string().trim().pipe(shareLinkMadeFor).optional(),
});
export const linkView = z.object({
  id,
  report_id: id.nullable(),
  sections: z.array(z.string()),
  expires_at: moment,
  revoked_at: moment.nullable(),
  locked: z.boolean(),
  tries: count,
  /** Contract line F3.2: how many times the link was opened (rows of `share_open`), and the newest. Optional. */
  opens: count.optional(),
  last_opened_at: moment.nullable().optional(),
  /** Contract line F5.5: who the link was made for; null on links made before it. Optional. */
  made_for: z.string().nullable().optional(),
  /** Task F5.7: how many questions a prospect asked through the link (Paylaşım's "N soru"). Optional. */
  questions: count.optional(),
});
/** The code is shown once, here. */
export const linkReply = z.object({
  link: linkView,
  path: z.string().startsWith("/p/"),
  code: shareCode,
});
export const extendReply = z.object({ expires_at: moment });
/** Contract PR 4 (C13, S4 need 1): GET links, a Brain's links newest first, at most 20, no hashes; POST /api/links/:id/revoke. */
export const linksReply = z.object({ links: z.array(linkView).max(20) });
export const revokeReply = z.object({ link: linkView });
export const unlockBody = z.object({ code: shareCode });
export const unlockReply = z.object({ ok: z.literal(true) });
/**
 * Contract line F5.6 (his yes of 13 Dec 2026, 9:27 PM). POST /api/p/:token/seen with the code in X-Share-Code: one
 * part of the page stood in view, and for how long (seconds, up to a day). No other key is taken.
 */
export const shareSeenBody = z
  .object({ part: z.enum(SHARE_PARTS), seconds: z.number().int().min(0).max(86400).optional() })
  .strict();
/**
 * Contract line F5.6. GET /api/brains/:slug/links/seen: the Brain's last five openings across its links, newest first.
 * kind "open" is a page open (part null); kind "part" names the part and the seconds it stood in view (or null).
 */
export const shareSeenLine = z.object({
  at: moment,
  link_id: id,
  made_for: z.string().nullable(),
  /** Task F5.7 adds "question": a prospect asked through the link ("Sordu: …"); part and seconds are null. */
  kind: z.enum(["open", "part", "question"]),
  part: z.enum(SHARE_PARTS).nullable(),
  seconds: z.number().int().min(0).max(86400).nullable(),
  /** Task F5.7: the question's text, cut to 200 characters, on a line of kind "question" only. Optional. */
  question: z.string().max(200).optional(),
});
export const linksSeenReply = z.object({ seen: z.array(shareSeenLine).max(5) });
/** The card a share link shows: never "who", never "for_us" (share_card()). */
export const sharedCard = z.object({
  title: z.string().nullable(),
  tags: z.array(z.string()),
  groups: z.array(z.object({ key: z.enum(["shape", "what", "run"]), fields: z.array(cardField) })),
});
export const SHARE_CODE_HEADER = "x-share-code";
/** Task F5.7: POST /api/p/:token/ask with the code in X-Share-Code. One question, 1 to 500 characters after the trim. */
export const shareAskBody = z
  .object({ question: z.string().trim().min(1).max(SHARE_QUESTION_MAX) })
  .strict();
/** Task F5.7: the question is written; its answer is read at GET /api/p/:token/ask/:id. */
/**
 * Task F11.3 (gap 3 of the F10 card): Beyne sor on a link, as the guest reads it. `on`: the link takes questions (a link
 * made before 0083 does not: no bar). `cap`: how many questions a link of its Brain may ask. `left`: how many this link
 * has left ("Kalan soru 17"); 0 once its questions or its money are spent, or when it takes none.
 */
export const shareAskState = z.object({
  on: z.boolean(),
  cap: z.number().int().min(0),
  left: z.number().int().min(0),
});
/** Task F11.3: `left` after this question (optional for old screens). */
export const shareAskReply = z.object({ id, left: z.number().int().min(0).optional() });
/**
 * Task F5.7: GET /api/p/:token/ask/:id, a question this link asked. When done: whether it was found, the Known
 * sentences, each with the facts it names that the link reads, and those facts (`sources`). Nothing else: no passage,
 * no quote, no cost.
 */
export const shareAnswerReply = z.object({
  id,
  state: z.enum(SHARE_ANSWER_STATES),
  found: z.boolean().nullable(),
  known: z.array(
    z.object({ n: z.number().int().min(0), sentence: z.string(), facts: z.array(id) }),
  ),
  sources: z.array(id),
});
/**
 * Task F5.7: a Brain's caps for every one of its share links (`questions`, `usd`), and what all its guest questions
 * may spend in a calendar month, UTC (`month_usd`). The dollars are null for a role that does not see money.
 */
export const guestCapsReply = z.object({
  questions: z.number().int().min(0).max(GUEST_QUESTIONS_MAX),
  usd: z.number().min(0).max(GUEST_USD_MAX).nullable(),
  month_usd: z.number().min(0).max(GUEST_MONTH_USD_MAX).nullable(),
});
/** Whole cents: a float such as 1.15 is 114.99999999999999 cents, so the test allows a hair of float error. */
const wholeCents = (v: number) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6;
/** Task F5.7: PUT brains/:slug/guest-caps (founders). Dollars with at most two decimals. */
export const guestCapsBody = z
  .object({
    questions: z.number().int().min(0).max(GUEST_QUESTIONS_MAX),
    usd: z.number().min(0).max(GUEST_USD_MAX).refine(wholeCents, "at most two decimals"),
    month_usd: z
      .number()
      .min(0)
      .max(GUEST_MONTH_USD_MAX)
      .refine(wholeCents, "at most two decimals"),
  })
  .strict();
/** GET /api/p/:token/page: the link's own frozen room edition, a Map read made for the link, and the trimmed card. */
export const prospectPage = z.object({
  report: z
    .object({ id, edition: z.number().int().min(1), written_at: moment, body: reportBody })
    .nullable(),
  map: mapReply,
  card: sharedCard.nullable(),
  // Contract PR 4 (C13, S4 needs 4 and 5). Optional. expires_at is read by the guest through share_expires_at() (0031).
  expires_at: moment.optional(),
  questions: z
    .array(z.object({ code: z.string(), body: z.string() }))
    .max(50)
    .optional(),
  /** Task F11.3 (gap 3): the link's questions when the page opens (share_ask_state(), 0087). Optional. */
  ask: shareAskState.optional(),
});
/** Contract PR 4 (C13, S4 need 6): GET /api/p/:token/claims/:id, a fact of the link's report opened by its guest. */
export const sharedClaimReply = z.object({
  short: z.string(),
  body: z.string(),
  record: z
    .object({ title: z.string().nullable(), url: z.string().nullable(), doc_date: day.nullable() })
    .nullable(),
});

// C12. Archive a Brain.
export const archiveReply = z.object({ brain: brainCard });

// Plan 3, task U2.1 (migration 0064): a Brain's copies, for the danger zone's Kopyala level. Founders only, never a
// customer (not in FACE). No name, no content: when, why, who made it, the size, the rows, until when it is kept.
export const copyLine = z.object({
  id: z.guid(),
  made_at: moment,
  why: z.enum(COPY_WHY),
  made_by: z.object({ id: z.guid(), name: z.string() }).nullable(),
  bytes: z.number().int().nonnegative(),
  rows: z.number().int().nonnegative(),
  kept_until: day,
});
export type CopyLine = z.infer<typeof copyLine>;
/** GET /api/brains/:slug/copies. `store`: false when this service has no copy store (no copy can be made). */
export const copiesReply = z.object({ copies: z.array(copyLine).max(50), store: z.boolean() });
/** POST /api/brains/:slug/copies: "Şimdi yedek al". */
export const copyMadeReply = z.object({ copy: copyLine });

// Plan 6, task S4.1: the danger request, one way for every Yok et act (api.md, "The danger acts"). Founders only,
// never a customer (not in FACE). Numbers only: never a name, a fact or a file name.
/** What an act would remove or touch, in numbers. */
export const dangerNumbers = z.object({
  records: z.number().int().nonnegative(),
  facts: z.number().int().nonnegative(),
  things: z.number().int().nonnegative(),
  links: z.number().int().nonnegative(),
  kept_files: z.number().int().nonnegative(),
  bytes: z.number().int().nonnegative(),
});
export type DangerNumbers = z.infer<typeof dangerNumbers>;
/** One act of the Yok et level as the screen draws it. `price_usd`: what it costs to run (Yeniden kur), else null. */
export const dangerActView = z.object({
  action: z.enum(DANGER_ACTIONS),
  numbers: dangerNumbers,
  price_usd: z.number().nonnegative().nullable(),
  /** Plan 6, S4.3: the days the Brain waits after the act (Kalıcı sil), else null. */
  wait_days: z.number().int().positive().nullable(),
  /** Why it cannot run on this Brain now ("own": our own Brain, "life": not from this life), or null. */
  closed: z.enum(["own", "life"]).nullable(),
});
export const DANGER_REQUEST_STATES = ["waiting", "done", "cancelled"] as const;
/** One danger request: who asked, what, when, and where it stands. */
export const dangerRequestView = z.object({
  id: z.guid(),
  action: z.enum(DANGER_ACTIONS),
  state: z.enum(DANGER_REQUEST_STATES),
  asked_by: z.object({ id: z.guid(), name: z.string() }),
  asked_at: moment,
  confirmed_by: z.object({ id: z.guid(), name: z.string() }).nullable(),
  cancelled_by: z.object({ id: z.guid(), name: z.string() }).nullable(),
  numbers: dangerNumbers,
});
export type DangerRequestView = z.infer<typeof dangerRequestView>;
/** GET /api/brains/:slug/danger: the acts that are built, second_founder (always false since 0088), the requests waiting. */
export const dangerReply = z.object({
  acts: z.array(dangerActView),
  second_founder: z.boolean(),
  waiting: z.array(dangerRequestView).max(10),
});
/** POST /api/brains/:slug/danger: the act and the Brain's name, typed. */
export const dangerAskBody = z.object({
  action: z.enum(DANGER_ACTIONS),
  name: z.string().max(300),
});
/** The answer of an ask, a confirm or a cancel: the request, and the Brain as it is now. */
export const dangerRequestReply = z.object({ request: dangerRequestView, brain: brainCard });

// ---------- Phase 5: contract PR 2 (migrations 0019 to 0023) ----------
// docs/contracts/api.md, "Phase 5: contract PR 2". A list read has a limit and a key, never an offset.

/** A page size: a whole number from 1 to `max`, as a query string gives it. */
const pageSize = (max: number, standard = max) =>
  z.coerce.number().int().min(1).max(max).default(standard);

// Bekleyen (C7) as the query: the open items, newest first by created_at then id.
export const queueQuery = z.object({
  state: z.literal("open").default("open"),
  brain: slug.optional(),
  kind: z.enum(QUEUE_ITEM_KINDS).optional(),
  before: moment.optional(),
  /** The key is (created_at, id): with `before`, the page starts after the item with this id at that moment. */
  before_id: id.optional(),
  limit: pageSize(50),
});

// Sırada: tasks waiting for their turn, next first (wake_at, then id).
export const TASK_WAIT_STATES = ["queued", "waiting"] as const;
export const tasksQuery = z.object({
  state: z.enum(TASK_WAIT_STATES),
  brain: slug.optional(),
  after: cursor.optional(),
  limit: pageSize(50),
});
export const tasksReply = z.object({ tasks: z.array(taskLine), next: cursor.nullable() });

// Phases. Ids only: the screen keeps its words.
const phaseItemId = z.enum(PHASE_GATE_ITEMS.map((i) => i.id) as [string, ...string[]]);
const handItemId = z.enum(
  PHASE_GATE_ITEMS.filter((i) => !i.auto).map((i) => i.id) as [string, ...string[]],
);
const phaseNote = z.string().trim().min(1).max(PHASE_NOTE_MAX);
/** A system tick says which fact or row it saw. */
export const phaseSource = z.object({
  code: z.string().min(1).max(60),
  id: z.string().min(1).max(100),
});
export const phaseItem = z.object({
  id: phaseItemId,
  auto: z.boolean(),
  exam: z.boolean(),
  /** The latest tick (an untick clears it). `by` is null when the system ticked it. */
  tick: z.object({ by: who.nullable(), at: moment, source: phaseSource.nullable() }).nullable(),
});
export const phaseMove = z.object({
  id,
  at: moment,
  from: phase,
  to: phase,
  /** The items of every gate the move crossed that had no tick. */
  missing: z.array(phaseItemId),
  by: who.nullable(),
  note: z.string().nullable(),
});
/** GET phase: the current phase's gate with its latest ticks, and the newest 20 moves. Our own Brain answers 404. */
export const PHASE_MOVES_SHOWN = 20;
/** Contract line F3.3: one row of the Brain's phase history, any kind, newest first. */
export const PHASE_HISTORY_PAGE = 50;
export const phaseHistoryLine = z.object({
  id,
  at: moment,
  kind: z.enum(["tick", "untick", "move"]),
  /** A tick or untick names its item; a move names none. */
  item: z.string().nullable(),
  from: phase.nullable(),
  to: phase.nullable(),
  missing: z.array(phaseItemId),
  /** Null when the system wrote it. */
  by: who.nullable(),
  source: phaseSource.nullable(),
  note: z.string().nullable(),
});
export const phaseReply = z.object({
  phase,
  items: z.array(phaseItem),
  moves: z.array(phaseMove).max(PHASE_MOVES_SHOWN),
  /** Contract line F3.3: when the Brain last entered each phase (null: never). Old screens ignore it. */
  entered: z.record(phase, moment.nullable()).optional(),
  /** Contract line F3.3: the newest 50 rows of every kind, newest first, paged by `before`/`before_id`. */
  history: z.array(phaseHistoryLine).max(PHASE_HISTORY_PAGE).optional(),
  next: moment.nullable().optional(),
  next_id: id.nullable().optional(),
});
/** POST phase/ticks. Only an item with `auto: false` takes a hand tick. */
export const tickBody = z.object({ item: handItemId, on: z.boolean(), note: phaseNote.optional() });
export const tickReply = z.object({ item: phaseItem });
/** POST phase/move. "The same phase" is the service's refusal: it knows the current one. */
export const moveBody = z.object({ to: phase, note: phaseNote.optional() });
export const moveReply = z.object({ phase, missing: z.array(phaseItemId) });
export type PhaseItem = z.infer<typeof phaseItem>;
export type PhaseMove = z.infer<typeof phaseMove>;

// ---------- Groups (part 3) ----------
export const GROUP_SOURCES = ["core", "pack", "own"] as const;
/** The most groups a Brain's list holds. The screen shows 8 and puts the rest under Diğer; a group shows from 3 things. */
export const GROUPS_MAX = 50;
export const groupLine = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  plural: z.string().min(1),
  area: z.string().min(1),
  source: z.enum(GROUP_SOURCES),
  things: count,
  claims: count,
});
/** GET groups: the Brain's types that have at least one thing, most facts first, then most things. Counts come from `tally`. */
export const groupsReply = z.object({ groups: z.array(groupLine).max(GROUPS_MAX) });
export const groupThingsQuery = z.object({ after: cursor.optional(), limit: pageSize(100) });
export const groupThingLine = z.object({ id, name: z.string(), claims: count });
export const groupThingsReply = z.object({
  things: z.array(groupThingLine),
  next: cursor.nullable(),
});

// ---------- Clash groups (part 3) ----------
export const CLASH_GROUP_ITEMS_SHOWN = 10;
export const clashGroupView = z.object({
  id,
  records: z.tuple([z.object({ id, title: z.string() }), z.object({ id, title: z.string() })]),
  state: z.enum(CLASH_GROUP_STATES),
  decision: z.enum(CLASH_DECISIONS).nullable(),
  /** How many of its items are still open. */
  open: count,
  created_at: moment,
});
/** GET clash-groups/:id: the group and its first 10 items (queue lines). */
export const clashGroupReply = z.object({
  group: clashGroupView,
  items: z.array(queueLine).max(CLASH_GROUP_ITEMS_SHOWN),
});
export const clashItemsQuery = z.object({ after: cursor.optional(), limit: pageSize(100) });
export const clashItemsReply = z.object({ items: z.array(queueLine), next: cursor.nullable() });
export const CLASH_EXCEPT_MAX = 100;
/** POST clash-groups/:id/decide. `except` are items to leave open, each decided on its own later. */
export const clashDecideBody = z
  .object({
    decision: z.enum(CLASH_DECISIONS),
    note: z.string().trim().max(2000).optional(),
    except: z.array(id).max(CLASH_EXCEPT_MAX).optional(),
    /** Task F11.2: on `both_true`, the day every new fact of the group is true from, as `decideBody.true_from`. */
    true_from: day.optional(),
  })
  .refine((b) => b.true_from === undefined || b.decision === "both_true", {
    path: ["true_from"],
    message: "a day is taken on both_true only",
  });
export const clashDecideReply = z.object({
  group: clashGroupView,
  /** The items this call decided. */
  closed: count,
});

// Drops and uploads (contract PR 2, part 5; migration 0022). docs/contracts/api.md, "Drops and uploads".
const sha256Hex = z.string().regex(/^[0-9a-f]{64}$/);
/** A drop. The screen makes `id` (it is the `batch_id` of the files). */
export const batchView = z.object({
  id,
  hint: z.string().nullable(),
  files: count.nullable(),
  bytes: count.nullable(),
  pages: count.nullable(),
  made_at: moment,
  /** Contract PR 4 (C13): who made the drop. Optional. */
  made_by: z.object({ id, name: z.string() }).nullable().optional(),
});
/** POST batches. `hint` ("Bu yükleme ne?") is a hint for the Sorter, never an instruction. The estimates come from the preflight. */
export const batchBody = z.object({
  batch_id: id,
  hint: z.string().trim().max(200).optional(),
  files: count.optional(),
  bytes: count.optional(),
  pages: count.optional(),
});
/** `201`, or `200` when the batch exists. */
export const batchReply = z.object({ batch: batchView });
/** GET batches: the Brain's drops, newest first. */
export const batchesQuery = z.object({ before: moment.optional(), limit: pageSize(50, 20) });
export const batchesReply = z.object({ batches: z.array(batchView) });
/**
 * Contract line F5.1 (esad's choice of 13 Dec 2026, 10:01 PM: "yaklaşık", never a guessed rate): what reading a page
 * has cost, measured from the files read in the last UPLOAD_RATE_DAYS days. `value` stays null until the files
 * measured hold UPLOAD_RATE_MIN_PAGES pages. `measured_on` is the day of the read, `source` says what it was
 * measured on. The same shape as a rate of config/preflight.yaml.
 */
export const uploadRate = z.object({
  value: z.number().nonnegative().nullable(),
  measured_on: day.nullable(),
  source: z.string().nullable(),
});
export const UPLOAD_RATE_DAYS = 30;
export const UPLOAD_RATE_MIN_PAGES = 200;
/** GET /api/upload-rates. `usd_per_page` is null in every field for a role that sees no money. */
export const uploadRatesReply = z.object({
  seconds_per_page: uploadRate,
  usd_per_page: uploadRate,
  files: count,
  pages: count,
});
/**
 * Contract line F5.2: GET /api/batches, the newest drops across the Brains that can take files (life active or
 * paused), for Ekle's "Son yüklemeler" at the HQ.
 * Newest first by `made_at` then id; `limit` 1 to 10, default 3. No paging: the HQ shows the last few.
 */
export const recentBatchesQuery = z.object({ limit: pageSize(10, 3) });
export const recentBatch = batchView.extend({
  brain: z.object({ slug, name: z.string() }),
  /** The drop's live facts (`facts:live`), as its upload job's `facts_added`. */
  facts_added: count,
  /** Okunamayan, as its upload job's `unreadable` (contract line F3.4). */
  unreadable: count,
});
export const recentBatchesReply = z.object({ batches: z.array(recentBatch) });
/**
 * GET batches/:id. `counts` is the batch's `tally_sum` rows, never a count of the batch's rows; there are at most
 * TALLY_ROWS_MAX of them (about 80 today). `settled` is true when every file of the batch is at rest. `summary` is the newest report of scope `batch`, or null.
 */
export const batchRead = z.object({
  batch: batchView,
  settled: z.boolean(),
  counts: z.record(tallyKey, count),
  summary: reportView.nullable(),
});

/**
 * GET batches/:id/things (contract line F5.4): the things a drop wrote facts about and those facts' ids, for
 * Haritada gör. At most BATCH_THINGS_CAP fact ids in all; `more` is true when the list stopped there.
 */
export const BATCH_THINGS_CAP = 2000;
export const batchThingsReply = z.object({
  things: z.array(z.object({ id, section_code: z.string(), facts: z.array(id) })),
  more: z.boolean(),
});

/** GET files?batch=&after=&limit=&filter=: the lines of a drop, bounded. */
export const FILES_LIMIT_MAX = 500;
export const filesQuery = z.object({
  batch: id,
  after: cursor.optional(),
  limit: pageSize(FILES_LIMIT_MAX),
  filter: z.enum(FILE_FILTERS).default("all"),
});

/** POST files/seen: which of these files the Brain already has. */
export const seenBody = z.object({ sha256: z.array(sha256Hex).min(1).max(SEEN_MAX_HASHES) });
export const seenReply = z.object({
  seen: z.array(z.object({ sha256: sha256Hex, record_id: id })),
});

/** One file of a drop that is sent in parts. `done` lists the parts R2 has taken, for a resume. */
export const uploadView = z.object({
  id,
  batch_id: id,
  name: z.string(),
  bytes: count,
  state: z.enum(UPLOAD_STATES),
  reason: z.enum(REASON_CODES).nullable(),
  part_bytes: count.nullable(),
  parts: count.nullable(),
  done: z.array(z.number().int().min(1).max(R2_PARTS_MAX)),
  record_id: id.nullable(),
});
export type UploadView = z.infer<typeof uploadView>;
/**
 * POST uploads. A file over MAX_FILE_BYTES is answered `413 too_large` before this shape is read; the shape holds the same limit.
 * A name has no control characters. `last_modified` is milliseconds since 1970.
 */
export const uploadStartBody = z.object({
  batch_id: id,
  name: z
    .string()
    .min(1)
    .max(255)
    // Contract PR 3 (change 2): no control character, NUL included, and no slash.
    // biome-ignore lint/suspicious/noControlCharactersInRegex: a name with a control character is refused
    .regex(/^[^\u0000-\u001f\u007f/]+$/),
  path: z.string().max(1000),
  bytes: z.number().int().min(0).max(MAX_FILE_BYTES),
  last_modified: z.number().int().nonnegative(),
  sha256: sha256Hex,
  doc_kind: z.literal("transcript").optional(),
  /** Contract PR 2 (0023): this file is a new version of that record (see `uploadFields`). */
  replaces: id.optional(),
});
export const uploadStartReply = z.union([
  z.object({ upload: uploadView }),
  z.object({ skipped: z.literal("seen"), record_id: id }),
]);
/** PUT uploads/:id/parts/:n: the number of the part. The body is the raw bytes, of exactly UPLOAD_PART_BYTES except the last. */
export const partParams = z.object({
  n: z.coerce.number().int().min(1).max(R2_PARTS_MAX),
});
export const partReply = z.object({
  n: z.number().int().min(1).max(R2_PARTS_MAX),
  bytes: z.number().int().min(1).max(UPLOAD_PART_BYTES),
});
export const uploadGetReply = z.object({ upload: uploadView });
/** POST uploads/:id/finish: `201` when the record is kept, `200` when the same file arrived meanwhile. */
export const uploadFinishReply = z.union([
  z.object({ id, state: z.enum(RECORD_STATES) }),
  z.object({ skipped: z.literal("seen"), record_id: id }),
]);
/** 409 parts_missing: the numbers of the parts R2 has not taken, at most 100 listed. */
export const PARTS_MISSING_LISTED = 100;
export const partsMissing = z.object({
  error: z.literal("parts_missing"),
  message: z.string().optional(),
  missing: z.array(z.number().int().min(1).max(R2_PARTS_MAX)).max(PARTS_MISSING_LISTED),
});

// Rubrics and grades (contract PR 2, part 6; migration 0023; task T7). docs/contracts/api.md, "Grades, gold cases, change sets".
/**
 * An optional rubric on the card of a final output (Araştırma's close, the Debriefer, the deck): the items a grader scores
 * and the share of the weight that passes. A rubric changes with the card's version.
 */
export const cardRubric = z
  .object({
    pass: z.number().min(0).max(1),
    items: z
      .array(
        z.object({
          key: z.string().regex(/^[a-z_]{2,30}$/),
          says: z.string().trim().min(1).max(RUBRIC_SAYS_MAX),
          weight: z.number().int().min(1).max(RUBRIC_WEIGHT_MAX),
        }),
      )
      .min(RUBRIC_ITEMS_MIN)
      .max(RUBRIC_ITEMS_MAX),
  })
  .refine((r) => new Set(r.items.map((i) => i.key)).size === r.items.length, {
    message: "a key once",
  });
/** What a grader writes for one item of the rubric. `score` is 0, 1 or 2. */
export const gradeScores = z
  .array(
    z.object({
      key: z.string().regex(/^[a-z_]{2,30}$/),
      score: z.union(
        GRADE_SCORES.map((n) => z.literal(n)) as [
          z.ZodLiteral<0>,
          z.ZodLiteral<1>,
          z.ZodLiteral<2>,
        ],
      ),
      why: z.string().max(GRADE_WHY_MAX),
    }),
  )
  .min(RUBRIC_ITEMS_MIN)
  .max(RUBRIC_ITEMS_MAX);
export const gradeView = z.object({
  id,
  task_id: id,
  report_id: id.nullable(),
  output_id: id.nullable(),
  worker: z.string(),
  card_n: z.number().int().min(1),
  total: z.number().min(0).max(1),
  passed: z.boolean(),
  scores: gradeScores,
  created_at: moment,
});
/** GET grades?worker=&before=&limit=: newest first (`grade_brain`). */
export const gradesQuery = z.object({
  worker: z.string().min(1).max(60).optional(),
  before: moment.optional(),
  limit: pageSize(50),
});
export const gradesReply = z.object({ grades: z.array(gradeView) });

// Gold cases (change 16; task T4).
export const goldFix = z.object({
  body: z.string().trim().min(1).max(4000),
  short: z.string().trim().min(1).max(48).optional(),
});
export const goldView = z.object({
  id,
  worker: z.string(),
  card_n: z.number().int().min(1),
  queue_item_id: id,
  claim_id: id,
  record_id: id.nullable(),
  passage_id: id.nullable(),
  reason: z.enum(REJECT_REASONS),
  /** What it should have written. Null: it should have written nothing. */
  fix: goldFix.nullable(),
  made_at: moment,
  state: z.enum(GOLD_CASE_STATES),
});
/** GET gold?worker=&before=&limit=: newest first (`gold_case_worker`). */
export const goldQuery = z.object({
  worker: z.string().min(1).max(60).optional(),
  before: moment.optional(),
  limit: pageSize(50),
});
export const goldReply = z.object({ cases: z.array(goldView) });
/** POST gold/:id/retire. A retired case stays and is no longer tested. */
export const goldRetireReply = z.object({ case: goldView });

// Change sets and file actions (change 24; task B10).
export const changeSetView = z.object({
  id,
  kind: z.enum(CHANGE_SET_KINDS),
  state: z.enum(CHANGE_SET_STATES),
  record_id: id.nullable(),
  new_record_id: id.nullable(),
  lines: count,
  made_at: moment,
  decided_at: moment.nullable(),
  applied_at: moment.nullable(),
  /** Until when an undo is taken: `applied_at` plus 30 days. After it, `409 too_late`. */
  undo_until: moment.nullable(),
  undone_at: moment.nullable(),
  note: z.string().nullable(),
  /** Contract PR 4 (C13): a short title for the set. Optional. */
  title: z.string().nullable().optional(),
});
export type ChangeSetView = z.infer<typeof changeSetView>;
export const changeLine = z.object({
  n: z.number().int().min(1),
  claim_id: id,
  action: z.enum(CHANGE_LINE_ACTIONS),
  new_claim_id: id.nullable(),
  before_state: z.enum(CLAIM_STATES),
  state: z.enum(CHANGE_LINE_STATES),
});
/** POST changes: the person's words for the Düzeltici, and the area it may touch. The words are kept as a typed note record. */
export const changesBody = z.object({
  instruction: z.string().trim().min(1).max(4000),
  area: z.string().min(1).max(8).optional(),
  /** Contract PR 4 (C13): the fact the person started from, instead of a `[bilgi:<id>]` first line. Optional. */
  claim_id: id.optional(),
});
/** `202 { task_id }`: the task is the Düzeltici's (`taskStarted`). */
/** GET changes?state=&before=&limit=: newest first (`change_set_brain`). */
export const changesQuery = z.object({
  state: z.enum(CHANGE_SET_STATES).optional(),
  before: moment.optional(),
  limit: pageSize(50),
});
export const changesReply = z.object({ sets: z.array(changeSetView) });
/** GET changes/:id: the set, its counts by action and its first lines. */
export const changeRead = z.object({
  set: changeSetView,
  by_action: z.object({ retire: count, replace: count, release: count.optional() }),
  examples: z.array(changeLine).max(CHANGE_SET_EXAMPLES),
});
/** GET changes/:id/lines?after=<n>&limit=<1..200>: keyed by the line's number. */
export const changeLinesQuery = z.object({
  after: z.coerce.number().int().min(0).default(0),
  limit: pageSize(200),
});
export const changeLinesReply = z.object({
  lines: z.array(changeLine),
  next: z.number().int().min(1).nullable(),
});
/** POST changes/:id/approve and POST changes/:id/undo: `202 { task_id }`, the task that applies or undoes the set in pages. */
export const changeStarted = taskStarted;
/** POST changes/:id/dismiss: `200 { set }` with the set `dismissed`. */
export const changeDismissReply = z.object({ set: changeSetView });
/** A set is applied and undone in pages of this many lines, each page one piece of work. */
export const CHANGE_PAGE = CHANGE_SET_PAGE_LINES;
/** The most lines of a fix: more are cut into more sets or refused. */
export const CHANGE_LINES_MAX = CHANGE_SET_MAX_LINES;
/** POST files/:id/remove: the set is applied at once, with no proposal. */
export const removeReply = z.object({ change_set_id: id, task_id: id });
/** POST files/:id/resort: a hint (an area code or a doc kind) for the Sorter to read the file again. */
export const resortBody = z.object({ hint: z.string().trim().min(1).max(60) });

// ---------- Phase 6: contract PR 3 (migrations 0024 to 0027) ----------
// docs/contracts/api.md, "Phase 6: contract PR 3". Every field added to a reply that exists is optional.

/** GET things/:id/claims?after=<cursor>&limit=<1..200>: the live facts of a thing after the sheet's first page (`claim_about_live`). */
export const thingClaimsQuery = z.object({
  after: cursor.optional(),
  limit: pageSize(THING_SHEET_CLAIMS),
});
/**
 * Contract line C2 (10 Dec 2026): one fact of a topic, compact, for the Map's dots. No sentence and no words of a
 * source: the quick card opens GET claims/:id for those.
 */
export const MAP_FACT_FLAGS = ["clash", "hand", "replaced", "old", "waiting"] as const;
export const mapFact = z.object({
  id,
  kind: z.enum(CLAIM_KINDS),
  trust: z.enum(CLAIM_TRUST),
  /** The record it came from: its kind and origin. Null for a fact with no record. */
  source: z.object({ kind: z.string(), origin: z.string() }).nullable(),
  learned_at: moment,
  flags: z.array(z.enum(MAP_FACT_FLAGS)),
});
export const MAP_FACTS_MAX = 500;
export type MapFact = z.infer<typeof mapFact>;
export const mapFactsQuery = z.object({ after: cursor.optional(), limit: pageSize(MAP_FACTS_MAX) });
export const mapFactsReply = z.object({
  facts: z.array(mapFact).max(MAP_FACTS_MAX),
  next: cursor.nullable(),
});

/**
 * Task F7.4 (14 Dec 2026): GET brains/:slug/map/search?q=&limit=<1..50>, the Map's search over its three kinds.
 * Each group sends its first `limit` (5 by default) and its `total`, for "Hepsi N". Read at the asker's level.
 */
export const MAP_SEARCH_MAX = 50;
export const MAP_SEARCH_BODY = 500;
export const mapSearchQuery = z.object({
  q: z.string().trim().min(2).max(200),
  limit: pageSize(MAP_SEARCH_MAX, 5),
});
export const mapSearchReply = z.object({
  topics: z.object({
    items: z
      .array(z.object({ id, name: z.string(), section_code: z.string(), claims: count }))
      .max(MAP_SEARCH_MAX),
    total: count,
  }),
  facts: z.object({
    items: z
      .array(
        z.object({
          id,
          kind: z.enum(CLAIM_KINDS),
          trust: z.enum(CLAIM_TRUST),
          /** The sentence, cut to MAP_SEARCH_BODY characters. */
          body: z.string().max(MAP_SEARCH_BODY),
          section_code: z.string(),
          /** The topic it is about, when the asker may see that topic. */
          about: z.object({ id, name: z.string() }).nullable(),
        }),
      )
      .max(MAP_SEARCH_MAX),
    total: count,
  }),
  files: z.object({
    items: z
      .array(
        z.object({ id, title: z.string().nullable(), kind: z.enum(RECORD_KINDS), claims: count }),
      )
      .max(MAP_SEARCH_MAX),
    total: count,
  }),
});
export type MapSearchReply = z.infer<typeof mapSearchReply>;

export const thingClaimsReply = z.object({
  claims: z.array(claimRef).max(THING_SHEET_CLAIMS),
  next: cursor.nullable(),
});
/** GET records/:id/pages?after=<cursor>&limit=<1..500>: the source's text after the sheet's first page (`passage_record_order`). */
export const recordPagesQuery = z.object({
  after: cursor.optional(),
  limit: pageSize(RECORD_SHEET_FIRST),
});
export const recordPagesReply = z.object({
  pages: recordSheet.shape.record.shape.pages,
  next: cursor.nullable(),
});

// Personal data and the model (change 17). POST privacy: sets the Brain's switch, one `audit` line `brain.hold_level3` with `{ on }` only.
export const privacyBody = z.object({ hold_level3: z.boolean() });
export const privacyReply = z.object({ hold_level3: z.boolean() });

// A Brain's own sections (0039; sitting 3, Alanlar). GET sections: each section of the Brain's kind, in screen order,
// with the Brain's own name, colour and definition laid over the kind's, the kind's own values in `default`, and in
// `own` which of the three the Brain changed. The letter never changes.
const sectionFields = z.object({
  name: z.string(),
  color: section.shape.color,
  definition: z.string().nullable(),
});
export const brainSectionLine = section
  .pick({ code: true, us_only: true, pos: true })
  .extend(sectionFields.shape)
  .extend({
    default: sectionFields,
    own: z.object({ name: z.boolean(), color: z.boolean(), definition: z.boolean() }),
    /**
     * Contract list 7, line 15, optional ("Değişti"): when the section last changed and who changed it, from the
     * newest Geçmiş line (history_line) of an edit or a reset of that letter. Null when it was never changed since.
     */
    changed: z
      .object({ at: moment, by: z.object({ id, name: z.string() }).nullable() })
      .nullable()
      .optional(),
  });
export type BrainSectionLine = z.infer<typeof brainSectionLine>;
export const brainSectionsReply = z.object({
  sections_version: z.number().int().min(1),
  sections: z.array(brainSectionLine),
});
// PATCH sections/:code: any of the three. null takes that one back to the kind's default. A colour is a token name.
export const brainSectionBody = z
  .strictObject({
    name: z.string().trim().min(1).max(60).nullable(),
    color: brainSection.shape.color,
    definition: z.string().trim().min(1).max(2000).nullable(),
  })
  .partial()
  .refine((b) => Object.keys(b).length > 0, "name, color or definition");
export const brainSectionReply = z.object({
  sections_version: z.number().int().min(1),
  section: brainSectionLine,
});

// Storage (change 20). GET storage: the bytes a Brain keeps, from `tally_sum` `storage:bytes`.
export const storageReply = z.object({
  used_bytes: z.number().int().min(0),
  allowance_bytes: z.number().int().min(1),
  level: z.enum(STORAGE_LEVELS),
});

// The Map at scale (A1). GET map?per_area=<1..200>: at most this many things of each section, most claims first.
export const MAP_PER_AREA_MAX = 200;
export const MAP_PER_AREA_DEFAULT = 100;
export const mapQuery = z.object({ per_area: pageSize(MAP_PER_AREA_MAX, MAP_PER_AREA_DEFAULT) });

// ---------- 0038. A Brain's package and its lifts (S3-10, S3-11) ----------
/**
 * One package as the API shows it. Money in dollars, days as YYYY-MM-DD. Money (C10): a role that does not see
 * money gets null in `month_usd`, `per_team_usd` and `ask_reserve_usd`.
 */
export const packageView = z.object({
  id: z.guid(),
  month_usd: z.number().nonnegative().nullable(),
  per_team_usd: z.number().nonnegative().nullable(),
  ask_reserve_usd: z.number().nonnegative().nullable(),
  storage_bytes: z.number().int().positive(),
  seats: z.number().int().nonnegative().nullable(),
  teams: z.number().int().nonnegative().nullable(),
  rounds: z.number().int().nonnegative().nullable(),
  starts_on: day,
  ends_on: day.nullable(),
  paper: z.string().min(1).max(PACKAGE_PAPER_MAX).nullable(),
  created_by: z.guid().nullable(),
  created_at: moment,
});
/** One lift of the work allowance for one UTC calendar month (`month` is its first day). Null money: Money (C10). */
export const liftView = z.object({
  id: z.guid(),
  month: day,
  amount_usd: z.number().positive().nullable(),
  reason: z.string().min(1).max(PACKAGE_LIFT_REASON_MAX),
  created_by: z.guid(),
  created_at: moment,
});
/**
 * GET and PUT package: the open package (null: none, the Brain runs on the house numbers), the storage in force
 * (the package's, or STORAGE_ALLOWANCE_BYTES), this UTC month and its lifts, oldest first.
 */
export const packageReply = z.object({
  package: packageView.nullable(),
  storage_bytes: z.number().int().positive(),
  month: day,
  lifts: z.array(liftView),
  /**
   * Contract list 7, line 13, optional: the Brain's spend this month (its own calendar month, as the money wrapper
   * counts it) and that spend's share of the month's allowance (the package in force plus this month's lifts; above 1
   * when over). `share` is null with no package or an allowance of 0. Both null for a role that may not see money.
   */
  spent_usd: z.number().nonnegative().nullable().optional(),
  share: z.number().nonnegative().nullable().optional(),
});
/** PUT package (founders only): the new open package. It starts today (UTC) unless `starts_on` says an earlier day; a later day is refused. */
export const packageBody = z
  .object({
    month_usd: z.number().nonnegative().finite(),
    per_team_usd: z.number().nonnegative().finite().nullable().default(null),
    ask_reserve_usd: z.number().nonnegative().finite().default(0),
    storage_bytes: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    seats: z.number().int().nonnegative().max(1_000_000).nullable().default(null),
    teams: z.number().int().nonnegative().max(1_000_000).nullable().default(null),
    rounds: z.number().int().nonnegative().max(1_000_000).nullable().default(null),
    starts_on: day.optional(),
    paper: z.string().trim().min(1).max(PACKAGE_PAPER_MAX).nullable().default(null),
  })
  .strict()
  .refine((b) => b.ask_reserve_usd <= b.month_usd, {
    message: "the Ask reserve is not more than the month",
    path: ["ask_reserve_usd"],
  });
/** POST package/lifts (founders only): a lift for this UTC month, with one line of reason. */
export const liftBody = z
  .object({
    amount_usd: z.number().positive().finite(),
    reason: z.string().trim().min(1).max(PACKAGE_LIFT_REASON_MAX),
  })
  .strict();
export const liftReply = z.object({ lift: liftView });

// ---------- Contract line C3 (10 Dec 2026): a person's acts on a fact, each kept, each one that can be taken back ----------
/**
 * POST claims/:id/acts. Onayla (`confirm`), Yanlış (`wrong` with its reason; `no_longer_true` names the day the fact
 * stopped being true), Eski (`close` with that day), Başka konuya taşı (`move` with the other thing).
 */
export const claimActBody = z.union([
  z.object({ act: z.literal("confirm") }).strict(),
  z.object({ act: z.literal("wrong"), reason: z.enum(["misread", "source_wrong"]) }).strict(),
  z.object({ act: z.literal("wrong"), reason: z.literal("no_longer_true"), true_to: day }).strict(),
  z.object({ act: z.literal("close"), true_to: day }).strict(),
  z.object({ act: z.literal("move"), thing_id: id }).strict(),
]);
export type ClaimActBody = z.infer<typeof claimActBody>;
const actPerson = z.object({ id, name: z.string() });
/** A thing an act names. A thing the asker may not see is sent as null. */
const actThing = z.object({ id, name: z.string() });
export const claimActView = z.object({
  id,
  act: z.enum(CLAIM_ACTS),
  reason: z.enum(CLAIM_WRONG_REASONS).nullable(),
  true_to: day.nullable(),
  from_thing: actThing.nullable(),
  to_thing: actThing.nullable(),
  by: actPerson.nullable(),
  at: moment,
  undone: z.object({ by: actPerson.nullable(), at: moment }).nullable(),
  /** True for the one act Geri al may take back now: the newest not undone, while the fact still holds what it wrote. */
  undoable: z.boolean(),
});
export type ClaimActView = z.infer<typeof claimActView>;
export const claimActReply = z.object({ act: claimActView });
/** GET claims/:id/acts: the fact's Geçmişi, newest first. */
export const CLAIM_ACTS_MAX = 50;
export const claimActsReply = z.object({ acts: z.array(claimActView).max(CLAIM_ACTS_MAX) });

// ---------- Contract line C4 (10 Dec 2026): what rests on a fact, and what a fix would touch ----------
export const CLAIM_RESTS_MAX = 20;
export const CLAIM_RESTS_MINE = 5;
export const claimRests = z.object({
  /** Answers that used it and that only saw it; the asker's own last five that used it (question words only for one's own). */
  answers: z.object({
    used: z.number().int().nonnegative(),
    seen: z.number().int().nonnegative(),
    mine: z.array(z.object({ id, question: z.string(), at: moment })).max(CLAIM_RESTS_MINE),
  }),
  /** The latest edition of each report that saw it; `lines` counts the lines of its body that name the fact. */
  reports: z
    .array(
      z.object({
        id,
        scope: z.string(),
        scope_key: z.string(),
        edition: z.number().int().positive(),
        room: z.boolean(),
        written_at: moment,
        used: z.boolean(),
        frozen: z.boolean(),
        lines: z.number().int().nonnegative(),
      }),
    )
    .max(CLAIM_RESTS_MAX),
  outputs: z
    .array(
      z.object({
        id,
        title: z.string(),
        version: z.number().int().positive(),
        state: z.enum(OUTPUT_STATES),
        used: z.boolean(),
      }),
    )
    .max(CLAIM_RESTS_MAX),
  /** Company card fields that cite it (Bulundu or Onaylı on the stored card today). */
  card_fields: z.array(z.object({ group: z.string(), label: z.string() })).max(CLAIM_RESTS_MAX),
  /** Live facts tied to it with rests_on. */
  facts: z.array(z.object({ id, short: z.string() })).max(CLAIM_RESTS_MAX),
  /** How many reports, outputs and facts above the asker's level or areas rest on it: counted, never shown. */
  hidden: z.number().int().nonnegative(),
  /** What a fix (Düzelt, Yanlış, Eski) would touch, as counts. */
  fix: z.object({
    answers: z.number().int().nonnegative(),
    reports: z.number().int().nonnegative(),
    outputs: z.number().int().nonnegative(),
    card_fields: z.number().int().nonnegative(),
    facts: z.number().int().nonnegative(),
    items: z.number().int().nonnegative(),
  }),
});
export type ClaimRests = z.infer<typeof claimRests>;
export const claimRestsReply = z.object({ rests: claimRests });

// ---------- Geçmiş: the log (plan 4, task G.2; table history_line, 0057) ----------
/**
 * GET /api/history (every Brain and the house) and GET /api/brains/:slug/history (one Brain). The filters of the view,
 * each kept in the page's address: kinds (comma list), who (a person's id or an agent's key), from and to (days,
 * Istanbul), q (words in the line), page (from 1, HISTORY_PAGE entries each).
 */
export const historyQuery = z.object({
  kinds: z
    .string()
    .transform((v) => v.split(","))
    .pipe(z.array(z.enum(HISTORY_KINDS)).min(1).max(HISTORY_KINDS.length))
    .optional(),
  who: z.string().trim().min(1).max(60).optional(),
  from: day.optional(),
  to: day.optional(),
  q: z.string().trim().min(1).max(100).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});
export type HistoryQuery = z.infer<typeof historyQuery>;
/**
 * One entry of the log: a line, or a job that folds its steps (job: true, steps: how many; the newest step's words,
 * the sum of the cost, the worst result). cost_usd is null for a role that does not see money, and on a line that has
 * none. brain is null on a house line.
 */
export const historyEntry = z.object({
  id,
  job: z.boolean(),
  steps: count,
  at: moment,
  kind: z.enum(HISTORY_KINDS),
  act: z.string(),
  person: who.nullable(),
  worker: z.string().nullable(),
  target: z.string().nullable(),
  result: z.enum(HISTORY_RESULTS),
  cost_usd: z.number().nonnegative().nullable(),
  source: z.enum(HISTORY_SOURCES),
  source_id: id.nullable(),
  detail: z.record(z.string(), z.unknown()),
  brain: z.object({ slug: z.string(), name: z.string() }).nullable(),
});
export type HistoryEntry = z.infer<typeof historyEntry>;
export const historyReply = z.object({
  entries: z.array(historyEntry).max(HISTORY_PAGE),
  total: count,
  page: z.number().int().min(1),
  per_page: z.literal(HISTORY_PAGE),
  /** Who acted in this view, for the who chip: people by id and name, agents by key. */
  people: z.array(who),
  workers: z.array(z.string()),
});
/** GET .../history/jobs/:job_id: the steps a job's entry folds, oldest first. */
export const historyStepsReply = z.object({ steps: z.array(historyEntry) });

/**
 * POST /api/brains/:slug/merges/:item_id/undo (contract list 1, line 42; task T8-5c): Geri al on a merge a person made
 * on an "Aynı mı?" card. item_id is the card (the Geçmiş line's source_id). The thing that went in comes out as it
 * was, the pair is refused (never merged or suggested again), and Geçmiş gets an "undo" line (act "merge") with the
 * card as its source.
 */
export const mergeUndoReply = z.object({ undone: z.literal(true), match_id: id });
export type MergeUndoReply = z.infer<typeof mergeUndoReply>;
/**
 * GET /api/brains/:slug/merges/:item_id (T8-5c): the two things an "Aynı mı?" card named, for its Geçmiş line: a stayed,
 * b went in (or was offered to), each with the title of its first source. undoable: Geri al would take the merge back now.
 */
export const mergeRead = z.object({
  match_id: id,
  state: z.enum(["suggested", "merged", "refused"]),
  a: z.object({ id, name: z.string(), source: z.string().nullable() }),
  b: z.object({ id, name: z.string(), source: z.string().nullable() }),
  undoable: z.boolean(),
});
export type MergeRead = z.infer<typeof mergeRead>;

// ---------- Alt gruplar in Ayarlar, Alanlar (S6.1; page 8 part 3; api.md "Alt gruplar") ----------

/**
 * GET /api/brains/:slug/subgroups (and the reply of PUT and DELETE subgroups/line): the line in force (`value`: the
 * Brain's own, else the house's from config/things.yaml; 0 when no file is loaded: every thing is a subgroup), the
 * house's, and whether the Brain has its own (brain_rule, key `things.subgroup_at`); each section's counts at it.
 */
export const subgroupCountsReply = z.object({
  line: z.object({ value: z.number().int(), house: z.number().int(), own: z.boolean() }),
  sections: z.array(
    z.object({ code: z.string(), subgroups: z.number().int(), candidates: z.number().int() }),
  ),
});
export type SubgroupCountsReply = z.infer<typeof subgroupCountsReply>;
/**
 * One thing in Alanlar: its signs (live facts about it and live links to it, with those of the things merged into it,
 * as the Map counts them), made by a person (itself or a thing merged into it), a hard key on a live fact about it,
 * the legal form its name ends with (A.Ş., Ltd.) or null, and when it was made.
 */
export const subgroupItem = z.object({
  id,
  name: z.string(),
  kind: z.string(),
  signs: z.number().int(),
  // Its signs apart: facts about it, and links from or to it (signs = facts + links).
  facts: z.number().int(),
  links: z.number().int(),
  by_hand: z.boolean(),
  keyed: z.boolean(),
  form: z.string().nullable(),
  at: z.string(),
});
export type SubgroupItem = z.infer<typeof subgroupItem>;
/** GET /api/brains/:slug/subgroups/:code: one section's subgroups (at most 2,000) and candidates (the first 100). */
export const sectionSubgroupsReply = z.object({
  code: z.string(),
  line: z.number().int(),
  subgroups: z.array(subgroupItem),
  candidates: z.object({ total: z.number().int(), items: z.array(subgroupItem) }),
});
export type SectionSubgroupsReply = z.infer<typeof sectionSubgroupsReply>;
/** PUT /api/brains/:slug/subgroups/line. */
export const subgroupLineBody = z.strictObject({ value: z.number().int().min(1).max(50) });
/** POST /api/brains/:slug/subgroups/merge: two things a person says are one. */
export const subgroupMergeBody = z.strictObject({ a: id, b: id });
export const subgroupMergeReply = z.object({ match_id: id, kept: id, merged: id });
/** POST /api/brains/:slug/subgroups/things/:id/name. */
export const subgroupNameBody = z.strictObject({ name: z.string().trim().min(1).max(200) });
export const subgroupNameReply = z.object({ id, name: z.string() });
/** POST /api/brains/:slug/subgroups/things/:id/make. */
export const subgroupMakeReply = z.object({ id });

// ---------- the link step's reply (0055; page 8 part 4; docs/contracts/worker.md, "The link step") ----------

/**
 * One link the link step ("Bağlayıcı", worker `linker`, job `link`) read in one piece of a source. Its names as the
 * text writes them, its relation in a few plain English words (code maps them to a key of the Brain's
 * relation_kind list; a word that fits none is kept as said, as the Brain's own word), and the text's own words that
 * show it, at most 40 words. Code keeps a link only when the quote is in the piece and names an end (the other end in
 * the quote, or in the piece or its heading line), never a thing to itself.
 */
export const linkerLink = z.object({
  a: z.string().min(1),
  rel: z.string().min(1),
  b: z.string().min(1),
  quote: z.string().min(1),
});
export type LinkerLink = z.infer<typeof linkerLink>;
/** The Reader's nine kinds of a named thing (workers/reader.yaml); the link step names each thing with one. */
export const LINK_THING_KINDS = [
  "person",
  "company",
  "product",
  "brand",
  "project",
  "system",
  "place",
  "unit",
  "document",
] as const;
/**
 * One named thing of the piece, with its kind. An end the Brain has no thing for is made with this kind, as a
 * candidate (one sign: the link; not a ball until two signs, page 8 part 3); a person at the person level.
 */
export const linkerThing = z.object({
  name: z.string().min(1),
  kind: z.enum(LINK_THING_KINDS),
});
export type LinkerThing = z.infer<typeof linkerThing>;
/** The whole reply: every named thing of the piece once, with its kind, then the links. A piece with none: both empty. */
export const linkerReply = z.object({
  things: z.array(linkerThing),
  links: z.array(linkerLink),
});
export type LinkerReply = z.infer<typeof linkerReply>;

// ---------- Contract list 1, item 17 (approved 10 Dec 2026): Kurallar, the house rules and a Brain's own ----------
/** The five blocks of Kurallar, in their order (plan 4, the pick). `sinirlar` is ours only. */
export const RULE_BLOCKS = ["saklama", "kim", "onay", "bakim", "sinirlar"] as const;
export type RuleBlock = (typeof RULE_BLOCKS)[number];
/** A rule line is one sentence, at most this long (plan 4: a line never past 90 characters). */
export const RULE_LINE_MAX = 90;
/**
 * One rule in plain Turkish. `live` is false for a rule that is ruled but not yet built. `own` is set when this Brain
 * differs from the house on it: who changed it, when, and the house's sentence (null on the house read).
 */
export const ruleLine = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]*(\.[a-z0-9_]+)*$/),
  text: z.string().min(1).max(RULE_LINE_MAX),
  live: z.boolean(),
  own: z
    .object({
      by: z.string().min(1),
      at: moment,
      /** The house's sentence for the same rule. */
      house: z.string().min(1).max(RULE_LINE_MAX),
    })
    .nullable(),
});
/** PUT brains/:slug/rules/:key (0058): a Brain's own value for one rule; the access service checks it per key. */
export const ownRuleBody = z
  .object({ value: z.union([z.number(), z.string().min(1).max(40)]) })
  .strict();
/**
 * GET rules (the house) and GET brains/:slug/rules (one Brain; `?gorunum=onlar` gives what its customer's person
 * reads). `view` "theirs": no `sinirlar`, no money, no model name (a test holds it).
 */
export const rulesReply = z.object({
  brain: z.string().nullable(),
  view: z.enum(["ours", "theirs"]),
  blocks: z
    .array(z.object({ key: z.enum(RULE_BLOCKS), lines: z.array(ruleLine) }))
    .max(RULE_BLOCKS.length),
});
export type RulesReply = z.infer<typeof rulesReply>;
// Contract list 1, line 35 (migration 0056; task C1.3): our looks into a customer's Brain, newest first.
/** The most lines GET /api/brains/:slug/looks gives in one answer. */
export const LOOKS_MAX = 200;
export const lookLine = z.object({
  /** The hour of the look, and the newest read in it. */
  at: moment,
  last_at: moment,
  /** The name the person of ours had when they looked. */
  by: z.string(),
  /** The place in the Brain, as its address names it: "map", "things/<id>", "claims/<id>". */
  what: z.string(),
  /** How many reads of that place in that hour. */
  n: z.number().int().min(1),
});
export const looksReply = z.object({ looks: z.array(lookLine).max(LOOKS_MAX) });

// Contract list 1, line 31 (migration 0063; task C2.2): the customer's door, on its own path beside Cloudflare's wall.
/** How long an invitation lives, a code lives, a wrong-code lock holds, and a customer's device stays signed in. */
export const INVITATION_DAYS = 7;
export const CODE_MINUTES = 10;
export const CODE_LOCK_MINUTES = 15;
export const CUSTOMER_SESSION_DAYS = 30;
/** An address as typed: trimmed, at most 254 characters, one "@" with something on each side. The service keeps it in its one form. */
export const typedEmail = z
  .string()
  .trim()
  .min(3)
  .max(254)
  .regex(/^[^@\s]+@[^@\s]+$/);
/** An invitation's token as the link holds it: 32 random bytes in base64url. */
export const invitationToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
/** POST /api/brains/:slug/invitations (a founder): whom, and as what. */
export const inviteBody = z.object({ email: typedEmail, role: z.enum(MEMBER_ROLES) }).strict();
/** POST /api/c/invitations (the Brain's Sahip): an Üye of their own Brain. */
export const customerInviteBody = z.object({ email: typedEmail }).strict();
/** Both invite calls. `mail` says whether the invitation mail went out; "not_sent" means it did not. */
export const inviteReply = z.object({
  invitation: z.object({
    id,
    email: z.string(),
    role: z.enum(MEMBER_ROLES),
    expires_at: moment,
  }),
  mail: z.enum(["sent", "not_sent"]),
});
/**
 * GET /api/c/invitations/:token: what the link opens. "open" names the company; "used" goes on to the sign-in;
 * "closed" (ran out, revoked, its Brain closed, or no such link) names nothing.
 */
export const invitationReply = z.object({
  state: z.enum(["open", "used", "closed"]),
  brain: z.object({ name: z.string() }).nullable(),
});
/** POST /api/c/code: a code to this address. The same answer for every address, known or not. */
export const codeAskBody = z
  .object({ email: typedEmail, invitation: invitationToken.optional() })
  .strict();
export const codeAskReply = z.object({ ok: z.literal(true) });
/** POST /api/c/sign-in: the address and the code it got. */
export const customerSignInBody = z
  .object({ email: typedEmail, code: z.string().regex(/^\d{6}$/) })
  .strict();
export const customerSignInReply = z.object({
  brain: z.object({ slug: z.string(), name: z.string() }),
  role: z.enum(MEMBER_ROLES),
});
/**
 * The same two calls (sign-in and GET /api/c/session) for a person who may open the customer's hub: `hub` is there and
 * true. With a Brain it is today's answer and that word, without one `brain` and `role` are null. `work` says the same of
 * the workspace (/c/alan).
 */
export const customerPlaceReply = z.union([
  customerSignInReply.extend({
    hub: z.literal(true).optional(),
    work: z.literal(true).optional(),
  }),
  z.object({
    brain: z.null(),
    role: z.null(),
    hub: z.literal(true),
    work: z.literal(true).optional(),
  }),
  z.object({
    brain: z.null(),
    role: z.null(),
    hub: z.undefined().optional(),
    work: z.literal(true),
  }),
]);
export type CustomerPlace = z.infer<typeof customerPlaceReply>;
/**
 * Our side of a customer's sign-in, a founder's three presses (/api/customers/<short name>/hub/...). Each names one of
 * the customer's people: a person has at most one open invitation and one open access.
 */
export const hubInviteBody = z
  .strictObject({ person_id: id, hub: z.boolean(), panel: z.boolean() })
  .refine((b) => b.hub || b.panel, { message: "at least one side", path: ["hub"] });
export const hubPersonBody = z.strictObject({ person_id: id });
/** `mail` says whether the invitation's mail went out. */
export const hubInviteReply = z.object({
  invitation: z.object({ id, expires_at: moment }),
  mail: z.enum(["sent", "not_sent"]),
});
export const hubPersonReply = z.object({ ok: z.literal(true) });
/**
 * Why no invitation was made. "no_address": the person has no e-mail on their card. "not_a_customer": the address is one
 * of us or a guest. "signs_in_already": it opens a customer's side today, so end that access first.
 */
export const HUB_INVITE_REFUSALS = [
  "not_allowed",
  "not_found",
  "no_address",
  "not_a_customer",
  "signs_in_already",
  "already_invited",
] as const;
export type HubInviteRefusal = (typeof HUB_INVITE_REFUSALS)[number];
export const customerSignOutReply = z.object({ ok: z.literal(true) });
/**
 * POST /api/c/invitations (the Sahip's own door): always this, the same bytes, whoever the address belongs to (one of
 * us, a guest, a member of a Brain, nobody yet). It never says whether a mail went out: that would tell.
 */
export const customerInviteReply = z.object({ ok: z.literal(true) });
/** POST /api/brains/:slug/invitations and POST /api/c/invitations past the package's seats (C2.3): 409. */
export const noSeatReply = z.object({
  error: z.literal("no_seat"),
  seats: z.number().int().nonnegative(),
});
/**
 * C2.3: a Brain's people as its Sahip (GET /api/c/people) and a founder (GET /api/brains/:slug/people) see them: its
 * open members ("joined"), then its open invitations ("invited", with their end). A held invitation (0066) is a line
 * like any other, and nothing says whether a mail went. `seats` is the package's number, or null (no limit).
 */
export const brainPersonLine = z.object({
  name: z.string().nullable(),
  email: z.string(),
  role: z.enum(MEMBER_ROLES),
  state: z.enum(["joined", "invited"]),
  expires_at: moment.nullable(),
});
export type BrainPersonLine = z.infer<typeof brainPersonLine>;
export const brainPeopleReply = z.object({
  seats: z.number().int().nonnegative().nullable(),
  people: z.array(brainPersonLine),
});
export type BrainPeopleReply = z.infer<typeof brainPeopleReply>;

// ---------- 0073. The preview of a re-sort (plan 6, thread S3, task S3.1 "Önizle") ----------
/** How many moves a preview shows as its examples: the first ten (in the order the run read the facts). */
export const RESECTION_EXAMPLES = 10;
/** S3.2: an applied re-sort can be undone ("Geri al") for this many days. */
export const RESECTION_UNDO_DAYS = 30;
/**
 * POST /api/brains/:slug/resections: a draft of new definitions for one or more sections. A definition equal to the
 * one the Brain uses now is left out; a draft with none left is refused (no_change). Nothing live changes.
 */
export const resectionBody = z.strictObject({
  definitions: z
    .record(z.string().regex(SECTION_LETTER), z.string().trim().min(1).max(2000))
    .refine((d) => Object.keys(d).length >= 1, "at least one section"),
});
/** One move of the set, with the fact's short line and its words (founders only: never in FACE). */
export const resectionExample = z.object({
  claim_id: id,
  short: z.string(),
  body: z.string(),
  from: z.string().regex(SECTION_LETTER),
  to: z.string().regex(SECTION_LETTER),
  /**
   * Its source, for "Kaynak: <name> · <page>. sayfa": the name the file came with (else the record's title) and the
   * page of its passage (null when none). Null for a fact that rests on no record.
   */
  source: z.object({ name: z.string(), page: z.number().int().nullable() }).nullable(),
});
/**
 * One section before and after the previewed set: facts live in it now, facts it would hold, out of it, into it;
 * whether it is ours only (a fact moved in becomes ours only) and its lowest level (`floor`: 3 makes a fact moved in
 * level 3); its first ten moves out (`examples_out`) and first ten in (`examples_in`), in the order the run read them.
 */
export const resectionCount = z.object({
  code: z.string().regex(SECTION_LETTER),
  name: z.string(),
  color: section.shape.color,
  us_only: z.boolean(),
  floor: z.number().int().min(1).max(4),
  before: z.number().int().nonnegative(),
  after: z.number().int().nonnegative(),
  out: z.number().int().nonnegative(),
  in: z.number().int().nonnegative(),
  // S3.2: the facts it would hold after an Uygula that leaves the moves out of ours only where they are (the default).
  // `after` is with them.
  after_default: z.number().int().nonnegative(),
  examples_out: z.array(resectionExample).max(RESECTION_EXAMPLES),
  examples_in: z.array(resectionExample).max(RESECTION_EXAMPLES),
});
/**
 * A draft and its preview. `est_usd` is the price shown before the run, `cost_usd` what the run spent (null before it
 * ran). `stale`: the next step would be refused because the definitions changed: for a draft, running or ready set
 * `based_on` is not `sections_version` (Önizle, Uygula); for an applied one `sections_version` moved past the apply's
 * raise (Geri al); false otherwise. Until the set is `ready`, `moves`, `counts`, `seen` and `skipped` are null and `examples` empty.
 */
export const resectionLine = z.object({
  id,
  state: resection.shape.state,
  definitions: z.record(z.string().regex(SECTION_LETTER), z.string()),
  based_on: z.number().int().min(1),
  sections_version: z.number().int().min(1),
  stale: z.boolean(),
  facts: z.number().int().nonnegative(),
  est_usd: z.number().nonnegative(),
  cost_usd: money,
  made_at: moment,
  made_by: z.object({ id, name: z.string() }),
  ready_at: moment.nullable(),
  seen: z.number().int().nonnegative().nullable(),
  skipped: z.number().int().nonnegative().nullable(),
  moves: z.number().int().nonnegative().nullable(),
  counts: z.array(resectionCount).nullable(),
  examples: z.array(resectionExample).max(RESECTION_EXAMPLES),
  // S3.2: when the set was applied ("Uygula") and undone ("Geri al"); `undo_until` is the last moment Geri al is
  // taken (applied_at + RESECTION_UNDO_DAYS), null when it was not applied or is undone.
  applied_at: moment.nullable(),
  undone_at: moment.nullable(),
  undo_until: moment.nullable(),
  // S3.2: the moves out of a section that is ours only (H, F) into one customers see ("müşteri görür"). Uygula leaves
  // them where they are unless its body asks for them (`include_out_of_ours`). Null until the set is ready.
  out_of_ours: z
    .object({
      count: z.number().int().nonnegative(),
      customer_sees: z.literal(true),
      examples: z.array(resectionExample).max(RESECTION_EXAMPLES),
    })
    .nullable(),
});
export type ResectionLine = z.infer<typeof resectionLine>;
export const resectionReply = z.object({ resection: resectionLine });
/** POST .../undo ("Geri al", S3.2): the line, and how many facts of the set were left where they are. */
export const resectionUndoReply = resectionReply.extend({ left: z.number().int().nonnegative() });
/**
 * POST /api/brains/:slug/resections/:id/apply ("Uygula", S3.2). Empty, or `include_out_of_ours: true` when a founder
 * ticked on purpose that the moves out of ours only (H, F) into a section customers see go too.
 */
export const resectionApplyBody = z.strictObject({
  include_out_of_ours: z.boolean().optional(),
});
/** POST resections/:id/preview over the card's cap: 409, the new price kept on the draft, and the cap it passed. */
export const resectionOverCapReply = z.object({
  error: z.literal("over_cap"),
  cap_usd: z.number().nonnegative(),
  resection: resectionLine,
});
/** GET /api/brains/:slug/resections: the newest drafts first, at most 20, without counts or examples. */
export const resectionsReply = z.object({
  resections: z.array(
    resectionLine
      .omit({ counts: true, examples: true, definitions: true, out_of_ours: true })
      .extend({
        codes: z.array(z.string().regex(SECTION_LETTER)),
      }),
  ),
});

// ---------- Dosyalar (contract lines D-F1 to D-F9; api.md, "Dosyalar"; migration 0089) ----------
/** D-F1. The sorts of the tree: Ad, Boyut, Eklenme tarihi, Bilgi sayısı. Name A to Z; the others largest or newest first. */
export const FILE_TREE_SORTS = ["name", "bytes", "added", "facts"] as const;
/** D-F1. Hepsi, Sorunlu (a fault), Okunuyor (a read level of `reading`), Bilgi çıkmadı (the mark `no_facts`). */
export const FILE_TREE_FILTERS = ["all", "faults", "reading", "no_facts"] as const;
export const FILE_TREE_PAGE = 50;
/** The subfolders one tree read gives at most, by name; `folders_more` says when there are more. */
export const FILE_TREE_FOLDERS_MAX = 500;
// biome-ignore lint/suspicious/noControlCharactersInRegex: a path with a control character is refused
const CONTROL_CHAR = /[\u0001-\u001f\u007f]/;
const folderPath = z
  .string()
  .max(1000)
  .refine((v) => v === "" || (!/(^\/|\/$|\/\/)/.test(v) && !CONTROL_CHAR.test(v)), "a folder path");
/** GET files/tree?path=&sort=&filter=&read_level=&by=&after=&limit= */
export const filesTreeQuery = z.object({
  path: folderPath.default(""),
  sort: z.enum(FILE_TREE_SORTS).default("name"),
  filter: z.enum(FILE_TREE_FILTERS).default("all"),
  read_level: z.enum(FILE_READ_LEVELS).optional(),
  /** Ekleyen: the person who added the files. */
  by: id.optional(),
  after: cursor.optional(),
  limit: pageSize(FILE_TREE_PAGE),
});
/** A folder's running totals (file_total, 0089): the folder and everything under it, removed files left out. */
export const folderLine = z.object({
  path: folderPath,
  /** The last part of the path; '' for the Brain's own row. */
  name: z.string(),
  files: count,
  bytes: count,
  levels: z.object({ listed: count, searchable: count, reading: count, read: count }),
  /** Files with a fault (Sorun): failed, needs_ocr or partial. */
  faults: count,
});
export type FolderLine = z.infer<typeof folderLine>;
export const filesTreeReply = z.object({
  /** The totals of `path` itself (for '' the whole Brain: the start page's numbers), or null when it holds no file. */
  folder: folderLine.nullable(),
  /** Its subfolders that hold a file, by name. Only on the first page (no `after`); [] on the others. */
  folders: z.array(folderLine).max(FILE_TREE_FOLDERS_MAX),
  folders_more: z.boolean(),
  files: z.array(fileLine).max(FILE_TREE_PAGE),
  next: cursor.nullable(),
});
export type FilesTreeReply = z.infer<typeof filesTreeReply>;

/** D-F2. The types GET files/:id/raw serves; any other answers `415 unsupported_type`. */
export const RAW_MIMES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "text/plain",
  "text/csv",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/zip",
  "application/octet-stream",
] as const;
/** D-F2. The types served `inline`; every other allowed type is an `attachment`. */
export const RAW_INLINE_MIMES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
] as const;

/** D-F3. A view is cut at 2,000 rows by 100 columns a sheet (`cut` says so: "ilk 2.000 satır"). */
export const VIEW_ROWS_MAX = 2000;
export const VIEW_COLS_MAX = 100;
/** D-F3. GET files/:id/view: the view the record service made when it read the file (`record.meta.view_key`). */
export const fileViewReply = z.discriminatedUnion("kind", [
  /** Word: cleaned HTML, only the tags of the allow list (task S3). The screen shows it in a sandboxed frame. */
  z.object({ kind: z.literal("html"), html: z.string() }),
  /** Excel and CSV: each sheet's shown values as text, the first row first. */
  z.object({
    kind: z.literal("grid"),
    sheets: z
      .array(
        z.object({
          name: z.string(),
          rows: z.array(z.array(z.string()).max(VIEW_COLS_MAX)).max(VIEW_ROWS_MAX),
          cut: z.boolean(),
        }),
      )
      .min(1),
  }),
  /** PowerPoint: the text of each slide, in order ("Sunumun yazıları"). */
  z.object({
    kind: z.literal("slides"),
    slides: z.array(z.object({ n: z.number().int().min(1), text: z.string() })),
  }),
]);
export type FileViewReply = z.infer<typeof fileViewReply>;

/** D-F4. POST files/:id/move: a new folder, a new name, or both. A name is as an upload's: no control character, no slash. */
export const fileMoveBody = z
  .strictObject({
    path: folderPath.optional(),
    name: z
      .string()
      .trim()
      .min(1)
      .max(255)
      // biome-ignore lint/suspicious/noControlCharactersInRegex: a name with a control character or a slash is refused
      .regex(/^[^\u0000-\u001f\u007f/]*$/)
      .optional(),
  })
  .refine((b) => b.path !== undefined || b.name !== undefined, "path or name");
/** D-F4. POST folders/move: every file at or under `from` moves to stand under `to` instead. */
export const folderMoveBody = z
  .strictObject({ from: folderPath.refine((v) => v !== ""), to: folderPath })
  .refine(
    (b) => b.from !== b.to && !b.to.startsWith(`${b.from}/`),
    "a folder cannot move into itself",
  );
/** D-F4. Both moves answer the Geçmiş line that Geri al takes back, and how many files moved. */
export const fileMoveReply = z.object({ history_id: id, files: count });
export type FileMoveReply = z.infer<typeof fileMoveReply>;

/** D-F5. GET records/:id/facts?after=&limit=<1..200>: the file's facts, in the order of the file. */
export const RECORD_FACTS_PAGE = 200;
export const recordFactsQuery = z.object({
  after: cursor.optional(),
  limit: pageSize(RECORD_FACTS_PAGE),
});
export const recordFact = z.object({
  id,
  kind: z.enum(CLAIM_KINDS),
  short: z.string().nullable(),
  body: z.string(),
  state: z.enum(CLAIM_STATES),
  trust: z.enum(CLAIM_TRUST),
  /** The area (section code). */
  area: z.string(),
  thing: z.object({ id, name: z.string() }).nullable(),
  /**
   * Where its quote stands: `n` is the passage's place (from 0) in the order of GET records/:id/pages, `page` its page,
   * `start` and `end` the quote's offsets in that passage's text. Null for a fact with no passage or quote, or one in a
   * passage the asker may not see.
   */
  at: z
    .object({
      n: count,
      page: z.number().int().nullable(),
      start: count,
      end: count,
    })
    .nullable(),
});
export type RecordFact = z.infer<typeof recordFact>;
export const recordFactsReply = z.object({
  facts: z.array(recordFact).max(RECORD_FACTS_PAGE),
  next: cursor.nullable(),
});

/** D-F7. GET files/search?q=&path=&after=&limit=<1..20>: words and meaning over the passages, grouped by file. */
export const FILE_SEARCH_PAGE = 20;
export const FILE_SEARCH_LINES = 3;
export const filesSearchQuery = z.object({
  q: z.string().trim().min(2).max(200),
  /** Only the files at or under this folder; '' is the whole Brain. */
  path: folderPath.default(""),
  after: cursor.optional(),
  limit: pageSize(FILE_SEARCH_PAGE),
});
export const fileSearchHit = z.object({
  file: fileLine.pick({ id: true, name: true, path: true, mime: true, read_level: true }),
  lines: z
    .array(
      z.object({
        /** The passage's place (from 0) in the order of GET records/:id/pages, and its page. */
        n: count,
        page: z.number().int().nullable(),
        /** The line around the hit, at most 300 characters, and the hit's offsets in it. */
        text: z.string().max(300),
        start: count,
        end: count,
      }),
    )
    .min(1)
    .max(FILE_SEARCH_LINES),
});
export const filesSearchReply = z.object({
  hits: z.array(fileSearchHit).max(FILE_SEARCH_PAGE),
  next: cursor.nullable(),
});
export type FilesSearchReply = z.infer<typeof filesSearchReply>;

/** D-F9. What to read: some files, or a folder (everything at or under it). One of the two. At most 1,000 files by id. */
export const READ_IDS_MAX = 1000;
const readWhat = z.strictObject({
  ids: z.array(id).min(1).max(READ_IDS_MAX).optional(),
  path: folderPath.optional(),
});
const oneOfIdsOrPath = (b: { ids?: unknown; path?: unknown }) =>
  (b.ids === undefined) !== (b.path === undefined);
/** POST files/read-estimate */
export const readEstimateBody = readWhat.refine(oneOfIdsOrPath, "ids or path");
/** The lines an estimate lists at most; `more` says when the folder held more. The counts cover every file. */
export const READ_ESTIMATE_LINES = 1000;
export const readEstimateReply = z.object({
  /** Files and pages that would be read (not read, not reading, not a copy). */
  files: count,
  pages: count,
  /** Left out: already read or being read, and exact copies of a file the Brain has. */
  already_read: count,
  copies: count,
  usd: z.number().nonnegative(),
  minutes: z.number().nonnegative(),
  /** The spend limit the dialog fills in: usd plus 20%, rounded up to the cent. */
  cap_usd: z.number().nonnegative(),
  lines: z
    .array(
      z.object({
        id,
        name: z.string(),
        path: z.string(),
        pages: count,
        read_level: z.enum(FILE_READ_LEVELS),
        /** Önerilen (decision 17), by code alone. */
        suggested: z.boolean(),
      }),
    )
    .max(READ_ESTIMATE_LINES),
  more: z.boolean(),
});
export type ReadEstimateReply = z.infer<typeof readEstimateReply>;
/** POST files/read: the same choice, the limit, and (for a folder) only the suggested files. */
export const readBody = readWhat
  .extend({
    cap_usd: z.number().positive().max(10000).refine(wholeCents, "whole cents"),
    suggested_only: z.boolean().optional(),
  })
  .refine(oneOfIdsOrPath, "ids or path");
/** `202`: the reading's job (its root task; GET /api/tasks/:id follows it) and how many Reader tasks it queued. */
export const readReply = z.object({ job_id: id, files: count });
