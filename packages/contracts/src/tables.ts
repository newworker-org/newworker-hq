// One zod schema per table in db/migrations/, written by hand.
// A schema describes one whole row as it is read from the database.
// The drift test (test/db/drift.test.ts) fails when a table, a column, its type or a
// "may be empty" differs between this file and the database.
//
// How column types are read:
//   uuid                 string
//   timestamptz          Date (an ISO string is also accepted and turned into a Date)
//   date                 "YYYY-MM-DD" string. The "pg" driver returns a Date at local
//                        midnight: that is accepted too and turned into the text form
//   numeric, bigint      number (the text that "pg" returns is also accepted)
//   jsonb                parsed JSON
//   text[]               string[]

import { z } from "zod";
import {
  ALARM_CODES,
  ANSWER_FACT_USES,
  ASK_BACK_MAX_CHOICES,
  BRAIN_KINDS,
  BRAIN_LIVES,
  BRAIN_STATES,
  BRAIN_TYPE_STATES,
  BRAIN_UNITS,
  CARD_EDIT_GROUPS,
  CARD_LABEL_MAX,
  CHANGE_LINE_ACTIONS,
  CHANGE_LINE_STATES,
  CHANGE_SET_KINDS,
  CHANGE_SET_STATES,
  CHECK_VERDICTS,
  CLAIM_ACTS,
  CLAIM_CHANGE_KINDS,
  CLAIM_DATE_BASES,
  CLAIM_KEY_KINDS,
  CLAIM_KINDS,
  CLAIM_KINDS_NEVER_FOR_ROOM,
  CLAIM_KINDS_WITHOUT_PASSAGE,
  CLAIM_LIKELIHOODS,
  CLAIM_ORIGINS,
  CLAIM_SCOPES,
  CLAIM_SEEN_BY,
  CLAIM_STATES,
  CLAIM_TIES,
  CLAIM_TRUST,
  CLAIM_WRONG_REASONS,
  CLASH_DECISIONS,
  CLASH_GROUP_STATES,
  COPY_WHY,
  DANGER_ACT_ACTIONS,
  DANGER_ACTIONS,
  DANGER_SNAPSHOT_KEY_MAX,
  DATA_COLORS,
  DOC_DATE_BASES,
  DOC_KINDS,
  EXAM_MARK_WHY,
  EXAM_MARKS,
  EXAM_QUESTION_KINDS,
  EXAMS,
  FLAG_REASONS,
  GOLD_CASE_STATES,
  GUEST_MONTH_USD_MAX,
  GUEST_QUESTIONS_MAX,
  GUEST_USD_MAX,
  HISTORY_ACT_MAX,
  HISTORY_KINDS,
  HISTORY_SOURCES,
  HISTORY_TARGET_MAX,
  HOUSE_PARTS,
  IDENTITY_STATES,
  JOB_RESULT_KINDS,
  LOOKED_STATES,
  MARK_KINDS,
  MEASURE_DECISIONS,
  MEASURE_KINDS,
  MEASURE_STARTS,
  MEASURE_VERDICTS,
  MEMBER_ROLES,
  MODEL_BATCH_STATES,
  OUTPUT_STATES,
  PERSON_ROLES,
  PERSON_WAIT_DAYS_MAX,
  PERSON_WAIT_DAYS_MIN,
  PHASE_EVENT_KINDS,
  PHASES,
  PII_KINDS,
  QUEUE_ITEM_KINDS,
  QUEUE_ITEM_STATES,
  REASON_CODES,
  RECORD_KINDS,
  RECORD_ORIGINS,
  RECORD_ORIGINS_FROM_OUTSIDE,
  RECORD_PART_STATES,
  RECORD_SORTED_BY,
  RECORD_STATES,
  REJECT_REASONS,
  type REPORT_BLOCK_KINDS,
  REPORT_BLOCK_MIN,
  REPORT_KINDS,
  REPORT_SCOPES,
  REPORT_SHEET_MAX,
  REPORT_STYLES,
  REPORT_TOPIC_PATTERN,
  RESECTION_STATES,
  ROUND_EVENT_KINDS,
  RULE_STATUSES,
  RUN_STEP_KINDS,
  RUN_STEP_STATES,
  SECTION_COLORS,
  SHARE_LINK_MADE_FOR_MAX,
  SHARE_PARTS,
  TALLY_KEY,
  TASK_KINDS,
  TASK_STATES,
  TASK_STOP_REASONS,
  TASK_TRIGGERS,
  TASK_WAIT_REASONS,
  TEAM_FIRST_WORKER,
  TEAM_KEY,
  TEAM_PAUSE_REASON_MAX,
  THING_KINDS,
  THING_MATCH_BASES,
  THING_MATCH_STATES,
  TIME_KINDS,
  UPLOAD_HOWS,
  UPLOAD_STATES,
  WORKER_BEAT_STATES,
  WORKER_CARD_STATUSES,
} from "./values.js";

// ---------- column types ----------
const uuid = z.guid();
const text = z.string();
const int = z.number().int();
const bool = z.boolean();
const timestamp = z.preprocess((v) => (typeof v === "string" ? new Date(v) : v), z.date());
// The local parts of the Date are the date: the driver builds it at local midnight.
const localDay = (d: Date) =>
  [d.getFullYear(), d.getMonth() + 1, d.getDate()]
    .map((part, i) => String(part).padStart(i === 0 ? 4 : 2, "0"))
    .join("-");
const dateOnly = z.preprocess(
  (v) => (v instanceof Date && !Number.isNaN(v.getTime()) ? localDay(v) : v),
  z.iso.date(),
);
const fromText = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? Number(v) : v);
const numeric = z.preprocess(fromText, z.number());
const bigint = z.preprocess(fromText, z.number().int());
const jsonObject = z.record(z.string(), z.unknown());
// A sensitivity level: 1 public, 2 internal, 3 personal data, 4 secret. The database checks the range.
const level = int.min(1).max(4);

// ---------- people ----------
export const person = z.object({
  id: uuid,
  // mirrored by the check person_email_normal: not empty, no A to Z in capitals, no space, tab or line break
  email: text.refine((e) => e !== "" && !/[A-Z \t\n\r\f\v]/.test(e), {
    message: "an e-mail address is kept in small letters, with no spaces",
  }),
  name: text,
  role: z.enum(PERSON_ROLES),
  created_at: timestamp,
  disabled_at: timestamp.nullable(),
});

/** A signed-in browser. The cookie holds the token, the row only its hash. */
export const session = z.object({
  id: uuid,
  token_sha256: text,
  person_id: uuid,
  created_at: timestamp,
  last_seen_at: timestamp,
  expires_at: timestamp,
  ended_at: timestamp.nullable(),
  ip: text.nullable(),
  agent: text.nullable(),
});

// ---------- Brains ----------
/** 0053 (A1.3): one entry of brain.team_pauses, as src/data/team-pause.ts writes it, under a TEAM_KEY. */
export const brainTeamPause = z.object({
  first: z.string().regex(TEAM_FIRST_WORKER),
  reason: z.string().min(1).max(TEAM_PAUSE_REASON_MAX),
  by: uuid,
  at: z.string(),
});
export const brain = z.object({
  id: uuid,
  kind: z.enum(BRAIN_KINDS),
  slug: text,
  name: text,
  state: z.enum(BRAIN_STATES),
  sector: text.nullable(),
  next_meeting: dateOnly.nullable(),
  summary: text.nullable(),
  created_at: timestamp,
  // 0015
  phase: z.enum(PHASES).nullable(),
  card: jsonObject.nullable(),
  // 0016: the sector pack (a name in thing_type, never "core"). Our own Brain has none.
  pack: text.nullable(),
  // 0026 (contract PR 3, change 17): while true, no text of level 3 or more of this Brain goes to a model provider.
  hold_level3: z.boolean(),
  // 0039: counts changes to the Brain's section definitions (what the Reader reads). Names and colours do not raise it.
  sections_version: int.min(1),
  // 0037: whether it works (BRAIN_LIVES); the erase day while it is to_be_deleted; the Brain a copy came from.
  life: z.enum(BRAIN_LIVES),
  delete_after: dateOnly.nullable(),
  copy_of: uuid.nullable(),
  copy_ends_on: dateOnly.nullable(),
  // 0049: how many days a step of this Brain waits for a person before it turns "Durdu" (wait_expired).
  person_wait_days: int.min(PERSON_WAIT_DAYS_MIN).max(PERSON_WAIT_DAYS_MAX),
  // 0051 (task R3.1): the identity a person confirmed at "Bu mu?": the domain, the legal name with where it was read and
  // the outside host that confirms it, the unit, and "this company since". Written once, with the Brain.
  domain: text.nullable(),
  identity_state: z.enum(IDENTITY_STATES),
  identity_at: timestamp.nullable(),
  identity_by: uuid.nullable(),
  legal_name: text.nullable(),
  legal_read_at: text.nullable(),
  legal_outside: text.nullable(),
  unit: z.enum(BRAIN_UNITS).nullable(),
  since: dateOnly.nullable(),
  // 0053 (A1.3): the teams paused in this Brain ("Duraklat"), by team key; a team that runs has no key. The
  // database checks only that it is an object; each entry has the shape of brainTeamPause below.
  team_pauses: jsonObject,
  // 0077 (contract line F3.1): the Brain's colour square, one of the six data colours; null only for our own Brain.
  // Given when the Brain is made (the least used), never changed after.
  color: z.enum(DATA_COLORS).nullable(),
  // 0083 (task F5.7): what each share link of the Brain may ask, in questions and in dollars. A founder sets them.
  guest_questions: int.min(0).max(GUEST_QUESTIONS_MAX),
  guest_usd: numeric.pipe(z.number().min(0).max(GUEST_USD_MAX)),
  // 0083 (task F5.7, review): what all guest questions of the Brain may spend in a calendar month (UTC).
  guest_month_usd: numeric.pipe(z.number().min(0).max(GUEST_MONTH_USD_MAX)),
});

/** 0015: what the database refuses in a Brain row that the shape alone cannot say. */
export function brainProblems(
  b: Pick<z.infer<typeof brain>, "kind" | "phase"> & {
    pack?: string | null;
    life?: z.infer<typeof brain>["life"];
    delete_after?: string | null;
    color?: z.infer<typeof brain>["color"];
  },
): string[] {
  const problems: string[] = [];
  if (b.kind === "own" && b.phase !== null) problems.push("Our own Brain has no phase.");
  if (b.kind === "own" && b.pack != null) problems.push("Our own Brain has no pack.");
  if (b.kind === "own" && b.life !== undefined && b.life !== "active" && b.life !== "paused")
    problems.push("Our own Brain is only ever active or paused.");
  if (
    b.life !== undefined &&
    b.delete_after !== undefined &&
    (b.life === "to_be_deleted") !== (b.delete_after !== null)
  )
    problems.push("A Brain has an erase day exactly while it is to be deleted.");
  // 0077 (contract line F3.1): our own Brain has no colour; every other Brain has one.
  if (b.color !== undefined && (b.kind === "own") !== (b.color === null))
    problems.push("Our own Brain has no colour, and every other Brain has one.");
  return problems;
}

