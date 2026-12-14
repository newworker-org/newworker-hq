// The guest's question (contract lines F5.7): one POST, then the answer read until it is written, and the facts an
// answer names read one by one. The code goes in the header with every call, from memory. Nothing is stored.

import {
  SHARE_CODE_HEADER,
  shareAnswerReply,
  shareAskReply,
  sharedClaimReply,
} from "@hq/contracts";
import type { z } from "zod";

export type Answer = z.infer<typeof shareAnswerReply>;
export type Claim = z.infer<typeof sharedClaimReply>;

/**
 * What stopped a question, as far as the server tells it apart:
 * spent 429 link_cap · fast 429 too_many_requests · busy 409 brain_cap or 503 model_down · closed 410 link_closed
 * (F11.3), 404, 423, 403 · off 403 answers_off (a link the page read says takes questions, turned off since) ·
 * offline no reply at all ·
 * failed anything else, or an answer whose state is failed.
 */
export type AskRefusal = "spent" | "fast" | "busy" | "closed" | "off" | "offline" | "failed";

export class AskError extends Error {
  readonly refusal: AskRefusal;
  constructor(refusal: AskRefusal) {
    super(refusal);
    this.refusal = refusal;
  }
}

const path = (token: string, rest: string) => `/api/p/${encodeURIComponent(token)}/${rest}`;

async function call(url: string, code: string, init: RequestInit = {}) {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      credentials: "omit",
      headers: { ...(init.headers as Record<string, string>), [SHARE_CODE_HEADER]: code },
    });
  } catch {
    throw new AskError("offline");
  }
  const body: unknown = await res.json().catch(() => undefined);
  if (res.ok) return body;
  const error = (body as { error?: unknown } | undefined)?.error;
  if (res.status === 429) throw new AskError(error === "link_cap" ? "spent" : "fast");
  if (res.status === 409 || res.status === 503) throw new AskError("busy");
  if (res.status === 403) throw new AskError(error === "answers_off" ? "off" : "closed");
  if (res.status === 404 || res.status === 410 || res.status === 423) throw new AskError("closed");
  throw new AskError("failed");
}

/** Sends the question and gives back its id, and the questions the link has left when the server says it (F11.3). */
export async function sendQuestion(
  token: string,
  code: string,
  question: string,
): Promise<{ id: string; left: number | null }> {
  const body = await call(path(token, "ask"), code, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ question }),
  });
  const parsed = shareAskReply.safeParse(body);
  if (!parsed.success) throw new AskError("failed");
  return { id: parsed.data.id, left: parsed.data.left ?? null };
}

export async function readAnswer(token: string, code: string, id: string): Promise<Answer> {
  const parsed = shareAnswerReply.safeParse(await call(path(token, `ask/${id}`), code));
  if (!parsed.success) throw new AskError("failed");
  return parsed.data;
}

/** One fact an answer names. Null when it cannot be read: the note then leaves that source out. */
export async function readClaim(token: string, code: string, id: string): Promise<Claim | null> {
  try {
    const parsed = sharedClaimReply.safeParse(await call(path(token, `claims/${id}`), code));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
