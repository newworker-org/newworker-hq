// Meetings on our side of a customer's hub (docs/contracts/api.md, "Our side of the hub"): planning, moving, cancelling.
// They go out at once, they are never drafts of the plan.
//
// A day and an hour are the customer's: "2027-01-12" and "10:00" in the customer's time zone.

import { z } from "zod";
import { HUB_PLACES, hubMeetings, hubPerson, hubProductRef } from "./hub.js";

const id = z.guid();
const no = z.number().int().min(1);
const day = z.iso.date();
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const words = (max: number) => z.string().trim().min(1).max(max);
const minutes = z.number().int().min(5).max(480);

/** A repeated meeting is this many meetings, each one its own. */
export const HUB_REPEATED_MEETINGS = 8;

export const hubOursPlanMeetingBody = z.strictObject({
  title: words(200),
  product: id.optional(),
  day,
  time,
  minutes,
  place: z.enum(HUB_PLACES),
  link: z.url({ protocol: /^https$/ }).max(2000).optional(),
  /** People of the customer and of ours. */
  theirs: z.array(id).max(30),
  ours: z.array(id).max(30),
  /** The first points of the agenda. Of a repeated meeting they stand on the first one. */
  points: z.array(words(300)).max(20),
  repeat: z.enum(["weekly", "biweekly"]).optional(),
});

/** `why` is read by the customer beside the old hour. */
export const hubOursMoveMeetingBody = z.strictObject({
  meeting: no,
  day,
  time,
  minutes,
  why: words(300),
});

export const hubOursCancelMeetingBody = z.strictObject({ meeting: no, why: words(300) });

/** The points of a meeting that is over, and that nobody got to, go to the next one. */
export const hubOursCarryPointsBody = z.strictObject({ meeting: no });

const done = z.object({ ok: z.literal(true) });

/** Each act as in HUB_OURS_ACTS: { body, refusals, answer }. */
export const HUB_OURS_MEETING_ACTS = {
  plan_meeting: {
    body: hubOursPlanMeetingBody,
    refusals: ["past"],
    /** `no` is the first one made. */
    answer: done.extend({ no }),
  },
  move_meeting: {
    body: hubOursMoveMeetingBody,
    refusals: ["meeting_over", "past"],
    answer: done,
  },
  cancel_meeting: {
    body: hubOursCancelMeetingBody,
    refusals: ["meeting_over"],
    /** `carried`: the points that went to the next meeting. */
    answer: done.extend({ carried: z.number().int().min(0) }),
  },
  carry_points: {
    body: hubOursCarryPointsBody,
    refusals: ["meeting_open", "no_next"],
    answer: done.extend({ carried: z.number().int().min(0) }),
  },
} as const;

// ---------- what a window of ours asks: GET .../hub/meetings/choices ----------
/** Who can be asked to a meeting, and what it can be about. */
export const hubOursMeetingChoices = z.object({
  theirs: z.array(hubPerson),
  ours: z.array(hubPerson),
  products: z.array(hubProductRef),
});
export type HubOursMeetingChoices = z.infer<typeof hubOursMeetingChoices>;

/** GET .../hub/meetings is what the customer reads (hubMeetings). */
export const hubOursMeetings = hubMeetings;
