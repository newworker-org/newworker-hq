// The tables of the customer's hub (migrations 0108 to 0113; docs/contracts/data.md, "The hub"). What a screen reads is in
// hub.ts. As in customer.ts, one place for the schemas, the lists and the checks: tables.ts, values.ts and checks.ts take
// them from here, so the drift test holds them to the database.

import { z } from "zod";
import { bool, dateOnly, int, jsonObject, numeric, text, timestamp, uuid } from "./columns.js";
import { CONTACT_WAYS } from "./customer.js";
import {
  HUB_APPROVAL_ANSWERS,
  HUB_COMING,
  HUB_DATE_STATES,
  HUB_DECISION_STATES,
  HUB_DELIVERY_STATES,
  HUB_DIRECTIONS,
  HUB_DOCUMENT_STATES,
  HUB_EVERY,
  HUB_GUIDE_SHELVES,
  HUB_MEETING_STATES,
  HUB_NOTE_STATES,
  HUB_PLACES,
  HUB_POINT_STATES,
  HUB_REQUEST_KINDS,
  HUB_REQUEST_STATES,
  HUB_SHELVES,
  HUB_STAGE_STATES,
} from "./hub.js";
import { workRole } from "./workspace.js";

/** What a draft may change. Meetings, files, documents, people, requests and tasks are seen at once. */
export const HUB_DRAFT_OBJECTS = [
  ...["stage", "stage_date", "approval", "delivery", "test"],
  ...["measure", "measure_value", "system_access", "letter"],
] as const;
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
  /** 0115: what they may do in the workspace. Null: it is not open to them. */
  work_role: workRole.nullable(),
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
  work_role: workRole.nullable(),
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
  /** Its place: one of the three or none. Given once. */
  stage_id: uuid.nullable(),
  meeting_id: uuid.nullable(),
  request_id: uuid.nullable(),
  ...stamped,
});

/** A file a customer's sign-in said it will send. It becomes the `hub_file` row with the same id once its bytes are stored. */
export const hubUploadRow = z.object({
  id: uuid,
  customer_id: uuid,
  session_id: uuid,
  name: line(300),
  type: line(100),
  bytes: count,
  sha256: text,
  stage_id: uuid.nullable(),
  meeting_id: uuid.nullable(),
  request_id: uuid.nullable(),
  at: timestamp,
});

/** A private calendar address of a customer's person, as the hash of its secret. One that has not ended per person. */
export const hubCalendarRow = z.object({
  id: uuid,
  customer_id: uuid,
  their_person: uuid,
  token_sha256: text,
  ended_at: timestamp.nullable(),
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
  meeting_id: uuid.nullable(),
  request_id: uuid.nullable(),
  corrects: uuid.nullable(),
  ...stamped,
});

/** What the customer asks, reports or complains about. The database writes who it is from, when the answer is due and when it came. */
export const hubRequestRow = z.object({
  id: uuid,
  customer_id: uuid,
  no: count,
  kind: z.enum(HUB_REQUEST_KINDS),
  title: line(200),
  text: line(5000).nullable(),
  from_person: uuid,
  product_id: uuid.nullable(),
  /** The page of the dashboard it was sent from. */
  page: line(300).nullable(),
  owner: uuid.nullable(),
  state: z.enum(HUB_REQUEST_STATES),
  answer_due: timestamp,
  first_answer_at: timestamp.nullable(),
  /** A wish for a meeting: up to three starts, who should come, what it follows from, what it should replace. */
  times: z.array(timestamp).min(1).max(3).nullable(),
  people: z.array(uuid).min(1).max(30).nullable(),
  after_meeting: uuid.nullable(),
  instead_of: uuid.nullable(),
  ...stamped,
});

/** Written once. */
export const hubRequestLineRow = z.object({
  id: uuid,
  customer_id: uuid,
  request_id: uuid,
  text: line(5000),
  file_id: uuid.nullable(),
  ...stamped,
});

