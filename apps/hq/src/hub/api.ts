// What the hub asks the access service, and what it sends. The shapes are the contract's (@hq/contracts, hub.ts); every
// answer is checked against them. All paths stand under the customer's own door, /api/c, and never name the customer: the
// service knows them from the sign-in. Our side asks the same through a door of its own, which names them (place.ts).
//
//   GET  /api/c/hub/frame              who I am, my company, my sides
//   GET  /api/c/hub/home               the main page: what waits, the plan, the next meeting, the hours, the news
//   GET  /api/c/hub/plan               every product with its stages, and the tasks of both sides
//   GET  /api/c/hub/meetings           the list
//   GET  /api/c/hub/meetings/<no>      one meeting whole
//   GET  /api/c/hub/meetings/search    a word or a decision in the shared notes (?q=)
//   GET  /api/c/hub/stages/<no>        one stage whole
//   GET  /api/c/hub/people             the people of both sides
//   GET  /api/c/hub/calendar           whether I have a private calendar address
//   GET  /api/c/hub/requests           the list, and how soon we answer
//   GET  /api/c/hub/requests/<no>      one request whole
//   GET  /api/c/hub/documents          the papers, the guides, and files that belong to nothing else
//   GET  /api/c/hub/results            the agreed measures, and the hours they give back
//   GET  /api/c/hub/files/<no>         a file, always as a download
//   PUT  /api/c/hub/files/<id>         the bytes of a file that add_file has told of
//   POST /api/c/hub/acts/<act>         one thing a customer can do (HUB_ACTS): its body and its answer
//
// A refusal is { error: "<word>" } with the words of HUB_COMMON_REFUSALS and HUB_ACTS.