export const section = z.object({
  brain_kind: z.enum(BRAIN_KINDS),
  code: text,
  name: text,
  // 0039: a token name, never hex. A grey only for a section that is ours only.
  color: z.enum(SECTION_COLORS),
  us_only: bool,
  pos: int,
  sensitivity_floor: level,
  tip: text.nullable(),
  found_in: text.nullable(),
  // 0039: the kind's default definition, for the Reader. Empty until written.
  definition: text.min(1).max(2000).nullable(),
});

/**
 * 0039. A Brain's own name, colour and definition of a section of its kind. Null is "as the kind says" (section).
 * The code must be a section of the Brain's kind (HQ001). Sealed; a share link reads its own Brain's shown sections
 * that are not ours only.
 */
export const brainSection = z.object({
  brain_id: uuid,
  code: text,
  name: text.min(1).max(60).nullable(),
  color: z.enum(DATA_COLORS).nullable(),
  definition: text.min(1).max(2000).nullable(),
  updated_by: uuid.nullable(),
  updated_at: timestamp,
});

/**
 * 0058. A Brain's own value of one Kurallar rule, where it differs from the house's (config/rules.yaml). The key is
 * the rule's dotted path; the value a number or a short text. Who set it and when. Sealed.
 */
export const brainRule = z.object({
  brain_id: uuid,
  // The key's shape and the value's (a number, or a text of 1 to 40) are the checks of 0058, in checks.ts; the
  // access service reads each key's own shape (OWN_KEYS).
  key: text.max(80),
  value: z.unknown().refine((v) => v !== null && v !== undefined),
  set_by: uuid,
  set_at: timestamp,
});

export const question = z.object({
  brain_kind: z.enum(BRAIN_KINDS),
  code: text,
  section_code: text,
  label: text,
  body: text,
  pos: int,
});

export const sectionSummary = z.object({
  brain_id: uuid,
  section_code: text,
  body: text,
  claims_seen: int,
  written_at: timestamp,
  sensitivity: level,
  source_claims: z.array(uuid),
});

// ---------- records ----------
export const record = z.object({
  id: uuid,
  brain_id: uuid,
  kind: z.enum(RECORD_KINDS),
  origin: z.enum(RECORD_ORIGINS),
  title: text,
  url: text.nullable(),
  path: text.nullable(),
  mime: text.nullable(),
  bytes: bigint.nullable(),
  pages: int.nullable(),
  sha256: text.nullable(),
  storage_key: text.nullable(),
  text_key: text.nullable(),
  lang: text.nullable(),
  doc_kind: z.enum(DOC_KINDS).nullable(),
  sensitivity: level,
  state: z.enum(RECORD_STATES),
  batch_id: uuid.nullable(),
  sorted_by: z.enum(RECORD_SORTED_BY).nullable(),
  sort_conf: z.number().nullable(),
  created_by: uuid.nullable(),
  fetched_at: timestamp,
  meta: jsonObject,
  doc_date: dateOnly.nullable(),
  doc_date_basis: z.enum(DOC_DATE_BASES).nullable(),
  // The file's own modification time, given at the Keep step. A document with no date of its
  // own takes it (doc_date_basis "file"). Never the date of the copy on disk.
  file_date: timestamp.nullable(),
  // 0022. One line on what the file holds, written by the access service after the file is read. Its level is the record's.
  // The record service has no grant on it and a share link does not read it.
  summary: text.max(240).nullable(),
  // 0023. A removed file (a change set of kind `remove_file`): when, and by which set. Both or neither. A removed file is read by
  // no worker and no search; its facts are retired by the set's lines; undo clears both. The record service has no grant on
  // them and a share link does not read them.
  removed_at: timestamp.nullable(),
  removed_by: uuid.nullable(),
  // 0054. A web page read from the web is keyed by its address in compared form: one record per address in a Brain, set
  // when written, never changed. same_text_as: the first page of this Brain whose text this page repeats (one origin), set
  // once by code. The record service has no grant on either and a share link does not read them.
  address: text.nullable(),
  same_text_as: uuid.nullable(),
});

/** One span of personal data in a passage's `body`: the kind and the offsets (start included, end not). */
export const piiSpan = z
  .object({ kind: z.enum(PII_KINDS), start: int.min(0), end: int.min(1) })
  .refine((s) => s.end > s.start, { message: "end is not after start" });

export const passage = z.object({
  id: uuid,
  record_id: uuid,
  page: int.nullable(),
  start_char: int.nullable(),
  end_char: int.nullable(),
  body: text,
  context: text.nullable(),
  // The database copies these two from the record. What a writer puts there is ignored.
  brain_id: uuid,
  sensitivity: level,
  // 0008. The words of the body, worked out and stored by the database (tsvector as text), for
  // the search. Never write them.
  words: text,
  words_plain: text,
  // 0009. The meaning of the body: 1,024 numbers, read as text ("[0.1,...]"), or null (no meaning
  // yet: found by words only). Written by the fill command and the model call, never by a person.
  meaning: text.nullable(),
  // 0014. The build of the line of context that made `meaning` (such as "line-1"), or null: made without
  // the line, or no meaning. The database clears it when `meaning` is cleared.
  meaning_line: text.nullable(),
  // 0022. Which page range of a long file the passage came from, until the parts are joined (null after), and where the passage
  // stands in the original file: `page_last` when it runs onto later pages, `page_char` where it starts in its page's text.
  // A share link reads none of these three.
  part: int.nullable(),
  page_last: int.nullable(),
  page_char: int.min(0).nullable(),
  // 0022. The spans of personal data the finders marked, `[{ kind, start, end }]` with offsets into `body`, or null. A passage with
  // a span is level 3 or more. A share link does not read it.
  pii: z.array(z.unknown()).nullable(), // each item is a `piiSpan` (piiSpans in api.ts checks the shape)
});

// 0011. One row for each stored word of a passage: from `words` (weight 1) and from `words_plain` (weight 0.5).
// Written by the database when a passage is added, its text changes or it is deleted. No service writes it;
// the access service reads it in the Brain it named (the passage search).
export const passageWord = z.object({
  brain_id: uuid,
  passage_id: uuid,
  word: text,
  // Mirrored by the check passage_word_weight: 1 or 0.5.
  weight: z.union([z.literal(1), z.literal(0.5)]),
});

// ---------- things and claims ----------
export const thing = z.object({
  id: uuid,
  brain_id: uuid,
  kind: z.enum(THING_KINDS),
  name: text,
  aliases: z.array(text),
  section_code: text,
  opens_brain: uuid.nullable(),
  merged_into: uuid.nullable(),
  created_at: timestamp,
  // What a person stated, if anything. The level itself is worked out by the database:
  // a person (kind "role") is 3, never below the section's floor, never below what was stated.
  sensitivity_stated: level.nullable(),
  sensitivity: level,
  // 0016: the thing's type (a key of its Brain's own types, its pack or core). When set, the database sets
  // section_code to the type's area and kind to the type's base; a value written for them is ignored.
  type_key: text.nullable(),
  // 0050: the web page of a public list this thing is a row of (a "listed" thing: no fact, no quote). Set once.
  listed_from: uuid.nullable(),
  // 0055: the person who made it by hand. Null: the engine made it. Set once; a share link never reads it.
  made_by: uuid.nullable(),
});

/**
 * 0016. A kind of thing every company, or every company of a sector, shares. Not sealed. Seeded from
 * config/types/core.yaml and config/types/packs/<pack>.yaml. Its area and base never change once a thing uses it.
 */
export const thingType = z.object({
  pack: text.min(1), // "core", or a sector's name
  key: text.min(1),
  label: text.min(1),
  plural: text.min(1),
  area: text.min(1), // a section letter of a company Brain
  base: z.enum(THING_KINDS),
});

/**
 * 0016. A company's own kind of thing. Sealed. A proposal waits in the Queue until a person approves it;
 * a type that is no longer wanted is retired, never deleted. "examples" are things of the same Brain.
 */
export const brainType = z.object({
  brain_id: uuid,
  key: text.min(1),
  label: text.min(1),
  plural: text.min(1),
  area: text.min(1),
  base: z.enum(THING_KINDS),
  state: z.enum(BRAIN_TYPE_STATES),
  proposed_by: text.nullable(), // the worker that proposed it
  approved_by: uuid.nullable(), // a person; set once the state is approved
  examples: z.array(uuid),
  created_at: timestamp,
});

/**
 * 0055. A link word. A shared word has no Brain and a pack ("core", or a sector's name), seeded from
 * config/relations.yaml; a Brain's own word has its Brain and no pack, and is sealed. A claim of kind relation names
 * a key of its Brain's list (its own words, its pack's, core's): the database refuses any other. A code-only word is
 * written by code, never by the link step, and is always shared. A Brain's own word waits for a person (the Teach card)
 * until approved_by names one. Key, owner and code_only never change.
 */
export const relationKind = z.object({
  id: uuid,
  brain_id: uuid.nullable(),
  pack: text.min(1).nullable(),
  key: text.min(1),
  label: text.min(1),
  words: z.array(text.min(1)),
  code_only: z.boolean(),
  proposed_by: text.nullable(),
  approved_by: uuid.nullable(),
  created_at: timestamp,
});

/** Mirrors the checks of relation_kind (0055). An empty list: the row may be written. */
export function relationKindProblems(
  r: Pick<RelationKind, "brain_id" | "pack" | "key" | "code_only" | "proposed_by" | "approved_by">,
): string[] {
  const out: string[] = [];
  if ((r.brain_id === null) === (r.pack === null))
    out.push("a word has a Brain or a pack, never both or neither");
  if (r.key !== r.key.trim()) out.push("a key has no space at either end");
  if (r.code_only && r.brain_id !== null) out.push("a code-only word is always shared");
  if (r.brain_id === null && (r.proposed_by !== null || r.approved_by !== null))
    out.push("only a Brain's own word names who heard it and who kept it");
  return out;
}

