// The tables of the customer's hub (migrations 0108 and 0109; docs/contracts/data.md, "The hub"). What a screen reads is in
// hub.ts. As in customer.ts, one place for the schemas, the lists and the checks: tables.ts, values.ts and checks.ts take
// them from here, so the drift test holds them to the database.

import { z } from "zod";
import { bool, dateOnly, int, jsonObject, numeric, text, timestamp, uuid } from "./columns.js";
import { CONTACT_WAYS } from "./customer.js";
import {
  HUB_APPROVAL_ANSWERS,
  HUB_DATE_STATES,
  HUB_DELIVERY_STATES,
  HUB_STAGE_STATES,
} from "./hub.js";

/** What a draft may change. Meetings, files, documents, people, requests and tasks are seen at once. */
export const HUB_DRAFT_OBJECTS = ["stage", "stage_date", "approval", "delivery", "test"] as const;
/** "clashed": the row changed after the draft was written, so publishing leaves it alone and says so. */
export const HUB_DRAFT_STATES = ["waiting", "clashed", "published", "dropped"] as const;

// The forms of who, an address, an hour and a hash are the database's checks: here they are plain text.
const who = text;
const line = (max: number) => text.min(1).max(max);
const count = int.min(1);
/** What every row says: which customer, who wrote it and when. The database writes the last two. */
const stamped = { who, at: timestamp };

/** How one of us is shown to customers. One card for all of them. */
export const ourCard = z.object({
  person_id: uuid,
  name: line(200),
  title: line(200).nullable(),
  about: line(300).nullable(),
  email: text.nullable(),
  phone: text.nullable(),
  reach_from: text.nullable(),
  reach_until: text.nullable(),
  prefers: z.enum(CONTACT_WAYS).nullable(),
  ...stamped,
});

/** Which sign-in is which of the customer's people, and which sides it opens. The company comes from here alone. */
export const customerAccess = z.object({
  id: uuid,
  customer_id: uuid,
  person_id: uuid,
  their_person: uuid,
  hub: bool,
  panel: bool,
  since: timestamp,
  until: timestamp.nullable(),
  ...stamped,
});

/** An invitation by e-mail to a customer's person, with or without a Brain. The mail holds the token, the row its hash. */
export const hubInvitation = z.object({
  id: uuid,
  customer_id: uuid,
  their_person: uuid,
  email: text.nullable(),
  hub: bool,
  panel: bool,
  token_sha256: text,
  session_id: uuid,
  expires_at: timestamp,
  used_at: timestamp.nullable(),
  access_id: uuid.nullable(),
  revoked_at: timestamp.nullable(),
  ...stamped,
});

/** The times to a first answer we promise this customer, in working minutes, and its mark. */
export const hubSettings = z.object({
  customer_id: uuid,
  ask_minutes: count,
  problem_minutes: count,
  complaint_minutes: count,
  day_from: text,
  day_until: text,
  mark: line(4000).nullable(),
  opened_on: dateOnly.nullable(),
});

/** The last number given out for each kind of thing: the `no` a customer sees. The database counts. */
export const hubCount = z.object({ customer_id: uuid, kind: text, last: count });

/** `shown` false: ours, uploaded for something that is not published yet. */
export const hubFileRow = z.object({
  id: uuid,
  customer_id: uuid,
  no: count,
  name: line(300),
  type: line(100),
  bytes: count,
  sha256: text,
  /** Starts with the customer's id, so a file never points into another customer's storage. */
  storage_key: line(300),
  shown: bool,
  stage_id: uuid.nullable(),
  ...stamped,
});

export const hubStageRow = z.object({
  id: uuid,
  customer_id: uuid,
  product_id: uuid,
  no: count,
  /** Its place in the product. */
  ord: count,
  name: line(200),
  approver: uuid.nullable(),
  state: z.enum(HUB_STAGE_STATES),
  /** Why it was dropped. */
  reason: line(1000).nullable(),
  ready: int.min(0).max(100),
  closed_on: dateOnly.nullable(),
  ...stamped,
});

/** Every day a stage had or was asked for. The agreed one is the newest of "first" and "accepted" (view hub_stage_day). */
export const hubStageDateRow = z.object({
  id: uuid,
  customer_id: uuid,
  stage_id: uuid,
  day: dateOnly,
  state: z.enum(HUB_DATE_STATES),
  reason: line(1000).nullable(),
  note: line(1000).nullable(),
  answered_by: who.nullable(),
  answered_at: timestamp.nullable(),
  ...stamped,
});

export const hubApprovalRow = z.object({
  id: uuid,
  customer_id: uuid,
  stage_id: uuid,
  answer: z.enum(HUB_APPROVAL_ANSWERS).nullable(),
  note: line(1000).nullable(),
  answered_by: who.nullable(),
  answered_at: timestamp.nullable(),
  /** Asked too early: we took it back, and the customer sees it no more. */
  taken_back_at: timestamp.nullable(),
  ...stamped,
});

