// The customer's hub: the page where a customer and we work together, above all products.
// First the fixed words, then what each screen reads, then what a customer can do there and how each may be refused.
//
// The rules of these shapes:
//   - A day is "YYYY-MM-DD", a moment is ISO 8601. Never a finished sentence: the screen words it.
//   - A person always comes as id, name, title and side. The name is null only after an erase.
//   - What opens in a window has `no`, a small number inside the customer: "gorusme-12" is the meeting with no 12.
//   - Everything here is what a customer may see. A draft, a private note, a cost, a case and the log are in none of it.
//   - `can` says what the person signed in may do here now. The database decides again when it is done.
// Sample answers, two customers whole: packages/contracts/samples/hub/screens/. There `stage`, `meeting` and `request` hold
// every window of the customer under its `no`.

import { z } from "zod";
import { CONTACT_WAYS, CUSTOMER_STATES, DUTY_SIDES, DUTY_TOPICS } from "./customer.js";

// ---------- the fixed words. What a person reads on screen comes from the words file, never from here ----------
/** The two sides a customer's person may open: this hub, and the dashboard of the products. */
export const HUB_RIGHTS = ["hub", "panel"] as const;
export const HUB_CONTACT_WAYS = CONTACT_WAYS;
/** "asked": it waits for the customer's approval. "dropped": given up, with a reason. It is never taken away. */
export const HUB_STAGE_STATES = ["planned", "working", "asked", "done", "dropped"] as const;
/** "first" is the day of the plan, written once. "asked" is an open question. The agreed day is the newest first or accepted. */
export const HUB_DATE_STATES = ["first", "asked", "accepted", "declined", "withdrawn"] as const;
export const HUB_APPROVAL_ANSWERS = ["approved", "sent_back"] as const;
export const HUB_DELIVERY_STATES = ["planned", "preparing", "ready"] as const;
export const HUB_PLACES = ["meet", "onsite", "phone"] as const;
export const HUB_MEETING_STATES = ["planned", "held", "cancelled"] as const;
/** "draft": we are still writing it. A customer sees that much, and no word of it before "shared". */
export const HUB_NOTE_STATES = ["none", "draft", "shared"] as const;
export const HUB_COMING = ["yes", "no", "maybe"] as const;
export const HUB_POINT_STATES = ["open", "talked", "moved"] as const;
export const HUB_DECISION_STATES = ["open", "made", "dropped"] as const;
export const HUB_REQUEST_KINDS = ["ask", "problem", "complaint"] as const;
export const HUB_REQUEST_STATES = ["sent", "read", "working", "waits_for_you", "done"] as const;
export const HUB_SHELVES = ["legal", "report", "security"] as const;
export const HUB_DOCUMENT_STATES = ["to_sign", "signed", "current", "replaced"] as const;
export const HUB_GUIDE_SHELVES = ["guide", "question", "security"] as const;
/** Which way is good: "down" for minutes spent, "up" for pages done. */
export const HUB_DIRECTIONS = ["down", "up"] as const;
export const HUB_EVERY = ["week", "month"] as const;
/** What happened, for the news. */
export const HUB_NEWS_KINDS = [
  ...["stage_asked", "stage_sent_back", "stage_done", "stage_dropped"],
  ...["date_asked", "date_accepted", "date_declined"],
  ...["meeting_planned", "meeting_moved", "meeting_cancelled", "notes_shared"],
  ...["request_sent", "request_answered", "request_done"],
  ...["task_done", "document_added", "file_added"],
] as const;
/** What stands behind a line of news or a thing that waits. Each of them has a `no`. */
export const HUB_THINGS = ["stage", "meeting", "request", "document", "task", "file"] as const;

export type HubStageState = (typeof HUB_STAGE_STATES)[number];
export type HubRequestKind = (typeof HUB_REQUEST_KINDS)[number];
export type HubNewsKind = (typeof HUB_NEWS_KINDS)[number];