export const claim = z.object({
  id: uuid,
  brain_id: uuid,
  kind: z.enum(CLAIM_KINDS),
  about_id: uuid.nullable(),
  to_id: uuid.nullable(),
  relation: text.nullable(),
  section_code: text,
  question_code: text.nullable(),
  short: text.max(48),
  body: text,
  grade: text.regex(/^[A-C][1-3]$/).nullable(),
  likelihood: z.enum(CLAIM_LIKELIHOODS).nullable(),
  seen_by: z.enum(CLAIM_SEEN_BY),
  origin: z.enum(CLAIM_ORIGINS),
  record_id: uuid.nullable(),
  passage_id: uuid.nullable(),
  task_id: uuid.nullable(),
  worker: text.nullable(),
  worker_version: int.nullable(),
  created_by: uuid.nullable(),
  due: dateOnly.nullable(),
  state: z.enum(CLAIM_STATES),
  replaces: uuid.nullable(),
  created_at: timestamp,
  // When it was true. created_at is when the Brain learned it.
  true_from: dateOnly.nullable(),
  true_to: dateOnly.nullable(),
  date_basis: z.enum(CLAIM_DATE_BASES).nullable(),
  // What the writer stated, if anything. Write this one, never "sensitivity".
  sensitivity_stated: level.nullable(),
  // Worked out by the database on every write: the highest of what was stated, the record's level
  // (2 with no record), the section's floor, and the levels of the things the claim names.
  // A value written here is ignored.
  sensitivity: level,
  // 0006. The source's words, copied. A worker's claim with a passage has one; code checks it is
  // found in the passage word for word.
  quote: text.nullable(),
  // How far it is trusted, beside its state. On screen every claim is a "fact".
  trust: z.enum(CLAIM_TRUST),
  // The Checker's verdict: which worker and card version, in which task, when, and what it said.
  checked_by_worker: text.nullable(),
  checked_by_version: int.nullable(),
  checked_task_id: uuid.nullable(),
  checked_at: timestamp.nullable(),
  check_verdict: z.enum(CHECK_VERDICTS).nullable(),
  // A person who confirmed it, and when. Never the person who wrote it.
  confirmed_by: uuid.nullable(),
  confirmed_at: timestamp.nullable(),
  // Why it was retired (superseded or rejected): the Checker's "Broken", a person's "Wrong".
  retired_reason: text.nullable(),
  // A hard key, both or neither, in one written form (isNormalKey).
  key_kind: z.enum(CLAIM_KEY_KINDS).nullable(),
  key_value: text.nullable(),
  // 0071 (R4.2). Whom it is about, a rule's state, and a measure told from an event; null when the Reader did not say.
  scope: z.enum(CLAIM_SCOPES).nullable(),
  rule_status: z.enum(RULE_STATUSES).nullable(),
  time_kind: z.enum(TIME_KINDS).nullable(),
  // 0008. The words of body and quote, worked out and stored by the database. Never write them.
  words: text,
  words_plain: text,
  // 0009. The meaning of body and quote: 1,024 numbers, read as text, or null. See passage.meaning.
  meaning: text.nullable(),
  // 0013. When the fact left "live". Written only by the database, in the statement that moves it; null again
  // when it comes back. A value written here is ignored.
  retired_at: timestamp.nullable(),
  // 0020. What the batch did to the fact (CLAIM_CHANGE_KINDS). Written once by the Sorter and never rewritten (a trigger
  // refuses another value). Null for a fact written before contract PR 2.
  change_kind: z.enum(CLAIM_CHANGE_KINDS).nullable(),
});

/**
 * A hard key's one written form, as the check claim_key_normal says: not empty, no A to Z in
 * capitals, no space, tab or line break. Like person.email.
 */
export function isNormalKey(value: string): boolean {
  return value !== "" && !/[A-Z \t\n\r\f\v]/.test(value);
}

/**
 * The rule the record table checks across columns. Returns what is wrong, in plain words.
 * A file that came from outside (dropped, sent through a share link, loaded from a sheet) is
 * treated as personal data (level 3 or more) until sorted_by says who sorted it.
 */
export function recordProblems(
  r: Pick<z.infer<typeof record>, "origin" | "sorted_by" | "sensitivity">,
): string[] {
  const outside: readonly string[] = RECORD_ORIGINS_FROM_OUTSIDE;
  if (outside.includes(r.origin) && r.sorted_by === null && r.sensitivity < 3) {
    return ["A file from outside is level 3 or more until it is sorted."];
  }
  return [];
}

type ClaimProof = Pick<
  z.infer<typeof claim>,
  "kind" | "origin" | "about_id" | "to_id" | "relation" | "record_id" | "passage_id"
> &
  Partial<
    Pick<
      z.infer<typeof claim>,
      | "true_from"
      | "true_to"
      | "seen_by"
      | "quote"
      | "trust"
      | "worker"
      | "created_by"
      | "checked_by_worker"
      | "checked_at"
      | "check_verdict"
      | "confirmed_by"
      | "confirmed_at"
      | "state"
      | "retired_reason"
      | "key_kind"
      | "key_value"
      | "sensitivity_stated"
    >
  >;

/**
 * The rules the claim table checks across columns. Returns what is wrong, in plain words.
 * An empty list means the database will not refuse the claim for these rules.
 */
export function claimProblems(c: ClaimProof): string[] {
  const problems: string[] = [];
  if (c.kind === "relation" && (c.about_id === null || c.to_id === null || c.relation === null)) {
    problems.push("A relation needs about_id, to_id and relation.");
  }
  const free: readonly string[] = CLAIM_KINDS_WITHOUT_PASSAGE;
  if (c.origin === "worker" && !free.includes(c.kind) && c.passage_id === null) {
    problems.push(`A worker's ${c.kind} needs the passage it rests on.`);
  }
  if (c.passage_id !== null && c.record_id === null) {
    problems.push("A claim with a passage needs the record that passage is part of.");
  }
  if (c.true_from && c.true_to && c.true_to < c.true_from) {
    problems.push("A claim cannot stop being true before it started.");
  }
  const ours: readonly string[] = CLAIM_KINDS_NEVER_FOR_ROOM;
  if (ours.includes(c.kind) && c.seen_by === "room") {
    problems.push(`A ${c.kind} is for us, never for the room.`);
  }
  // 0006. Left out means "not given": only what is given is checked.
  if (c.origin === "worker" && c.passage_id !== null && c.quote !== undefined && !c.quote) {
    problems.push("A worker's claim with a passage needs its exact quote.");
  }
  const verdict = c.check_verdict ?? null;
  const checker = c.checked_by_worker ?? null;
  if ("check_verdict" in c || "checked_by_worker" in c || "checked_at" in c) {
    if (
      (verdict === null) !== (checker === null) ||
      (verdict === null) !== ((c.checked_at ?? null) === null)
    ) {
      problems.push("A verdict names its checker and its time.");
    }
  }
  if (c.trust === "checked" && verdict !== "holds") {
    problems.push('A checked claim needs the verdict "holds".');
  }
  if (checker !== null && c.worker !== undefined && checker === c.worker) {
    problems.push("The checker is never the worker that wrote the claim.");
  }
  const confirmer = c.confirmed_by ?? null;
  if ("confirmed_by" in c || "confirmed_at" in c) {
    if ((confirmer === null) !== ((c.confirmed_at ?? null) === null)) {
      problems.push("A confirmation names its person and its time.");
    }
  }
  if (c.trust === "confirmed" && confirmer === null) {
    problems.push("A confirmed claim needs the person who confirmed it.");
  }
  // 0047: a person may confirm a fact they wrote (the database asks for their own press, claim_act with a session);
  // a fact an agent wrote is never confirmed by its writer.
  if (
    confirmer !== null &&
    c.created_by !== undefined &&
    confirmer === c.created_by &&
    (c.worker ?? null) !== null
  ) {
    problems.push("A claim an agent wrote is never confirmed by its writer.");
  }
  if (c.state === "rejected" && verdict === "broken" && !c.retired_reason) {
    problems.push('A claim rejected after the verdict "broken" says why.');
  }
  if ("key_kind" in c || "key_value" in c) {
    const kind = c.key_kind ?? null;
    const value = c.key_value ?? null;
    if ((kind === null) !== (value === null)) {
      problems.push("A hard key has its kind and its value, or neither.");
    }
    if (value !== null && !isNormalKey(value)) {
      problems.push("A hard key is kept in small letters, with no spaces.");
    }
    if (kind === "email" && (c.sensitivity_stated ?? 0) < 3) {
      problems.push("An e-mail key is personal data: state level 3 or more.");
    }
  }
  return problems;
}

export const claimTie = z.object({
  from_id: uuid,
  to_id: uuid,
  tie: z.enum(CLAIM_TIES),
  created_at: timestamp,
  // The database copies this from the two claims, which must share a Brain.
  brain_id: uuid,
});

// ---------- the engine (migration 0006) ----------
/**
 * Two things that may be one. One row per pair, in either order. A match by a hard key may be
 * merged by the Matcher alone; a suggestion is merged or refused only by a person.
 * "evidence" holds claim ids with no key behind them: code never trusts it alone.
 */
export const thingMatch = z.object({
  id: uuid,
  brain_id: uuid,
  a_id: uuid,
  b_id: uuid,
  basis: z.enum(THING_MATCH_BASES),
  evidence: z.array(uuid),
  state: z.enum(THING_MATCH_STATES),
  by_worker: text.nullable(),
  decided_by: uuid.nullable(),
  decided_at: timestamp.nullable(),
  created_at: timestamp,
});

/** The rules the thing_match table checks across columns, in plain words. */
export function thingMatchProblems(
  m: Pick<
    z.infer<typeof thingMatch>,
    "a_id" | "b_id" | "basis" | "state" | "decided_by" | "decided_at"
  >,
): string[] {
  const problems: string[] = [];
  if (m.a_id === m.b_id) problems.push("A thing is not matched with itself.");
  if ((m.decided_by === null) !== (m.decided_at === null)) {
    problems.push("A decision names its person and its time.");
  }
  const alone = m.state === "suggested" || (m.state === "merged" && m.basis === "hard_key");
  if (!alone && m.decided_by === null) {
    problems.push("Only a person merges a suggestion or refuses a match.");
  }
  return problems;
}

/**
 * 0012. What an asker needs to see a record's passages: the highest level among the record's facts and the things
 * they name, and every area of those facts and things. One row per record that has a fact; no row means hidden.
 * Only the database's triggers write it. The access service reads it in the Brain it named.
 */
export const recordSeen = z.object({
  brain_id: uuid,
  record_id: uuid,
  level,
  areas: z.array(text).min(1),
  /** 0045: true for a record with no fact yet. Then `level` is the record's own and `areas` every area of the Brain's kind. */
  early: z.boolean(),
});

/**
 * 0023. What a grader task scored one final output at, against the rubric of the card that wrote it. `scores` is
 * `[{ key, score: 0 | 1 | 2, why }]` (`gradeScores` in api.ts checks the shape), `total` the weighted share (0 to 1), `passed`
 * whether it reached the card's pass mark. The grader runs in its own task (job `score`), so `grader_task_id` is one grade.
 * Added only. Sealed.
 */
export const grade = z.object({
  id: uuid,
  brain_id: uuid,
  task_id: uuid,
  report_id: uuid.nullable(),
  output_id: uuid.nullable(),
  worker: text,
  card_n: int,
  grader_task_id: uuid,
  scores: z.array(z.unknown()),
  total: numeric,
  passed: bool,
  created_at: timestamp,
});

/**
 * 0023. A rejection kept as a test of the worker that made the mistake. `fix` is `{ body, short? }`, what it should have written,
 * or null when it should have written nothing. Only `state` changes after the row is made. Sealed.
 */
export const goldCase = z.object({
  id: uuid,
  brain_id: uuid,
  worker: text,
  card_n: int,
  queue_item_id: uuid,
  claim_id: uuid,
  record_id: uuid.nullable(),
  passage_id: uuid.nullable(),
  reason: z.enum(REJECT_REASONS),
  fix: jsonObject.nullable(),
  made_by: uuid,
  made_at: timestamp,
  state: z.enum(GOLD_CASE_STATES),
});

/**
 * 0023. Many changes to facts, approved once and undone once. Nothing is deleted: a line retires or replaces a fact, and undo puts
 * it back. Sealed.
 */
export const changeSet = z.object({
  id: uuid,
  brain_id: uuid,
  kind: z.enum(CHANGE_SET_KINDS),
  state: z.enum(CHANGE_SET_STATES),
  record_id: uuid.nullable(),
  new_record_id: uuid.nullable(),
  instruction_record_id: uuid.nullable(),
  task_id: uuid.nullable(),
  lines: int.min(0),
  made_by: uuid.nullable(),
  made_at: timestamp,
  decided_by: uuid.nullable(),
  decided_at: timestamp.nullable(),
  applied_at: timestamp.nullable(),
  undo_until: timestamp.nullable(),
  undone_by: uuid.nullable(),
  undone_at: timestamp.nullable(),
  note: text.nullable(),
});

