// The one place that talks to the access service. No other file calls fetch.
// The calls and their shapes are in docs/contracts/api.md and @hq/contracts.

import {
  type API_ERROR_CODES,
  answerReply,
  apiError,
  type askBody,
  askReply,
  brainReply,
  brainsReply,
  cardReply,
  type clashDecideBody,
  clashDecideReply,
  clashGroupReply,
  clashItemsReply,
  conversationsReply,
  countsReply,
  type decideBody,
  decideReply,
  filesReply,
  LIVE_CURSOR,
  liveReply,
  type markBody,
  markReply,
  meReply,
  monthReply,
  type newBrain,
  newBrainReply,
  pickReply,
  type QueueItemKind,
  queueReply,
  signOutReply,
  slug as slugShape,
  startersReply,
  stepsReply,
  teamsReply,
  turnsReply,
  uploadReply,
} from "@hq/contracts";
import type { z } from "zod";
import { mapReply } from "../map/types.js";

/**
 * A code from the contract, or one of our own three:
 * "offline" when the browser has no network, "no_answer" when nothing usable came back in time,
 * "bad_reply" when a success did not fit its shape.
 */
export type FailureCode = (typeof API_ERROR_CODES)[number] | "offline" | "no_answer" | "bad_reply";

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

/** How long a call may take before it counts as no answer. */
export const TIME_LIMIT_MS = 15_000;

/** A file of 50 MB on a slow line needs longer than a question does. */
export const UPLOAD_TIME_LIMIT_MS = 120_000;

