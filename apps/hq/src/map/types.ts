// The answer of GET /api/brains/:slug/map, as the shared shape of page 5a names it.
// Local until task 1 adds the same shapes to @hq/contracts; then these are swapped for those.

import { z } from "zod";

export const phase = z.enum(["P0", "P1", "P2", "P3", "P4", "P5"]);
export type Phase = z.infer<typeof phase>;

export const mapReply = z.object({
  brain: z.object({
    slug: z.string(),
    name: z.string(),
    kind: z.string(),
    phase: phase.nullable(),
  }),
  /** The areas, by pos. */
  sections: z.array(
    z.object({
      code: z.string(),
      name: z.string(),
      color: z.string(),
      pos: z.number().int(),
      us_only: z.boolean(),
      claims: z.number().int().nonnegative(),
      holes: z.number().int().nonnegative(),
    }),
  ),
  /** The hubs. claims: live claims about this thing. */
  things: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      section_code: z.string(),
      kind: z.string(),
      claims: z.number().int().nonnegative(),
      latest_at: z.string().nullable(),
    }),
  ),
  /** Live relation claims between two things: one row per unordered pair, a < b. */
  ties: z.array(z.object({ a: z.string(), b: z.string(), n: z.number().int().positive() })),
  /** Questions of this Brain's kind that no live claim answers. The label only, never the body. */
  holes: z.array(
    z.object({ section_code: z.string(), question_code: z.string(), label: z.string() }),
  ),
  total: z.object({
    claims: z.number().int().nonnegative(),
    ties: z.number().int().nonnegative(),
    holes: z.number().int().nonnegative(),
  }),
});

export type MapReply = z.infer<typeof mapReply>;
export type MapSection = MapReply["sections"][number];
export type MapThing = MapReply["things"][number];
export type MapTie = MapReply["ties"][number];
export type MapHole = MapReply["holes"][number];
/** Whose eyes: ours shows every area; theirs hides the areas only we see (us_only). */
export type MapView = "our" | "their";