/** 0023. One line of a change set: one fact, retired or replaced. `before_state` is what undo puts back. Sealed. */
export const changeSetLine = z.object({
  brain_id: uuid,
  set_id: uuid,
  n: int.min(1),
  claim_id: uuid,
  action: z.enum(CHANGE_LINE_ACTIONS),
  new_claim_id: uuid.nullable(),
  before_state: z.enum(CLAIM_STATES),
  state: z.enum(CHANGE_LINE_STATES),
});

/**
 * 0022. One drop of files. Made by the screen (its id is the `batch_id` of the files). `hint` ("Bu yükleme ne?") is a hint for the
 * Sorter, never an instruction, and the only column that changes after the row is made. `files`, `bytes` and `pages` are the
 * preflight's estimate. Sealed.
 */
export const batch = z.object({
  id: uuid,
  brain_id: uuid,
  hint: text.max(200).nullable(),
  files: int.nullable(),
  bytes: bigint.nullable(),
  pages: int.nullable(),
  made_by: uuid.nullable(),
  made_at: timestamp,
});

/**
 * 0022. One file of a drop, whatever happens to it. A file that arrives in one call or in parts, is kept, was seen already,
 * is refused, is aborted or fails. Kept and seen files point at their record; refused and failed ones say why (`reason` is a
 * REASON_CODES code). A parts upload names its R2 upload and its stored file. Sealed.
 */
export const upload = z.object({
  id: uuid,
  brain_id: uuid,
  batch_id: uuid,
  name: text.min(1).max(255),
  path: text.max(1000),
  bytes: bigint,
  last_modified: timestamp.nullable(),
  sha256: text.nullable(), // 64 small hex letters (a check)
  doc_kind: z.literal("transcript").nullable(),
  how: z.enum(UPLOAD_HOWS),
  storage_key: text.nullable(),
  r2_upload_id: text.nullable(),
  part_bytes: int.nullable(),
  parts: int.nullable(),
  state: z.enum(UPLOAD_STATES),
  reason: z.enum(REASON_CODES).nullable(),
  record_id: uuid.nullable(),
  made_by: uuid.nullable(),
  made_at: timestamp,
  ended_at: timestamp.nullable(),
  // 0024 (contract PR 3, change 2): the record this file stands in for, same Brain by key.
  replaces: uuid.nullable(),
});

/**
 * 0022. One part of a parts upload that R2 has taken. R2's Worker binding cannot list the parts of an upload, so the
 * etags are kept here for the "complete" call. A part sent again replaces its row. Sealed.
 */
export const uploadPart = z.object({
  brain_id: uuid,
  upload_id: uuid,
  n: int.min(1).max(10000),
  bytes: int.min(1),
  etag: text,
  at: timestamp,
});

/**
 * 0022. One page range of a long file, read by its own task and joined into the record's one text. `page_to - page_from` is
 * under PAGE_RANGE_PAGES. The record service reads and writes it in its Brain. Sealed.
 */
export const recordPart = z.object({
  brain_id: uuid,
  record_id: uuid,
  n: int.min(0),
  page_from: int.min(1),
  page_to: int.min(1),
  state: z.enum(RECORD_PART_STATES),
  text_key: text.nullable(),
  chars: int.nullable(),
  reason: z.enum(REASON_CODES).nullable(),
  task_id: uuid.nullable(),
  updated_at: timestamp,
});

/**
 * 0021. One count of a Brain (`batch_id` null) or of a batch, kept by the database as work lands. A missing row is zero.
 * Only the database's functions write it. The access service reads it in the Brain it named. The keys are TALLY_KEYS.
 */
export const tally = z.object({
  brain_id: uuid,
  batch_id: uuid.nullable(),
  key: text.regex(TALLY_KEY),
  n: bigint,
  updated_at: timestamp,
});

/**
 * 0089 (contract lines D-F1, D-F11). Running totals of a Brain's files per folder path: the folder and everything under
 * it, '' being the whole Brain. Only files of origin upload, import or share_link that are not removed count. The four
 * levels add up to `files`; `faults` is at most `files`. `parent` is the database's: the path one folder up, '' for a top
 * folder, null for the Brain's own row. Sealed; written by both services in the file's own piece of work.
 */
export const fileTotal = z
  .object({
    brain_id: uuid,
    path: text
      .max(1000)
      // biome-ignore lint/suspicious/noControlCharactersInRegex: a path with a control character is refused
      .refine((v) => v === "" || (!/(^\/|\/$|\/\/)/.test(v) && !/[\u0001-\u001f\u007f]/.test(v))),
    parent: text.nullable(),
    files: int.min(0),
    bytes: z.preprocess(fromText, z.number().int().min(0)),
    listed: int.min(0),
    searchable: int.min(0),
    reading: int.min(0),
    read: int.min(0),
    faults: int.min(0),
    updated_at: timestamp,
  })
  .refine((t) => t.listed + t.searchable + t.reading + t.read === t.files && t.faults <= t.files);

/**
 * 0021. One change to a count, inserted by the database's triggers and never updated: the sharded counter. A count is
 * `tally` plus its deltas (the view `tally_sum`); `tally_compact` folds the deltas into `tally`. `n` may be negative.
 */
export const tallyDelta = z.object({
  brain_id: uuid,
  batch_id: uuid.nullable(),
  key: text.regex(TALLY_KEY),
  n: bigint,
  at: timestamp,
});

/**
 * One answer. Its steps, time, cost and model are the run_steps of its task. Its level is worked
 * out by the database: the highest level of the facts in its packet (answer_fact), never below 2.
 */
export const answer = z.object({
  id: uuid,
  brain_id: uuid,
  task_id: uuid,
  question: text,
  asked_by: uuid.nullable(),
  // The Known sentences, a list. The facts each one names are in answer_fact, never trusted from here.
  known: z.array(z.unknown()),
  thinking: text.nullable(),
  found: bool,
  ms_total: int.min(0).nullable(),
  oldest_fact: dateOnly.nullable(),
  from_kept: bool,
  // Worked out by the database. A value written here is ignored.
  sensitivity: level,
  created_at: timestamp,
  // 0013. The conversation and the turn number in it: both or neither. The exam and the command line write neither.
  conversation_id: uuid.nullable(),
  turn: int.min(1).nullable(),
  // 0013. The question folded the Turkish way, Turkish letters as Latin ones. Stored by the database, for search.
  question_plain: text,
  // 0013. What the asker could see. Both or neither; the exam path leaves them empty.
  asked_as_level: level.nullable(),
  asked_as_sections: z.array(text).nullable(),
  // 0013. The sentences that failed their check, as { sentence, why }. The engine line fills it.
  unchecked: z.array(z.unknown()),
  // 0013. How many items the search looked over, the "of N". Null: not counted.
  searched: int.min(0).nullable(),
  // 0013. A question back instead of an answer, only on a turn. The tap: which choice and when, both or neither.
  ask_back: text.min(1).max(300).nullable(),
  ask_back_pick: int.min(0).max(ASK_BACK_MAX_CHOICES).nullable(),
  ask_back_picked_at: timestamp.nullable(),
  // 0083 (task F5.7). The share link a prospect asked through (same Brain, by key); only share_ask() writes it.
  link_id: uuid.nullable(),
});

/** 0013. A group of turns one person started. Its day and title are worked out, never stored. */
export const conversation = z.object({
  id: uuid,
  brain_id: uuid,
  started_by: uuid,
  created_at: timestamp,
});

/** 0013. A person's keep or flag on an answer, a fact, or both. Only added; an undo is a mark_undo row. */
export const mark = z.object({
  id: uuid,
  brain_id: uuid,
  kind: z.enum(MARK_KINDS),
  answer_id: uuid.nullable(),
  claim_id: uuid.nullable(),
  reason: z.enum(FLAG_REASONS).nullable(),
  by_person: uuid,
  at: timestamp,
});

/** 0013. A person took a mark back. At most one per mark. Only added. */
export const markUndo = z.object({
  brain_id: uuid,
  mark_id: uuid,
  by_person: uuid,
  at: timestamp,
});

/**
 * 0043 (C3). A person's act on one fact, with the values it changed as they were before it, so Geri al can put them
 * back. Only added; an undo is a claim_act_undo row. The shape per act is the database's (claim_act_shape).
 */
export const claimAct = z.object({
  id: uuid,
  brain_id: uuid,
  claim_id: uuid,
  act: z.enum(CLAIM_ACTS),
  reason: z.enum(CLAIM_WRONG_REASONS).nullable(),
  true_to: dateOnly.nullable(),
  from_thing: uuid.nullable(),
  to_thing: uuid.nullable(),
  before_trust: z.enum(CLAIM_TRUST).nullable(),
  before_state: z.enum(CLAIM_STATES).nullable(),
  before_true_to: dateOnly.nullable(),
  before_date_basis: z.enum(CLAIM_DATE_BASES).nullable(),
  before_retired_reason: z.string().nullable(),
  by_person: uuid,
  at: timestamp,
  /** 0047: the sign-in session the press came through. A confirm by the fact's own writer needs it, open and theirs. */
  session_id: uuid.nullable(),
});

/** 0043 (C3). A person took an act back. At most one per act. Only added. */
export const claimActUndo = z.object({
  brain_id: uuid,
  act_id: uuid,
  by_person: uuid,
  at: timestamp,
});

/** 0013. One choice of a question back. 1 to 5 name a thing of the same Brain; 0 is "hepsi" and names none. */
export const askBackChoice = z.object({
  brain_id: uuid,
  answer_id: uuid,
  n: int.min(0).max(ASK_BACK_MAX_CHOICES),
  label: text.min(1).max(80),
  thing_id: uuid.nullable(),
});

/** A fact in an answer's packet. "sentence" is the Known sentence that names it, from 0. */
export const answerFact = z.object({
  id: uuid,
  brain_id: uuid,
  answer_id: uuid,
  claim_id: uuid,
  use: z.enum(ANSWER_FACT_USES),
  sentence: int.min(0).nullable(),
  created_at: timestamp,
});

/**
 * One exam question with its true answer, written by a person before the engine answers.
 * asked_as_level and asked_as_sections say what the asker may see. No worker tool reads this.
 */
export const examQuestion = z.object({
  id: uuid,
  brain_id: uuid,
  exam: z.enum(EXAMS),
  kind: z.enum(EXAM_QUESTION_KINDS),
  body: text,
  true_answer: text,
  true_by: uuid,
  true_at: timestamp,
  asked_as_level: level,
  asked_as_sections: z.array(text),
  frozen: bool,
  sensitivity_stated: level,
  created_at: timestamp,
});

/** One run of an exam. "snapshot" holds the card versions and model routes it used. */
export const examRun = z.object({
  id: uuid,
  brain_id: uuid,
  started_by: uuid.nullable(),
  started_at: timestamp,
  ended_at: timestamp.nullable(),
  snapshot: jsonObject,
  score: numeric.pipe(z.number().nonnegative()).nullable(),
  // 0039: the Brain's sections_version the run ran on. Empty for runs before it.
  sections_version: int.nullable(),
});

/**
 * 0032. One result of one measure (page 2: measuring). `counts` holds what the measure counted, under keys of its own.
 * `compared_to` is the earlier result it was weighed against, and `verdict` what the keep rule said. A hand run names
 * its person. A needs_yes row takes a person's decision once; nothing else changes. Sealed.
 */
