// A customer, its team's versions and its cases (migration 0093; docs/contracts/data.md, "A customer and its cases").
// One place for the three things the other tables keep in three files: the fixed words, one schema per table, and the
// checks word for word. tables.ts, values.ts and checks.ts take them from here, so the drift test covers them too.

import { z } from "zod";
import {
  bigint,
  bool,
  dateOnly,
  int,
  jsonObject,
  numeric,
  text,
  timestamp,
  uuid,
} from "./columns.js";

// ---------- the fixed words. What a person reads on screen comes from a file, never from here ----------
export const CUSTOMER_STATES = ["preparing", "active", "paused", "ended"] as const;
export const DUTY_SIDES = ["theirs", "ours"] as const;
/** How a person likes to be reached. "hub": a line there. */
export const CONTACT_WAYS = ["email", "phone", "hub"] as const;
export const DUTY_TOPICS = ["direction", "daily", "access", "contract"] as const;
/** The five kinds of state. A team's own states are in its version's file, and each says its kind. */
export const CASE_STATE_KINDS = ["new", "working", "waiting", "resting", "closed"] as const;
export const CASE_WAITS_FOR = ["customer", "outsider"] as const;
export const CASE_ASKS_FOR = ["answer", "decision"] as const;
export const CASE_RESULT_KINDS = ["good", "bad", "no_answer", "refused", "stopped"] as const;
/** What a score leads to: over the line, one answer away from it, under it, or stopped by a rule. */
export const SCORE_OUTCOMES = ["passed", "one_answer", "under_line", "stopped"] as const;
/** Why a case came into its state. */
export const CASE_STATE_BECAUSE = ["opened", ...SCORE_OUTCOMES, "person"] as const;
export const CASE_CLAIM_MARKS = ["sourced", "guess", "unknown"] as const;
/** What the terms of a site say to a program: "ask" allows none until somebody asked and got a yes. */
export const SITE_VERDICTS = ["open", "ask", "closed"] as const;
/** Why a program that read the terms of a site says so (site_terms). */
export const SITE_TERMS_WHY = [
  ...["programs", "copying", "private", "robots", "not_seen", "not_proven"],
  ...["nothing_said", "no_terms"],
] as const;
export const CASE_TIE_KINDS = ["rests_on", "confirms", "conflicts", "corrects"] as const;
export const CASE_CHECK_VERDICTS = ["holds", "does_not_hold", "cannot_open"] as const;
/** The quick score is made for the card, the second one from the finished file. */
export const SCORE_STAGES = ["card", "file"] as const;
export const SCORE_ANSWER_KINDS = ["signal", "rule"] as const;
export const SCORE_ANSWERS = ["full", "half", "none", "yes", "no", "unknown"] as const;
/** Why an answer the agent gave counts as unknown. */
export const SCORE_HELD_BACK = [
  "no_claim",
  "guess",
  "failed_check",
  "cannot_open",
  "too_old",
  "replaced",
  "not_yet",
  "fell_with",
  "weak_grade",
] as const;
/** How good a source is for this one thing: A first hand, F nobody can say. */
export const SOURCE_GRADES = ["A", "B", "C", "D", "E", "F"] as const;
/** What a claim says of a page it looked at. "part": seen, but not whole. */
export const PAGE_OPENED = ["content", "part", "refused", "empty"] as const;
/** What the page reader says (docs/page-reader.md), and why it saw a part, or nothing. */
export const CASE_PAGE_OPENED = [...PAGE_OPENED, "shut", "failed"] as const;
export const CASE_PAGE_WHY = [
  ...["script", "cut"],
  ...["needs_browser", "not_a_page", "picture", "no_words"],
  ...["address", "closed", "ask", "terms", "robots", "robots_unread", "pause"],
  ...["network", "time", "stopped"],
] as const;
export const CUSTOMER_LOG_ACTS = [
  "added",
  "changed",
  "handed_in",
  "corrected",
  "erased",
  "read_back",
] as const;
export const CUSTOMER_LOG_OBJECTS = [
  "customer",
  "short_name",
  "person",
  "duty",
  "product",
  "version",
  "case",
  "state",
  "claim",
  "tie",
  "check",
  "score",
  "work",
  "answer",
  "page",
  "run",
  ...["access", "invitation", "settings"],
  ...["file", "stage", "stage_date", "approval", "delivery", "test", "test_result"],
  ...["draft", "private_note"],
  ...["meeting", "meeting_person", "point", "note", "decision", "task", "request", "request_line"],
  ...["document", "measure", "measure_value", "system_access", "letter", "calendar"],
  ...["gate", "memory", "team_draft", "logo", "setup"],
] as const;

// ---------- a run of a team on one case (0101) ----------
/** What a run is asked for: the quick card alone, or the whole file. */
export const CASE_RUN_GOALS = ["card", "file"] as const;
export const CASE_RUN_STATES = ["waiting", "running", "done", "stopped", "failed"] as const;
/** Why it stopped, why it failed, or why it waits again. */
export const CASE_RUN_REASONS = [
  ...["rule", "below_line", "money", "person", "case_closed", "words_gone", "waited", "gate"],
  ...["refused_twice", "declined", "not_recorded", "broken"],
  ...["model_down", "search_down", "cut_off"],
] as const;
export const CASE_STEP_PARTS = [
  "door",
  "terms",
  "quick",
  "gather",
  "check",
  "repair",
  "recheck",
  ...["sceptic", "ideas", "attack"],
  "write",
  "logo",
  "file",
] as const;
export const CASE_STEP_KINDS = [
  "order",
  "model",
  "search",
  "page",
  "picture",
  "hand_in",
  "note",
] as const;
export const CASE_STEP_STATES = ["ok", "failed", "skipped"] as const;

