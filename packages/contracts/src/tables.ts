// One zod schema per table in db/migrations/0001_core.sql, written by hand.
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
  BRAIN_KINDS,
  BRAIN_STATES,
  CLAIM_KINDS,
  CLAIM_KINDS_WITHOUT_PASSAGE,
  CLAIM_LIKELIHOODS,
  CLAIM_ORIGINS,
  CLAIM_SEEN_BY,
  CLAIM_STATES,
  CLAIM_TIES,
  PERSON_ROLES,
  QUEUE_ITEM_KINDS,
  QUEUE_ITEM_STATES,
  RECORD_KINDS,
  RECORD_ORIGINS,
  RECORD_STATES,
  RUN_STEP_KINDS,
  RUN_STEP_STATES,
  TASK_KINDS,
  TASK_STATES,
  TASK_TRIGGERS,
  THING_KINDS,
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

// ---------- people ----------
export const person = z.object({
  id: uuid,
  email: text,
  name: text,
  role: z.enum(PERSON_ROLES),
  created_at: timestamp,
});

// ---------- Brains ----------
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
});

export const section = z.object({
  brain_kind: z.enum(BRAIN_KINDS),
  code: text,
  name: text,
  color: text,
  us_only: bool,
  pos: int,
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
  doc_kind: text.nullable(),
  sensitivity: int.min(1).max(4),
  state: z.enum(RECORD_STATES),
  batch_id: uuid.nullable(),
  sorted_by: text.nullable(),
  sort_conf: z.number().nullable(),
  created_by: uuid.nullable(),
  fetched_at: timestamp,
  meta: jsonObject,
});

export const passage = z.object({
  id: uuid,
  record_id: uuid,
  page: int.nullable(),
  start_char: int.nullable(),
  end_char: int.nullable(),
  body: text,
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
});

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
});

type ClaimProof = Pick<
  z.infer<typeof claim>,
  "kind" | "origin" | "about_id" | "to_id" | "relation" | "passage_id"
>;

/**
 * The two rules the claim table checks across columns. Returns what is wrong, in plain words.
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
  return problems;
}

export const claimTie = z.object({
  from_id: uuid,
  to_id: uuid,
  tie: z.enum(CLAIM_TIES),
  created_at: timestamp,
});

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
  spent_usd: numeric,
  dry_run: bool,
  dedupe: text.nullable(),
  created_at: timestamp,
});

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
  tokens_cache_write: int.nullable(),
  cost_usd: numeric,
  ms: int.nullable(),
  claims: int,
  error: text.nullable(),
  message: z.unknown().nullable(),
  at: timestamp,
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
  usd_cache_write: numeric.nullable(),
});

export const budget = z.object({
  // One of BUDGET_SCOPES. The database takes any text.
  scope: text,
  usd: numeric,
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
});

// ---------- sharing and the audit trail ----------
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
});

export const shareOpen = z.object({
  link_id: uuid,
  at: timestamp,
  section_code: text.nullable(),
  seconds: int.nullable(),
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
  brain,
  section,
  question,
  section_summary: sectionSummary,
  record,
  passage,
  thing,
  claim,
  claim_tie: claimTie,
  task,
  run_step: runStep,
  worker_beat: workerBeat,
  worker_card: workerCard,
  worker_switch: workerSwitch,
  model_route: modelRoute,
  model_price: modelPrice,
  budget,
  queue_item: queueItem,
  share_link: shareLink,
  share_open: shareOpen,
  audit,
} as const;

export type TableName = keyof typeof tables;

export type Person = z.infer<typeof person>;
export type Brain = z.infer<typeof brain>;
export type Section = z.infer<typeof section>;
export type Question = z.infer<typeof question>;
export type SectionSummary = z.infer<typeof sectionSummary>;
/** A source. Named SourceRecord because Record is a TypeScript built-in. */
export type SourceRecord = z.infer<typeof record>;
export type Passage = z.infer<typeof passage>;
export type Thing = z.infer<typeof thing>;
export type Claim = z.infer<typeof claim>;
export type ClaimTie = z.infer<typeof claimTie>;
export type Task = z.infer<typeof task>;
export type RunStep = z.infer<typeof runStep>;
export type WorkerBeat = z.infer<typeof workerBeat>;
export type WorkerCard = z.infer<typeof workerCard>;
export type WorkerSwitch = z.infer<typeof workerSwitch>;
export type ModelRoute = z.infer<typeof modelRoute>;
export type ModelPrice = z.infer<typeof modelPrice>;
export type Budget = z.infer<typeof budget>;
export type QueueItem = z.infer<typeof queueItem>;
export type ShareLink = z.infer<typeof shareLink>;
export type ShareOpen = z.infer<typeof shareOpen>;
export type Audit = z.infer<typeof audit>;