export const measureResult = z.object({
  id: uuid,
  brain_id: uuid,
  kind: z.enum(MEASURE_KINDS),
  set_name: text.min(1).max(200),
  code_version: text.min(1),
  config_version: text.min(1),
  brain_state: text.nullable(),
  change_ref: text.nullable(),
  exam_run_id: uuid.nullable(),
  counts: jsonObject,
  cost_usd: numeric.pipe(z.number().nonnegative()),
  seconds: numeric.pipe(z.number().nonnegative()),
  started_how: z.enum(MEASURE_STARTS),
  started_by: uuid.nullable(),
  started_at: timestamp,
  ended_at: timestamp,
  compared_to: uuid.nullable(),
  verdict: z.enum(MEASURE_VERDICTS).nullable(),
  decision: z.enum(MEASURE_DECISIONS).nullable(),
  decided_by: uuid.nullable(),
  decided_at: timestamp.nullable(),
  created_at: timestamp,
});

/**
 * 0036. One row for each part of the house that must keep running (the worker loop, the file reader), rewritten on
 * every round of its loop. `took_at` is the last time it took a task. Not sealed: it names no Brain.
 */
export const houseBeat = z.object({
  part: z.enum(HOUSE_PARTS),
  at: timestamp,
  took_at: timestamp.nullable(),
});

/**
 * 0036. One "Şimdi" alarm, from the check that first saw it until the check that saw it over. At most one open row a
 * code. Seen again or closed only while open; never deleted. It holds no Brain and no text. Not sealed.
 */
export const alarm = z.object({
  id: uuid,
  code: z.enum(ALARM_CODES),
  opened_at: timestamp,
  last_seen_at: timestamp,
  seen: int.min(1),
  closed_at: timestamp.nullable(),
});

// ---------- 0038. A Brain's package and its lifts (S3-10) ----------
/**
 * What a customer signed. At most one open package a Brain (no `ends_on`); the rows of a Brain are its history.
 * A Brain without one runs on the house numbers, and its storage is STORAGE_ALLOWANCE_BYTES.
 */
export const brainPackage = z.object({
  id: uuid,
  brain_id: uuid,
  month_usd: numeric.pipe(z.number().nonnegative()),
  per_team_usd: numeric.pipe(z.number().nonnegative()).nullable(),
  ask_reserve_usd: numeric.pipe(z.number().nonnegative()),
  storage_bytes: bigint.pipe(z.number().positive()),
  seats: int.nonnegative().nullable(),
  teams: int.nonnegative().nullable(),
  rounds: int.nonnegative().nullable(),
  starts_on: dateOnly,
  ends_on: dateOnly.nullable(),
  paper: text.min(1).max(500).nullable(),
  created_by: uuid.nullable(),
  created_at: timestamp,
});

/** A founder's lift of the work allowance for one UTC calendar month (`month` is its first day). */
export const packageLift = z.object({
  id: uuid,
  brain_id: uuid,
  // The first day of a month: held by the database (package_lift_month).
  month: dateOnly,
  amount_usd: numeric.pipe(z.number().positive()),
  reason: text.refine((r) => r.trim().length >= 1 && r.trim().length <= 500, "1 to 500 letters"),
  created_by: uuid,
  created_at: timestamp,
});

// ---------- 0041. The danger zone (S3-16) ----------
/** The numbers a danger screen showed, such as { records: 12, facts: 340 }. Numbers only, never below zero. */
export const dangerCounts = z.record(z.string(), z.number().nonnegative());

/**
 * One Yok et action a founder asked for on one Brain. A second founder confirms it, or any founder cancels it, once.
 * `snapshot_key` names the copy made first. The database refuses a confirm by the asker, and any person who is not a
 * founder (dangerRequestProblems says the rules that span columns).
 */
export const dangerRequest = z.object({
  id: uuid,
  brain_id: uuid,
  action: z.enum(DANGER_ACTIONS),
  asked_by: uuid,
  confirmed_by: uuid.nullable(),
  confirmed_at: timestamp.nullable(),
  cancelled_by: uuid.nullable(),
  cancelled_at: timestamp.nullable(),
  counts: dangerCounts,
  snapshot_key: text.min(1).max(DANGER_SNAPSHOT_KEY_MAX).nullable(),
  created_at: timestamp,
});

/** The checks of danger_request that span columns, in plain words. */
export function dangerRequestProblems(
  r: Pick<
    z.infer<typeof dangerRequest>,
    "asked_by" | "confirmed_by" | "confirmed_at" | "cancelled_by" | "cancelled_at"
  >,
): string[] {
  const problems: string[] = [];
  if ((r.confirmed_by === null) !== (r.confirmed_at === null)) {
    problems.push("a confirm names who gave it and when");
  }
  if ((r.cancelled_by === null) !== (r.cancelled_at === null)) {
    problems.push("a cancel names who gave it and when");
  }
  if (r.confirmed_by !== null && r.cancelled_by !== null) {
    problems.push("a request is confirmed or cancelled, never both");
  }
  if (r.confirmed_by !== null && r.confirmed_by === r.asked_by) {
    problems.push("a founder never confirms their own request");
  }
  return problems;
}

/**
 * A line of the log of danger acts, with no content: which Brain (a bare id, no key: the line outlives the Brain),
 * which act, who did it and who confirmed it, when, and the numbers. Kept until `keep_until` (three years).
 */
export const dangerAct = z.object({
  id: uuid,
  brain_id: uuid,
  action: z.enum(DANGER_ACT_ACTIONS),
  done_by: uuid,
  confirmed_by: uuid.nullable(),
  at: timestamp,
  counts: dangerCounts,
  keep_until: dateOnly,
});

// ---------- 0064. A Brain's copy (plan 3, task U2.1) ----------
/** A key in the copy store: plain parts joined by "/", 1 to 500 letters (brain_copy.key). */
export const COPY_KEY = /^[A-Za-z0-9._/-]{1,500}$/;

/**
 * One copy of one Brain: its folder in the copy store (never the store of kept files), why, who made it (empty: the
 * night job), the rows per table and its size. `kept_until` is the database's: made_at's day (UTC) plus 35.
 */
export const brainCopy = z.object({
  id: uuid,
  brain_id: uuid,
  made_at: timestamp,
  why: z.enum(COPY_WHY),
  made_by: uuid.nullable(),
  key: text
    .regex(COPY_KEY)
    .refine((k) => !k.split("/").some((p) => p === "." || p === ".."), "plain parts"),
  counts: dangerCounts,
  bytes: bigint.pipe(z.number().nonnegative()),
  kept_until: dateOnly,
});

/** An id erased from a Brain on purpose, kept apart from the copies so a restore never brings it back. Ids only. */
export const erasedId = z.object({
  id: bigint,
  brain_id: uuid,
  row_table: text.regex(/^[a-z_]{1,63}$/),
  row_id: uuid,
  erased_at: timestamp,
});

// ---------- 0073. The preview of a re-sort (plan 6, thread S3, task S3.1) ----------
/** A section letter of a draft or a move: one capital (the database also holds it to the Brain's kind). */
export const SECTION_LETTER = /^[A-Z]$/;

/**
 * One draft of new definitions for one or more sections of one Brain, and its preview. Nothing live changes:
 * brain_section and brain.sections_version stay. `based_on` is the Brain's sections_version when it was written.
 * `facts` and `est_usd` are the price shown before the run; `seen`, `skipped`, `moves`, `before_counts` and `ready_at`
 * are what the run read, empty until it is ready (the database holds it: resection_read).
 */
export const resection = z.object({
  id: uuid,
  brain_id: uuid,
  // A letter of the Brain's kind to its draft definition, 1 to 2000 letters (the trigger resection_shape).
  definitions: jsonObject,
  based_on: int.min(1),
  state: z.enum(RESECTION_STATES),
  facts: int.nonnegative(),
  est_usd: numeric.pipe(z.number().nonnegative()),
  task_id: uuid.nullable(),
  seen: int.nonnegative().nullable(),
  skipped: int.nonnegative().nullable(),
  // How many moves the preview wrote: a fact that went since takes its move with it, never this count.
  moves: int.nonnegative().nullable(),
  // Each finished call's answers: a fact's id to its section, "!" when held back. A run taken again skips them.
  answers: jsonObject,
  before_counts: dangerCounts.nullable(),
  made_by: uuid,
  made_at: timestamp,
  ready_at: timestamp.nullable(),
  // 0074 (S3.2): when the set was applied and undone. `undo` is what an undo needs: each changed section's own definition
  // before the apply (null: the kind's) and the facts whose room mark the apply took off (resection_applied).
  applied_at: timestamp.nullable(),
  undone_at: timestamp.nullable(),
  undo: jsonObject.nullable(),
});

/** One fact a previewed re-sort would move, from the section it is in to the one the draft gives it. In order: n. */
export const resectionMove = z.object({
  brain_id: uuid,
  resection_id: uuid,
  claim_id: uuid,
  n: int.min(1),
  // Sections of the Brain's kind (the trigger resection_move_known), never the same.
  from_code: text,
  to_code: text,
});

// ---------- 0068. A research round's events (plan 1, task R2.1) ----------
/** A host as a round's event keeps it: small letters, digits, dots and dashes, at most 253. */
export const EVENT_HOST = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/;

/**
 * One thing a research round did, in the order written: ids, a kind, a host and a time, never a name or a text. A topic
 * names its thing; every other kind names its fact (a link is a fact of kind relation).
 */
/** 0071 (R4.2): a question a round looked for and did not find ("none"), or was blocked from, with the hosts. */
export const looked = z.object({
  id: uuid,
  brain_id: uuid,
  task_id: uuid,
  question: text.regex(/^[A-Za-z0-9._-]{1,40}$/),
  state: z.enum(LOOKED_STATES),
  places: z.array(text.regex(/^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/)).max(20),
  at: timestamp,
});

export const roundEvent = z
  .object({
    seq: bigint,
    brain_id: uuid,
    root_id: uuid,
    task_id: uuid,
    at: timestamp,
    /** The writing transaction (xid8, as text): the live read sends a row once it has ended. */
    tx: bigint,
    kind: z.enum(ROUND_EVENT_KINDS),
    claim_id: uuid.nullable(),
    thing_id: uuid.nullable(),
    record_id: uuid.nullable(),
    host: text.max(253).regex(EVENT_HOST).nullable(),
  })
  .refine((e) =>
    e.kind === "topic"
      ? e.thing_id !== null && e.claim_id === null
      : e.claim_id !== null && e.thing_id === null,
  );

/**
 * 0057: one Geçmiş line for every act. Written once, never changed, and kept after the step logs are removed. An empty
 * brain_id is a house line. A step names its task and its number; no key points at the act's row, the task or the job.
 */
export const historyLine = z.object({
  id: uuid,
  brain_id: uuid.nullable(),
  at: timestamp,
  kind: z.enum(HISTORY_KINDS),
  act: text.min(1).max(HISTORY_ACT_MAX),
  person_id: uuid.nullable(),
  worker: text.nullable(),
  target: text.max(HISTORY_TARGET_MAX).nullable(),
  result: z.enum(RUN_STEP_STATES),
  cost_usd: numeric.pipe(z.number().nonnegative()),
  job_id: uuid.nullable(),
  task_id: uuid.nullable(),
  step_n: int.nullable(),
  source: z.enum(HISTORY_SOURCES),
  source_id: uuid.nullable(),
  detail: jsonObject,
});

