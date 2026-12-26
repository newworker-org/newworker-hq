// Editing a customer's hub before anything is published. A change waits as a draft that belongs to the customer: whoever
// of us opens the place sees it and goes on with it. One row has at most one draft; what is changed again is changed in
// it, and what is set back to what stands there leaves it. A new row is a draft of its own, and the draft's `id` is the
// id the row gets, so that what hangs on a new stage can name it before the stage is there.
//
// POST .../hub/acts/edit takes one of `hubOursEditBody`. `id` is the row, or the draft of a new row; without it a new row
// begins. `change` holds only what changes.

import { z } from "zod";
import { HUB_DELIVERY_STATES } from "./hub.js";

const id = z.guid();
const day = z.iso.date();
const words = (max: number) => z.string().trim().min(1).max(max);
const number = z.number().finite();

/** Where a row stands among its neighbours: behind this one. Null: first. */
const after = id.nullable();

/** `state`: to begin, to stop, to give a stage up. That a stage waits and that it is done are the customer's answers. */
export const hubOursStageChange = z.strictObject({
  name: words(200).optional(),
  approver: id.nullable().optional(),
  state: z.enum(["planned", "working", "dropped"]).optional(),
  /** Why it was given up. Only with "dropped". */
  reason: words(1000).optional(),
  ready: z.number().int().min(0).max(100).optional(),
  after: after.optional(),
});
export const hubOursNewStage = hubOursStageChange
  .omit({ reason: true, state: true, ready: true })
  .extend({ product_id: id, name: words(200), day });

/** At most one of a link and a page of the dashboard. `file_id`: a file that is here already. */
const deliveryFields = {
  name: words(200).optional(),
  state: z.enum(HUB_DELIVERY_STATES).optional(),
  line: words(300).nullable().optional(),
  link: z
    .url({ protocol: /^https$/ })
    .max(2000)
    .nullable()
    .optional(),
  after: after.optional(),
};
export const hubOursDeliveryChange = z.strictObject({
  ...deliveryFields,
  removed: z.boolean().optional(),
});
export const hubOursNewDelivery = z.strictObject({
  ...deliveryFields,
  stage_id: id,
  name: words(200),
});

/** One try of a test. A try is never changed: another one follows it. */
export const hubOursResult = z
  .strictObject({
    day,
    passed: z.boolean(),
    result: number.nullable(),
    out_of: number.nullable(),
  })
  .refine((r) => r.out_of === null || r.result !== null, { message: "out of what" });
const testFields = {
  sentence: words(300).optional(),
  limit: number.nullable().optional(),
  after: after.optional(),
  /** Null: it is taken out of the draft again. */
  result: hubOursResult.nullable().optional(),
};
export const hubOursTestChange = z.strictObject({
  ...testFields,
  removed: z.boolean().optional(),
});
export const hubOursNewTest = z.strictObject({ ...testFields, stage_id: id, sentence: words(300) });

/** Another day for a stage the customer knows: it is asked, never set. The reason is one line they read. */
export const hubOursNewDay = z.strictObject({ stage_id: id, day, reason: words(1000) });
/** Our question is taken back: what was asked about a day, or an approval. */
const takenBack = z.strictObject({ taken_back: z.literal(true) });

export const hubOursNewAccess = z
  .strictObject({
    our_person: id.optional(),
    product_id: id.optional(),
    system: words(120),
    may: words(200),
    since: day,
    stops: words(300).nullable().optional(),
  })
  .refine((a) => (a.our_person === undefined) !== (a.product_id === undefined), {
    message: "one of us, or a product",
  });

const none = z.null().optional();
export const hubOursEditBody = z.union([
  z.strictObject({
    object: z.literal("stage"),
    id,
    change: hubOursStageChange.extend({ day: day.optional() }),
  }),
  z.strictObject({ object: z.literal("stage"), id: none, change: hubOursNewStage }),
  z.strictObject({ object: z.literal("stage_date"), id: none, change: hubOursNewDay }),
  z.strictObject({ object: z.literal("stage_date"), id, change: takenBack }),
  z.strictObject({
    object: z.literal("approval"),
    id: none,
    change: z.strictObject({ stage_id: id }),
  }),
  z.strictObject({ object: z.literal("approval"), id, change: takenBack }),
  z.strictObject({ object: z.literal("delivery"), id, change: hubOursDeliveryChange }),
  z.strictObject({ object: z.literal("delivery"), id: none, change: hubOursNewDelivery }),
  z.strictObject({ object: z.literal("test"), id, change: hubOursTestChange }),
  z.strictObject({ object: z.literal("test"), id: none, change: hubOursNewTest }),
  z.strictObject({
    object: z.literal("measure_value"),
    id: none,
    change: z.strictObject({ measure_id: id, day, value: number }),
  }),
  z.strictObject({
    object: z.literal("letter"),
    id: none,
    change: z.strictObject({ text: words(1000) }),
  }),
  z.strictObject({ object: z.literal("system_access"), id: none, change: hubOursNewAccess }),
  z.strictObject({
    object: z.literal("system_access"),
    id,
    change: z.strictObject({ until: day }),
  }),
]);
export type HubOursEdit = z.input<typeof hubOursEditBody>;

export const HUB_OURS_DRAFT_ACTS = {
  /** Writes a change into its draft. Null: it is what stands there, so no draft is left. */
  edit: {
    body: hubOursEditBody,
    refusals: [
      /** The stage is done or given up. */
      "stage_closed",
      /** A question about it waits for the customer: take that back first. */
      "waits_for_answer",
      /** This day is agreed already. */
      "same_day",
      /** A test that was tried keeps its words. */
      "test_tried",
      /** A stage is given up with a reason. */
      "reason_missing",
    ],
    answer: z.object({ ok: z.literal(true), id: id.nullable() }),
  },
  /** Drops drafts, one or many. What hangs on a new stage goes with it. `only`: one word of one draft, the rest stays. */
  take_back: {
    body: z
      .strictObject({
        drafts: z.array(id).min(1).max(500),
        only: z.string().min(1).max(40).optional(),
      })
      .refine((b) => b.only === undefined || b.drafts.length === 1, { message: "of one draft" }),
    refusals: [],
    answer: z.object({ ok: z.literal(true) }),
  },
} as const;

/**
 * The order of rows after the moves of drafts: each stands behind the one it names. Who names nobody, or one that is not
 * there, stands last if it is new and stays if it is not. The page draws with it and publishing writes with it.
 */
export function placed(
  rows: readonly string[],
  moves: readonly { id: string; after?: string | null }[],
): string[] {
  const fresh = moves.filter((one) => one.after === undefined && !rows.includes(one.id));
  const list = [...rows, ...fresh.map((one) => one.id)];
  let waiting = moves.filter((one) => one.after !== undefined);
  for (let before = -1; waiting.length !== before; ) {
    before = waiting.length;
    waiting = waiting.filter(({ id: one, after: behind }) => {
      if (behind === undefined || behind === one) return true;
      if (behind !== null && !list.includes(behind)) return true;
      if (list.includes(one)) list.splice(list.indexOf(one), 1);
      list.splice(behind === null ? 0 : list.indexOf(behind) + 1, 0, one);
      return false;
    });
  }
  return [...list, ...waiting.map((one) => one.id).filter((one) => !list.includes(one))];
}