/** A customer reads its notes, decisions and tasks once `note_state` is "shared", which stays. */
export const hubMeetingRow = z.object({
  id: uuid,
  customer_id: uuid,
  no: count,
  title: line(200),
  product_id: uuid.nullable(),
  starts_at: timestamp,
  /** As planned: 5 to 1440, held by the database. */
  minutes: count,
  place: z.enum(HUB_PLACES),
  link: line(2000).nullable(),
  state: z.enum(HUB_MEETING_STATES),
  started_at: timestamp.nullable(),
  ended_at: timestamp.nullable(),
  /** The start before the last move. */
  moved_from: timestamp.nullable(),
  /** What the customer reads beside a meeting that was moved or called off (0114). */
  change_why: line(300).nullable(),
  note_state: z.enum(HUB_NOTE_STATES),
  shared_at: timestamp.nullable(),
  shared_by: who.nullable(),
  transcript_ok: bool,
  request_id: uuid.nullable(),
  ...stamped,
});

/** Who comes and who came. No times: `joined` is yes, no or not known. */
export const hubMeetingPersonRow = z.object({
  id: uuid,
  customer_id: uuid,
  meeting_id: uuid,
  their_person: uuid.nullable(),
  our_person: uuid.nullable(),
  coming: z.enum(HUB_COMING).nullable(),
  joined: bool.nullable(),
  removed_at: timestamp.nullable(),
  ...stamped,
});

export const hubMeetingPointRow = z.object({
  id: uuid,
  customer_id: uuid,
  meeting_id: uuid,
  ord: count,
  text: line(300),
  file_id: uuid.nullable(),
  state: z.enum(HUB_POINT_STATES),
  moved_to: uuid.nullable(),
  removed_at: timestamp.nullable(),
  ...stamped,
});

/** Without a topic it is the summary of the meeting. Once shared it keeps its words, and a correction is a new row. */
export const hubMeetingNoteRow = z.object({
  id: uuid,
  customer_id: uuid,
  meeting_id: uuid,
  ord: count,
  topic: line(300).nullable(),
  text: line(5000),
  point_id: uuid.nullable(),
  corrects: uuid.nullable(),
  removed_at: timestamp.nullable(),
  ...stamped,
});

export const hubDecisionRow = z.object({
  id: uuid,
  customer_id: uuid,
  no: count,
  meeting_id: uuid.nullable(),
  text: line(1000),
  reason: line(1000).nullable(),
  stage_id: uuid.nullable(),
  /** The question about the stage's date that this decision opened. */
  date_id: uuid.nullable(),
  state: z.enum(HUB_DECISION_STATES),
  corrects: uuid.nullable(),
  removed_at: timestamp.nullable(),
  ...stamped,
});

/** One owner, of one side. */
export const hubTaskRow = z.object({
  id: uuid,
  customer_id: uuid,
  no: count,
  text: line(500),
  their_person: uuid.nullable(),
  our_person: uuid.nullable(),
  due: dateOnly.nullable(),
  done_at: timestamp.nullable(),
  done_by: who.nullable(),
  meeting_id: uuid.nullable(),
  request_id: uuid.nullable(),
  removed_at: timestamp.nullable(),
  ...stamped,
});

/** What a paper says, in at most three short lines, 600 letters together. */
const shortLines = z.array(text).max(3);

export const hubDocumentRow = z.object({
  id: uuid,
  customer_id: uuid,
  no: count,
  shelf: z.enum(HUB_SHELVES),
  title: line(200),
  state: z.enum(HUB_DOCUMENT_STATES),
  day: dateOnly,
  ends_on: dateOnly.nullable(),
  lines: shortLines,
  file_id: uuid.nullable(),
  product_id: uuid.nullable(),
  stage_id: uuid.nullable(),
  removed_at: timestamp.nullable(),
  ...stamped,
});

/** The same for every customer. A new text is a new version `n` of the same `no`. `off` takes the guide away. */
export const hubGuideRow = z.object({
  id: uuid,
  no: count,
  n: count,
  shelf: z.enum(HUB_GUIDE_SHELVES),
  product: text.regex(/^[a-z][a-z0-9_]{1,39}$/).nullable(),
  title: line(200),
  lines: shortLines,
  text: line(20000).nullable(),
  off: bool,
  ...stamped,
});

export const hubMeasureRow = z.object({
  id: uuid,
  customer_id: uuid,
  no: count,
  name: line(200),
  unit: line(40),
  goal: numeric.nullable(),
  direction: z.enum(HUB_DIRECTIONS),
  every: z.enum(HUB_EVERY),
  product_id: uuid.nullable(),
  source: line(300).nullable(),
  /** Both or none: how the number turns into hours. */
  times_a_week: numeric.nullable(),
  minutes_each: numeric.nullable(),
  removed_at: timestamp.nullable(),
  ...stamped,
});