/**
 * 0052: who belongs to which customer Brain, as Sahip (owner) or Üye (member). One open row per person. Removed, never
 * deleted. A customer's session names its Brain from here, never from the address.
 */
export const member = z.object({
  id: uuid,
  brain_id: uuid,
  person_id: uuid,
  role: z.enum(MEMBER_ROLES),
  added_by: uuid.nullable(),
  added_at: timestamp,
  removed_at: timestamp.nullable(),
  removed_by: uuid.nullable(),
});

/**
 * 0056: one of our looks into a customer's Brain: who, when, what. One line per person, place and hour; `n` counts
 * the reads in it. Only ever added to or counted up. Their owner reads the list (task C1.3).
 */
export const look = z.object({
  id: uuid,
  brain_id: uuid,
  by_person: uuid,
  by_name: z.string().min(1).max(200),
  what: z.string().min(1).max(300),
  at: timestamp,
  last_at: timestamp,
  n: z.number().int().min(1),
});

/** An address in its one form, as person.email keeps it (0003); invitation, sign_in_code and sign_in_lock too (0063). */
const normalAddress = text.refine((e) => e !== "" && !/[A-Z \t\n\r\f\v]/.test(e), {
  message: "an e-mail address is kept in small letters, with no spaces",
});

/**
 * 0063: an invitation by e-mail to one customer Brain, as Sahip or Üye: only its token's hash, 7 days (at most 30), used
 * once for the membership it made (both or neither), revoked by someone (both or neither). A person's own press.
 */
export const invitation = z.object({
  id: uuid,
  brain_id: uuid,
  email: normalAddress,
  role: z.enum(MEMBER_ROLES),
  token_sha256: text, // 64 small hex letters: the database's check invitation_token_hex
  invited_by: uuid,
  session_id: uuid,
  created_at: timestamp,
  expires_at: timestamp,
  used_at: timestamp.nullable(),
  member_id: uuid.nullable(),
  revoked_at: timestamp.nullable(),
  revoked_by: uuid.nullable(),
  /** 0066: set by the database for the Sahip's invitation of one of us, a guest or another Brain's member. */
  held: z.boolean(),
});

/** 0063: a six-digit sign-in code: only its hash, 10 minutes, once, for one invitation or one membership. */
export const signInCode = z.object({
  id: uuid,
  email: normalAddress,
  code_sha256: text, // 64 small hex letters: the database's check sign_in_code_hex
  invitation_id: uuid.nullable(),
  member_id: uuid.nullable(),
  created_at: timestamp,
  expires_at: timestamp,
  used_at: timestamp.nullable(),
  tries: int.min(0).max(5),
});

/** 0063: wrong codes in a row per address (0 to 4); the fifth locks it for 15 minutes. */
export const signInLock = z.object({
  email: normalAddress,
  wrong: int.min(0).max(4),
  locked_until: timestamp.nullable(),
  changed_at: timestamp,
});

/** 0041: the cost and time of a step an erase took away. No Brain, no task, no content: its month keeps the money. */
export const spendKept = z.object({
  id: bigint,
  at: timestamp,
  cost_usd: numeric.pipe(z.number().positive()),
});

/** One question's mark in one run. Empty until a person gives it. */
export const examMark = z.object({
  id: uuid,
  brain_id: uuid,
  run_id: uuid,
  question_id: uuid,
  answer_id: uuid.nullable(),
  code_check: jsonObject,
  mark: z.enum(EXAM_MARKS).nullable(),
  made_up: bool,
  leak: bool,
  why: z.enum(EXAM_MARK_WHY).nullable(),
  marked_by: uuid.nullable(),
  marked_at: timestamp.nullable(),
});

/** The rule the exam_mark table checks across columns, in plain words. */
export function examMarkProblems(
  m: Pick<z.infer<typeof examMark>, "mark" | "marked_by" | "marked_at">,
): string[] {
  const problems: string[] = [];
  if ((m.marked_by === null) !== (m.marked_at === null)) {
    problems.push("A mark names its person and its time.");
  }
  if (m.mark !== null && m.marked_by === null) problems.push("A mark is given by a person.");
  return problems;
}

// ---------- work ----------
export const task = z.object({
  id: uuid,
  brain_id: uuid.nullable(),
  worker: text,
  kind: z.enum(TASK_KINDS),
  asked_by: uuid.nullable(),
  trigger: z.enum(TASK_TRIGGERS),
  input: jsonObject,
  parent_id: uuid.nullable(),
  handover: text.nullable(),
  state: z.enum(TASK_STATES),
  wake_at: timestamp,
  attempts: int,
  lease_until: timestamp.nullable(),
  budget_usd: numeric,
  // Money spent: the cost of the steps written (docs/contracts/data.md). The screens sum
  // run_step.cost_usd instead.
  spent_usd: numeric,
  dry_run: bool,
  dedupe: text.nullable(),
  created_at: timestamp,
  // The worst case of calls on their way, held until each one's step is written. A cap counts
  // spent_usd plus held_usd. Mirrored by the check task_held: never below zero, a real number.
  held_usd: numeric.pipe(z.number().nonnegative()),
  // 0006. The rights the task was written with: hq_ingest (record service), hq_app (access
  // service), "unknown" before 0006. The database writes it; a value a login sends is ignored.
  made_by: text,
  // 0040. The job: the id of the job's first task (its own id on a first task). The database writes it from the
  // parent; a value a login sends is ignored. It changes only when a step with no steps below it is moved.
  root_id: uuid,
  // 0040. Waiting for a person (state "person"): why, since when, until when, and the Bekleyen item that asks.
  wait_reason: z.enum(TASK_WAIT_REASONS).nullable(),
  wait_since: timestamp.nullable(),
  wait_until: timestamp.nullable(),
  wait_item: uuid.nullable(),
  // 0040. Why a stopped task stopped, and the person who ended it ("İşi bitir").
  stop_reason: z.enum(TASK_STOP_REASONS).nullable(),
  ended_by: uuid.nullable(),
  // 0042 (C6). A job's result, on a first task only, both or neither; written by the access service. An upload task
  // names its drop from its first write.
  result_kind: z.enum(JOB_RESULT_KINDS).nullable(),
  result_id: uuid.nullable(),
});

/** 0040. What the database refuses in a task row's wait and stop (the two checks of 0040). Empty when it is fine. */
export function taskProblems(
  t: Pick<
    Task,
    | "state"
    | "wait_reason"
    | "wait_since"
    | "wait_until"
    | "wait_item"
    | "lease_until"
    | "stop_reason"
    | "ended_by"
    | "kind"
    | "worker"
    | "parent_id"
    | "budget_usd"
    | "input"
    | "dedupe"
    | "result_kind"
    | "result_id"
  >,
): string[] {
  const problems: string[] = [];
  const person = t.state === "person";
  if (
    person !== (t.wait_reason !== null) ||
    person !== (t.wait_since !== null) ||
    person !== (t.wait_until !== null)
  ) {
    problems.push("a step waits for a person exactly when it has a reason, a since and an until");
  }
  if (!person && t.wait_item !== null) problems.push("only a waiting step names its Bekleyen item");
  if (person && t.wait_since !== null && t.wait_until !== null && !(t.wait_until > t.wait_since)) {
    problems.push("a wait ends after it starts");
  }
  if (person && t.lease_until !== null) problems.push("a waiting step holds no lease");
  if (t.stop_reason !== null && t.state !== "stopped")
    problems.push("a stop reason only on a stopped task");
  if ((t.ended_by !== null) !== (t.stop_reason === "ended"))
    problems.push('"ended" exactly when a person is named');
  // 0042: an upload task and a job's result.
  const upload = t.kind === "upload";
  if (upload !== (t.worker === "upload"))
    problems.push('kind "upload" exactly with worker "upload"');
  const batchId =
    t.input && typeof t.input === "object"
      ? (t.input as Record<string, unknown>).batch_id
      : undefined;
  if (upload) {
    if (t.parent_id !== null) problems.push("an upload task is a first task");
    if (Number(t.budget_usd) !== 0) problems.push("an upload task holds no money");
    if (t.state !== "done" && t.state !== "stopped") problems.push("an upload task is never open");
    if (
      typeof batchId !== "string" ||
      Object.keys(t.input as object).length !== 1 ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(batchId) ||
      t.dedupe !== `upload:${batchId}`
    )
      problems.push("an upload task names its drop, once");
    if (t.result_kind !== "batch" || t.result_id !== batchId)
      problems.push("an upload task's result is its drop");
  }
  if ((t.result_kind === null) !== (t.result_id === null))
    problems.push("a result has a kind and an id, or neither");
  if (t.result_kind !== null && t.parent_id !== null)
    problems.push("a result is on a first task only");
  return problems;
}

export const runStep = z.object({
  task_id: uuid,
  n: int,
  brain_id: uuid.nullable(),
  worker: text,
  worker_version: int.nullable(),
  kind: z.enum(RUN_STEP_KINDS),
  // One word from RUN_STEP_VERBS. The database takes any text, so a row is read as text.
  verb: text,
  target: text.nullable(),
  state: z.enum(RUN_STEP_STATES),
  model: text.nullable(),
  tokens_in: int.nullable(),
  tokens_out: int.nullable(),
  tokens_cache_read: int.nullable(),
  // Cache writes that last 5 minutes. The 1-hour ones are tokens_cache_write_1h. Empty for a tool.
  tokens_cache_write: int.nullable(),
  cost_usd: numeric.pipe(z.number().nonnegative()),
  ms: int.nullable(),
  claims: int,
  error: text.nullable(),
  // 0019. One code of REASON_CODES for a step that failed, was skipped or was blocked. Null for any other step.
  reason: z.enum(REASON_CODES).nullable(),
  message: z.unknown().nullable(),
  at: timestamp,
  // Given by the database, rising with every step written. Live reads by it.
  seq: bigint,
  // Cache writes that last 1 hour. Empty for a tool.
  tokens_cache_write_1h: int.nullable(),
  // The id of the model call this step belongs to, made by the wrapper once per call. A task
  // has at most one step per call id. Empty for every other step, and for steps before 0005.
  call_id: uuid.nullable(),
});

export const workerBeat = z.object({
  worker: text,
  task_id: uuid,
  state: z.enum(WORKER_BEAT_STATES),
  target: text.nullable(),
  at: timestamp,
});

// ---------- workers, routing, money ----------
export const workerCard = z.object({
  worker: text,
  n: int,
  card: jsonObject,
  status: z.enum(WORKER_CARD_STATUSES),
  created_by: uuid.nullable(),
  created_at: timestamp,
});

export const workerSwitch = z.object({
  worker: text,
  paused: bool,
});

export const modelRoute = z.object({
  // One of ROUTING_JOBS. The database takes any text.
  job: text,
  model: text,
});

