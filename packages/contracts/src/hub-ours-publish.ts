// What is not published yet, all of a customer's in one list, and publishing it. Everything waiting goes out at once, or
// nothing does. A row that became something else since its draft was written is not overwritten: the change says so
// ("clash"), and it is taken back, or written once more over what stands there now (`edit` with the same words).

import { z } from "zod";
import { hubPerson, hubProductRef, hubThing } from "./hub.js";

const id = z.guid();
const columns = z.record(z.string(), z.unknown());

/** Beside what a draft says of itself (hubOursDraft): what one needs to read it away from its place. */
export const hubOursChangeAbout = z.object({
  /** What it is about: a stage, a delivery, a sentence, a measure, a system. Empty for the first day's note. */
  name: z.string(),
  /** The stage that thing stands in. Null: it is the stage itself, or about none. */
  within: z.string().nullable(),
  product: hubProductRef.nullable(),
  /** The words of `change` as they stand today. Null: a new row, or one that is gone. */
  now: columns.nullable(),
  /** Its place among its neighbours, before and after. Null: it stays where it is. */
  place: z.tuple([z.number().int(), z.number().int()]).nullable(),
  /**
   * "changed": `keys` became something else. "closed": the stage is done or given up. "gone": the row, or the question that
   * was to be taken back, is no more. The last two can only be taken back.
   */
  clash: z
    .object({ why: z.enum(["changed", "closed", "gone"]), keys: z.array(z.string()) })
    .nullable(),
});
export type HubOursChangeAbout = z.infer<typeof hubOursChangeAbout>;

/** Who of the customer finds what on their main page after publishing: the questions that were just asked. */
export const hubOursAsked = z.object({
  person: hubPerson,
  things: z.array(
    z.object({
      kind: z.enum(["date", "approval"]),
      on: hubThing,
      /** "date": the day we ask for. "approval": the day it is due. */
      day: z.iso.date(),
    }),
  ),
});
export type HubOursAsked = z.infer<typeof hubOursAsked>;

export const HUB_OURS_PUBLISH_ACTS = {
  /** `seen` is what the list said: one of us who changed something meanwhile changed it too. */
  publish: {
    body: z.strictObject({ seen: z.string().min(1).max(100) }),
    refusals: ["changed_meanwhile", "nothing_to_publish"],
    answer: z.object({
      ok: z.literal(true),
      /** How many went out. 0: some clash, and nothing was written. */
      published: z.number().int(),
      clashed: z.array(id),
      asked: z.array(hubOursAsked),
    }),
  },
} as const;