export const hubDeliveryRow = z.object({
  id: uuid,
  customer_id: uuid,
  stage_id: uuid,
  ord: count,
  name: line(200),
  state: z.enum(HUB_DELIVERY_STATES),
  line: line(300).nullable(),
  file_id: uuid.nullable(),
  link: line(2000).nullable(),
  page: line(300).nullable(),
  removed_at: timestamp.nullable(),
  ...stamped,
});

/** Once it was tried it keeps its words and its limit. */
export const hubTestRow = z.object({
  id: uuid,
  customer_id: uuid,
  stage_id: uuid,
  ord: count,
  sentence: line(300),
  limit_value: numeric.nullable(),
  removed_at: timestamp.nullable(),
  ...stamped,
});

/** One try. Never changed, so one that failed can always be read. */
export const hubTestResult = z.object({
  id: uuid,
  customer_id: uuid,
  test_id: uuid,
  day: dateOnly,
  passed: bool,
  result: numeric.nullable(),
  out_of: numeric.nullable(),
  ...stamped,
});

/** Ours only: what the plan of a product starts from. A change is a new version. Names no customer. */
export const hubTemplate = z.object({
  id: uuid,
  product: text.regex(/^[a-z][a-z0-9_]{1,39}$/),
  n: count,
  file: jsonObject,
  ...stamped,
});

/** Ours only: a change we have not published. `was` holds what the touched columns said when it was written. */
export const hubDraft = z.object({
  id: uuid,
  customer_id: uuid,
  object: z.enum(HUB_DRAFT_OBJECTS),
  /** Empty: a new row. */
  object_id: uuid.nullable(),
  change: jsonObject,
  was: jsonObject.nullable(),
  state: z.enum(HUB_DRAFT_STATES),
  ended_at: timestamp.nullable(),
  ended_by: who.nullable(),
  ...stamped,
});

/** Ours only. A correction is a new note that points at the old one. */
export const hubPrivateNote = z.object({
  id: uuid,
  customer_id: uuid,
  text: line(5000),
  their_person: uuid.nullable(),
  stage_id: uuid.nullable(),
  corrects: uuid.nullable(),
  ...stamped,
});

export const hubTables = {
  our_card: ourCard,
  customer_access: customerAccess,
  hub_invitation: hubInvitation,
  hub_settings: hubSettings,
  hub_count: hubCount,
  hub_file: hubFileRow,
  hub_stage: hubStageRow,
  hub_stage_date: hubStageDateRow,
  hub_approval: hubApprovalRow,
  hub_delivery: hubDeliveryRow,
  hub_test: hubTestRow,
  hub_test_result: hubTestResult,
  hub_template: hubTemplate,
  hub_draft: hubDraft,
  hub_private_note: hubPrivateNote,
} as const;

export const HUB_CHECKED_VALUES = {
  "customer_person.prefers": CONTACT_WAYS,
  "our_card.prefers": CONTACT_WAYS,
  "hub_stage.state": HUB_STAGE_STATES,
  "hub_stage_date.state": HUB_DATE_STATES,
  "hub_approval.answer": HUB_APPROVAL_ANSWERS,
  "hub_delivery.state": HUB_DELIVERY_STATES,
  "hub_draft.object": HUB_DRAFT_OBJECTS,
  "hub_draft.state": HUB_DRAFT_STATES,
} as const;