export async function ask<T>(
  shape: z.ZodType<T>,
  path: string,
  send?: { method: "POST"; body?: unknown; form?: FormData; limitMs?: number },
): Promise<T> {
  let reply: Response;
  let data: unknown;
  const limit = new AbortController();
  const timer = setTimeout(() => limit.abort(), send?.limitMs ?? TIME_LIMIT_MS);
  try {
    reply = await fetch(`/api${path}`, {
      method: send?.method ?? "GET",
      credentials: "same-origin",
      // A redirect is Cloudflare sending the page to its sign-in. It is never followed.
      redirect: "manual",
      signal: limit.signal,
      headers: {
        accept: "application/json",
        // A form sets its own content type, with the boundary.
        ...(send?.body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: send?.form ?? (send?.body === undefined ? undefined : JSON.stringify(send.body)),
    });
    data = await reply.json().catch(() => undefined);
  } catch {
    throw new ApiFailure(navigator.onLine === false ? "offline" : "no_answer", null);
  } finally {
    clearTimeout(timer);
  }
  // The contract: a 401 with any body, and a redirect to another site, both mean "not signed in".
  if (reply.status === 401 || reply.type === "opaqueredirect") {
    throw new ApiFailure("not_signed_in", reply.status);
  }
  if (!reply.ok) {
    const refusal = apiError.safeParse(data);
    throw new ApiFailure(refusal.success ? refusal.data.error : "no_answer", reply.status);
  }
  const parsed = shape.safeParse(data);
  if (!parsed.success) throw new ApiFailure("bad_reply", reply.status);
  return parsed.data;
}

export type NewBrain = z.input<typeof newBrain>;

/** The Queue's query (contract queueQuery); `state` is always open. */
export type QueueFilter = {
  brain?: string;
  kind?: QueueItemKind;
  before?: string;
  before_id?: string;
  limit?: number;
};
const brainSlugOf = (slug: string): string => {
  brainSlug(slug);
  return slug;
};

export const api = {
  me: () => ask(meReply, "/me"),
  signOut: () => ask(signOutReply, "/sign-out", { method: "POST" }),
  brains: () => ask(brainsReply, "/brains"),
  // A slug without the contract's shape names no Brain. It is never put in an address.
  brain: async (slug: string) => {
    if (!slugShape.safeParse(slug).success) throw new ApiFailure("not_found", null);
    return ask(brainReply, `/brains/${slug}`);
  },
  newBrain: (body: NewBrain) => ask(newBrainReply, "/brains", { method: "POST", body }),
  // The cursor is only ever one the service sent (LIVE_CURSOR). Anything else asks with none.
  live: (after: string | null) =>
    ask(liveReply, after !== null && LIVE_CURSOR.test(after) ? `/live?after=${after}` : "/live"),
  month: () => ask(monthReply, "/month"),
  // The teams and what each holds now (contract C6). The route comes with the teams task: until it
  // does, the call fails and the bar and the rail leave the numbers out.
  teams: () => ask(teamsReply, "/teams"),
  // Ask: the list of conversations and one conversation's turn lines (docs/contracts/api.md).
  conversations: async (slug: string) => {
    if (!slugShape.safeParse(slug).success) throw new ApiFailure("not_found", null);
    return ask(conversationsReply, `/brains/${slug}/conversations`);
  },
  turns: async (slug: string, conversation: string, limit?: number) => {
    if (!slugShape.safeParse(slug).success || !/^[0-9a-f-]{36}$/i.test(conversation)) {
      throw new ApiFailure("not_found", null);
    }
    const page = limit !== undefined && Number.isInteger(limit) && limit >= 1 && limit <= 50;
    return ask(
      turnsReply,
      `/brains/${slug}/conversations/${conversation}/turns${page ? `?limit=${limit}` : ""}`,
    );
  },
  // Ask: a question, its answer by id, its task's steps, the starters, and keep, flag and undo.
  ask: async (slug: string, body: z.input<typeof askBody>) => {
    brainSlug(slug);
    return ask(askReply, `/brains/${slug}/ask`, { method: "POST", body });
  },
  answer: async (slug: string, answerId: string) => {
    brainSlug(slug);
    return ask(answerReply, `/brains/${slug}/answers/${anId(answerId)}`);
  },
  steps: async (slug: string, taskId: string, after: number) => {
    brainSlug(slug);
    const n = Number.isInteger(after) && after > 0 ? after : 0;
    return ask(stepsReply, `/brains/${slug}/tasks/${anId(taskId)}/steps?after=${n}`);
  },
  starters: async (slug: string) => {
    brainSlug(slug);
    return ask(startersReply, `/brains/${slug}/starters`);
  },
  // The Map: areas, things, ties and holes (page 5a, task 1). Its shape is local until the
  // contract has it (map/types.ts).
  map: async (slug: string) => {
    brainSlug(slug);
    return ask(mapReply, `/brains/${slug}/map`);
  },
  // The company card and the phase, for the Brain bar (page 5a, task 1).
  card: async (slug: string) => {
    brainSlug(slug);
    return ask(cardReply, `/brains/${slug}/card`);
  },
  // The frame's count line: live facts and how many of them are checked.
  counts: async (slug: string) => {
    brainSlug(slug);
    return ask(countsReply, `/brains/${slug}/counts`);
  },
  // A tap on a question back: the choice is stored, nothing else. The next turn is the engine's (api.md).
  pick: async (slug: string, answerId: string, n: number) => {
    brainSlug(slug);
    return ask(pickReply, `/brains/${slug}/answers/${anId(answerId)}/pick`, {
      method: "POST",
      body: { n },
    });
  },
  // Upload from the screen (C2): one file per call, then the batch's lines.
  upload: async (slug: string, form: FormData) => {
    brainSlug(slug);
    return ask(uploadReply, `/brains/${slug}/files`, {
      method: "POST",
      form,
      limitMs: UPLOAD_TIME_LIMIT_MS,
    });
  },
  files: async (slug: string, batch: string) => {
    brainSlug(slug);
    return ask(filesReply, `/brains/${slug}/files?batch=${anId(batch)}`);
  },
  mark: async (slug: string, body: z.input<typeof markBody>) => {
    brainSlug(slug);
    return ask(markReply, `/brains/${slug}/marks`, { method: "POST", body });
  },
  undoMark: async (slug: string, markId: string) => {
    brainSlug(slug);
    return ask(markReply, `/brains/${slug}/marks/${anId(markId)}/undo`, { method: "POST" });
  },
  // Bekleyen (C7) and the clash groups. `which` keys are the contract's query names.
  queue: (which: QueueFilter = {}) => {
    const q = new URLSearchParams({ state: "open" });
    if (which.brain !== undefined) q.set("brain", brainSlugOf(which.brain));
    if (which.kind !== undefined) q.set("kind", which.kind);
    if (which.before !== undefined) q.set("before", which.before);
    if (which.before_id !== undefined) q.set("before_id", anId(which.before_id));
    if (which.limit !== undefined) q.set("limit", String(which.limit));
    return ask(queueReply, `/queue?${q}`);
  },
  decide: (id: string, body: z.input<typeof decideBody>) =>
    ask(decideReply, `/queue/${anId(id)}/decide`, { method: "POST", body }),
  clashGroup: async (slug: string, id: string) => {
    brainSlug(slug);
    return ask(clashGroupReply, `/brains/${slug}/clash-groups/${anId(id)}`);
  },
  clashItems: async (slug: string, id: string, after?: string) => {
    brainSlug(slug);
    const q = after === undefined ? "" : `?after=${encodeURIComponent(after)}`;
    return ask(clashItemsReply, `/brains/${slug}/clash-groups/${anId(id)}/items${q}`);
  },
  decideGroup: async (slug: string, id: string, body: z.input<typeof clashDecideBody>) => {
    brainSlug(slug);
    return ask(clashDecideReply, `/brains/${slug}/clash-groups/${anId(id)}/decide`, {
      method: "POST",
      body,
    });
  },
};

/** A slug without the contract's shape names no Brain, and is never put in an address. */
export function brainSlug(slug: string): void {
  if (!slugShape.safeParse(slug).success) throw new ApiFailure("not_found", null);
}

/** An id goes into an address only when it is one. */
export function anId(id: string): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw new ApiFailure("not_found", null);
  }
  return id;
}
