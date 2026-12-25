// Templates, a new customer, its people and its settings (hub-ours.ts says how the parts fit).

import { z } from "zod";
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

/** Each act as in HUB_OURS_ACTS: { body, refusals, answer }. */
export const HUB_OURS_SETUP_ACTS = {} as const;