// ---------- parts ----------
const id = z.guid();
const day = z.iso.date();
const moment = z.iso.datetime({ offset: true });
const no = z.number().int().min(1);
const count = z.number().int().min(0);
/** What a person writes. Spaces and letters nobody sees are no text. */
const line = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .regex(/[^\s\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/u);
/** "09:00", in the customer's time zone. */
const clock = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/);

export const hubPerson = z.object({
  id,
  name: z.string().nullable(),
  title: z.string().nullable(),
  side: z.enum(DUTY_SIDES),
});
export type HubPerson = z.infer<typeof hubPerson>;

/** The product a thing belongs to. `product` is its key ("newshift"), `line` what it does for this customer. */
export const hubProductRef = z.object({ id, product: z.string(), line: z.string().nullable() });

export const hubFile = z.object({
  id,
  no,
  name: z.string(),
  /** Its media type: "application/pdf". */
  type: z.string(),
  bytes: count,
  at: moment,
  /** Null: a rule or an agent of ours made it. */
  by: hubPerson.nullable(),
});
export type HubFile = z.infer<typeof hubFile>;

/** A thing that opens in a window. `name` is its title, to be shown without another question to the server. */
export const hubThing = z.object({ kind: z.enum(HUB_THINGS), no, name: z.string() });

// ---------- the frame ----------
export const hubFrame = z.object({
  /** Today in the customer's time zone: what is late is counted from it, not from the clock of the browser. */
  today: day,
  time_zone: z.string(),
  company: z.object({
    name: z.string(),
    /** The customer's mark as one path in a box of 24 by 24. Null: the screen draws its first letters. */
    mark: z.string().nullable(),
    first_day: day.nullable(),
  }),
  /** `address_as` is how this person is addressed (name and "Hanım" or "Bey"), typed by us. Null: the name. */
  me: hubPerson.extend({ address_as: z.string().nullable() }),
  /** Null: this side is not open to me, and the screen has no switch to it. `waits`: how many things wait for me there. */
  sides: z.object({
    /** The workspace (workspace.ts). An answer from before it was there leaves it out. */
    work: z.object({ waits: count }).nullable().default(null),
    hub: z.object({ waits: count }).nullable(),
    panel: z.object({ waits: count }).nullable(),
  }),
});
export type HubFrame = z.infer<typeof hubFrame>;

// ---------- the plan ----------
export const hubStageShort = z.object({
  id,
  no,
  /** Its place in the product, from 1. */
  order: no,
  name: z.string(),
  state: z.enum(HUB_STAGE_STATES),
  /** The agreed day. */
  date: day,
  /** The day of the plan. The same as `date` until a new one was accepted. */
  first_date: day,
  /** The day asked for in an open question, or null. */
  asked_date: day.nullable(),
  /** The day it closed (done or dropped). */
  closed_on: day.nullable(),
  /** Share ready, 0 to 100. */
  ready: z.number().int().min(0).max(100),
  approver: hubPerson.nullable(),
});
export type HubStageShort = z.infer<typeof hubStageShort>;

export const hubProduct = hubProductRef.extend({
  state: z.enum(CUSTOMER_STATES),
  start: day.nullable(),
  /** The agreed day of its last stage that is not dropped. Null: no stage yet. */
  end: day.nullable(),
  stages: z.array(hubStageShort),
});
export type HubProduct = z.infer<typeof hubProduct>;

export const hubStageDate = z.object({
  id,
  date: day,
  state: z.enum(HUB_DATE_STATES),
  reason: z.string().nullable(),
  asked_by: hubPerson.nullable(),
  asked_at: moment,
  answered_by: hubPerson.nullable(),
  answered_at: moment.nullable(),
  note: z.string().nullable(),
});

export const hubApproval = z.object({
  id,
  asked_by: hubPerson.nullable(),
  asked_at: moment,
  /** Null: it waits. */
  answer: z.enum(HUB_APPROVAL_ANSWERS).nullable(),
  answered_by: hubPerson.nullable(),
  answered_at: moment.nullable(),
  note: z.string().nullable(),
});

