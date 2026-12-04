// The shapes the HQ screen and the access service exchange under /api.
// The page that explains them is docs/contracts/api.md. Change both together.

import { z } from "zod";
import { brain, person, runStep, section } from "./tables.js";
import {
  ASK_BACK_MAX_CHOICES,
  FLAG_REASONS,
  MARK_KINDS,
  PHASES,
  RECORD_KINDS,
  TASK_STATES,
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

export const brainCard = brain
  .pick({ id: true, kind: true, name: true, state: true, sector: true, phase: true })
  .extend({
    slug,
    next_meeting: day.nullable(),
    claims: z.number().int().nonnegative(),
    gaps: z.number().int().nonnegative(),
    updated_at: moment,
  });
export type BrainCard = z.infer<typeof brainCard>;

export const brainsReply = z.object({ brains: z.array(brainCard) });

export const sectionCount = section
  .pick({ code: true, name: true, color: true, us_only: true, pos: true })
  .extend({ claims: z.number().int().nonnegative() });

export const brainReply = z.object({
  brain: brainCard,
  summary: z.string().nullable(),
  sections: z.array(sectionCount),
});

/** The states a new Brain may start in, by kind. "ours" is never one: the seed makes our own Brain. */
export const NEW_BRAIN_STATES = {
  company: ["target", "prospect", "customer", "archived"],
  sector: ["sector", "archived"],
} as const;

export const newBrain = z
  .object({
    name: z.string().trim().min(1).max(120),
    kind: z.enum(["company", "sector"]),
    state: brain.shape.state.optional(),
    sector: z.string().trim().min(1).max(80).optional(),
  })
  .refine(
    (b) =>
      b.state === undefined || (NEW_BRAIN_STATES[b.kind] as readonly string[]).includes(b.state),
    { message: "this kind of Brain cannot start in that state", path: ["state"] },
  );
export const newBrainReply = z.object({ brain: brainCard });

/**
 * One run_step row as JSON: without the kept request and reply and without the call's id, plus
 * whose Brain it is.
 * "seq" is the step's number in the order steps were written. The screen keeps the highest
 * it has shown and drops a step it already has: the service sends a short overlap again,
 * because a step can be written late (see docs/contracts/events.md).
 */
export const liveStep = runStep
  .omit({ message: true, at: true, cost_usd: true, seq: true, call_id: true })
  .extend({
    seq: z.number().int().positive(),
    at: moment,
    cost_usd: z.number().nonnegative(),
    brain_slug: z.string().nullable(),
    brain_name: z.string().nullable(),
    // The 1-hour cache writes. The access service sends it from task A1c on; until then it may
    // be left out, and the screen takes a missing one as empty.
    tokens_cache_write_1h: z.number().int().nullable().optional(),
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

/** [1] to [n] under an answer. */
export const answerSource = z.object({
  n: z.number().int().min(1),
  record_id: id,
  passage_id: id.nullable(),
  title: z.string(),
  kind: z.enum(RECORD_KINDS),
  quote: z.string().nullable(),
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
  /** Null: not your conversation, and you are not a Yönetici. */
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
  /** Null: not your question, and you are not a Yönetici. */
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
});
/** "bugün N satır": the day in Europe/Istanbul, and the steps written since it began. */
export const todayReply = z.object({ day, lines: count });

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
    section
      .pick({ code: true, name: true, color: true, pos: true, us_only: true })
      .extend({ claims: count, holes: count }),
  ),
  things: z.array(
    z.object({
      id,
      name: z.string(),
      section_code: z.string(),
      kind: z.string(),
      claims: count,
      latest_at: moment.nullable(),
    }),
  ),
  ties: z.array(z.object({ a: id, b: id, n: count.min(1) }).refine((t) => t.a < t.b)),
  holes: z.array(
    z.object({ section_code: z.string(), question_code: z.string(), label: z.string() }),
  ),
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
});
export type CardField = z.infer<typeof cardField>;
/** Screen: Kim, Biçim, Ne yapar, Nasıl çalışır. Research standard section 7. */
export const CARD_GROUPS = ["who", "shape", "what", "run"] as const;

/** The company card, as kept in brain.card. "for_us" is shown in the Biz view only. */
export const companyCard = z.object({
  title: z.string().nullable(),
  tags: z.array(z.string()),
  groups: z.array(z.object({ key: z.enum(CARD_GROUPS), fields: z.array(cardField) })),
  voice: cardField.nullable(),
  for_us: z.array(z.object({ label: z.string(), value: z.string() })),
});
export type CompanyCard = z.infer<typeof companyCard>;

/** GET /api/brains/:slug/card. */
export const cardReply = z.object({ phase: phase.nullable(), card: companyCard.nullable() });
export type CardReply = z.infer<typeof cardReply>;

export type MarkView = z.infer<typeof markView>;
export type AskBackView = z.infer<typeof askBackView>;
export type ConversationLine = z.infer<typeof conversationLine>;
export type TurnLine = z.infer<typeof turnLine>;
export type AnswerState = (typeof ANSWER_STATES)[number];