/**
 * Short names nobody gets: addresses of our own, and words a page of ours may need. The database checks the shape, the
 * command checks this list.
 */
export const RESERVED_SHORT_NAMES: readonly string[] = [
  "admin",
  "api",
  "app",
  "assets",
  "auth",
  "customer",
  "customers",
  "demo",
  "docs",
  "help",
  "hq",
  "login",
  "mail",
  "newengine",
  "newfleet",
  "newmill",
  "newshift",
  "newworker",
  "ornek",
  "sablonlar",
  "share",
  "staging",
  "status",
  "support",
  "test",
  "www",
  "yeni",
];

/** Who did something: a person of ours or theirs by id, an agent or a rule by its key. Never a name. */
export const WHO =
  /^((ours|theirs):[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|(agent|rule):[a-z][a-z0-9_]{0,39})$/;
/** A key in a team's file: small letters, digits, underscores. */
export const FILE_KEY = /^[a-z][a-z0-9_]{0,59}$/;
export const SHORT_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// ---------- the tables ----------
// The forms of who, an address, a folder and a sum are the database's checks: here they are plain text.
const who = text;
const key = text.regex(FILE_KEY);
const line = (max: number) => text.min(1).max(max);
const web = (max: number) => text.min(1).max(max);
/** A site: "ornek.example", without "www." and without an address around it. */
export const SITE_HOST = /^(?!www\.)[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const count = int.min(1);
const points = int.min(0).max(100);

export const customer = z.object({
  id: uuid,
  name: line(200),
  state: z.enum(CUSTOMER_STATES),
  language: text.regex(/^[a-z]{2}$/),
  time_zone: line(60),
  first_day: dateOnly.nullable(),
  created_at: timestamp,
  /** Its own site, a host without "www." */
  site: web(253).nullable(),
});

/** Every short name a customer has or had. Readable before a customer is named: it is how one is found. */
export const customerShortName = z.object({
  short: text.regex(SHORT_NAME).min(2).max(40),
  customer_id: uuid,
  since: timestamp,
  until: timestamp.nullable(),
});

/** A person on the customer's side. Not a sign-in. The name is empty only after an erase. */
export const customerPerson = z.object({
  id: uuid,
  customer_id: uuid,
  name: line(200).nullable(),
  address_as: line(100).nullable(),
  job_title: line(200).nullable(),
  active_from: dateOnly,
  active_until: dateOnly.nullable(),
  erased_at: timestamp.nullable(),
  /** 0108: how they can be reached, for the hub. An erase empties these too. */
  email: text.nullable(),
  phone: text.nullable(),
  reach_from: text.nullable(),
  reach_until: text.nullable(),
  prefers: z.enum(CONTACT_WAYS).nullable(),
  about: line(300).nullable(),
});

/** Who answers for a topic, on one side. A change ends the row and starts a new one. */
export const customerDuty = z.object({
  id: uuid,
  customer_id: uuid,
  side: z.enum(DUTY_SIDES),
  topic: z.enum(DUTY_TOPICS),
  their_person: uuid.nullable(),
  their_deputy: uuid.nullable(),
  our_person: uuid.nullable(),
  our_deputy: uuid.nullable(),
  since: dateOnly,
  until: dateOnly.nullable(),
});

export const customerProduct = z.object({
  id: uuid,
  customer_id: uuid,
  product: text.regex(/^[a-z][a-z0-9_]{1,39}$/),
  line: line(300).nullable(),
  state: z.enum(CUSTOMER_STATES),
  since: dateOnly.nullable(),
  until: dateOnly.nullable(),
  /** The most its runs may cost in a month, in dollars. Empty: none may start. */
  month_usd: numeric.nullable(),
});

/** One saved state of a team's settings, whole: `{ team, profile, instructions }`. Never changed. */
export const teamVersion = z.object({
  id: uuid,
  customer_id: uuid,
  product_id: uuid,
  team: text.regex(/^[a-z][a-z0-9-]{1,39}$/),
  n: count,
  folder: text,
  sha256: text,
  file: jsonObject,
  who,
  at: timestamp,
  /** 0115: the version it was changed from, what changed (workPatch), and why. */
  made_from: uuid.nullable(),
  patch: jsonObject.nullable(),
  note: line(300).nullable(),
  /** One start's own settings. It has the number of the version it was made from and is never the one in use. */
  for_run: bool,
});

export const customerCase = z.object({
  id: uuid,
  customer_id: uuid,
  product_id: uuid,
  no: count,
  name: line(200),
  address: web(500).nullable(),
  /** The address in its compared form (search/address.ts): one case an address in a team. */
  address_key: line(500).nullable(),
  other_names: z.array(text),
  fields: jsonObject,
  mode: text.regex(/^[a-z][a-z0-9_]{0,39}$/),
  version_id: uuid,
  who,
  at: timestamp,
});

/** A page an agent looked at, and whether it really showed something. */
export const lookedAt = z.object({ address: web(2000), opened: z.enum(PAGE_OPENED) });

/** One statement of a case. Its words are empty only after an erase of the person it is about. */
export const caseClaim = z.object({
  id: uuid,
  customer_id: uuid,
  case_id: uuid,
  no: count,
  question: key,
  mark: z.enum(CASE_CLAIM_MARKS),
  text: line(2000).nullable(),
  value: line(200).nullable(),
  /** Looked for and not there. It has no words to quote, so it names the pages it looked at. */
  absent: bool,
  event: key.nullable(),
  happened_on: dateOnly.nullable(),
  source_address: web(2000).nullable(),
  source_title: line(500).nullable(),
  source_date: dateOnly.nullable(),
  read_at: timestamp.nullable(),
  quote: line(2000).nullable(),
  basis: line(2000).nullable(),
  looked_at: z.array(z.unknown()).min(1).nullable(), // each one a lookedAt: the database holds the form
  /** What was typed into a search for it (0096). */
  searched: z.array(line(200)).min(1).max(20).nullable(),
  about_person: text.nullable(),
  /** The lines of the customer's profile it rests on, by key. Only a line of the writer has them. */
  profile_lines: z
    .array(text.regex(/^[a-z][a-z0-9_-]{0,59}$/))
    .min(1)
    .nullable(),
  test: bool,
  model: line(100).nullable(),
  version_id: uuid,
  run_id: uuid.nullable(),
  who,
  at: timestamp,
  erased_at: timestamp.nullable(),
});

export const caseClaimTie = z.object({
  id: uuid,
  customer_id: uuid,
  case_id: uuid,
  from_claim: uuid,
  to_claim: uuid,
  kind: z.enum(CASE_TIE_KINDS),
  who,
  at: timestamp,
});

export const caseClaimCheck = z.object({
  id: uuid,
  customer_id: uuid,
  case_id: uuid,
  claim_id: uuid,
  verdict: z.enum(CASE_CHECK_VERDICTS),
  saw: line(2000).nullable(),
  model: line(100).nullable(),
  run_id: uuid.nullable(),
  who,
  at: timestamp,
  source_grade: z.enum(SOURCE_GRADES).nullable(),
  /** 1 a second source says the same, to 6 nobody can say. */
  fact_grade: int.min(1).max(6).nullable(),
  /** The numbers of the claims whose pages carry the same words: together they are one source. */
  same_text_as: z.array(int).nullable(),
});

export const caseScore = z.object({
  id: uuid,
  customer_id: uuid,
  case_id: uuid,
  n: count,
  version_id: uuid,
  stage: z.enum(SCORE_STAGES),
  scored_on: dateOnly,
  proven: points,
  possible: points,
  line: int.min(1).max(100),
  outcome: z.enum(SCORE_OUTCOMES),
  asks: key.nullable(),
  test: bool,
  run_id: uuid.nullable(),
  who,
  at: timestamp,
});

/** One line of a score: a signal with its points, or a stop rule with its answer. */
export const caseScoreAnswer = z.object({
  customer_id: uuid,
  case_id: uuid,
  score_id: uuid,
  kind: z.enum(SCORE_ANSWER_KINDS),
  key,
  part: key.nullable(),
  /** What the agent answered, and what counted. They differ only when `held_back` says why. */
  said: z.enum(SCORE_ANSWERS),
  answer: z.enum(SCORE_ANSWERS),
  held_back: z.enum(SCORE_HELD_BACK).nullable(),
  proven: points,
  possible: points,
  why: line(1000).nullable(),
});

export const caseScoreClaim = z.object({
  customer_id: uuid,
  case_id: uuid,
  score_id: uuid,
  kind: z.enum(SCORE_ANSWER_KINDS),
  key: text,
  claim_id: uuid,
});

/** One stay of a case in a state. The row without `until` is where it stands now. */
export const caseState = z.object({
  id: uuid,
  customer_id: uuid,
  case_id: uuid,
  state: key,
  kind: z.enum(CASE_STATE_KINDS),
  waits_for: z.enum(CASE_WAITS_FOR).nullable(),
  asks_for: z.enum(CASE_ASKS_FOR).nullable(),
  next_step: line(300).nullable(),
  next_on: dateOnly.nullable(),
  owner: who.nullable(),
  because: z.enum(CASE_STATE_BECAUSE),
  score_id: uuid.nullable(),
  result: key.nullable(),
  result_kind: z.enum(CASE_RESULT_KINDS).nullable(),
  stop_rule: key.nullable(),
  claim_id: uuid.nullable(),
  reason: line(1000).nullable(),
  version_id: uuid,
  who,
  at: timestamp,
  until: timestamp.nullable(),
});

/** One answer to a signal or a stop rule, as it was handed in. Which one counts is the score's to say. */
export const caseAnswer = z.object({
  id: uuid,
  customer_id: uuid,
  case_id: uuid,
  no: count,
  kind: z.enum(SCORE_ANSWER_KINDS),
  key,
  said: z.enum(SCORE_ANSWERS),
  claims: z.array(uuid),
  why: line(1000).nullable(),
  who,
  at: timestamp,
});

/** The sites whose terms somebody read, one list for all teams. The newest number counts. Never changed, and names no customer. */
export const siteList = z.object({
  id: uuid,
  n: count,
  sha256: text,
  file: jsonObject,
  who,
  at: timestamp,
});

/** One time a page was opened for a case. Its words go after some days, the rest stays. */
export const casePage = z.object({
  id: uuid,
  customer_id: uuid,
  case_id: uuid,
  address: web(2000),
  opened: z.enum(CASE_PAGE_OPENED),
  why: z.enum(CASE_PAGE_WHY).nullable(),
  status: int.nullable(),
  final_address: web(2000).nullable(),
  title: line(300).nullable(),
  page_day: dateOnly.nullable(),
  text: z.string().nullable(),
  beside: jsonObject.nullable(),
  sha256: text.nullable(),
  list_id: uuid.nullable(),
  run_id: uuid.nullable(),
  who,
  at: timestamp,
});

/** One order for one case, and how far it came. */
export const caseRun = z.object({
  id: uuid,
  customer_id: uuid,
  /** 0115: its number in the customer. The database counts. */
  no: count,
  case_id: uuid,
  version_id: uuid,
  goal: z.enum(CASE_RUN_GOALS),
  /** The models, their prices' days and how deep, as ordered (RunSetup in services/access/src/data/customer/runs.ts). */
  setup: jsonObject,
  limit_usd: numeric,
  state: z.enum(CASE_RUN_STATES),
  reason: z.enum(CASE_RUN_REASONS).nullable(),
  detail: key.nullable(),
  /** One more each time a runner takes it. An earlier runner may then do nothing more. */
  tries: int.min(0),
  /** How often its runner died, since somebody last looked. */
  lapses: int.min(0),
  lease_until: timestamp.nullable(),
  wake_at: timestamp,
  started_at: timestamp.nullable(),
  ended_at: timestamp.nullable(),
  /** Its steps still hold what was said. Without that it can't go on. */
  has_words: bool,
  /** 0102: how its searches went and what it left out, in numbers and keys. Written when it ends. */
  tally: jsonObject.nullable(),
  /** 0102: since when a service it needs answers nothing. */
  waits_since: timestamp.nullable(),
  who,
  at: timestamp,
});

/** One call, search, page or hand-in of a run. Its words go after some days, the rest stays. */
export const caseStep = z.object({
  run_id: uuid,
  n: count,
  customer_id: uuid,
  part: z.enum(CASE_STEP_PARTS),
  /** Which conversation of the run. Empty for a step of code. */
  talk: count.nullable(),
  kind: z.enum(CASE_STEP_KINDS),
  state: z.enum(CASE_STEP_STATES),
  page_id: uuid.nullable(),
  model: line(100).nullable(),
  tokens_in: int.nullable(),
  tokens_out: int.nullable(),
  tokens_cache_read: int.nullable(),
  tokens_cache_write: int.nullable(),
  tokens_cache_write_1h: int.nullable(),
  cost_usd: numeric,
  ms: int.nullable(),
  error: line(1000).nullable(),
  message: z.unknown().nullable(),
  call_id: uuid.nullable(),
  who,
  at: timestamp,
});

/** A site opened for one brand before anybody read its terms. Names no customer. */
export const siteFirst = z.object({ host: text, case_id: uuid, at: timestamp, wanted: int });

/**
 * What a program read in the terms of a site before it read anything else there. One list for all teams beside the one people
 * write (site_list), whose lines always win. The newest row of a site counts, for so many days. Names no customer.
 */
export const siteTerms = z.object({
  id: uuid,
  host: text,
  verdict: z.enum(SITE_VERDICTS),
  why: z.enum(SITE_TERMS_WHY),
  address: text.nullable(),
  sentence: text.nullable(),
  looked: z.array(z.unknown()),
  model: text.nullable(),
  who,
  at: timestamp,
});

/** One line for every act. Ids and fixed words only: no name, no quote, no address. */
export const customerLog = z.object({
  id: uuid,
  seq: bigint,
  customer_id: uuid,
  at: timestamp,
  who,
  act: z.enum(CUSTOMER_LOG_ACTS),
  object: z.enum(CUSTOMER_LOG_OBJECTS),
  object_id: uuid.nullable(),
  case_id: uuid.nullable(),
  result: text.regex(/^[a-z0-9_/.-]{1,80}$/).nullable(),
  source: uuid.nullable(),
  version_id: uuid.nullable(),
  run_id: uuid.nullable(),
  ms: bigint.nullable(),
  cost_usd: numeric.nullable(),
  test: bool,
  corrects: uuid.nullable(),
  /** When the work was done, as its file says. "at" is when the file came in. */
  ended_at: timestamp.nullable(),
});

export const customerTables = {
  customer,
  customer_short_name: customerShortName,
  customer_person: customerPerson,
  customer_duty: customerDuty,
  customer_product: customerProduct,
  team_version: teamVersion,
  customer_case: customerCase,
  case_claim: caseClaim,
  case_claim_tie: caseClaimTie,
  case_claim_check: caseClaimCheck,
  case_answer: caseAnswer,
  case_score: caseScore,
  case_score_answer: caseScoreAnswer,
  case_score_claim: caseScoreClaim,
  case_state: caseState,
  case_page: casePage,
  case_run: caseRun,
  case_step: caseStep,
  site_list: siteList,
  site_first: siteFirst,
  site_terms: siteTerms,
  customer_log: customerLog,
} as const;

export type Customer = z.infer<typeof customer>;
export type CustomerPerson = z.infer<typeof customerPerson>;
export type CustomerDuty = z.infer<typeof customerDuty>;
export type CustomerProduct = z.infer<typeof customerProduct>;
export type TeamVersion = z.infer<typeof teamVersion>;
export type CustomerCase = z.infer<typeof customerCase>;
export type CaseClaim = z.infer<typeof caseClaim>;
export type CaseClaimTie = z.infer<typeof caseClaimTie>;
export type CaseClaimCheck = z.infer<typeof caseClaimCheck>;
export type CaseAnswer = z.infer<typeof caseAnswer>;
export type CaseScore = z.infer<typeof caseScore>;
export type CaseScoreAnswer = z.infer<typeof caseScoreAnswer>;
export type CaseScoreClaim = z.infer<typeof caseScoreClaim>;
export type CaseState = z.infer<typeof caseState>;
export type CasePage = z.infer<typeof casePage>;
export type CaseRun = z.infer<typeof caseRun>;
export type CaseStep = z.infer<typeof caseStep>;
export type SiteList = z.infer<typeof siteList>;
export type SiteFirst = z.infer<typeof siteFirst>;
export type SiteTerms = z.infer<typeof siteTerms>;
export type CustomerLog = z.infer<typeof customerLog>;

export const CUSTOMER_CHECKED_VALUES = {
  "customer.state": CUSTOMER_STATES,
  "customer_product.state": CUSTOMER_STATES,
  "customer_duty.side": DUTY_SIDES,
  "customer_duty.topic": DUTY_TOPICS,
  "case_claim.mark": CASE_CLAIM_MARKS,
  "case_claim_tie.kind": CASE_TIE_KINDS,
  "case_claim_check.verdict": CASE_CHECK_VERDICTS,
  "case_claim_check.source_grade": SOURCE_GRADES,
  "case_answer.kind": SCORE_ANSWER_KINDS,
  "case_answer.said": SCORE_ANSWERS,
  "case_page.opened": CASE_PAGE_OPENED,
  "case_page.why": CASE_PAGE_WHY,
  "case_run.goal": CASE_RUN_GOALS,
  "case_run.state": CASE_RUN_STATES,
  "case_step.part": CASE_STEP_PARTS,
  "case_step.kind": CASE_STEP_KINDS,
  "case_step.state": CASE_STEP_STATES,
  "case_score.stage": SCORE_STAGES,
  "case_score.outcome": SCORE_OUTCOMES,
  "case_score_answer.kind": SCORE_ANSWER_KINDS,
  "case_score_answer.said": SCORE_ANSWERS,
  "case_score_answer.answer": SCORE_ANSWERS,
  "case_score_answer.held_back": SCORE_HELD_BACK,
  "case_score_claim.kind": SCORE_ANSWER_KINDS,
  "case_state.kind": CASE_STATE_KINDS,
  "case_state.waits_for": CASE_WAITS_FOR,
  "case_state.asks_for": CASE_ASKS_FOR,
  "case_state.because": CASE_STATE_BECAUSE,
  "case_state.result_kind": CASE_RESULT_KINDS,
  "site_terms.verdict": SITE_VERDICTS,
  "site_terms.why": SITE_TERMS_WHY,
  "customer_log.act": CUSTOMER_LOG_ACTS,
  "customer_log.object": CUSTOMER_LOG_OBJECTS,
} as const;

// ---------- the two ways in from a screen (docs/contracts/api.md, "A customer's cases") ----------
/** What POST /api/cases/files, /start and /run answer: the lines a command would print, and the case they are about. */
export const caseWayReply = z.object({
  ok: z.literal(true),
  lines: z.array(z.string()),
  case: uuid.nullable(),
  /** The run that was ordered, stopped or sent on. */
  run: uuid.optional(),
});
/** Not taken, and nothing was written (422). The lines say why. */
export const caseWayRefusal = z.object({ error: z.literal("refused"), lines: z.array(z.string()) });

// ---------- the checks, word for word as PostgreSQL 16 prints them. The schemas above mirror them ----------
export const CUSTOMER_EXPECTED_CHECKS = {
  case_answer: [
    "CHECK (((char_length(why) >= 1) AND (char_length(why) <= 1000)))",
    "CHECK (((said = 'unknown'::text) OR ((kind = 'rule'::text) = (said = ANY (ARRAY['yes'::text, 'no'::text])))))",
    "CHECK ((key ~ '^[a-z][a-z0-9_]{0,59}$'::text))",
    "CHECK ((no > 0))",
  ],
  case_claim: [
    "CHECK ((about_person ~ '^p[0-9]{1,3}$'::text))",
    "CHECK (((NOT absent) OR (mark = 'sourced'::text)))",
    "CHECK (((char_length(basis) >= 1) AND (char_length(basis) <= 2000)))",
    "CHECK (((who ~~ 'agent:%'::text) = (model IS NOT NULL)))",
    "CHECK ((event ~ '^[a-z][a-z0-9_]{0,59}$'::text))",
    "CHECK (((event IS NULL) = (happened_on IS NULL)))",
    'CHECK (((jsonb_typeof(looked_at) = \'array\'::text) AND (jsonb_array_length(looked_at) > 0) AND (NOT jsonb_path_exists(looked_at, \'$[*]?(!(@."address" like_regex "^https?://") || !(((@."opened" == "content" || @."opened" == "part") || @."opened" == "refused") || @."opened" == "empty"))\'::jsonpath))))',
    "CHECK (((char_length(model) >= 1) AND (char_length(model) <= 100)))",
    "CHECK ((no > 0))",
    "CHECK (((profile_lines IS NULL) OR ((mark = 'guess'::text) AND (array_to_string(profile_lines, ','::text, ''::text) ~ '^[a-z][a-z0-9_-]{0,59}(,[a-z][a-z0-9_-]{0,59})*$'::text))))",
    "CHECK ((question ~ '^[a-z][a-z0-9_]{0,59}$'::text))",
    "CHECK (((char_length(quote) >= 1) AND (char_length(quote) <= 2000)))",
    'CHECK (((jsonb_typeof(searched) = \'array\'::text) AND ((jsonb_array_length(searched) >= 1) AND (jsonb_array_length(searched) <= 20)) AND (NOT jsonb_path_exists(searched, \'$[*]?((@.type() != "string" || !(@ like_regex "^.{1,200}$" flag "s")) || !(@ like_regex "[^[:space:]]"))\'::jsonpath))))',
    "CHECK (((source_address ~ '^https?://'::text) AND (char_length(source_address) <= 2000)))",
    "CHECK (((char_length(source_title) >= 1) AND (char_length(source_title) <= 500)))",
    "CHECK (((char_length(text) >= 1) AND (char_length(text) <= 2000)))",
    "CHECK (((char_length(value) >= 1) AND (char_length(value) <= 200)))",
    "CHECK (\nCASE\n    WHEN (erased_at IS NOT NULL) THEN ((text IS NULL) AND (value IS NULL) AND (quote IS NULL) AND (basis IS NULL) AND (looked_at IS NULL) AND (searched IS NULL) AND (source_address IS NULL) AND (source_title IS NULL) AND (about_person IS NOT NULL))\n    WHEN (text IS NULL) THEN false\n    WHEN (mark = 'guess'::text) THEN ((basis IS NOT NULL) AND (quote IS NULL) AND (source_address IS NULL))\n    WHEN (mark = 'unknown'::text) THEN ((looked_at IS NOT NULL) AND (value IS NULL) AND (quote IS NULL) AND (source_address IS NULL))\n    WHEN absent THEN ((looked_at IS NOT NULL) AND (read_at IS NOT NULL) AND (quote IS NULL) AND (source_address IS NULL) AND (NOT jsonb_path_exists(looked_at, '$[*]?(@.\"opened\" != \"content\")'::jsonpath)))\n    WHEN ((who ~~ 'agent:%'::text) OR (who ~~ 'rule:%'::text)) THEN ((source_address IS NOT NULL) AND (source_title IS NOT NULL) AND (quote IS NOT NULL) AND (read_at IS NOT NULL))\n    ELSE true\nEND)",
  ],
  case_claim_check: [
    "CHECK (((fact_grade >= 1) AND (fact_grade <= 6)))",
    "CHECK (((cardinality(same_text_as) >= 1) AND (cardinality(same_text_as) <= 100)))",
    "CHECK (((verdict = 'holds'::text) OR ((source_grade IS NULL) AND (fact_grade IS NULL))))",
    "CHECK (((who ~~ 'agent:%'::text) = (model IS NOT NULL)))",
    "CHECK (((char_length(model) >= 1) AND (char_length(model) <= 100)))",
    "CHECK (((char_length(saw) >= 1) AND (char_length(saw) <= 2000)))",
  ],
  case_claim_tie: ["CHECK ((to_claim <> from_claim))"],
  case_page: [
    "CHECK (((address ~ '^https?://'::text) AND (char_length(address) <= 2000)))",
    "CHECK (((char_length(title) >= 1) AND (char_length(title) <= 300)))",
    "CHECK (((final_address ~ '^https?://'::text) AND (char_length(final_address) <= 2000)))",
    "CHECK (((status >= 100) AND (status <= 599)))",
    "CHECK ((jsonb_typeof(beside) = 'object'::text))",
    "CHECK ((sha256 ~ '^[0-9a-f]{64}$'::text))",
    "CHECK (\nCASE opened\n    WHEN 'part'::text THEN COALESCE((why = ANY (ARRAY['script'::text, 'cut'::text, 'picture'::text])), false)\n    WHEN 'empty'::text THEN COALESCE((why = ANY (ARRAY['needs_browser'::text, 'not_a_page'::text, 'picture'::text, 'no_words'::text])), false)\n    WHEN 'shut'::text THEN COALESCE((why = ANY (ARRAY['address'::text, 'closed'::text, 'ask'::text, 'terms'::text, 'robots'::text, 'robots_unread'::text, 'pause'::text])), false)\n    WHEN 'failed'::text THEN COALESCE((why = ANY (ARRAY['network'::text, 'time'::text, 'stopped'::text])), false)\n    ELSE (why IS NULL)\nEND)",
    "CHECK (\nCASE\n    WHEN (opened = ANY (ARRAY['content'::text, 'part'::text])) THEN ((sha256 IS NOT NULL) AND ((text IS NULL) = (beside IS NULL)))\n    ELSE ((title IS NULL) AND (page_day IS NULL) AND (text IS NULL) AND (beside IS NULL) AND (sha256 IS NULL))\nEND)",
  ],
  case_run: [
    "CHECK ((no > 0))",
    "CHECK ((jsonb_typeof(setup) = 'object'::text))",
    "CHECK ((jsonb_typeof(tally) = 'object'::text))",
    "CHECK (((limit_usd > (0)::numeric) AND (limit_usd < 'Infinity'::numeric)))",
    "CHECK ((detail ~ '^[a-z][a-z0-9_]{0,59}$'::text))",
    "CHECK ((tries >= 0))",
    "CHECK ((lapses >= 0))",
    "CHECK (\nCASE state\n    WHEN 'stopped'::text THEN COALESCE((reason = ANY (ARRAY['rule'::text, 'below_line'::text, 'money'::text, 'person'::text, 'case_closed'::text, 'words_gone'::text, 'waited'::text, 'gate'::text])), false)\n    WHEN 'failed'::text THEN COALESCE((reason = ANY (ARRAY['refused_twice'::text, 'declined'::text, 'not_recorded'::text, 'broken'::text])), false)\n    WHEN 'waiting'::text THEN ((reason IS NULL) OR (reason = ANY (ARRAY['model_down'::text, 'search_down'::text, 'cut_off'::text])))\n    ELSE (reason IS NULL)\nEND)",
    "CHECK (((state = 'running'::text) = (lease_until IS NOT NULL)))",
    "CHECK (((state = ANY (ARRAY['done'::text, 'stopped'::text, 'failed'::text])) = (ended_at IS NOT NULL)))",
    "CHECK ((has_words OR (state <> ALL (ARRAY['waiting'::text, 'running'::text]))))",
  ],
  case_step: [
    "CHECK ((n > 0))",
    "CHECK ((talk > 0))",
    "CHECK (((char_length(model) >= 1) AND (char_length(model) <= 100)))",
    "CHECK (((cost_usd >= (0)::numeric) AND (cost_usd < 'Infinity'::numeric)))",
    "CHECK ((ms >= 0))",
    "CHECK (((char_length(error) >= 1) AND (char_length(error) <= 1000)))",
    "CHECK (((page_id IS NOT NULL) = ((kind = ANY (ARRAY['page'::text, 'picture'::text])) AND (state = 'ok'::text))))",
  ],
  case_score: [
    "CHECK ((asks ~ '^[a-z][a-z0-9_]{0,59}$'::text))",
    "CHECK (((outcome = 'one_answer'::text) = (asks IS NOT NULL)))",
    "CHECK ((n > 0))",
    "CHECK (((0 <= proven) AND (proven <= possible) AND (possible <= 100) AND ((line >= 1) AND (line <= 100))))",
  ],
  case_score_answer: [
    "CHECK (\nCASE\n    WHEN (held_back IS NULL) THEN (answer = said)\n    ELSE ((answer = 'unknown'::text) AND (said <> 'unknown'::text))\nEND)",
    "CHECK ((key ~ '^[a-z][a-z0-9_]{0,59}$'::text))",
    "CHECK ((part ~ '^[a-z][a-z0-9_]{0,59}$'::text))",
    "CHECK (((0 <= proven) AND (proven <= possible) AND (possible <= 100)))",
    "CHECK (\nCASE kind\n    WHEN 'signal'::text THEN ((part IS NOT NULL) AND (said <> ALL (ARRAY['yes'::text, 'no'::text])) AND (answer <> ALL (ARRAY['yes'::text, 'no'::text])))\n    ELSE ((part IS NULL) AND (possible = 0) AND (said = ANY (ARRAY['yes'::text, 'no'::text, 'unknown'::text])) AND (answer = ANY (ARRAY['yes'::text, 'no'::text, 'unknown'::text])))\nEND)",
    "CHECK (((char_length(why) >= 1) AND (char_length(why) <= 1000)))",
  ],
  case_state: [
    "CHECK ((((kind = 'closed'::text) = (result IS NOT NULL)) AND ((result IS NULL) = (result_kind IS NULL))))",
    "CHECK (((char_length(next_step) >= 1) AND (char_length(next_step) <= 300)))",
    "CHECK (\nCASE\n    WHEN (kind = 'closed'::text) THEN ((next_step IS NULL) AND (next_on IS NULL) AND (owner IS NULL))\n    ELSE ((next_step IS NOT NULL) AND (next_on IS NOT NULL) AND (owner IS NOT NULL))\nEND)",
    "CHECK (((char_length(reason) >= 1) AND (char_length(reason) <= 1000)))",
    "CHECK ((result ~ '^[a-z][a-z0-9_]{0,59}$'::text))",
    "CHECK ((state ~ '^[a-z][a-z0-9_]{0,59}$'::text))",
    "CHECK ((stop_rule ~ '^[a-z][a-z0-9_]{0,59}$'::text))",
    "CHECK ((((NOT (result_kind IS DISTINCT FROM 'stopped'::text)) = (stop_rule IS NOT NULL)) AND ((claim_id IS NULL) OR (stop_rule IS NOT NULL))))",
    "CHECK ((until >= at))",
    "CHECK ((((kind = 'waiting'::text) = (waits_for IS NOT NULL)) AND ((NOT (waits_for IS DISTINCT FROM 'customer'::text)) = (asks_for IS NOT NULL))))",
  ],
  customer: [
    "CHECK ((language ~ '^[a-z]{2}$'::text))",
    "CHECK (((char_length(name) >= 1) AND (char_length(name) <= 200)))",
    "CHECK (((char_length(time_zone) >= 1) AND (char_length(time_zone) <= 60)))",
    "CHECK (((site ~ '^[a-z0-9-]+(\\.[a-z0-9-]+)+$'::text) AND (site !~ '^www\\.'::text) AND (char_length(site) <= 253)))",
  ],
  customer_case: [
    "CHECK (((address ~ '^https?://'::text) AND (char_length(address) <= 500)))",
    "CHECK (((char_length(address_key) >= 1) AND (char_length(address_key) <= 500)))",
    "CHECK (((address IS NULL) = (address_key IS NULL)))",
    "CHECK ((jsonb_typeof(fields) = 'object'::text))",
    "CHECK ((mode ~ '^[a-z][a-z0-9_]{0,39}$'::text))",
    "CHECK (((char_length(name) >= 1) AND (char_length(name) <= 200)))",
    "CHECK ((no > 0))",
  ],
  customer_duty: [
    "CHECK (\nCASE side\n    WHEN 'theirs'::text THEN ((their_person IS NOT NULL) AND (our_person IS NULL) AND (our_deputy IS NULL))\n    ELSE ((our_person IS NOT NULL) AND (their_person IS NULL) AND (their_deputy IS NULL))\nEND)",
    "CHECK ((until >= since))",
  ],
  customer_log: [
    "CHECK (((act = 'corrected'::text) = (corrects IS NOT NULL)))",
    "CHECK (((cost_usd >= (0)::numeric) AND (cost_usd < 'Infinity'::numeric)))",
    "CHECK (((ended_at IS NULL) OR (act = 'handed_in'::text)))",
    "CHECK ((ms >= 0))",
    "CHECK ((result ~ '^[a-z0-9_/.-]{1,80}$'::text))",
    "CHECK ((who ~ '^((ours|theirs):[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|(agent|rule):[a-z][a-z0-9_]{0,39})$'::text))",
  ],
  customer_person: [
    "CHECK (((char_length(about) >= 1) AND (char_length(about) <= 300)))",
    "CHECK (((char_length(address_as) >= 1) AND (char_length(address_as) <= 100)))",
    "CHECK (((email <> ''::text) AND (char_length(email) <= 320) AND (email !~ '[ABCDEFGHIJKLMNOPQRSTUVWXYZ \\t\\n\\r\\f\\v]'::text)))",
    "CHECK ((((erased_at IS NULL) = (name IS NOT NULL)) AND ((erased_at IS NULL) OR (num_nonnulls(address_as, job_title, email, phone, reach_from, reach_until, prefers, about) = 0))))",
    "CHECK (((char_length(job_title) >= 1) AND (char_length(job_title) <= 200)))",
    "CHECK (((char_length(name) >= 1) AND (char_length(name) <= 200)))",
    "CHECK ((phone ~ '^\\+?[0-9 ()-]{5,30}$'::text))",
    "CHECK ((((reach_from IS NULL) = (reach_until IS NULL)) AND ((reach_until IS NULL) OR (reach_until > reach_from))))",
    "CHECK ((reach_from ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'::text))",
    "CHECK ((reach_until ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'::text))",
    "CHECK ((active_until >= active_from))",
  ],
  customer_product: [
    "CHECK ((product ~ '^[a-z][a-z0-9_]{1,39}$'::text))",
    "CHECK (((char_length(line) >= 1) AND (char_length(line) <= 300)))",
    "CHECK (((month_usd > (0)::numeric) AND (month_usd < 'Infinity'::numeric)))",
    "CHECK ((until >= since))",
  ],
  customer_short_name: [
    "CHECK (((short ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text) AND ((char_length(short) >= 2) AND (char_length(short) <= 40))))",
    "CHECK ((until >= since))",
  ],
  site_first: [
    "CHECK (((host ~ '^[a-z0-9_-]+(\\.[a-z0-9_-]+)+$'::text) AND (host !~ '^www\\.'::text) AND (char_length(host) <= 253)))",
    "CHECK ((wanted >= 0))",
  ],
  site_list: [
    "CHECK ((n > 0))",
    "CHECK (COALESCE((jsonb_typeof((file -> 'sources'::text)) = 'array'::text), false))",
    "CHECK ((sha256 ~ '^[0-9a-f]{64}$'::text))",
  ],
  site_terms: [
    "CHECK (((address ~ '^https?://'::text) AND (char_length(address) <= 2000)))",
    "CHECK (((char_length(model) >= 1) AND (char_length(model) <= 100)))",
    "CHECK (((char_length(sentence) >= 1) AND (char_length(sentence) <= 600)))",
    "CHECK (((host ~ '^[a-z0-9_-]+(\\.[a-z0-9_-]+)+$'::text) AND (host !~ '^www\\.'::text) AND (char_length(host) <= 253)))",
    "CHECK (COALESCE((jsonb_typeof(looked) = 'array'::text), false))",
    "CHECK (\nCASE verdict\n    WHEN 'open'::text THEN ((why = ANY (ARRAY['nothing_said'::text, 'no_terms'::text])) AND (model IS NOT NULL))\n    WHEN 'closed'::text THEN (why = ANY (ARRAY['programs'::text, 'robots'::text]))\n    ELSE (why = ANY (ARRAY['copying'::text, 'private'::text, 'not_seen'::text, 'not_proven'::text]))\nEND)",
    "CHECK ((((sentence IS NOT NULL) = (why = ANY (ARRAY['programs'::text, 'copying'::text, 'private'::text]))) AND ((sentence IS NULL) OR (address IS NOT NULL))))",
  ],
  team_version: [
    "CHECK (COALESCE(((jsonb_typeof(((file -> 'team'::text) -> 'states'::text)) = 'array'::text) AND (jsonb_typeof(((file -> 'team'::text) -> 'results'::text)) = 'array'::text)), false))",
    "CHECK ((folder ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{1,3}$'::text))",
    "CHECK ((n > 0))",
    "CHECK ((sha256 ~ '^[0-9a-f]{64}$'::text))",
    "CHECK ((team ~ '^[a-z][a-z0-9-]{1,39}$'::text))",
    "CHECK ((jsonb_typeof(patch) = 'object'::text))",
    "CHECK (((char_length(note) >= 1) AND (char_length(note) <= 300)))",
    "CHECK ((((made_from IS NULL) = (patch IS NULL)) AND ((made_from IS NOT NULL) OR (NOT for_run))))",
  ],
} as const;
