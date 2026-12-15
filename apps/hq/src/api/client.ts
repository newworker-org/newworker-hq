// The one place that talks to the access service. No other file calls fetch.
// The calls and their shapes are in docs/contracts/api.md and @hq/contracts.

import {
  type API_ERROR_CODES,
  agentCardReply,
  answerReply,
  apiError,
  archiveReply,
  type askBody,
  askReply,
  batchesReply,
  batchRead,
  batchReply,
  batchThingsReply,
  brainPeopleReply,
  brainReply,
  type brainSectionBody,
  brainSectionReply,
  brainSectionsReply,
  brainsReply,
  brainTeamsReply,
  type cardFieldBody,
  cardFieldReply,
  cardReply,
  type cardTagBody,
  changeDismissReply,
  changeLinesReply,
  changeRead,
  changeStarted,
  type changesBody,
  changesReply,
  claimSheet,
  type clashDecideBody,
  clashDecideReply,
  clashGroupReply,
  clashItemsReply,
  conversationsReply,
  copiesReply,
  copyMadeReply,
  countsReply,
  type DangerAction,
  dangerReply,
  dangerRequestReply,
  type decideBody,
  decideReply,
  extendReply,
  fileAskReply,
  fileDecideReply,
  filesReply,
  type filesTreeQuery,
  filesTreeReply,
  groupsReply,
  historyReply,
  historyStepsReply,
  identityReply,
  inviteReply,
  jobEndReply,
  jobNoteReply,
  jobReply,
  jobRetryReply,
  jobsReply,
  LIVE_CURSOR,
  type liftBody,
  liftReply,
  type linkBody,
  linkReply,
  linksReply,
  linksSeenReply,
  liveReply,
  mapFactsReply,
  mapReply,
  type markBody,
  markReply,
  meReply,
  mergeRead,
  mergeUndoReply,
  monthReply,
  type moveBody,
  moveReply,
  type newBrain,
  newBrainReply,
  OPAQUE_CURSOR,
  packageReply,
  partReply,
  partsMissing,
  phaseReply,
  pickReply,
  privacyReply,
  type QueueItemKind,
  queueReply,
  queuesReply,
  recentBatchesReply,
  recordPagesReply,
  recordSheet,
  removeReply,
  type replaceBody,
  replaceReply,
  reportListReply,
  reportReply,
  reportsReply,
  type researchBody,
  researchPlanReply,
  researchReply,
  type resortBody,
  revokeReply,
  roundLiveReply,
  rulesReply,
  seenReply,
  signOutReply,
  sinceYesterdayReply,
  slug as slugShape,
  startersReply,
  stepsReply,
  storageReply,
  suggestionsReply,
  taskStarted,
  taskTrace,
  teamJobsReply,
  teamOutputsReply,
  teamsReply,
  thingClaimsReply,
  thingSheet,
  type tickBody,
  tickReply,
  turnsReply,
  uploadFinishReply,
  uploadGetReply,
  uploadRatesReply,
  uploadReply,
  uploadStartReply,
} from "@hq/contracts";
import type { z } from "zod";
import { HUBS_PER_AREA } from "../map/summarise.js";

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
    /** On 409 parts_missing: the parts the Brain has not taken (at most 100 listed). */
    readonly missing?: number[],
    /**
     * C2.3: the refusal's own word when the contract's list does not name it yet (the invitation's 409s:
     * already_member, not_a_customer, brain_closed, already_invited, no_seat), and the seats of no_seat.
     */
    readonly said?: { error: string; seats?: number },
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

/**
 * "Onlar" (task C1.2): the Brain the screen shows as its customer sees it, or null. While the page is inside that
 * Brain, every call carries the view header and the service answers as that Brain's Üye would be answered
 * (services/access/src/auth/face.ts): a read it would not get, and every write, is refused as theirs would be.
 */
let viewAs: string | null = null;

/**
 * Where the calls go: "/api" for the HQ, "/api/c" on the customer's own page (door/main.tsx, task C2.3). The customer's
 * door serves the same reads under its own path, on their own session; the service answers them as their role.
 */
let root = "/api";

/** Set once, by the page that starts the app. */
export function setApiRoot(next: "/api" | "/api/c"): void {
  root = next;
}

/** Set by the Biz / Onlar switch (frame/View.tsx). */
export function setViewAs(slug: string | null): void {
  viewAs = slug;
}

/** The header the service reads for "Onlar", and the role it asks for: Üye, the narrower of the two. */
export const VIEW_HEADER = "x-hq-view";

/**
 * The frame's own calls, which list every Brain or the whole house (the strip, the picker, the rail, Live). They stay
 * ours in Onlar: the frame around the page is ours, the page is theirs.
 */
const FRAME_CALL =
  /^\/(me|brains|live|live\/today|month|teams|queues|queue|jobs|research\/plan)(\?.*)?$/;