// ---------- the checks, word for word as PostgreSQL 16 prints them ----------
export const HUB_EXPECTED_CHECKS = {
  customer_access: ["CHECK ((hub OR panel))", "CHECK ((until >= since))"],
  hub_approval: [
    "CHECK ((((answer IS NULL) = (answered_at IS NULL)) AND ((answer IS NULL) = (answered_by IS NULL)) AND ((answer IS NULL) OR (taken_back_at IS NULL))))",
    "CHECK (((char_length(note) >= 1) AND (char_length(note) <= 1000)))",
    "CHECK ((((answer IS DISTINCT FROM 'sent_back'::text) OR (note IS NOT NULL)) AND ((note IS NULL) OR (answer IS NOT NULL))))",
  ],
  hub_count: ["CHECK ((kind ~ '^[a-z_]{1,40}$'::text))", "CHECK ((last > 0))"],
  hub_delivery: [
    "CHECK (((char_length(line) >= 1) AND (char_length(line) <= 300)))",
    "CHECK (((link ~ '^https://'::text) AND (char_length(link) <= 2000)))",
    "CHECK (((char_length(name) >= 1) AND (char_length(name) <= 200)))",
    "CHECK ((num_nonnulls(file_id, link, page) <= 1))",
    "CHECK ((ord > 0))",
    "CHECK (((page ~ '^/'::text) AND (char_length(page) <= 300)))",
  ],
  hub_draft: [
    "CHECK ((jsonb_typeof(change) = 'object'::text))",
    "CHECK ((((state = ANY (ARRAY['published'::text, 'dropped'::text])) = (ended_at IS NOT NULL)) AND ((ended_at IS NULL) = (ended_by IS NULL))))",
    "CHECK (((object_id IS NULL) = (was IS NULL)))",
    "CHECK ((jsonb_typeof(was) = 'object'::text))",
  ],
  hub_file: [
    "CHECK (((bytes >= 1) AND (bytes <= 104857600)))",
    "CHECK (((char_length(name) >= 1) AND (char_length(name) <= 300)))",
    "CHECK ((no > 0))",
    "CHECK ((sha256 ~ '^[0-9a-f]{64}$'::text))",
    "CHECK (((storage_key ~ '^[a-z0-9/_.-]+$'::text) AND (char_length(storage_key) <= 300) AND starts_with(storage_key, ((customer_id)::text || '/'::text))))",
    "CHECK (((type ~ '^[a-z0-9.+-]+/[a-z0-9.+-]+$'::text) AND (char_length(type) <= 100)))",
  ],
  hub_invitation: [
    "CHECK (((expires_at > at) AND (expires_at <= (at + '30 days'::interval))))",
    "CHECK (((email <> ''::text) AND (email !~ '[ABCDEFGHIJKLMNOPQRSTUVWXYZ \\t\\n\\r\\f\\v]'::text)))",
    "CHECK ((hub OR panel))",
    "CHECK ((token_sha256 ~ '^[0-9a-f]{64}$'::text))",
    "CHECK ((((used_at IS NULL) = (access_id IS NULL)) AND ((used_at IS NULL) OR (revoked_at IS NULL))))",
  ],
  hub_private_note: [
    "CHECK ((num_nonnulls(their_person, stage_id) <= 1))",
    "CHECK (((char_length(text) >= 1) AND (char_length(text) <= 5000)))",
  ],
  hub_settings: [
    "CHECK (((ask_minutes >= 1) AND (ask_minutes <= 10000)))",
    "CHECK (((complaint_minutes >= 1) AND (complaint_minutes <= 10000)))",
    "CHECK ((day_until > day_from))",
    "CHECK ((day_from ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'::text))",
    "CHECK ((day_until ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'::text))",
    "CHECK (((mark ~ '^[MmLlHhVvCcSsQqTtAaZz0-9 ,.+-]+$'::text) AND (char_length(mark) <= 4000)))",
    "CHECK (((problem_minutes >= 1) AND (problem_minutes <= 10000)))",
  ],
  hub_stage: [
    "CHECK (((state = ANY (ARRAY['done'::text, 'dropped'::text])) = (closed_on IS NOT NULL)))",
    "CHECK (((state = 'dropped'::text) = (reason IS NOT NULL)))",
    "CHECK (((char_length(name) >= 1) AND (char_length(name) <= 200)))",
    "CHECK ((no > 0))",
    "CHECK ((ord > 0))",
    "CHECK (((ready >= 0) AND (ready <= 100)))",
    "CHECK (((char_length(reason) >= 1) AND (char_length(reason) <= 1000)))",
  ],
  hub_stage_date: [
    "CHECK ((((state = ANY (ARRAY['first'::text, 'asked'::text])) = (answered_at IS NULL)) AND ((answered_at IS NULL) = (answered_by IS NULL))))",
    "CHECK (((state = 'first'::text) = (reason IS NULL)))",
    "CHECK (((char_length(note) >= 1) AND (char_length(note) <= 1000)))",
    "CHECK (((char_length(reason) >= 1) AND (char_length(reason) <= 1000)))",
    "CHECK ((((state <> 'declined'::text) OR (note IS NOT NULL)) AND ((note IS NULL) OR (state = ANY (ARRAY['accepted'::text, 'declined'::text])))))",
  ],
  hub_template: [
    "CHECK (COALESCE((jsonb_typeof((file -> 'stages'::text)) = 'array'::text), false))",
    "CHECK ((n > 0))",
    "CHECK ((product ~ '^[a-z][a-z0-9_]{1,39}$'::text))",
  ],
  hub_test: [
    "CHECK ((ord > 0))",
    "CHECK (((char_length(sentence) >= 1) AND (char_length(sentence) <= 300)))",
  ],
  hub_test_result: ["CHECK (((out_of IS NULL) OR (result IS NOT NULL)))"],
  our_card: [
    "CHECK (((char_length(about) >= 1) AND (char_length(about) <= 300)))",
    "CHECK (((email <> ''::text) AND (char_length(email) <= 320) AND (email !~ '[ABCDEFGHIJKLMNOPQRSTUVWXYZ \\t\\n\\r\\f\\v]'::text)))",
    "CHECK (((char_length(name) >= 1) AND (char_length(name) <= 200)))",
    "CHECK ((phone ~ '^\\+?[0-9 ()-]{5,30}$'::text))",
    "CHECK ((((reach_from IS NULL) = (reach_until IS NULL)) AND ((reach_until IS NULL) OR (reach_until > reach_from))))",
    "CHECK ((reach_from ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'::text))",
    "CHECK ((reach_until ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'::text))",
    "CHECK (((char_length(title) >= 1) AND (char_length(title) <= 200)))",
  ],
} as const;