/** What is handed over in a stage: at most one of a file, a link and a page of the dashboard. */
export const hubDelivery = z.object({
  id,
  name: z.string(),
  state: z.enum(HUB_DELIVERY_STATES),
  line: z.string().nullable(),
  file: hubFile.nullable(),
  link: z.string().nullable(),
  page: z.string().nullable(),
});

/** A sentence that must hold before the stage closes. `limit` is its number, when it has one ("at least 45 of 50"). */
export const hubTest = z.object({
  id,
  sentence: z.string(),
  limit: z.number().nullable(),
  /** Every try, oldest first. The last one counts. */
  results: z.array(
    z.object({
      id,
      on: day,
      passed: z.boolean(),
      result: z.number().nullable(),
      out_of: z.number().nullable(),
    }),
  ),
});

export const hubDecision = z.object({
  id,
  no,
  text: z.string(),
  reason: z.string().nullable(),
  state: z.enum(HUB_DECISION_STATES),
  at: moment,
  /** The meeting it was made in, by its `no`. */
  meeting: no.nullable(),
  /** The stage it touches. */
  stage: z.object({ no, name: z.string(), product: z.string() }).nullable(),
  /** The date question of that stage it opened: from the day that was agreed then to the day asked for. */
  date: z.object({ from: day, to: day, state: z.enum(HUB_DATE_STATES) }).nullable(),
});
export type HubDecision = z.infer<typeof hubDecision>;

export const hubTask = z.object({
  id,
  no,
  text: z.string(),
  owner: hubPerson,
  due: day.nullable(),
  done_at: moment.nullable(),
  done_by: hubPerson.nullable(),
  /** Where it came from, by `no`: one of the two, or neither. */
  meeting: no.nullable(),
  request: no.nullable(),
});
export type HubTask = z.infer<typeof hubTask>;

export const hubPlan = z.object({
  /** Here a stage also says what it hands over, in short. The whole delivery is in its window (hubStage). */
  products: z.array(
    hubProduct.extend({
      stages: z.array(
        hubStageShort.extend({
          deliveries: z.array(z.object({ name: z.string(), state: z.enum(HUB_DELIVERY_STATES) })),
        }),
      ),
    }),
  ),
  /** Every task of both sides that the customer may see: the open ones first, by day. */
  tasks: z.array(hubTask),
});
export type HubPlan = z.infer<typeof hubPlan>;

export const hubStage = hubStageShort.extend({
  product: hubProductRef,
  dropped_reason: z.string().nullable(),
  /** Every day it had or was asked for, oldest first. The first one is the day of the plan. */
  dates: z.array(hubStageDate).min(1),
  deliveries: z.array(hubDelivery),
  tests: z.array(hubTest),
  approvals: z.array(hubApproval),
  decisions: z.array(hubDecision),
  can: z.object({ answer_date: z.boolean(), answer_approval: z.boolean() }),
});
export type HubStage = z.infer<typeof hubStage>;

// ---------- meetings ----------
export const hubMeetingPerson = z.object({
  person: hubPerson,
  coming: z.enum(HUB_COMING).nullable(),
  /** Null: we do not know. No minutes, and no hour when somebody came or left. */
  joined: z.boolean().nullable(),
});

export const hubMeetingShort = z.object({
  id,
  no,
  title: z.string(),
  product: hubProductRef.nullable(),
  starts_at: moment,
  /** Planned length in minutes. */
  minutes: no,
  place: z.enum(HUB_PLACES),
  link: z.string().nullable(),
  state: z.enum(HUB_MEETING_STATES),
  /** The start before the last move, or null when it never moved. */
  moved_from: moment.nullable(),
  notes: z.enum(HUB_NOTE_STATES),
  /** The summary of its notes, once they are shared. Most meetings have the same title: this tells them apart. */
  about: z.string().nullable(),
  people: z.array(hubMeetingPerson),
  /** What the list shows beside it. The decisions of notes that are not shared are not counted. */
  points: count,
  decisions: count,
});
export type HubMeetingShort = z.infer<typeof hubMeetingShort>;

