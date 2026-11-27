// The shapes the HQ screen and the access service exchange under /api.
// The page that explains them is docs/contracts/api.md. Change both together.

import { z } from "zod";
import { brain, person, runStep, section } from "./tables.js";

/** Every refusal has this shape. The screen decides from the code, never from the message. */
export const API_ERROR_CODES = [
  "not_signed_in",
  "not_on_the_list",
  "not_found",
  "bad_request",
  "slug_taken",
  "cross_site",
  "server_error",
] as const;
export const apiError = z.object({
  error: z.enum(API_ERROR_CODES),
  message: z.string().optional(),
});
export type ApiError = z.infer<typeof apiError>;

const day = z.iso.date();
const moment = z.iso.datetime({ offset: true });

export const apiPerson = person.pick({ id: true, name: true, email: true, role: true });
export const meReply = z.object({ person: apiPerson });

/** Where the screen goes right after signing out, or null. Never another site. */
export const signOutReply = z.object({ next: z.string().startsWith("/").nullable() });

/** A slug is safe inside an address: small letters, digits, single dashes between them. */
export const slug = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  .max(80);

export const brainCard = brain
  .pick({ id: true, kind: true, name: true, state: true, sector: true })
  .extend({
    slug,
    next_meeting: day.nullable(),
    claims: z.number().int().nonnegative(),
    gaps: z.number().int().nonnegative(),
    updated_at: moment,
  });
export type BrainCard = z.infer<typeof brainCard>;

export const brainsReply = z.object({ brains: z.array(brainCard) });

export const sectionCount = section
  .pick({ code: true, name: true, color: true, us_only: true, pos: true })
  .extend({ claims: z.number().int().nonnegative() });

export const brainReply = z.object({
  brain: brainCard,
  summary: z.string().nullable(),
  sections: z.array(sectionCount),
});

/** The states a new Brain may start in, by kind. "ours" is never one: the seed makes our own Brain. */
export const NEW_BRAIN_STATES = {
  company: ["target", "prospect", "customer", "archived"],
  sector: ["sector", "archived"],
} as const;

export const newBrain = z
  .object({
    name: z.string().trim().min(1).max(120),
    kind: z.enum(["company", "sector"]),
    state: brain.shape.state.optional(),
    sector: z.string().trim().min(1).max(80).optional(),
  })
  .refine(
    (b) =>
      b.state === undefined || (NEW_BRAIN_STATES[b.kind] as readonly string[]).includes(b.state),
    { message: "this kind of Brain cannot start in that state", path: ["state"] },
  );
export const newBrainReply = z.object({ brain: brainCard });

/**
 * One run_step row as JSON: without the kept request and reply and without the call's id, plus
 * whose Brain it is.
 * "seq" is the step's number in the order steps were written. The screen keeps the highest
 * it has shown and drops a step it already has: the service sends a short overlap again,
 * because a step can be written late (see docs/contracts/events.md).
 */
export const liveStep = runStep
  .omit({ message: true, at: true, cost_usd: true, seq: true, call_id: true })
  .extend({
    seq: z.number().int().positive(),
    at: moment,
    cost_usd: z.number().nonnegative(),
    brain_slug: z.string().nullable(),
    brain_name: z.string().nullable(),
    // The 1-hour cache writes. The access service sends it from task A1c on; until then it may
    // be left out, and the screen takes a missing one as empty.
    tokens_cache_write_1h: z.number().int().nullable().optional(),
  });
/** The cursor is the highest seq sent, as text. The screen sends back the last one it got. */
export const liveReply = z.object({ steps: z.array(liveStep), cursor: z.string() });

/**
 * The month's money for the top bar. "month" is the month the caps count, as YYYY-MM.
 * "spent_usd" is the sum of run_step.cost_usd of the steps written in it, never task.spent_usd
 * or task.held_usd (events.md, "Money", rule 7). "cap_usd" is the budget row "month", or null.
 */
export const monthReply = z.object({
  month: z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/),
  spent_usd: z.number().nonnegative(),
  cap_usd: z.number().nonnegative().nullable(),
});
export type MonthReply = z.infer<typeof monthReply>;
