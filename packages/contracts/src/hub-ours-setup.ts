// Templates, a new customer, its people and its settings (hub-ours.ts says how the parts fit).

import { z } from "zod";
import { RESERVED_SHORT_NAMES, SHORT_NAME } from "./customer.js";
import { hubPerson } from "./hub.js";

const line = (most: number) => z.string().trim().min(1).max(most);
/** The key of a product. Which ones there are is data: each one with a template. */
const product = z.string().regex(/^[a-z][a-z0-9_]{1,39}$/);

// ---------- templates: GET and POST /api/customers/templates ----------
/** What a plan of a product starts from. The days are working days after its start, from the first stage to the last. */
export const hubTemplateFile = z.strictObject({
  stages: z
    .array(
      z.strictObject({
        name: line(200),
        working_days: z.number().int().min(1).max(750),
        deliveries: z.array(line(200)).max(20),
        tests: z
          .array(z.strictObject({ sentence: line(300), limit: z.number().finite().optional() }))
          .max(20),
      }),
    )
    .min(1)
    .max(30)
    .refine(
      (all) => all.every((s, i) => i === 0 || s.working_days >= (all[i - 1]?.working_days ?? 0)),
      {
        message: "in the order of their days",
      },
    ),
});
export type HubTemplateFile = z.infer<typeof hubTemplateFile>;

export const hubTemplates = z.object({
  /** The newest version of each product, in the order the products came in. */
  templates: z.array(
    z.object({
      product,
      n: z.number().int().min(1),
      file: hubTemplateFile,
      /** Null: it came with the program. */
      by: hubPerson.nullable(),
      at: z.iso.datetime({ offset: true }),
      /** Whose plan was laid from which version, the newest first. A product that ended is left out. */
      used: z.array(
        z.object({
          n: z.number().int().min(1),
          customers: z.array(z.object({ short: z.string(), name: z.string() })).min(1),
        }),
      ),
    }),
  ),
});
export type HubTemplates = z.infer<typeof hubTemplates>;

/** `from`: the version it was changed from. Somebody saved another one meanwhile: "changed", and nothing is written. */
export const hubTemplateBody = z.strictObject({
  product,
  from: z.number().int().min(1),
  file: hubTemplateFile,
});
/** The version that stands now. The same words again make no new one. */
export const hubTemplateReply = z.object({ ok: z.literal(true), n: z.number().int().min(1) });
export const HUB_TEMPLATE_REFUSALS = ["changed"] as const;

// ---------- a new customer: POST /api/customers/plan and POST /api/customers ----------
const day = z.iso.date().refine((d) => d >= "2000-01-01" && d < "2100-01-01", "a day of our time");
const timeZone = z
  .string()
  .max(60)
  .refine((zone) => {
    try {
      return new Intl.DateTimeFormat("en", { timeZone: zone }).format() !== "";
    } catch {
      return false;
    }
  }, "a time zone");
const once = <T extends { product: string }>(all: T[]) =>
  new Set(all.map((one) => one.product)).size === all.length;

const newProduct = z.strictObject({
  product,
  /** Its own first day. Left out: the working day after the product before it ends. */
  start: day.optional(),
  /** A product without a template begins as one stage: its name and its last day. Of one with a template neither is read. */
  stage: line(200).optional(),
  end: day.optional(),
});
const planOf = {
  /** The first day of the first product. A day on which nobody works becomes the next one on which somebody does. */
  start: day,
  /** Where the customer is: its days off are skipped. */
  time_zone: timeZone.default("Europe/Istanbul"),
};
/** What the plan would be. It writes nothing, and takes a form that is not filled yet. */
export const hubPlanBody = z.strictObject({
  ...planOf,
  products: z.array(newProduct).max(20).refine(once, "each product once"),
});
export const hubPlanReply = z.object({
  products: z.array(
    z.object({
      product,
      /** The version of its template. Null: it has none. */
      n: z.number().int().min(1).nullable(),
      start: z.iso.date(),
      /** Empty for a product without a template whose last day is not known. */
      stages: z.array(
        z.object({ name: z.string(), date: z.iso.date(), deliveries: z.array(z.string()) }),
      ),
    }),
  ),
  /** The years of this plan of which we have no days off: there only the weekends are skipped. */
  years_without: z.array(z.number().int()),
});
export type HubPlanReply = z.infer<typeof hubPlanReply>;

/** An address of ours is never a customer's short name. */
export const hubShortName = z
  .string()
  .min(2)
  .max(40)
  .regex(SHORT_NAME)
  .refine((short) => !RESERVED_SHORT_NAMES.includes(short), "this word is kept for us");
export const hubNewCustomerBody = z.strictObject({
  name: line(200),
  short: hubShortName,
  person: z.strictObject({ name: line(200), title: line(200), email: z.email().max(320) }),
  ...planOf,
  /** `n`: the version the plan was seen with. A newer one stands now: "changed", and nothing is made. */
  products: z
    .array(newProduct.extend({ n: z.number().int().min(1).nullable() }))
    .min(1)
    .max(20)
    .refine(once, "each product once")
    .refine((all) => all.every((p) => p.n !== null || (p.stage && p.end)), "a stage and its day"),
  /** The first day's note, signed by the one who makes the customer. */
  note: line(1000),
});
export const hubNewCustomerReply = z.object({ ok: z.literal(true), short: z.string() });
export const HUB_NEW_CUSTOMER_REFUSALS = ["short_taken", "changed"] as const;

/** Each act as in HUB_OURS_ACTS: { body, refusals, answer }. */
export const HUB_OURS_SETUP_ACTS = {} as const;