export const hubMeetingPoint = z.object({
  id,
  text: z.string(),
  by: hubPerson.nullable(),
  state: z.enum(HUB_POINT_STATES),
  /** The meeting it was moved to. */
  moved_to: z.object({ no, starts_at: moment }).nullable(),
  file: hubFile.nullable(),
});

export const hubMeetingNote = z.object({
  id,
  /** Null: the summary of the whole meeting. */
  topic: z.string().nullable(),
  text: z.string(),
  /** The point it answers, by its id. */
  point: id.nullable(),
});

export const hubMeetings = z.object({
  /** All of them, the newest start first. */
  meetings: z.array(hubMeetingShort),
});
export type HubMeetings = z.infer<typeof hubMeetings>;

/** One meeting whole. What was planned: `points`. Talked: `notes`. Decided: `decisions`. Tasked: `tasks`. */
export const hubMeeting = hubMeetingShort
  .omit({ points: true, decisions: true, notes: true })
  .extend({
    started_at: moment.nullable(),
    ended_at: moment.nullable(),
    points: z.array(hubMeetingPoint),
    /** `items`, `decisions` and `tasks` are empty until the state is "shared". */
    notes: z.object({
      state: z.enum(HUB_NOTE_STATES),
      shared_at: moment.nullable(),
      shared_by: hubPerson.nullable(),
      items: z.array(hubMeetingNote),
    }),
    decisions: z.array(hubDecision),
    tasks: z.array(hubTask),
    files: z.array(hubFile),
    /**
     * The meeting before this one, and what was still open when this one began: from every earlier meeting with shared
     * notes, the oldest first. Null: this is the first.
     */
    last_time: z
      .object({
        no,
        title: z.string(),
        starts_at: moment,
        /** Of the meeting before. "draft": its own points and tasks are still missing below. */
        notes: z.enum(HUB_NOTE_STATES),
        /** Each with the meeting it comes from, by `no`. A task says that itself. */
        points: z.array(hubMeetingPoint.extend({ meeting: no })),
        tasks: z.array(hubTask),
      })
      .nullable(),
    /** The next planned meeting after this one, or null. */
    next: z.object({ no, starts_at: moment }).nullable(),
    can: z.object({ add_point: z.boolean(), add_file: z.boolean() }),
  });
export type HubMeeting = z.infer<typeof hubMeeting>;

// ---------- the private calendar address ----------
/**
 * GET /api/c/hub/calendar: whether this person has an address a calendar program reads, and since when. The address is
 * told once, to the one who makes it (`new_calendar`), and cannot be read again.
 */
export const hubCalendar = z.object({ since: moment.nullable() });
export type HubCalendar = z.infer<typeof hubCalendar>;
/** How many new addresses one person can make within a day. */
export const HUB_CALENDARS_A_DAY = 10;

// ---------- meetings: a word or a decision in the shared notes ----------
/** `q` of GET /api/c/hub/meetings/search. Capitals and small letters are the same, the Turkish way. */
export const HUB_SEARCH_LETTERS = { min: 2, max: 100 } as const;
export const hubMeetingFound = z.object({
  /** The meeting it stands in. */
  meeting: z.object({ no, title: z.string(), starts_at: moment }),
  /** The summary of the meeting, what was said about a topic, or a decision. */
  kind: z.enum(["summary", "note", "decision"]),
  topic: z.string().nullable(),
  text: z.string(),
  /** A decision's reason, when the words stand there and not in the decision itself. Else null. */
  reason: z.string().nullable(),
});
export type HubMeetingFound = z.infer<typeof hubMeetingFound>;
/** The newest meetings first, at most thirty lines. */
export const hubMeetingSearch = z.object({ found: z.array(hubMeetingFound) });
export type HubMeetingSearch = z.infer<typeof hubMeetingSearch>;

