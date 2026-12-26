// Who may come in on our side of the hub, and how a call there does its work.

import type { HubOursRefusal } from "@hq/contracts";
import type { Context, MiddlewareHandler } from "hono";
import { mayMake } from "../auth/roles.js";
import type { SignedIn } from "../auth/sign-in.js";
import { type OursTx, oursWork } from "../data/hub/ours/tx.js";
import type { Platform } from "../platform/types.js";

/** A call that names a customer: /customers/:short/hub/... */
export type InOursHub = { Variables: SignedIn["Variables"] & { customerId: string } };

const STATUS: Record<HubOursRefusal, 400 | 401 | 403 | 404 | 409> = {
  not_signed_in: 401,
  not_allowed: 403,
  not_found: 404,
  bad_request: 400,
  stage_closed: 409,
  waits_for_answer: 409,
  same_day: 409,
  test_tried: 409,
  reason_missing: 400,
  changed_meanwhile: 409,
  nothing_to_publish: 409,
  signs_in: 409,
};
export const refused = (c: Context, word: HubOursRefusal) => c.json({ error: word }, STATUS[word]);

/** A founder or an engineer. Asked before the customer is looked up. */
export const oursOnly: MiddlewareHandler<SignedIn> = async (c, next) =>
  mayMake(c.get("person").role, "workOnHub") ? next() : refused(c, "not_allowed");

/** One piece of work in the hub of the customer this call names. */
export const inOurs = <T>(
  platform: Platform,
  c: Context<InOursHub>,
  does: "reads" | "writes",
  run: (tx: OursTx) => Promise<T>,
): Promise<T> => oursWork(platform.db, c.get("customerId"), c.get("person").id, does, run);