/** True when a call to "path" made from the page at "page" (its address) is made as Onlar. */
export function viewedAs(page: string, path: string): boolean {
  if (viewAs === null || FRAME_CALL.test(path) || path.startsWith("/queues?")) return false;
  const at = `/brains/${viewAs}`;
  return page === at || page.startsWith(`${at}/`);
}

/**
 * P.3: a report's printed file, as bytes. Its address comes from the list (`pdf`); Onlar asks as the customer's Üye,
 * as every read of the page does. "not_ready": the loop has not printed it yet (409).
 */
export async function reportPdf(path: string): Promise<Blob | "not_ready"> {
  const reply = await fetch(`/api${path}`, {
    credentials: "same-origin",
    redirect: "manual",
    headers: {
      accept: "application/pdf",
      ...(viewedAs(window.location.pathname, path) ? { [VIEW_HEADER]: "member" } : {}),
    },
  });
  if (reply.status === 409) return "not_ready";
  if (!reply.ok) throw new Error(`pdf ${reply.status}`);
  return reply.blob();
}

export async function ask<T>(
  shape: z.ZodType<T>,
  path: string,
  send?: {
    method: "POST" | "PUT" | "PATCH" | "DELETE";
    body?: unknown;
    form?: FormData;
    /** The raw bytes of a part: fetch sets the Content-Length from the blob. */
    raw?: Blob;
    limitMs?: number;
    /** A call that must outlive the page (a decision held while the person leaves). */
    keepalive?: boolean;
  },
  /** The caller's own stop (a query's abort signal): it stops the call as the time limit does. */
  stop?: AbortSignal,
): Promise<T> {
  let reply: Response;
  let data: unknown;
  const limit = new AbortController();
  if (stop?.aborted) limit.abort();
  stop?.addEventListener("abort", () => limit.abort(), { once: true });
  const timer = setTimeout(() => limit.abort(), send?.limitMs ?? TIME_LIMIT_MS);
  try {
    reply = await fetch(`${root}${path}`, {
      method: send?.method ?? "GET",
      credentials: "same-origin",
      // A redirect is Cloudflare sending the page to its sign-in. It is never followed.
      redirect: "manual",
      signal: limit.signal,
      ...(send?.keepalive ? { keepalive: true } : {}),
      headers: {
        accept: "application/json",
        ...(viewedAs(window.location.pathname, path) ? { [VIEW_HEADER]: "member" } : {}),
        // A form sets its own content type, with the boundary.
        ...(send?.body === undefined ? {} : { "content-type": "application/json" }),
      },
      body:
        send?.raw ??
        send?.form ??
        (send?.body === undefined ? undefined : JSON.stringify(send.body)),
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
    const gaps = reply.status === 409 ? partsMissing.safeParse(data) : null;
    const word = (data ?? {}) as { error?: unknown; seats?: unknown };
    throw new ApiFailure(
      refusal.success ? refusal.data.error : "no_answer",
      reply.status,
      gaps?.success ? gaps.data.missing : undefined,
      typeof word.error === "string"
        ? {
            error: word.error,
            ...(typeof word.seats === "number" ? { seats: word.seats } : {}),
          }
        : undefined,
    );
  }
  const parsed = shape.safeParse(data);
  if (!parsed.success) throw new ApiFailure("bad_reply", reply.status);
  return parsed.data;
}

export type NewBrain = z.input<typeof newBrain>;
export type StartResearch = z.input<typeof researchBody>;

/** The Queue's query (contract queueQuery); `state` is always open. */
export type QueueFilter = {
  brain?: string;
  kind?: QueueItemKind;
  before?: string;
  before_id?: string;
  limit?: number;
};
/** A team's key and a worker's name as config/teams.yaml and the service write them; anything else names none. */
const TEAM_KEY = /^[a-z][a-z0-9-]{0,39}$/;
const WORKER_KEY = /^[a-z][a-z0-9-]{0,39}$/;
const brainSlugOf = (slug: string): string => {
  brainSlug(slug);
  return slug;
};

export const api = {
  me: () => ask(meReply, "/me"),
  // C2.3: a founder invites a customer's person to a company Brain, as Sahip or Üye (routes/invitations.ts).
  invite: (slug: string, body: { email: string; role: "owner" | "member" }) => {
    brainSlug(slug);
    return ask(inviteReply, `/brains/${slug}/invitations`, { method: "POST", body });
  },
  // C2.3: a Brain's people and open invitations, and its seats (founders only).
  people: (slug: string) => {
    brainSlug(slug);
    return ask(brainPeopleReply, `/brains/${slug}/people`);
  },
  // C2.3: an invitation whose mail did not go, sent again (a new token; the old one is revoked).
  inviteAgain: (slug: string, id: string) => {
    brainSlug(slug);
    return ask(inviteReply, `/brains/${slug}/invitations/${anId(id)}/again`, { method: "POST" });
  },
  signOut: () => ask(signOutReply, "/sign-out", { method: "POST" }),
  brains: () => ask(brainsReply, "/brains"),
  // A slug without the contract's shape names no Brain. It is never put in an address.
  brain: async (slug: string) => {
    if (!slugShape.safeParse(slug).success) throw new ApiFailure("not_found", null);
    return ask(brainReply, `/brains/${slug}`);
  },
  newBrain: (body: NewBrain) => ask(newBrainReply, "/brains", { method: "POST", body }),
  // "Bu mu?": the site and the name read, before any Brain is made (R3.1). No model is called.
  // R3.2: the plan line: each depth's questions and cap, and the questions a round would take.
  researchPlan: (slug: string | null) => {
    if (slug !== null && !slugShape.safeParse(slug).success)
      throw new ApiFailure("not_found", null);
    return ask(
      researchPlanReply,
      slug === null ? "/research/plan" : `/research/plan?brain=${slug}`,
    );
  },
  identity: (body: { name?: string; site?: string }) =>
    ask(identityReply, "/identity", { method: "POST", body }),
  // The cursor is only ever one the service sent (LIVE_CURSOR). Anything else asks with none.
  live: (after: string | null) =>
    ask(liveReply, after !== null && LIVE_CURSOR.test(after) ? `/live?after=${after}` : "/live"),
  month: () => ask(monthReply, "/month"),
  // Contract list 7, line 1: "Dünden beri", per Brain the Geçmiş lines since yesterday 00:00 Istanbul. No money.
  sinceYesterday: () => ask(sinceYesterdayReply, "/live/since-yesterday"),
  // Contract list 7, line 2: "Önerilen", the next jobs and their cost. Founders and engineers only (403 otherwise).
  suggestions: () => ask(suggestionsReply, "/suggestions"),
  // Research rounds (C5): start one, and read the newest twenty.
  startResearch: async (slug: string, body: StartResearch) => {
    if (!slugShape.safeParse(slug).success) throw new ApiFailure("not_found", null);
    return ask(taskStarted, `/brains/${slug}/research`, { method: "POST", body });
  },
  rounds: async (slug: string) => {
    if (!slugShape.safeParse(slug).success) throw new ApiFailure("not_found", null);
    return ask(researchReply, `/brains/${slug}/research`);
  },
  // R2.1: one round as it runs, its events after the cursor. Asked every 2 s by the Brain's Map page.
  roundLive: async (slug: string, id: string, after: string | null, stop?: AbortSignal) => {
    if (!slugShape.safeParse(slug).success) throw new ApiFailure("not_found", null);
    const query = after === null ? "" : `?after=${encodeURIComponent(after)}`;
    return ask(
      roundLiveReply,
      `/brains/${slug}/research/${anId(id)}/live${query}`,
      undefined,
      stop,
    );
  },
  // F11.7: a round once, with the questions of its newest pass that nothing closes yet (the cap card's road).
  roundOpen: async (slug: string, id: string) => {
    if (!slugShape.safeParse(slug).success) throw new ApiFailure("not_found", null);
    return ask(roundLiveReply, `/brains/${slug}/research/${anId(id)}/live?open=1`);
  },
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
  // The Map: areas, things, ties and holes. It asks for at most HUBS_PER_AREA things of each
  // area; the server sums the rest (the contract's rest and rest_ties).
  map: async (slug: string) => {
    brainSlug(slug);
    return ask(mapReply, `/brains/${slug}/map?per_area=${HUBS_PER_AREA}`);
  },
  // One topic's facts, compact, for the Map's dots (contract line C2): trust and source, newest
  // first, up to 500 a page. The cursor is only ever one the service sent.
  mapFacts: async (slug: string, id: string, after?: string, stop?: AbortSignal) => {
    brainSlug(slug);
    const tail = after === undefined ? "" : `?after=${cursorOf(after)}`;
    return ask(
      mapFactsReply,
      `/brains/${slug}/map/things/${anId(id)}/facts${tail}`,
      undefined,
      stop,
    );
  },
  // The company card and the phase, for the Brain bar (page 5a, task 1).
  card: async (slug: string) => {
    brainSlug(slug);
    return ask(cardReply, `/brains/${slug}/card`);
  },
  /** F5.8: one field of the card set or removed by a person (founders and engineers); the reply is the whole card. */
  cardField: async (slug: string, body: z.input<typeof cardFieldBody>) => {
    brainSlug(slug);
    return ask(cardFieldReply, `/brains/${slug}/card/field`, { method: "PUT", body });
  },
  /** F7.5: one tag added to the card or removed from it by a person; the reply is the whole card. */
  cardTag: async (slug: string, body: z.input<typeof cardTagBody>) => {
    brainSlug(slug);
    return ask(cardFieldReply, `/brains/${slug}/card/tag`, { method: "PUT", body });
  },
  // The phase gate and its moves, and the two writes (api.md, "Phases"). Only newworker's people see them.
  phase: async (slug: string) => {
    brainSlug(slug);
    return ask(phaseReply, `/brains/${slug}/phase`);
  },
  tick: async (slug: string, body: z.input<typeof tickBody>) => {
    brainSlug(slug);
    return ask(tickReply, `/brains/${slug}/phase/ticks`, { method: "POST", body });
  },
  move: async (slug: string, body: z.input<typeof moveBody>) => {
    brainSlug(slug);
    return ask(moveReply, `/brains/${slug}/phase/move`, { method: "POST", body });
  },
  // The frame's count line: live facts and how many of them are checked.
  counts: async (slug: string) => {
    brainSlug(slug);
    return ask(countsReply, `/brains/${slug}/counts`);
  },
  // What the Brain keeps, against its 50 GB (H2).
  storage: async (slug: string) => {
    brainSlug(slug);
    return ask(storageReply, `/brains/${slug}/storage`);
  },
  // A Brain's own sections (api.md, "A Brain's sections"; 0039): read, change one, take one back to the kind's.
  sections: async (slug: string) => {
    brainSlug(slug);
    return ask(brainSectionsReply, `/brains/${slug}/sections`);
  },
  setSection: async (slug: string, code: string, body: z.input<typeof brainSectionBody>) => {
    brainSlug(slug);
    return ask(brainSectionReply, `/brains/${slug}/sections/${sectionCode(code)}`, {
      method: "PATCH",
      body,
    });
  },
  resetSection: async (slug: string, code: string) => {
    brainSlug(slug);
    return ask(brainSectionReply, `/brains/${slug}/sections/${sectionCode(code)}/reset`, {
      method: "POST",
    });
  },
  // A Brain's life (api.md, "Archive a Brain (C12)"; 0037): Duraklat, Sürdür, Arşivle, Arşivden çıkar.
  life: async (slug: string, move: "pause" | "resume" | "archive" | "unarchive") => {
    brainSlug(slug);
    return ask(archiveReply, `/brains/${slug}/${move}`, { method: "POST" });
  },
  // A Brain's copies (api.md, "A Brain's copies"; plan 3, U2.1): the list, and "Şimdi yedek al". Founders only.
  copies: async (slug: string) => {
    brainSlug(slug);
    return ask(copiesReply, `/brains/${slug}/copies`);
  },
  makeCopy: async (slug: string) => {
    brainSlug(slug);
    return ask(copyMadeReply, `/brains/${slug}/copies`, { method: "POST" });
  },
  // The danger acts (api.md, "The danger acts"; plan 6, S4.1): the numbers, an ask with the Brain's name typed, a
  // second founder's Onayla or Reddet. A copy comes first, so an ask or a confirm may take as long as an upload.
  danger: async (slug: string) => {
    brainSlug(slug);
    return ask(dangerReply, `/brains/${slug}/danger`);
  },
  askDanger: async (slug: string, action: DangerAction, name: string) => {
    brainSlug(slug);
    return ask(dangerRequestReply, `/brains/${slug}/danger`, {
      method: "POST",
      body: { action, name },
      limitMs: UPLOAD_TIME_LIMIT_MS,
    });
  },
  decideDanger: async (slug: string, id: string, step: "confirm" | "cancel") => {
    brainSlug(slug);
    return ask(dangerRequestReply, `/brains/${slug}/danger/${anId(id)}/${step}`, {
      method: "POST",
      limitMs: UPLOAD_TIME_LIMIT_MS,
    });
  },
  // Plan 6, S4.3: any founder stops a Brain's wait before its erase; it goes back to archived.
  stopDeleteWait: async (slug: string) => {
    brainSlug(slug);
    return ask(dangerRequestReply, `/brains/${slug}/delete-wait/cancel`, { method: "POST" });
  },
  // Kurallar (api.md, "Kurallar"): the house (slug null) or one Brain. "theirs": what the customer's person reads.
  rules: async (slug: string | null, view: "ours" | "theirs") => {
    if (slug !== null) brainSlug(slug);
    const path = slug === null ? "/rules" : `/brains/${slug}/rules`;
    return ask(rulesReply, view === "theirs" ? `${path}?gorunum=onlar` : path);
  },
  // "geri al": one of the Brain's own rules goes back to the house's (0058). Answers our fresh read.
  resetRule: async (slug: string, key: string) => {
    brainSlug(slug);
    return ask(rulesReply, `/brains/${slug}/rules/${encodeURIComponent(key)}`, {
      method: "DELETE",
    });
  },
  // A Brain's package and this month's lifts (api.md, "A Brain's package"; 0038). A lift is for founders only.
  package: async (slug: string) => {
    brainSlug(slug);
    return ask(packageReply, `/brains/${slug}/package`);
  },
  lift: async (slug: string, body: z.input<typeof liftBody>) => {
    brainSlug(slug);
    return ask(liftReply, `/brains/${slug}/package/lifts`, { method: "POST", body });
  },
  // Reports (C4) and the Brain's groups. `key` is empty for the whole Brain.
  reports: async (slug: string, scope: "brain" | "group" | "thing", key = "") => {
    brainSlug(slug);
    const tail = key === "" ? "" : `&key=${encodeURIComponent(key)}`;
    return ask(reportsReply, `/brains/${slug}/reports?scope=${scope}${tail}`);
  },
  /** Raporlar (P.1): every whole-Brain report, newest first. A customer's view gets only theirs. */
  reportList: async (slug: string) => {
    brainSlug(slug);
    return ask(reportListReply, `/brains/${slug}/reports`);
  },
  report: async (slug: string, id: string) => {
    brainSlug(slug);
    return ask(reportReply, `/brains/${slug}/reports/${anId(id)}`);
  },
  askReport: async (slug: string, body: { scope: "brain" | "group" | "thing"; key?: string }) => {
    brainSlug(slug);
    return ask(taskStarted, `/brains/${slug}/reports`, { method: "POST", body });
  },
  groups: async (slug: string) => {
    brainSlug(slug);
    return ask(groupsReply, `/brains/${slug}/groups`);
  },
  // The sheets behind a dot, and the fix by hand (C3).
  thing: async (slug: string, id: string) => {
    brainSlug(slug);
    return ask(thingSheet, `/brains/${slug}/things/${anId(id)}`);
  },
  claim: async (slug: string, id: string) => {
    brainSlug(slug);
    return ask(claimSheet, `/brains/${slug}/claims/${anId(id)}`);
  },
  record: async (slug: string, id: string) => {
    brainSlug(slug);
    return ask(recordSheet, `/brains/${slug}/records/${anId(id)}`);
  },
  // The rest of a thing's facts and of a source's text, a page at a time. The cursor is only ever one the service sent.
  thingClaims: async (slug: string, id: string, after: string) => {
    brainSlug(slug);
    return ask(
      thingClaimsReply,
      `/brains/${slug}/things/${anId(id)}/claims?after=${cursorOf(after)}`,
    );
  },
  recordPages: async (slug: string, id: string, after: string) => {
    brainSlug(slug);
    return ask(
      recordPagesReply,
      `/brains/${slug}/records/${anId(id)}/pages?after=${cursorOf(after)}`,
    );
  },
  replaceClaim: async (slug: string, id: string, body: z.input<typeof replaceBody>) => {
    brainSlug(slug);
    return ask(replaceReply, `/brains/${slug}/claims/${anId(id)}/replace`, {
      method: "POST",
      body,
    });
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
  files: async (
    slug: string,
    batch: string,
    after?: string,
    more: { limit?: number; only?: "all" | "waiting" | "problems" } = {},
  ) => {
    brainSlug(slug);
    const next = after === undefined ? "" : `&after=${encodeURIComponent(after)}`;
    const only = more.only === undefined || more.only === "all" ? "" : `&filter=${more.only}`;
    return ask(
      filesReply,
      `/brains/${slug}/files?batch=${anId(batch)}&limit=${more.limit ?? 500}${next}${only}`,
    );
  },
  /** D-F1 (Dosyalar): one folder of the tree, its subfolders and a page of its files. */
  filesTree: async (slug: string, query: Partial<z.input<typeof filesTreeQuery>> = {}) => {
    brainSlug(slug);
    const q = new URLSearchParams();
    for (const [key, value] of Object.entries(query))
      if (value !== undefined && value !== "") q.set(key, String(value));
    const text = q.toString();
    return ask(filesTreeReply, `/brains/${slug}/files/tree${text ? `?${text}` : ""}`);
  },
  // Drops and uploads (F1): a drop's row, its counts, the hashes the Brain has, and a file in parts.
  makeBatch: async (
    slug: string,
    body: { batch_id: string; hint?: string; files?: number; bytes?: number; pages?: number },
  ) => {
    brainSlug(slug);
    return ask(batchReply, `/brains/${slug}/batches`, { method: "POST", body });
  },
  /** F5.4: the things a drop wrote facts about, for Haritada gör. */
  batchThings: async (slug: string, batch: string) => {
    brainSlug(slug);
    return ask(batchThingsReply, `/brains/${slug}/batches/${anId(batch)}/things`);
  },
  batch: async (slug: string, batch: string) => {
    brainSlug(slug);
    return ask(batchRead, `/brains/${slug}/batches/${anId(batch)}`);
  },
  seen: async (slug: string, sha256: string[]) => {
    brainSlug(slug);
    return ask(seenReply, `/brains/${slug}/files/seen`, { method: "POST", body: { sha256 } });
  },
  startUpload: async (
    slug: string,
    body: {
      batch_id: string;
      name: string;
      path: string;
      bytes: number;
      last_modified: number;
      sha256: string;
      /** B10D: this file is a new version of that record. */
      replaces?: string;
    },
  ) => {
    brainSlug(slug);
    return ask(uploadStartReply, `/brains/${slug}/uploads`, { method: "POST", body });
  },
  sendPart: async (slug: string, upload: string, n: number, bytes: Blob) => {
    brainSlug(slug);
    if (!Number.isInteger(n) || n < 1) throw new ApiFailure("bad_request", null);
    return ask(partReply, `/brains/${slug}/uploads/${anId(upload)}/parts/${n}`, {
      method: "PUT",
      raw: bytes,
      limitMs: UPLOAD_TIME_LIMIT_MS,
    });
  },
  getUpload: async (slug: string, upload: string) => {
    brainSlug(slug);
    return ask(uploadGetReply, `/brains/${slug}/uploads/${anId(upload)}`);
  },
  finishUpload: async (slug: string, upload: string) => {
    brainSlug(slug);
    return ask(uploadFinishReply, `/brains/${slug}/uploads/${anId(upload)}/finish`, {
      method: "POST",
      limitMs: UPLOAD_TIME_LIMIT_MS,
    });
  },
  abortUpload: async (slug: string, upload: string, opts: { keepalive?: boolean } = {}) => {
    brainSlug(slug);
    return ask(uploadGetReply, `/brains/${slug}/uploads/${anId(upload)}/abort`, {
      method: "POST",
      ...(opts.keepalive ? { keepalive: true } : {}),
    });
  },
  /** F5.1: what reading a page has cost, measured on the last 30 days of drops (null until 200 pages). */
  uploadRates: async () => ask(uploadRatesReply, "/upload-rates"),
  /** F5.2: the newest drops across the Brains, for SON YÜKLEMELER at the HQ. */
  recentBatches: async (limit: number) =>
    ask(recentBatchesReply, `/batches?limit=${Math.min(10, Math.max(1, Math.round(limit)))}`),
  batches: async (slug: string, limit?: number) => {
    brainSlug(slug);
    const page = limit !== undefined && Number.isInteger(limit) && limit >= 1 && limit <= 50;
    return ask(batchesReply, `/brains/${slug}/batches${page ? `?limit=${limit}` : ""}`);
  },
  mark: async (slug: string, body: z.input<typeof markBody>) => {
    brainSlug(slug);
    return ask(markReply, `/brains/${slug}/marks`, { method: "POST", body });
  },
  undoMark: async (slug: string, markId: string) => {
    brainSlug(slug);
    return ask(markReply, `/brains/${slug}/marks/${anId(markId)}/undo`, { method: "POST" });
  },
  // The switch that holds level 3 text back from models (api.md, "Personal data and the model").
  setHoldLevel3: async (slug: string, on: boolean) => {
    brainSlug(slug);
    return ask(privacyReply, `/brains/${slug}/privacy`, {
      method: "POST",
      body: { hold_level3: on },
    });
  },
  // The left strip's jobs: my open jobs and every open job that waits for a person (api.md, "Jobs").
  jobs: () => ask(jobsReply, "/jobs"),
  // The bottom strip's wait: per worker, what is queued or waits for its money, and since when (api.md, "Jobs").
  // With a Brain (CA2): only that Brain's tasks, and how many of its jobs are stuck.
  queues: (brain?: string) =>
    ask(queuesReply, brain === undefined ? "/queues" : `/queues?brain=${brainSlugOf(brain)}`),
  // A Brain's own teams and their open jobs (CA1, GET /api/brains/:slug/teams).
  brainTeams: async (slug: string) => {
    brainSlug(slug);
    return ask(brainTeamsReply, `/brains/${slug}/teams`);
  },
  // One team's jobs in one Brain, newest first (contract list 6, A2-R2). The page after is asked with the
  // `next` and `next_id` the service sent, never with a moment made here.
  teamJobs: async (slug: string, key: string, page?: { before: string; before_id: string }) => {
    brainSlug(slug);
    if (!TEAM_KEY.test(key)) throw new ApiFailure("not_found", null);
    const q = new URLSearchParams();
    if (page) {
      q.set("before", page.before);
      q.set("before_id", anId(page.before_id));
    }
    const tail = page ? `?${q}` : "";
    return ask(teamJobsReply, `/brains/${slug}/teams/${key}/jobs${tail}`);
  },
  // F3.5: what became of a team's finished work in one Brain, newest first, with the last thirty days' counts.
  // The page after is asked with the `next` and `next_id` the service sent.
  teamOutputs: async (slug: string, key: string, page?: { before: string; before_id: string }) => {
    brainSlug(slug);
    if (!TEAM_KEY.test(key)) throw new ApiFailure("not_found", null);
    const q = new URLSearchParams();
    if (page) {
      q.set("before", page.before);
      q.set("before_id", anId(page.before_id));
    }
    const tail = page ? `?${q}` : "";
    return ask(teamOutputsReply, `/brains/${slug}/teams/${key}/outputs${tail}`);
  },
  // Contract list 7, line 9: one of our teams' jobs in every Brain it works for. Founders and engineers only (403).
  ourTeamJobs: async (key: string, page?: { before: string; before_id: string }) => {
    if (!TEAM_KEY.test(key)) throw new ApiFailure("not_found", null);
    const q = new URLSearchParams();
    if (page) {
      q.set("before", page.before);
      q.set("before_id", anId(page.before_id));
    }
    const tail = page ? `?${q}` : "";
    return ask(teamJobsReply, `/teams/${key}/jobs${tail}`);
  },
  // One task and its log lines, the first 500 (A2.2): a step's own log on the job page.
  taskTrace: (id: string) => ask(taskTrace, `/tasks/${anId(id)}`),
  // A step's agent card in plain fields (contract list 6, A2-R3). The cap comes only to a role that sees money.
  workerCard: (worker: string) => {
    if (!WORKER_KEY.test(worker)) throw new ApiFailure("not_found", null);
    return ask(agentCardReply, `/workers/${worker}/card`);
  },
  // "Tekrar dene" on a stuck job (CA3): its held steps go back in line.
  retryJob: (id: string) => ask(jobRetryReply, `/jobs/${anId(id)}/retry`, { method: "POST" }),
  // One job with its steps and notes (api.md, "Jobs").
  job: (id: string) => ask(jobReply, `/jobs/${anId(id)}`),
  // A note on a running job: kept and shown where it was given.
  noteJob: (id: string, body: string) =>
    ask(jobNoteReply, `/jobs/${anId(id)}/notes`, { method: "POST", body: { body } }),
  // "İşi bitir": the job stops at its steps' edge; what it made is kept.
  endJob: (id: string) => ask(jobEndReply, `/jobs/${anId(id)}/end`, { method: "POST" }),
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
  decide: (id: string, body: z.input<typeof decideBody>, opts: { keepalive?: boolean } = {}) =>
    ask(decideReply, `/queue/${anId(id)}/decide`, {
      method: "POST",
      body,
      ...(opts.keepalive ? { keepalive: true } : {}),
    }),
  // Contract line E4: the questions of one file (the decision window) and "Hepsini onayla" for the file.
  fileAsk: (recordId: string) => ask(fileAskReply, `/queue/file/${anId(recordId)}`),
  decideFile: (recordId: string, opts: { keepalive?: boolean } = {}) =>
    ask(fileDecideReply, `/queue/file/${anId(recordId)}/decide`, {
      method: "POST",
      body: {},
      ...(opts.keepalive ? { keepalive: true } : {}),
    }),
  clashGroup: async (slug: string, id: string) => {
    brainSlug(slug);
    return ask(clashGroupReply, `/brains/${slug}/clash-groups/${anId(id)}`);
  },
  clashItems: async (slug: string, id: string, after?: string) => {
    brainSlug(slug);
    const q = after === undefined ? "" : `?after=${encodeURIComponent(after)}`;
    return ask(clashItemsReply, `/brains/${slug}/clash-groups/${anId(id)}/items${q}`);
  },
  decideGroup: async (
    slug: string,
    id: string,
    body: z.input<typeof clashDecideBody>,
    opts: { keepalive?: boolean } = {},
  ) => {
    brainSlug(slug);
    return ask(clashDecideReply, `/brains/${slug}/clash-groups/${anId(id)}/decide`, {
      method: "POST",
      body,
      ...(opts.keepalive ? { keepalive: true } : {}),
    });
  },
  // Geçmiş (plan 4, G.2): one Brain's log, or the HQ's (slug null), with the view's filters.
  history: async (slug: string | null, view: HistoryView) => {
    if (slug !== null) brainSlug(slug);
    const base = slug === null ? "/history" : `/brains/${slug}/history`;
    return ask(historyReply, `${base}?${historySearch(view)}`);
  },
  historySteps: async (slug: string | null, job: string) => {
    if (slug !== null) brainSlug(slug);
    const base = slug === null ? "/history" : `/brains/${slug}/history`;
    return ask(historyStepsReply, `${base}/jobs/${anId(job)}`);
  },
  // Change sets and the file actions (B10): the Düzeltici's proposals, approve, dismiss, undo, Kaldır.
  changes: async (
    slug: string,
    which: { state?: string; before?: string; limit?: number } = {},
  ) => {
    brainSlug(slug);
    const q = new URLSearchParams();
    if (which.state !== undefined) q.set("state", which.state);
    if (which.before !== undefined) q.set("before", which.before);
    if (which.limit !== undefined) q.set("limit", String(which.limit));
    return ask(changesReply, `/brains/${slug}/changes?${q}`);
  },
  change: async (slug: string, id: string) => {
    brainSlug(slug);
    return ask(changeRead, `/brains/${slug}/changes/${anId(id)}`);
  },
  changeLines: async (slug: string, id: string, after = 0, limit = 200) => {
    brainSlug(slug);
    return ask(
      changeLinesReply,
      `/brains/${slug}/changes/${anId(id)}/lines?after=${Math.max(0, Math.trunc(after))}&limit=${Math.trunc(limit)}`,
    );
  },
  approveChange: async (slug: string, id: string) => {
    brainSlug(slug);
    return ask(changeStarted, `/brains/${slug}/changes/${anId(id)}/approve`, { method: "POST" });
  },
  dismissChange: async (slug: string, id: string) => {
    brainSlug(slug);
    return ask(changeDismissReply, `/brains/${slug}/changes/${anId(id)}/dismiss`, {
      method: "POST",
    });
  },
  /** The two things an "Aynı mı?" card named, for its Geçmiş line (T8-5c); id is the card. */
  merge: async (slug: string, itemId: string) => {
    brainSlug(slug);
    return ask(mergeRead, `/brains/${slug}/merges/${anId(itemId)}`);
  },
  /** Geri al on a merge made with "Aynı" on an "Aynı mı?" card (T8-5c); id is the card. */
  undoMerge: async (slug: string, itemId: string) => {
    brainSlug(slug);
    return ask(mergeUndoReply, `/brains/${slug}/merges/${anId(itemId)}/undo`, { method: "POST" });
  },
  undoChange: async (slug: string, id: string) => {
    brainSlug(slug);
    return ask(changeStarted, `/brains/${slug}/changes/${anId(id)}/undo`, { method: "POST" });
  },
  removeFile: async (slug: string, recordId: string) => {
    brainSlug(slug);
    return ask(removeReply, `/brains/${slug}/files/${anId(recordId)}/remove`, { method: "POST" });
  },
  resortFile: async (slug: string, recordId: string, body: z.input<typeof resortBody>) => {
    brainSlug(slug);
    return ask(changeStarted, `/brains/${slug}/files/${anId(recordId)}/resort`, {
      method: "POST",
      body,
    });
  },
  proposeChange: async (slug: string, body: z.input<typeof changesBody>) => {
    brainSlug(slug);
    return ask(changeStarted, `/brains/${slug}/changes`, { method: "POST", body });
  },
  // The share link (C11): make one for a frozen room edition (the code comes back once), and five days more.
  makeLink: async (slug: string, body: z.input<typeof linkBody>) => {
    brainSlug(slug);
    return ask(linkReply, `/brains/${slug}/links`, { method: "POST", body });
  },
  extendLink: async (id: string) =>
    ask(extendReply, `/links/${anId(id)}/extend`, { method: "POST" }),
  /** A Brain's share links, newest first (F3.2). */
  /** F5.6: the Brain's last five openings across its links, newest first (Kim ne gördü). */
  linksSeen: async (slug: string) => {
    brainSlug(slug);
    return ask(linksSeenReply, `/brains/${slug}/links/seen`);
  },
  links: async (slug: string) => {
    brainSlug(slug);
    return ask(linksReply, `/brains/${slug}/links`);
  },
  /** Closes a link for good. */
  revokeLink: async (id: string) =>
    ask(revokeReply, `/links/${anId(id)}/revoke`, { method: "POST" }),
};

/** A slug without the contract's shape names no Brain, and is never put in an address. */
export function brainSlug(slug: string): void {
  if (!slugShape.safeParse(slug).success) throw new ApiFailure("not_found", null);
}

/** A section letter goes into an address only when it is one capital. */
function sectionCode(code: string): string {
  if (!/^[A-Z]$/.test(code)) throw new ApiFailure("not_found", null);
  return code;
}

/** A cursor goes into an address only when it has the shape of one the service sends. */
function cursorOf(after: string): string {
  if (!OPAQUE_CURSOR.test(after)) throw new ApiFailure("bad_request", null);
  return after;
}

/** An id goes into an address only when it is one. */
export function anId(id: string): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw new ApiFailure("not_found", null);
  }
  return id;
}

/** One view of Geçmiş: the filters and the page, as the address keeps them. */
export type HistoryView = {
  kinds?: readonly string[];
  who?: string;
  from?: string;
  to?: string;
  q?: string;
  page?: number;
};

/** The view as the service's query: only what is set, in a fixed order. */
export function historySearch(view: HistoryView, csv = false): string {
  const q = new URLSearchParams();
  if (view.kinds && view.kinds.length > 0) q.set("kinds", view.kinds.join(","));
  if (view.who) q.set("who", view.who);
  if (view.from) q.set("from", view.from);
  if (view.to) q.set("to", view.to);
  if (view.q) q.set("q", view.q);
  if (csv) q.set("format", "csv");
  else if (view.page && view.page > 1) q.set("page", String(view.page));
  return q.toString();
}