// ---------- requests ----------
export const hubRequestShort = z.object({
  id,
  no,
  kind: z.enum(HUB_REQUEST_KINDS),
  title: z.string(),
  state: z.enum(HUB_REQUEST_STATES),
  from: hubPerson,
  /** Our person who answers it. Null: nobody has taken it yet. */
  owner: hubPerson.nullable(),
  at: moment,
  /** When the first answer is due, worked out in working hours. */
  answer_due: moment,
  first_answer_at: moment.nullable(),
  /** The newest line, or when it was sent. */
  last_at: moment,
});
export type HubRequestShort = z.infer<typeof hubRequestShort>;

export const hubRequests = z.object({
  requests: z.array(hubRequestShort),
  /** The time to a first answer that we promise this customer, in working minutes. */
  answer_minutes: z.object({ ask: no, problem: no, complaint: no }),
  /** A working day, in the customer's time zone. */
  working_hours: z.object({ from: clock, until: clock }),
});
export type HubRequests = z.infer<typeof hubRequests>;

export const hubRequest = hubRequestShort.extend({
  text: z.string().nullable(),
  product: hubProductRef.nullable(),
  /** The page of the dashboard it was sent from. */
  page: z.string().nullable(),
  files: z.array(hubFile),
  lines: z.array(
    z.object({
      id,
      by: hubPerson,
      at: moment,
      text: z.string(),
      file: hubFile.nullable(),
    }),
  ),
  /** The meeting that came of it, by `no`. */
  meeting: no.nullable(),
  can: z.object({ write: z.boolean() }),
});
export type HubRequest = z.infer<typeof hubRequest>;

// ---------- papers ----------
export const hubDocument = z.object({
  id,
  no,
  shelf: z.enum(HUB_SHELVES),
  title: z.string(),
  state: z.enum(HUB_DOCUMENT_STATES),
  date: day,
  ends_on: day.nullable(),
  /** What it says, in at most three short lines. */
  lines: z.array(z.string()).max(3),
  file: hubFile.nullable(),
  product: hubProductRef.nullable(),
  stage: no.nullable(),
});
export type HubDocument = z.infer<typeof hubDocument>;

/** A guide or a frequent question: the same for every customer. `text` opens only when asked for. */
export const hubGuide = z.object({
  id,
  no,
  shelf: z.enum(HUB_GUIDE_SHELVES),
  /** The product's key, or null. */
  product: z.string().nullable(),
  title: z.string(),
  lines: z.array(z.string()).max(3),
  text: z.string().nullable(),
});
export type HubGuide = z.infer<typeof hubGuide>;

export const hubDocuments = z.object({
  documents: z.array(hubDocument),
  guides: z.array(hubGuide),
  /** Files sent here that belong to no meeting, request or stage. */
  files: z.array(hubFile),
});
export type HubDocuments = z.infer<typeof hubDocuments>;

// ---------- people ----------
export const hubPersonCard = hubPerson.extend({
  address_as: z.string().nullable(),
  /** What this person answers for, in one free line. */
  about: z.string().nullable(),
  duties: z.array(z.object({ topic: z.enum(DUTY_TOPICS), deputy: z.boolean() })),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  /** When this person can be reached, in the customer's time zone. */
  hours: z.object({ from: clock, until: clock }).nullable(),
  prefers: z.enum(HUB_CONTACT_WAYS).nullable(),
});
export type HubPersonCard = z.infer<typeof hubPersonCard>;

/** Who of us, or which product, can open which system of the customer. */
export const hubSystemAccess = z.object({
  id,
  person: hubPerson.nullable(),
  product: hubProductRef.nullable(),
  system: z.string(),
  right: z.string(),
  since: day,
  until: day.nullable(),
  last_used: day.nullable(),
  /** What stops when it is closed. */
  stops: z.string().nullable(),
});

export const hubPeople = z.object({
  theirs: z.array(hubPersonCard),
  ours: z.array(hubPersonCard),
  access: z.array(hubSystemAccess),
});
export type HubPeople = z.infer<typeof hubPeople>;

