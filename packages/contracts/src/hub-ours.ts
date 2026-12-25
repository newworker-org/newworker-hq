// Our side of the customer's hub: what one of us reads and does there. The customer's own shapes (hub.ts) come first and
// stand unchanged, so the same screens draw both; what only we see hangs beside them under one name, `ours`. Nothing of
// this file is ever answered to a customer.
//
// It grows in three parts, one for each piece of work, so that two of them never write in the same place:
//   hub-ours.ts            the door, the reads, editing and publishing
//   hub-ours-meetings.ts   planning, moving and writing up a meeting
//   hub-ours-setup.ts      templates, a new customer, its people and settings

import { z } from "zod";
import { CUSTOMER_STATES } from "./customer.js";
import {
  hubFrame,
  hubHome,
  hubPeople,
  hubPerson,
  hubPlan,
  hubProductRef,
  hubStage,
  hubThing,
} from "./hub.js";
import { HUB_OURS_MEETING_ACTS } from "./hub-ours-meetings.js";
import { HUB_OURS_SETUP_ACTS } from "./hub-ours-setup.js";
import { HUB_DRAFT_OBJECTS } from "./hub-tables.js";

const id = z.guid();
const no = z.number().int().min(1);
const moment = z.iso.datetime({ offset: true });
const columns = z.record(z.string(), z.unknown());

// ---------- what only we see ----------
/** A change that is not published. The customer reads the rows, so nothing of it is in what they get. */
export const hubOursDraft = z.object({
  id,
  object: z.enum(HUB_DRAFT_OBJECTS),
  /** The row it changes. Null: a new one. */
  object_id: id.nullable(),
  /** The stage it stands in, by its `no`. Null: it is not about a stage, or about one that is new itself. */
  stage: no.nullable(),
  change: columns,
  was: columns.nullable(),
  /** "clashed": the row became something else meanwhile. */
  state: z.enum(["waiting", "clashed"]),
  by: hubPerson.nullable(),
  at: moment,
});
export type HubOursDraft = z.infer<typeof hubOursDraft>;

/** What a private note is about: one of these, or the customer as a whole. */
const about = {
  person: id.nullable(),
  stage: no.nullable(),
  meeting: no.nullable(),
  request: no.nullable(),
};
export const hubOursNote = z.object({
  id,
  text: z.string(),
  by: hubPerson.nullable(),
  at: moment,
  ...about,
});
export type HubOursNote = z.infer<typeof hubOursNote>;

export const hubOursMarks = z.object({
  /** The oldest first. */
  drafts: z.array(hubOursDraft),
  /** What stands in the rows and is not shown: a meeting whose notes are not shared, a file kept for a draft. */
  hidden: z.array(hubThing),
  /** Private notes, the newest first. One that was corrected is left out. */
  notes: z.array(hubOursNote),
});
export type HubOursMarks = z.infer<typeof hubOursMarks>;

/**
 * What waits for one of us. "late": the agreed day of a stage has passed and the customer owes nothing. "answer": a request
 * without a first answer. "sent_back": the customer asked for a correction. "no_meeting": no next meeting is planned.
 * "away": nobody of the customer has been here for two weeks.
 */
export const HUB_OURS_WAITS = ["late", "answer", "sent_back", "no_meeting", "away"] as const;
export const hubOursWait = z.object({
  kind: z.enum(HUB_OURS_WAITS),
  /** Null for the two that are about the customer as a whole. */
  on: hubThing.nullable(),
  product: hubProductRef.nullable(),
  /** "late" and "sent_back": the agreed day of the stage. */
  day: z.iso.date().nullable(),
  /** "answer": when it is due. "sent_back": when they asked. "no_meeting": the last one. "away": the last visit. */
  at: moment.nullable(),
});
export type HubOursWait = z.infer<typeof hubOursWait>;

// ---------- the reads: GET /api/customers/<short>/hub/... ----------
/** `me` is one of us. `sides.hub.waits` counts what waits for us, `sides.panel` is null. */
export const hubOursFrame = hubFrame.extend({ short: z.string() });
export type HubOursFrame = z.infer<typeof hubOursFrame>;
/** `waits` is what waits for anybody of the customer, `news` the last seven days. */
export const hubOursHome = hubHome.extend({
  marks: hubOursMarks.extend({ waits: z.array(hubOursWait) }),
});
export type HubOursHome = z.infer<typeof hubOursHome>;
export const hubOursPlan = hubPlan.extend({ marks: hubOursMarks });
export type HubOursPlan = z.infer<typeof hubOursPlan>;
/** Here `marks` holds what is about this stage. */
export const hubOursStage = hubStage.extend({ marks: hubOursMarks });
export type HubOursStage = z.infer<typeof hubOursStage>;
/** Here `marks` holds the notes about people and the drafts about who opens which system. */
export const hubOursPeople = hubPeople.extend({ marks: hubOursMarks });
export type HubOursPeople = z.infer<typeof hubOursPeople>;

/** Every customer, by name: GET /api/customers. */
export const hubOursCustomers = z.object({
  customers: z.array(
    z.object({
      short: z.string(),
      name: z.string(),
      mark: z.string().nullable(),
      state: z.enum(CUSTOMER_STATES),
    }),
  ),
});
export type HubOursCustomers = z.infer<typeof hubOursCustomers>;

// ---------- what we do: POST /api/customers/<short>/hub/acts/<act> ----------
/** A note among us, at once and never published. A correction is a new note that names the old one. */
export const hubOursAddNoteBody = z
  .strictObject({
    text: z.string().trim().min(1).max(5000),
    person: id.optional(),
    stage: no.optional(),
    meeting: no.optional(),
    request: no.optional(),
    corrects: id.optional(),
  })
  .refine(
    (b) => [b.person, b.stage, b.meeting, b.request].filter((x) => x !== undefined).length <= 1,
    {
      message: "about one thing",
    },
  );

/** Refusals any call of our side may answer. "not_allowed": neither a founder nor an engineer. */
export const HUB_OURS_COMMON_REFUSALS = [
  "not_signed_in",
  "not_allowed",
  "not_found",
  "bad_request",
] as const;
/** Each act: its body, its own refusals on top of the common ones, and what it answers when done. */
export const HUB_OURS_ACTS = {
  add_note: {
    body: hubOursAddNoteBody,
    refusals: [],
    answer: z.object({ ok: z.literal(true), id }),
  },
  ...HUB_OURS_MEETING_ACTS,
  ...HUB_OURS_SETUP_ACTS,
} as const;
export type HubOursAct = keyof typeof HUB_OURS_ACTS;
export type HubOursRefusal =
  | (typeof HUB_OURS_COMMON_REFUSALS)[number]
  | (typeof HUB_OURS_ACTS)[HubOursAct]["refusals"][number];