import {
  HUB_ACTS,
  HUB_COMMON_REFUSALS,
  type HubAct,
  type HubRefusal,
  hubCalendar,
  hubDocuments,
  hubFileSent,
  hubMeetingSearch,
  hubRequest,
  hubRequests,
  hubResults,
} from "@hq/contracts";
import {
  type QueryClient,
  type QueryKey,
  queryOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import type { z } from "zod";
import { ApiFailure, ask } from "../api/client.js";
import { place } from "./place.js";
import { W } from "./words.js";

const KEY = "hub";
const hub = (path: string) => `${place().api}/${path}`;
export const frameQuery = queryOptions({
  queryKey: [KEY, "frame"],
  queryFn: ({ signal }) => ask(place().shapes.frame, hub("frame"), undefined, signal),
});
export const homeQuery = queryOptions({
  queryKey: [KEY, "home"],
  queryFn: ({ signal }) => ask(place().shapes.home, hub("home"), undefined, signal),
});
export const planQuery = queryOptions({
  queryKey: [KEY, "plan"],
  queryFn: ({ signal }) => ask(place().shapes.plan, hub("plan"), undefined, signal),
});
export const meetingsQuery = queryOptions({
  queryKey: [KEY, "meetings"],
  queryFn: ({ signal }) => ask(place().shapes.meetings, hub("meetings"), undefined, signal),
});
export const meetingQuery = (no: number) =>
  queryOptions({
    queryKey: [KEY, "meeting", no],
    queryFn: ({ signal }) => ask(place().shapes.meeting, hub(`meetings/${no}`), undefined, signal),
  });
export const calendarQuery = queryOptions({
  queryKey: [KEY, "calendar"],
  queryFn: ({ signal }) => ask(hubCalendar, hub("calendar"), undefined, signal),
});
export const searchQuery = (words: string) =>
  queryOptions({
    queryKey: [KEY, "search", words],
    queryFn: ({ signal }) =>
      ask(
        hubMeetingSearch,
        hub(`meetings/search?q=${encodeURIComponent(words)}`),
        undefined,
        signal,
      ),
  });
export const stageQuery = (no: number) =>
  queryOptions({
    queryKey: [KEY, "stage", no],
    queryFn: ({ signal }) => ask(place().shapes.stage, hub(`stages/${no}`), undefined, signal),
  });
export const peopleQuery = queryOptions({
  queryKey: [KEY, "people"],
  queryFn: ({ signal }) => ask(place().shapes.people, hub("people"), undefined, signal),
});
export const requestsQuery = queryOptions({
  queryKey: [KEY, "requests"],
  queryFn: ({ signal }) => ask(hubRequests, hub("requests"), undefined, signal),
});
export const documentsQuery = queryOptions({
  queryKey: [KEY, "documents"],
  queryFn: ({ signal }) => ask(hubDocuments, hub("documents"), undefined, signal),
});
export const resultsQuery = queryOptions({
  queryKey: [KEY, "results"],
  queryFn: ({ signal }) => ask(hubResults, hub("results"), undefined, signal),
});
export const requestQuery = (no: number) =>
  queryOptions({
    queryKey: [KEY, "request", no],
    queryFn: ({ signal }) => ask(hubRequest, hub(`requests/${no}`), undefined, signal),
  });

/** Everything of the hub is read again. */
export const readAgain = (queries: QueryClient) =>
  queries.invalidateQueries({ queryKey: [KEY] as QueryKey });

/** Where a file is opened from: the browser saves it, the page stays. */
export const fileHref = (no: number) => `${place().files}${no}`;

export type ActBody<A extends HubAct> = z.input<(typeof HUB_ACTS)[A]["body"]>;
type ActAnswer<A extends HubAct> = z.output<(typeof HUB_ACTS)[A]["answer"]>;

/**
 * What a part does once its act is taken: at once, or when the pages have been read again. Both run even if the part has
 * gone meanwhile, because the new state took its button away.
 */
type Then<Answer> = {
  taken?: (answer: Answer) => void;
  read?: () => void;
};

/** Sends one act of the customer. */
export const useAct = <A extends HubAct>(act: A) =>
  useWrite((body: ActBody<A>) =>
    ask(HUB_ACTS[act].answer as unknown as z.ZodType<ActAnswer<A>>, hub(`acts/${act}`), {
      method: "POST",
      body: HUB_ACTS[act].body.parse(body),
    }),
  );

/** Sends one thing. After it, and after a refusal (the page may be behind), everything of the hub is read again. */
export function useWrite<Body, Answer>(send: (body: Body) => Promise<Answer>) {
  const queries = useQueryClient();
  const mutation = useMutation({
    mutationFn: ({ body }: { body: Body; then: Then<Answer> }) => send(body),
    onSuccess: async (answer, { then }) => {
      then.taken?.(answer);
      await readAgain(queries);
      then.read?.();
    },
    onError: (error) => {
      const refused = error instanceof ApiFailure && error.said?.error !== undefined;
      if (refused || !["offline", "no_answer"].includes(codeOf(error))) void readAgain(queries);
    },
  });
  const { mutate, status, submittedAt } = mutation;
  const going = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new sending starts it anew.
  useEffect(() => {
    going.current = status === "pending";
  }, [status, submittedAt]);
  /** Pressed twice, it is sent once: the second press comes before the button can say that it works. */
  const once = (body: Body, then: Then<Answer> = {}) => {
    if (going.current) return;
    going.current = true;
    mutate({ body, then });
  };
  return { ...mutation, mutate: once };
}

/** "not_allowed" is said to one of us who may not open a customer (hub-ours.ts). */
export type HubCode = HubRefusal | "offline" | "no_answer" | "not_allowed";
const KNOWN = new Set<string>([
  ...HUB_COMMON_REFUSALS,
  ...Object.values(HUB_ACTS).flatMap((act) => [...act.refusals]),
  "offline",
  "not_allowed",
]);
/** What we show was changed by somebody else a moment ago. */
const BEHIND = new Set<HubCode>(["already_answered", "already_done", "meeting_over"]);

/** The one word for what went wrong. A word this page does not know is "no_answer". */
export function codeOf(error: unknown): HubCode {
  if (!(error instanceof ApiFailure)) return "no_answer";
  const word = error.said?.error ?? error.code;
  return KNOWN.has(word) ? (word as HubCode) : "no_answer";
}

export const sayFailure = (error: unknown) => sayCode(codeOf(error));
export function sayCode(code: HubCode): string {
  if (BEHIND.has(code)) return W.changed;
  if (code === "not_found") return W.gone;
  if (code === "not_yours") return W.notYours;
  if (code === "not_signed_in") return W.signedOut;
  if (code === "not_open" || code === "not_allowed") return W.notOpen;
  if (code === "offline") return W.offline;
  if (code === "too_many") return W.tooMany;
  if (code === "too_large") return W.tooLarge;
  if (code === "type_not_taken") return W.typeNotTaken;
  return W.failed;
}

/** A large file on a slow line takes long. A line that has stopped is not waited for beyond this. */
const FILE_LIMIT_MS = 30 * 60_000;
/** The bytes of a file. fetch cannot say how far they are, so this one call is an XMLHttpRequest. */
export const putFile = (id: string, file: Blob, onPart: (part: number) => void) =>
  new Promise<number>((resolve, reject) => {
    const call = new XMLHttpRequest();
    const lost = () =>
      reject(new ApiFailure(navigator.onLine === false ? "offline" : "no_answer", null));
    call.open("PUT", `${place().files}${id}`);
    call.timeout = FILE_LIMIT_MS;
    call.upload.onprogress = (event) => {
      if (event.lengthComputable) onPart(event.loaded / event.total);
    };
    call.onerror = lost;
    call.onabort = lost;
    call.ontimeout = lost;
    call.onload = () => {
      let said: unknown;
      try {
        said = JSON.parse(call.responseText);
      } catch {
        said = undefined;
      }
      const sent = hubFileSent.safeParse(said);
      if (call.status >= 200 && call.status < 300 && sent.success) return resolve(sent.data.no);
      if (call.status === 401) return reject(new ApiFailure("not_signed_in", 401));
      const { error } = (said ?? {}) as { error?: unknown };
      const word = typeof error === "string" ? { error } : undefined;
      reject(new ApiFailure("no_answer", call.status, undefined, word));
    };
    call.send(file);
  });