// ---------- results ----------
export const hubMeasure = z.object({
  id,
  no,
  name: z.string(),
  unit: z.string(),
  goal: z.number().nullable(),
  direction: z.enum(HUB_DIRECTIONS),
  every: z.enum(HUB_EVERY),
  product: hubProductRef.nullable(),
  /** Where the number comes from. */
  source: z.string().nullable(),
  /** Oldest first. The first is where the work began. A corrected value stands here once, corrected. */
  values: z.array(z.object({ on: day, value: z.number() })),
  /** How it turns into hours: (first value - value) x times_a_week x minutes_each / 60. Null: it saves no time. */
  saves: z.object({ times_a_week: z.number(), minutes_each: z.number() }).nullable(),
});
export type HubMeasure = z.infer<typeof hubMeasure>;

/** Hours the work has given back. Null where no measure turns into hours. */
export const hubHours = z.object({
  total: z.number(),
  /** Hours a week as of the newest values. */
  a_week: z.number(),
  weeks: z.array(day),
  /** One for each measure that saves time, with one number for each of `weeks`. */
  series: z.array(
    z.object({
      measure: no,
      name: z.string(),
      product: z.string().nullable(),
      hours: z.array(z.number()),
    }),
  ),
});
export type HubHours = z.infer<typeof hubHours>;

export const hubResults = z.object({ measures: z.array(hubMeasure), hours: hubHours.nullable() });
export type HubResults = z.infer<typeof hubResults>;

// ---------- home ----------
/** One thing that waits for me. */
export const hubWait = z.object({
  /** "date": a new day to say yes or no to. "approval": a stage to approve. "answer": a request that waits for me. */
  kind: z.enum(["date", "approval", "task", "answer"]),
  on: hubThing,
  product: hubProductRef.nullable(),
  since: moment,
  due: day.nullable(),
  /** Only for "date": the agreed day and the day asked for. */
  date: z.object({ from: day, to: day, reason: z.string().nullable() }).nullable(),
});
export type HubWait = z.infer<typeof hubWait>;

export const hubNews = z.object({
  at: moment,
  kind: z.enum(HUB_NEWS_KINDS),
  /** Null: a rule or an agent did it. */
  by: hubPerson.nullable(),
  on: hubThing,
});
export type HubNews = z.infer<typeof hubNews>;

export const hubHome = z.object({
  products: z.array(hubProduct),
  next_meeting: hubMeetingShort.nullable(),
  waits: z.array(hubWait),
  hours: hubHours.nullable(),
  /** `since` is when I was last here. Null: the first visit. The newest line first. */
  news: z.object({ since: moment.nullable(), lines: z.array(hubNews) }),
  /** The personal note of the first day. Null once this person put it away (put_letter_away), or when there is none. */
  letter: z.object({ text: z.string(), signed_by: hubPerson, at: moment }).nullable(),
});
export type HubHome = z.infer<typeof hubHome>;

// ---------- what a customer can do ----------
/** The largest file that is taken: 100 MB as the screen says it, and as much as Cloudflare lets through. */
export const HUB_FILE_MAX_BYTES = 100_000_000;
const files = z.array(id).max(10).optional();
/** What one person can send in an hour: more is "too_many". A wish for a meeting is a request, a file counts when announced. */
export const HUB_REQUESTS_AN_HOUR = 30;
export const HUB_FILES_AN_HOUR = 60;
export const HUB_LINES_AN_HOUR = 60;
export const HUB_POINTS_AN_HOUR = 60;

/** Yes or no to a new day. A no takes a note, so that we know what to offer next. */
export const hubAnswerDateBody = z
  .strictObject({
    date_id: id,
    answer: z.enum(["accepted", "declined"]),
    note: line(1000).optional(),
  })
  .refine((b) => b.answer !== "declined" || b.note !== undefined, {
    message: "why not",
    path: ["note"],
  });
export const hubAnswerApprovalBody = z
  .strictObject({
    approval_id: id,
    answer: z.enum(HUB_APPROVAL_ANSWERS),
    note: line(1000).optional(),
  })
  .refine((b) => b.answer !== "sent_back" || b.note !== undefined, {
    message: "what to correct",
    path: ["note"],
  });