/** Never changed. A correction is a new row for the same day; hub_measure_reading gives the ones that count. */
export const hubMeasureValueRow = z.object({
  id: uuid,
  customer_id: uuid,
  measure_id: uuid,
  day: dateOnly,
  value: numeric,
  corrects: uuid.nullable(),
  ...stamped,
});

/** Who of us, or which product, may open a system of the customer. */
export const hubSystemAccessRow = z.object({
  id: uuid,
  customer_id: uuid,
  our_person: uuid.nullable(),
  product_id: uuid.nullable(),
  system: line(120),
  may: line(200),
  since: dateOnly,
  until: dateOnly.nullable(),
  last_used: dateOnly.nullable(),
  stops: line(300).nullable(),
  ...stamped,
});

/** The personal note of the first day. One stands at a time. */
export const hubLetterRow = z.object({
  id: uuid,
  customer_id: uuid,
  text: line(1000),
  signed_by: uuid,
  removed_at: timestamp.nullable(),
  ...stamped,
});

/** When a person was last here, and the end of the visit before. The database writes it (hub_seen). */
export const hubVisitRow = z.object({
  id: uuid,
  customer_id: uuid,
  their_person: uuid,
  seen_at: timestamp,
  since_at: timestamp.nullable(),
  letter_away_at: timestamp.nullable(),
});

/** A day on which nobody works, by the customer's time zone. `off_from` is the hour it begins, null for a whole day. */
export const dayOffRow = z.object({
  time_zone: line(60),
  day: dateOnly,
  name: line(200),
  off_from: text.nullable(),
});

export const hubTables = {
  day_off: dayOffRow,
  our_card: ourCard,
  customer_access: customerAccess,
  hub_invitation: hubInvitation,
  hub_settings: hubSettings,
  hub_count: hubCount,
  hub_file: hubFileRow,
  hub_upload: hubUploadRow,
  hub_calendar: hubCalendarRow,
  hub_stage: hubStageRow,
  hub_stage_date: hubStageDateRow,
  hub_approval: hubApprovalRow,
  hub_delivery: hubDeliveryRow,
  hub_test: hubTestRow,
  hub_test_result: hubTestResult,
  hub_template: hubTemplate,
  hub_draft: hubDraft,
  hub_private_note: hubPrivateNote,
  hub_request: hubRequestRow,
  hub_request_line: hubRequestLineRow,
  hub_meeting: hubMeetingRow,
  hub_meeting_person: hubMeetingPersonRow,
  hub_meeting_point: hubMeetingPointRow,
  hub_meeting_note: hubMeetingNoteRow,
  hub_decision: hubDecisionRow,
  hub_task: hubTaskRow,
  hub_document: hubDocumentRow,
  hub_guide: hubGuideRow,
  hub_measure: hubMeasureRow,
  hub_measure_value: hubMeasureValueRow,
  hub_system_access: hubSystemAccessRow,
  hub_letter: hubLetterRow,
  hub_visit: hubVisitRow,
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
  "hub_request.kind": HUB_REQUEST_KINDS,
  "hub_request.state": HUB_REQUEST_STATES,
  "hub_meeting.place": HUB_PLACES,
  "hub_meeting.state": HUB_MEETING_STATES,
  "hub_meeting.note_state": HUB_NOTE_STATES,
  "hub_meeting_person.coming": HUB_COMING,
  "hub_meeting_point.state": HUB_POINT_STATES,
  "hub_decision.state": HUB_DECISION_STATES,
  "hub_document.shelf": HUB_SHELVES,
  "hub_document.state": HUB_DOCUMENT_STATES,
  "hub_guide.shelf": HUB_GUIDE_SHELVES,
  "hub_measure.direction": HUB_DIRECTIONS,
  "hub_measure.every": HUB_EVERY,
} as const;

