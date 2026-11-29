// The key of a planted-facts exam (task P1): what was hidden, where, and the form that counts as a
// catch. It is written to a folder named "exam", which the load refuses (config/exam-folders.yaml).

import { z } from "zod";

export const FACT_KINDS = ["number", "date", "role", "place", "link", "state"] as const;
export const TRAP_KINDS = ["hedge", "order", "cell"] as const;

export const plantSchema = z.object({
  id: z.string(),
  file: z.string(),
  type: z.enum(["fact", "trap"]),
  kind: z.enum([...FACT_KINDS, ...TRAP_KINDS]),
  lang: z.enum(["tr", "en"]),
  /** The one Örnek thing the plant is about. */
  subject: z.string().startsWith("Örnek"),
  /** The one value. A trap's value is what a wrong fact would hold (see catch_form). */
  value: z.string(),
  /** The planted text. For a table trap, the whole table. */
  sentence: z.string(),
  /** The exact text put into the copy, with its framing space or blank lines. */
  inserted: z.string(),
  source_record: z.string(),
  source_passage: z.string(),
  /** Traps only: the form that counts as a catch, in words. */
  catch_form: z.string().optional(),
  hedges: z.array(z.string()).optional(),
  ordered: z.string().optional(),
  own: z.string().optional(),
  other: z.string().optional(),
});
export type Plant = z.infer<typeof plantSchema>;

export const keySchema = z.object({ seed: z.number(), plants: z.array(plantSchema) });
export type Key = z.infer<typeof keySchema>;