export const hubAddPointBody = z.strictObject({
  meeting_id: id,
  text: line(300),
  file_id: id.optional(),
});
/** What a file is before its bytes are sent. With no `to` it lies among the papers. */
export const hubAddFileBody = z.strictObject({
  name: line(300),
  type: line(100),
  bytes: z.number().int().min(1).max(HUB_FILE_MAX_BYTES),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  to: z.strictObject({ kind: z.enum(["meeting", "stage", "request"]), id }).optional(),
});
export const hubTickTaskBody = z.strictObject({ task_id: id });
export const hubSendRequestBody = z.strictObject({
  kind: z.enum(HUB_REQUEST_KINDS),
  title: line(200),
  text: line(5000).optional(),
  product_id: id.optional(),
  page: line(300).optional(),
  files,
});
/** A line under a request that is done opens it again. */
export const hubWriteLineBody = z.strictObject({
  request_id: id,
  text: line(5000),
  file_id: id.optional(),
});
/**
 * It becomes a request of the kind "ask". `times`: up to three starts that suit. `people`: who should come, of both sides.
 * `after`: the meeting it follows from. `instead_of`: another time for a meeting that is planned.
 */
export const hubAskMeetingBody = z.strictObject({
  title: line(200),
  text: line(2000).optional(),
  product_id: id.optional(),
  times: z.array(moment).max(3).optional(),
  people: z.array(id).max(30).optional(),
  after: id.optional(),
  instead_of: id.optional(),
});
/** The note of the first day was read: it does not come back for this person. Done twice, it says the same. */
export const hubPutLetterAwayBody = z.strictObject({});
/** A new private calendar address. The one before stops. */
export const hubNewCalendarBody = z.strictObject({});

/** What an act answers when it is done. `no` is the number of the request it became, to be read in full. */
const ok = z.object({ ok: z.literal(true) });
const okNo = ok.extend({ no });
/** The bytes follow: PUT /api/c/hub/files/<id>. The file exists for others only after they came whole. */
const okId = ok.extend({ id });
/** What those bytes are answered with: the number the file has from then on. */
export const hubFileSent = okNo;

/** Refusals any call of the hub may answer. "not_open": this sign-in has no right to the hub. */
export const HUB_COMMON_REFUSALS = [
  "not_signed_in",
  "not_open",
  "not_found",
  "bad_request",
] as const;
/** Each thing a customer can do: its body, its own refusals on top of the common ones, and what it answers when done. */
export const HUB_ACTS = {
  answer_date: {
    body: hubAnswerDateBody,
    refusals: ["not_yours", "already_answered"],
    answer: ok,
  },
  answer_approval: {
    body: hubAnswerApprovalBody,
    refusals: ["not_yours", "already_answered"],
    answer: ok,
  },
  add_point: { body: hubAddPointBody, refusals: ["meeting_over", "too_many"], answer: ok },
  add_file: {
    body: hubAddFileBody,
    refusals: ["too_large", "type_not_taken", "meeting_over", "too_many"],
    answer: okId,
  },
  tick_task: { body: hubTickTaskBody, refusals: ["not_yours", "already_done"], answer: ok },
  send_request: { body: hubSendRequestBody, refusals: ["too_many"], answer: okNo },
  write_line: { body: hubWriteLineBody, refusals: ["too_many"], answer: ok },
  ask_meeting: {
    body: hubAskMeetingBody,
    refusals: ["meeting_over", "too_many"],
    answer: okNo,
  },
  put_letter_away: { body: hubPutLetterAwayBody, refusals: [], answer: ok },
  new_calendar: {
    body: hubNewCalendarBody,
    refusals: ["too_many"],
    answer: ok.extend({ path: z.string().regex(/^\/api\/c\/calendar\/[A-Za-z0-9_-]{43}\.ics$/) }),
  },
} as const;
export type HubAct = keyof typeof HUB_ACTS;
export type HubRefusal =
  | (typeof HUB_COMMON_REFUSALS)[number]
  | (typeof HUB_ACTS)[HubAct]["refusals"][number];