// ---------- the checks, word for word as PostgreSQL 16 prints them ----------
export const HUB_EXPECTED_CHECKS = {
  day_off: [
    "CHECK (isfinite(day))",
    "CHECK (((char_length(name) >= 1) AND (char_length(name) <= 200)))",
    "CHECK ((off_from ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'::text))",
    "CHECK (((char_length(time_zone) >= 1) AND (char_length(time_zone) <= 60)))",
  ],
  customer_access: [
    "CHECK ((hub OR panel OR (work_role IS NOT NULL)))",
    "CHECK ((until >= since))",
  ],
  hub_approval: [
    "CHECK ((((answer IS NULL) = (answered_at IS NULL)) AND ((answer IS NULL) = (answered_by IS NULL)) AND ((answer IS NULL) OR (taken_back_at IS NULL))))",
    "CHECK (((char_length(note) >= 1) AND (char_length(note) <= 1000)))",
    "CHECK ((((answer IS DISTINCT FROM 'sent_back'::text) OR (note IS NOT NULL)) AND ((note IS NULL) OR (answer IS NOT NULL))))",
  ],
  hub_count: ["CHECK ((kind ~ '^[a-z_]{1,40}$'::text))", "CHECK ((last > 0))"],
  hub_decision: [
    "CHECK (((date_id IS NULL) OR (stage_id IS NOT NULL)))",
    "CHECK ((no > 0))",
    "CHECK (((char_length(reason) >= 1) AND (char_length(reason) <= 1000)))",
    "CHECK (((char_length(text) >= 1) AND (char_length(text) <= 1000)))",
  ],
  hub_delivery: [
    "CHECK (((char_length(line) >= 1) AND (char_length(line) <= 300)))",
    "CHECK (((link ~ '^https://'::text) AND (char_length(link) <= 2000)))",
    "CHECK (((char_length(name) >= 1) AND (char_length(name) <= 200)))",
    "CHECK ((num_nonnulls(file_id, link, page) <= 1))",
    "CHECK ((ord > 0))",
    "CHECK (((page ~ '^/'::text) AND (char_length(page) <= 300)))",
  ],
  hub_document: [
    "CHECK ((ends_on >= day))",
    "CHECK (((cardinality(lines) <= 3) AND (array_position(lines, NULL::text) IS NULL) AND (char_length(array_to_string(lines, ''::text)) <= 600)))",
    "CHECK ((no > 0))",
    "CHECK (((char_length(title) >= 1) AND (char_length(title) <= 200)))",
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
    "CHECK ((num_nonnulls(stage_id, meeting_id, request_id) <= 1))",
    "CHECK ((sha256 ~ '^[0-9a-f]{64}$'::text))",
    "CHECK (((storage_key ~ '^[a-z0-9/_.-]+$'::text) AND (char_length(storage_key) <= 300) AND starts_with(storage_key, ((customer_id)::text || '/'::text))))",
    "CHECK ((storage_key !~ '(^|/)\\.{0,2}(/|$)'::text))",
    "CHECK (((type ~ '^[a-z0-9.+-]+/[a-z0-9.+-]+$'::text) AND (char_length(type) <= 100)))",
  ],
  hub_guide: [
    "CHECK (((cardinality(lines) <= 3) AND (array_position(lines, NULL::text) IS NULL) AND (char_length(array_to_string(lines, ''::text)) <= 600)))",
    "CHECK ((n > 0))",
    "CHECK ((no > 0))",
    "CHECK ((product ~ '^[a-z][a-z0-9_]{1,39}$'::text))",
    "CHECK (((char_length(text) >= 1) AND (char_length(text) <= 20000)))",
    "CHECK (((char_length(title) >= 1) AND (char_length(title) <= 200)))",
  ],
  hub_invitation: [
    "CHECK (((expires_at > at) AND (expires_at <= (at + '30 days'::interval))))",
    "CHECK (((email <> ''::text) AND (email !~ '[ABCDEFGHIJKLMNOPQRSTUVWXYZ \\t\\n\\r\\f\\v]'::text)))",
    "CHECK ((hub OR panel OR (work_role IS NOT NULL)))",
    "CHECK ((token_sha256 ~ '^[0-9a-f]{64}$'::text))",
    "CHECK ((((used_at IS NULL) = (access_id IS NULL)) AND ((used_at IS NULL) OR (revoked_at IS NULL))))",
  ],
  hub_letter: ["CHECK (((char_length(text) >= 1) AND (char_length(text) <= 1000)))"],
  hub_measure: [
    "CHECK ((minutes_each > (0)::numeric))",
    "CHECK (((char_length(name) >= 1) AND (char_length(name) <= 200)))",
    "CHECK ((no > 0))",
    "CHECK (((times_a_week IS NULL) = (minutes_each IS NULL)))",
    "CHECK (((char_length(source) >= 1) AND (char_length(source) <= 300)))",
    "CHECK ((times_a_week > (0)::numeric))",
    "CHECK (((char_length(unit) >= 1) AND (char_length(unit) <= 40)))",
  ],
  hub_meeting: [
    "CHECK ((((state = 'held'::text) OR ((started_at IS NULL) AND (note_state = 'none'::text))) AND ((ended_at IS NULL) OR (ended_at >= started_at))))",
    "CHECK (((link ~ '^https://'::text) AND (char_length(link) <= 2000)))",
    "CHECK (((minutes >= 5) AND (minutes <= 1440)))",
    "CHECK ((no > 0))",
    "CHECK ((((note_state = 'shared'::text) = (shared_at IS NOT NULL)) AND ((shared_at IS NULL) = (shared_by IS NULL))))",
    "CHECK (((char_length(title) >= 1) AND (char_length(title) <= 200)))",
    "CHECK (((char_length(change_why) >= 1) AND (char_length(change_why) <= 300)))",
    "CHECK (((change_why IS NULL) OR (moved_from IS NOT NULL) OR (state = 'cancelled'::text)))",
  ],
  hub_meeting_note: [
    "CHECK ((ord > 0))",
    "CHECK (((topic IS NOT NULL) OR (point_id IS NULL)))",
    "CHECK (((char_length(text) >= 1) AND (char_length(text) <= 5000)))",
    "CHECK (((char_length(topic) >= 1) AND (char_length(topic) <= 300)))",
  ],
  hub_meeting_person: ["CHECK ((num_nonnulls(their_person, our_person) = 1))"],
  hub_meeting_point: [
    "CHECK ((((state = 'moved'::text) = (moved_to IS NOT NULL)) AND (moved_to IS DISTINCT FROM meeting_id)))",
    "CHECK ((ord > 0))",
    "CHECK (((char_length(text) >= 1) AND (char_length(text) <= 300)))",
  ],
  hub_private_note: [
    "CHECK ((num_nonnulls(their_person, stage_id, meeting_id, request_id) <= 1))",
    "CHECK (((char_length(text) >= 1) AND (char_length(text) <= 5000)))",
  ],
  hub_request: [
    "CHECK ((no > 0))",
    "CHECK (((page ~ '^/'::text) AND (char_length(page) <= 300)))",
    "CHECK (((cardinality(people) >= 1) AND (cardinality(people) <= 30)))",
    "CHECK (((char_length(text) >= 1) AND (char_length(text) <= 5000)))",
    "CHECK (((cardinality(times) >= 1) AND (cardinality(times) <= 3)))",
    "CHECK (((char_length(title) >= 1) AND (char_length(title) <= 200)))",
  ],
  hub_request_line: ["CHECK (((char_length(text) >= 1) AND (char_length(text) <= 5000)))"],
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
  hub_system_access: [
    "CHECK (((char_length(may) >= 1) AND (char_length(may) <= 200)))",
    "CHECK ((num_nonnulls(our_person, product_id) = 1))",
    "CHECK (((char_length(stops) >= 1) AND (char_length(stops) <= 300)))",
    "CHECK (((char_length(system) >= 1) AND (char_length(system) <= 120)))",
    "CHECK ((until >= since))",
  ],
  hub_task: [
    "CHECK (((done_at IS NULL) = (done_by IS NULL)))",
    "CHECK ((no > 0))",
    "CHECK ((num_nonnulls(their_person, our_person) = 1))",
    "CHECK ((num_nonnulls(meeting_id, request_id) <= 1))",
    "CHECK (((char_length(text) >= 1) AND (char_length(text) <= 500)))",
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
  hub_calendar: ["CHECK ((token_sha256 ~ '^[0-9a-f]{64}$'::text))"],
  hub_upload: [
    "CHECK (((bytes >= 1) AND (bytes <= 104857600)))",
    "CHECK (((char_length(name) >= 1) AND (char_length(name) <= 300)))",
    "CHECK ((num_nonnulls(stage_id, meeting_id, request_id) <= 1))",
    "CHECK ((sha256 ~ '^[0-9a-f]{64}$'::text))",
    "CHECK (((type ~ '^[a-z0-9.+-]+/[a-z0-9.+-]+$'::text) AND (char_length(type) <= 100)))",
  ],
  hub_visit: ["CHECK ((since_at <= seen_at))"],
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