export const modelPrice = z.object({
  model: text,
  valid_from: dateOnly,
  usd_in: numeric,
  usd_out: numeric,
  usd_cache_read: numeric.nullable(),
  // The 5-minute cache write price. The 1-hour price is usd_cache_write_1h.
  usd_cache_write: numeric.nullable(),
  // A prompt longer than long_from_tokens pays usd_in_long and usd_out_long.
  long_from_tokens: int.nullable(),
  usd_in_long: numeric.nullable(),
  usd_out_long: numeric.nullable(),
  usd_cache_write_1h: numeric.nullable(),
  // The long tier has its own cache prices.
  usd_cache_read_long: numeric.nullable(),
  usd_cache_write_long: numeric.nullable(),
  usd_cache_write_1h_long: numeric.nullable(),
  source: text.nullable(),
  // 0048: the batch door's price as a share of the row's prices (50 = half). Null: no batch price.
  batch_percent: numeric.nullable(),
});

// 0048 (CA4): one request sent by the batch door. Its id is the call's id (run_step.call_id, the provider's
// custom_id). Ids, a hash and money only: no Brain text. Only the access service reads and writes it.
export const modelBatch = z.object({
  id: uuid,
  task_id: uuid,
  target: text,
  model: text,
  worker_version: int.nullable(),
  hold_usd: numeric,
  swept_up_to: bigint,
  request_sha256: text,
  batch_key: uuid.nullable(),
  provider_batch_id: text.nullable(),
  state: z.enum(MODEL_BATCH_STATES),
  told_at: timestamp.nullable(),
  created_at: timestamp,
  sending_at: timestamp.nullable(),
  sent_at: timestamp.nullable(),
  checked_at: timestamp.nullable(),
  ended_at: timestamp.nullable(),
});

export const budget = z.object({
  // One of BUDGET_SCOPES, or "team:<key>" (0018). The database takes any text.
  scope: text,
  usd: numeric,
});

// ---------- reports and outputs (migration 0017) ----------
/**
 * One line of a report: its words and the claims it rests on. A line with no claim is dropped by code before the
 * report is written. Every id here must also be a row of report_claim: the database checks it at the end of the
 * transaction.
 */
export const reportLine = z.object({ text: z.string().min(1), claims: z.array(uuid) });
/** The one form of a report's body. A room edition has an empty `people`. */
export const reportBody = z.object({
  lead: reportLine,
  notable: z.array(reportLine),
  people: z.array(reportLine),
  changed: z.array(reportLine),
  gaps: z.array(reportLine),
  next: z.array(reportLine),
});
export type ReportBody = z.infer<typeof reportBody>;

// ---------- the report sheet (contract line D-R1, his yes of 15 Dec 2026, 2:20 PM Istanbul; migration 0090) ----------
// A second form of a report's body beside the old one: one briefing sheet on one topic. Strict: a key the contract does
// not name is refused. Every "claims" anywhere in it is a list of claim ids that must be links of the report (the
// database checks it at the end of the transaction, report_cites_linked). An empty value is null (the screen shows "–").
const sheetLine = reportLine.strict();
const claims = z.array(uuid);
const words = z.string().min(1);
const B = REPORT_BLOCK_MIN;
/** A figure tile: a sourced number, or null when the Brain has none. */
export const reportFigure = z.strictObject({
  key: words,
  label: words,
  value: z.string().nullable(),
  unit: words.optional(),
  date: words.optional(),
  claims,
});
/** A reading ("okuma", under Bağlantılar): one line and the chain of things it walks. */
export const reportReading = z.strictObject({
  text: words,
  chain: z.array(z.strictObject({ kind: words, label: words })),
  claims,
});
const timelineData = z.strictObject({
  events: z.array(z.strictObject({ date: words, label: words, claims })).min(B.timeline),
});
const shareData = z
  .strictObject({
    of: words,
    parts: z
      .array(
        z.strictObject({
          label: words,
          pct: z.number().min(0).max(100),
          area: words.optional(),
          claims,
        }),
      )
      .min(B.share),
  })
  // The rest up to 100 is drawn grey. A hair over 100 from adding decimals is not a second share.
  .refine((d) => d.parts.reduce((sum, p) => sum + p.pct, 0) <= 100 + 1e-9, {
    message: "the parts of a share add up to 100 at most",
    path: ["parts"],
  });
const rankedData = z
  .strictObject({
    columns: z.array(words).min(1),
    rows: z
      .array(
        z.strictObject({
          cells: z.array(z.string().nullable()),
          bar: z.number().min(0).max(1).optional(),
          thing: uuid.optional(),
          claims,
        }),
      )
      .min(B.ranked),
  })
  .refine((d) => d.rows.every((r) => r.cells.length === d.columns.length), {
    message: "every row has one cell for each column",
    path: ["rows"],
  });
const linkEnd = { id: uuid, name: words, area: words };
const linksData = z
  .strictObject({
    center: z.strictObject(linkEnd),
    around: z.array(z.strictObject({ ...linkEnd, rel: words })).min(B.links),
    total: int.min(0),
  })
  .refine((d) => d.total >= d.around.length, {
    message: "total counts at least the things drawn around the centre",
    path: ["total"],
  });
const quoteData = z.strictObject({ text: words, who: words, date: words, claims });
const areasData = z.strictObject({
  rows: z.array(z.strictObject({ area: words, count: int.min(0) })).min(B.areas),
  total: int.min(0),
});
const block = <K extends (typeof REPORT_BLOCK_KINDS)[number], D extends z.ZodType>(
  kind: K,
  data: D,
) => z.strictObject({ kind: z.literal(kind), title: sheetLine, data });
/** One block of a sheet: a finding title over one drawing. REPORT_BLOCK_KINDS, each with its own data. */
export const reportBlock = z.discriminatedUnion("kind", [
  block("timeline", timelineData),
  block("share", shareData),
  block("ranked", rankedData),
  block("links", linksData),
  block("quote", quoteData),
  block("areas", areasData),
]);
export type ReportBlock = z.infer<typeof reportBlock>;
/**
 * D-R1. The sheet form of a report's body. `topic` is the key of its topic file (the list lives in config/, not here);
 * migration 0090 keeps it equal to `report.topic`. `view` ("Bizim görüşümüz") is ours only: a room edition never has it
 * (the check report_room_has_no_people). `changed` appears from the second edition on; `steps` is the İş style's step line.
 */
export const reportSheet = z.strictObject({
  form: z.literal("sheet"),
  style: z.enum(REPORT_STYLES),
  topic: z.string().regex(REPORT_TOPIC_PATTERN),
  headline: sheetLine,
  under: z.array(sheetLine).max(REPORT_SHEET_MAX.under),
  figures: z.array(reportFigure).max(REPORT_SHEET_MAX.figures),
  readings: z.array(reportReading).max(REPORT_SHEET_MAX.readings),
  blocks: z.array(reportBlock).max(REPORT_SHEET_MAX.blocks),
  changed: z.array(sheetLine).optional(),
  view: z.strictObject({ lines: z.array(sheetLine), next: z.array(sheetLine) }).optional(),
  steps: z.array(z.strictObject({ label: words, count: int.min(0) })).optional(),
  sources: z.array(z.strictObject({ kind: words, count: int.min(0) })),
});
export type ReportSheet = z.infer<typeof reportSheet>;
/** Either form of a report's body, as the reads give it. */
export const reportAnyBody = z.union([reportBody, reportSheet]);
export type ReportAnyBody = z.infer<typeof reportAnyBody>;
/**
 * Which form a body is: a sheet says `form: "sheet"`; the old form has no `form`. It tells the form apart and does not
 * check the shape: parse with reportSheet for that.
 */
export function isReportSheet(body: unknown): body is ReportSheet {
  return typeof body === "object" && body !== null && (body as { form?: unknown }).form === "sheet";
}

/**
 * A written report: of the whole Brain, of a group (scope_key is a type key) or of one thing (scope_key is its id).
 * Its level is worked out by the database from every claim it saw. Once frozen, its body and its links never change.
 * "room" is the prospect's edition: scope "brain", no people, only claims a share link may read today.
 */
export const report = z.object({
  id: uuid,
  brain_id: uuid,
  scope: z.enum(REPORT_SCOPES),
  scope_key: text,
  edition: int.min(1),
  room: bool,
  body: jsonObject,
  sensitivity: level,
  frozen: bool,
  written_by: text.min(1),
  written_at: timestamp,
  /** 0062. 1, 2, 3 … per Brain (shown R-0001), given by the database; only on a whole-Brain report. */
  number: int.min(1).nullable(),
  /** 0062. REPORT_KINDS; only on a whole-Brain report. */
  kind: z.enum(REPORT_KINDS).nullable(),
  /** 0065 (P.3). When the worker loop kept its PDF; set once, on a frozen whole-Brain report. */
  printed_at: timestamp.nullable(),
  /**
   * 0090 (D-R2). The topic key of a sheet (REPORT_TOPIC_PATTERN), null for the old form: set exactly when the body is
   * a sheet. A frozen report's topic never changes.
   */
  topic: z.string().regex(REPORT_TOPIC_PATTERN).nullable(),
});

/** Every claim the writer saw, cited (used) or not. The report's level is the highest of them. */
export const reportClaim = z.object({
  report_id: uuid,
  brain_id: uuid,
  claim_id: uuid,
  used: bool,
});

/** A made thing: the deck. Kept under brains/<brain id>/out/<output id>.pdf. Its level is worked out like a report's. */
export const output = z.object({
  id: uuid,
  brain_id: uuid,
  task_id: uuid.nullable(),
  // OUTPUT_KINDS. One word in v1, which PostgreSQL prints as an equality, so checks.ts holds it, not the lists.
  kind: text,
  title: text.min(1),
  version: int.min(1),
  storage_key: text.nullable(),
  sensitivity: level,
  state: z.enum(OUTPUT_STATES),
  approved_by: uuid.nullable(),
  created_at: timestamp,
});

export const outputClaim = z.object({
  output_id: uuid,
  brain_id: uuid,
  claim_id: uuid,
  used: bool,
});

// ---------- teams (migration 0018) ----------
/**
 * One message in a team's window (the Sohbet tab). "team" is a key of config/teams.yaml. A person's message has
 * a person_id; when the team speaks it is empty. Only ever added.
 */
export const teamMessage = z.object({
  id: uuid,
  brain_id: uuid,
  team: text.min(1),
  person_id: uuid.nullable(),
  body: text.min(1),
  task_id: uuid.nullable(),
  created_at: timestamp,
});

// ---------- jobs (migration 0040) ----------
/**
 * 0040. A person's note to a running job ("only 2025 figures"). `job_id` is the job's first task. Sealed, only ever
 * added. The next step of the job starts with its notes on top.
 */
export const jobNote = z.object({
  id: uuid,
  brain_id: uuid,
  job_id: uuid,
  person_id: uuid,
  body: text.min(1).max(2000),
  created_at: timestamp,
});

// ---------- groups and clashes (migration 0020) ----------
/**
 * 0020. The group a worker guessed for a thing it could not type. Sealed. One hint per thing (the key is the Brain and the
 * thing), a later hint replaces it. `label_key` is the folded key the type would take. The Reader writes it, the Matcher
 * reads it to propose a new group. Never in `run_step` or `queue_item`.
 */
export const groupHint = z.object({
  brain_id: uuid,
  thing_id: uuid,
  label: text.min(1).max(60),
  label_key: text.regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  plural: text.max(60).nullable(),
  task_id: uuid.nullable(),
  created_at: timestamp,
});

/**
 * 0020. The clashes between one pair of files, decided once. Sealed. `record_a` is the smaller id, so a pair is one pair;
 * only one group is open for a pair. It is decided when its decision, its person and its time are all set.
 */
