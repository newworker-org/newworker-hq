// The one place that talks to the access service. No other file calls fetch.
// The calls and their shapes are in docs/contracts/api.md and @hq/contracts.

import {
  type API_ERROR_CODES,
  apiError,
  brainReply,
  brainsReply,
  meReply,
  type newBrain,
  newBrainReply,
} from "@hq/contracts";
import type { z } from "zod";

/**
 * A code from the contract, or one of our own two:
 * "no_answer" when nothing usable came back, "bad_reply" when a success did not fit its shape.
 */
export type FailureCode = (typeof API_ERROR_CODES)[number] | "no_answer" | "bad_reply";

/** Every call that does not succeed throws this, and only this. */
export class ApiFailure extends Error {
  constructor(
    readonly code: FailureCode,
    readonly status: number | null,
  ) {
    super(code);
    this.name = "ApiFailure";
  }
}

/** The code of anything a call threw. The screen decides what to show from it. */
export function failureCode(error: unknown): FailureCode {
  return error instanceof ApiFailure ? error.code : "no_answer";
}

async function ask<T>(
  shape: z.ZodType<T> | null,
  path: string,
  send?: { method: "POST"; body?: unknown },
): Promise<T> {
  let reply: Response;
  let data: unknown;
  try {
    reply = await fetch(`/api${path}`, {
      method: send?.method ?? "GET",
      credentials: "same-origin",
      headers: {
        accept: "application/json",
        ...(send?.body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: send?.body === undefined ? undefined : JSON.stringify(send.body),
    });
    data = reply.status === 204 ? undefined : await reply.json().catch(() => undefined);
  } catch {
    throw new ApiFailure("no_answer", null);
  }
  if (!reply.ok) {
    const refusal = apiError.safeParse(data);
    throw new ApiFailure(refusal.success ? refusal.data.error : "no_answer", reply.status);
  }
  if (shape === null) return undefined as T;
  const parsed = shape.safeParse(data);
  if (!parsed.success) throw new ApiFailure("bad_reply", reply.status);
  return parsed.data;
}

export type NewBrain = z.input<typeof newBrain>;

export const api = {
  me: () => ask(meReply, "/me"),
  signOut: () => ask<void>(null, "/sign-out", { method: "POST" }),
  brains: () => ask(brainsReply, "/brains"),
  brain: (slug: string) => ask(brainReply, `/brains/${encodeURIComponent(slug)}`),
  newBrain: (body: NewBrain) => ask(newBrainReply, "/brains", { method: "POST", body }),
};