export const clashGroup = z.object({
  id: uuid,
  brain_id: uuid,
  record_a: uuid,
  record_b: uuid,
  state: z.enum(CLASH_GROUP_STATES),
  decision: z.enum(CLASH_DECISIONS).nullable(),
  decided_by: uuid.nullable(),
  decided_at: timestamp.nullable(),
  note: text.max(2000).nullable(),
  created_at: timestamp,
});

// ---------- phases (migration 0019) ----------
/**
 * 0019. A tick on a phase gate, a tick taken back, or a move of a company Brain's phase. Sealed, only added. Our own
 * Brain has no phase, and a trigger refuses a row for it. `item` is an id of PHASE_GATES (tick, untick). A move names
 * both phases and the items of every gate it crossed that had no tick (`missing`). `person_id` is empty when the system
 * ticked it, and then `source` says which fact or row it saw: `{ code, id }`.
 */
export const phaseEvent = z.object({
  id: uuid,
  brain_id: uuid,
  at: timestamp,
  kind: z.enum(PHASE_EVENT_KINDS),
  item: text.nullable(),
  from_phase: z.enum(PHASES).nullable(),
  to_phase: z.enum(PHASES).nullable(),
  missing: z.array(text),
  person_id: uuid.nullable(),
  source: jsonObject.nullable(),
  note: text.max(500).nullable(),
});

/**
 * 0082 (contract line F5.8): a person's own edit of a Brain's company card. The label is trimmed, 1 to 80 characters,
 * no control character; before and after are the field as JSON (null: added or removed), never both null. Only added.
 */
export const cardEdit = z.object({
  id: uuid,
  brain_id: uuid,
  at: timestamp,
  person_id: uuid,
  group_key: z.enum(CARD_EDIT_GROUPS),
  label: text
    .min(1)
    .max(CARD_LABEL_MAX)
    // biome-ignore lint/suspicious/noControlCharactersInRegex: a label with a control character is refused
    .regex(/^[^\u0001-\u001f\u007f]*$/)
    .refine((v) => v === v.trim()),
  before: jsonObject.nullable(),
  after: jsonObject.nullable(),
});

// ---------- the Queue ----------
export const queueItem = z.object({
  id: uuid,
  brain_id: uuid.nullable(),
  kind: z.enum(QUEUE_ITEM_KINDS),
  title: text,
  payload: jsonObject,
  claim_id: uuid.nullable(),
  record_id: uuid.nullable(),
  task_id: uuid.nullable(),
  worker: text.nullable(),
  due: dateOnly.nullable(),
  state: z.enum(QUEUE_ITEM_STATES),
  decision: text.nullable(),
  decided_by: uuid.nullable(),
  decided_at: timestamp.nullable(),
  created_at: timestamp,
  // 0020. One code of REJECT_REASONS for a decided item that rejects a fact. Null for any other item.
  reason: z.enum(REJECT_REASONS).nullable(),
  // 0020. The clash group a `clash` item belongs to (same Brain, by key).
  group_id: uuid.nullable(),
});

// ---------- sharing and the audit trail ----------
/**
 * 0080 (contract line F5.5). A share link's "for whom", as the check share_link_made_for holds it: 1 to
 * SHARE_LINK_MADE_FOR_MAX characters, no control character, no space at either end (btrim). Brain data: never logged
 * or audited.
 */
export const shareLinkMadeFor = text
  .min(1)
  .max(SHARE_LINK_MADE_FOR_MAX)
  // biome-ignore lint/suspicious/noControlCharactersInRegex: a "for whom" with a control character is refused
  .regex(/^[^\u0000-\u001f\u007f]+$/)
  .refine((v) => v === v.replace(/^ +| +$/g, ""), "no space at either end");
export const shareLink = z.object({
  id: uuid,
  brain_id: uuid,
  token_sha256: text,
  sections: z.array(text),
  allow_flags: bool,
  allow_answers: bool,
  expires_at: timestamp,
  revoked_at: timestamp.nullable(),
  created_by: uuid.nullable(),
  created_at: timestamp,
  // 0017. The SHA-256 of the code. A link with no code reads nothing. Never the code itself.
  code_sha256: text.min(1).nullable(),
  // 0017. The frozen room edition the link shows (same Brain, by key).
  report_id: uuid.nullable(),
  // 0017. Wrong codes counted by share_unlock(); at SHARE_LINK_MAX_TRIES the link is locked.
  tries: int.min(0),
  locked_at: timestamp.nullable(),
  // 0080 (contract line F5.5). Who the link was made for ("Kimin için"); null on links made before it. Set once.
  made_for: shareLinkMadeFor.nullable(),
});

export const shareOpen = z.object({
  link_id: uuid,
  at: timestamp,
  section_code: text.nullable(),
  seconds: int.min(0).max(86400).nullable(),
  // 0081 (contract line F5.6). The part of the page that stood in view; null: a page open.
  part: z.enum(SHARE_PARTS).nullable(),
});

export const audit = z.object({
  id: bigint,
  at: timestamp,
  person_id: uuid.nullable(),
  action: text,
  object: text,
  detail: jsonObject,
});

/** Every table, under its exact name in the database. The drift test walks this map. */
export const tables = {
  person,
  session,
  brain,
  section,
  question,
  section_summary: sectionSummary,
  record,
  passage,
  passage_word: passageWord,
  thing,
  thing_type: thingType,
  brain_type: brainType,
  relation_kind: relationKind,
  claim,
  claim_tie: claimTie,
  report,
  report_claim: reportClaim,
  output,
  output_claim: outputClaim,
  team_message: teamMessage,
  job_note: jobNote,
  phase_event: phaseEvent,
  card_edit: cardEdit,
  group_hint: groupHint,
  clash_group: clashGroup,
  task,
  run_step: runStep,
  worker_beat: workerBeat,
  worker_card: workerCard,
  worker_switch: workerSwitch,
  model_route: modelRoute,
  model_price: modelPrice,
  model_batch: modelBatch,
  budget,
  queue_item: queueItem,
  share_link: shareLink,
  share_open: shareOpen,
  audit,
  thing_match: thingMatch,
  answer,
  answer_fact: answerFact,
  record_seen: recordSeen,
  tally,
  tally_delta: tallyDelta,
  file_total: fileTotal,
  batch,
  grade,
  gold_case: goldCase,
  change_set: changeSet,
  change_set_line: changeSetLine,
  upload,
  upload_part: uploadPart,
  record_part: recordPart,
  conversation,
  mark,
  mark_undo: markUndo,
  claim_act: claimAct,
  claim_act_undo: claimActUndo,
  ask_back_choice: askBackChoice,
  exam_question: examQuestion,
  exam_run: examRun,
  measure_result: measureResult,
  package: brainPackage,
  package_lift: packageLift,
  danger_request: dangerRequest,
  danger_act: dangerAct,
  brain_copy: brainCopy,
  erased_id: erasedId,
  resection,
  resection_move: resectionMove,
  round_event: roundEvent,
  looked,
  history_line: historyLine,
  member,
  look,
  invitation,
  sign_in_code: signInCode,
  sign_in_lock: signInLock,
  spend_kept: spendKept,
  exam_mark: examMark,
  brain_section: brainSection,
  brain_rule: brainRule,
  house_beat: houseBeat,
  alarm,
} as const;

export type TableName = keyof typeof tables;

export type Person = z.infer<typeof person>;
export type Session = z.infer<typeof session>;
export type Brain = z.infer<typeof brain>;
export type Section = z.infer<typeof section>;
export type BrainSection = z.infer<typeof brainSection>;
export type BrainRule = z.infer<typeof brainRule>;
export type DangerRequest = z.infer<typeof dangerRequest>;
export type DangerAct = z.infer<typeof dangerAct>;
export type BrainCopy = z.infer<typeof brainCopy>;
export type Resection = z.infer<typeof resection>;
export type ResectionMove = z.infer<typeof resectionMove>;
export type RoundEvent = z.infer<typeof roundEvent>;
export type HistoryLine = z.infer<typeof historyLine>;
export type Member = z.infer<typeof member>;
export type Look = z.infer<typeof look>;
export type Invitation = z.infer<typeof invitation>;
export type Question = z.infer<typeof question>;
export type SectionSummary = z.infer<typeof sectionSummary>;
/** A source. Named SourceRecord because Record is a TypeScript built-in. */
export type SourceRecord = z.infer<typeof record>;
export type Passage = z.infer<typeof passage>;
export type PassageWord = z.infer<typeof passageWord>;
export type Thing = z.infer<typeof thing>;
export type ThingType = z.infer<typeof thingType>;
export type BrainType = z.infer<typeof brainType>;
export type RelationKind = z.infer<typeof relationKind>;
export type Claim = z.infer<typeof claim>;
export type Report = z.infer<typeof report>;
export type ReportClaim = z.infer<typeof reportClaim>;
export type Output = z.infer<typeof output>;
export type OutputClaim = z.infer<typeof outputClaim>;
export type TeamMessage = z.infer<typeof teamMessage>;
export type JobNote = z.infer<typeof jobNote>;
export type PhaseEvent = z.infer<typeof phaseEvent>;
export type CardEdit = z.infer<typeof cardEdit>;
export type GroupHint = z.infer<typeof groupHint>;
export type ClashGroup = z.infer<typeof clashGroup>;
export type ClaimTie = z.infer<typeof claimTie>;
export type Task = z.infer<typeof task>;
export type RunStep = z.infer<typeof runStep>;
export type WorkerBeat = z.infer<typeof workerBeat>;
export type WorkerCard = z.infer<typeof workerCard>;
export type WorkerSwitch = z.infer<typeof workerSwitch>;
export type ModelRoute = z.infer<typeof modelRoute>;
export type ModelPrice = z.infer<typeof modelPrice>;
export type ModelBatch = z.infer<typeof modelBatch>;
export type Budget = z.infer<typeof budget>;
export type QueueItem = z.infer<typeof queueItem>;
export type ShareLink = z.infer<typeof shareLink>;
export type ShareOpen = z.infer<typeof shareOpen>;
export type Audit = z.infer<typeof audit>;
export type ThingMatch = z.infer<typeof thingMatch>;
export type Answer = z.infer<typeof answer>;
export type AnswerFact = z.infer<typeof answerFact>;
export type RecordSeen = z.infer<typeof recordSeen>;
export type Tally = z.infer<typeof tally>;
export type TallyDelta = z.infer<typeof tallyDelta>;
export type FileTotal = z.infer<typeof fileTotal>;
export type Batch = z.infer<typeof batch>;
export type Grade = z.infer<typeof grade>;
export type GoldCase = z.infer<typeof goldCase>;
export type ChangeSet = z.infer<typeof changeSet>;
export type ChangeSetLine = z.infer<typeof changeSetLine>;
export type Upload = z.infer<typeof upload>;
export type UploadPart = z.infer<typeof uploadPart>;
export type RecordPart = z.infer<typeof recordPart>;
export type PiiSpan = z.infer<typeof piiSpan>;
export type Conversation = z.infer<typeof conversation>;
export type Mark = z.infer<typeof mark>;
export type MarkUndo = z.infer<typeof markUndo>;
export type AskBackChoice = z.infer<typeof askBackChoice>;
export type ExamQuestion = z.infer<typeof examQuestion>;
export type ExamRun = z.infer<typeof examRun>;
export type ExamMark = z.infer<typeof examMark>;
