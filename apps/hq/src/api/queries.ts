// What the screen keeps of the access service's answers, and when it asks again.

import type { CardReply } from "@hq/contracts";
import {
  infiniteQueryOptions,
  MutationCache,
  QueryCache,
  QueryClient,
  type QueryKey,
  queryOptions,
  type UseQueryOptions,
  useQuery,
} from "@tanstack/react-query";
import { useRef } from "react";
import type { MapReply } from "../map/types.js";
import { api, type FailureCode, failureCode, type QueueFilter } from "./client.js";

export const meQuery = queryOptions({ queryKey: ["me"], queryFn: api.me });
export const brainsQuery = queryOptions({ queryKey: ["brains"], queryFn: api.brains });
/** The month's money for the top bar. Live asks it again when it sees a new step. */
export const monthQuery = queryOptions({ queryKey: ["month"], queryFn: api.month });
/** Bugün's "Dünden beri" (contract list 7, line 1), asked again every minute while Bugün is open. */
export const sinceYesterdayQuery = queryOptions({
  queryKey: ["live", "since-yesterday"],
  queryFn: api.sinceYesterday,
  refetchInterval: 60_000,
  retry: false,
});
/** Bugün's "Önerilen" (contract list 7, line 2). A 403 (not a money role) leaves the section out. */
export const suggestionsQuery = queryOptions({
  queryKey: ["suggestions"],
  queryFn: api.suggestions,
  retry: false,
});
/** R3.2: the plan line's read, for a Brain or for a company not made yet (null). */
export const researchPlanQuery = (slug: string | null) =>
  queryOptions({
    queryKey: ["research-plan", slug],
    queryFn: () => api.researchPlan(slug),
  });
/** The teams and what each holds now (C6). Absent until the route is built: readers leave the numbers out. */
export const teamsQuery = queryOptions({ queryKey: ["teams"], queryFn: api.teams });
/** The left strip's jobs (GET /api/jobs), asked again every 15 s while the page is open. */
export const jobsQuery = queryOptions({
  queryKey: ["jobs"],
  queryFn: api.jobs,
  refetchInterval: 15_000,
});
/** One job and its steps (GET /api/jobs/:id), asked again every 5 s while it is open. */
export const jobQuery = (id: string) =>
  queryOptions({
    queryKey: ["jobs", id],
    queryFn: () => api.job(id),
    refetchInterval: (q) => {
      const state = q.state.data?.job.state;
      return state === "done" || state === "failed" || state === "stopped" ? false : 5_000;
    },
  });
/** The bottom strip's wait per worker (GET /api/queues), asked again every 15 s like the jobs. */
export const queuesQuery = queryOptions({
  queryKey: ["queues"],
  queryFn: () => api.queues(),
  refetchInterval: 15_000,
});
/** One Brain's wait and stuck count (GET /api/queues?brain=, CA2), asked again every 15 s. */
export const brainQueuesQuery = (slug: string) =>
  queryOptions({
    queryKey: ["queues", slug],
    queryFn: () => api.queues(slug),
    refetchInterval: 15_000,
  });
/** A Brain's own teams and their open jobs (GET /api/brains/:slug/teams, CA1). */
export const brainTeamsQuery = (slug: string) =>
  queryOptions({
    queryKey: ["brains", slug, "teams"],
    queryFn: () => api.brainTeams(slug),
    // What waits for the person moves while Ekipler is open: asked again like the jobs.
    refetchInterval: 15_000,
  });
/**
 * One team's jobs in one Brain (contract list 6, A2-R2), a page at a time, newest first. Under ["jobs"], so a
 * decision or a start that refreshes the jobs refreshes these too.
 */
export const teamJobsQuery = (slug: string, key: string) =>
  infiniteQueryOptions({
    queryKey: ["jobs", "team", slug, key],
    queryFn: ({ pageParam }) => api.teamJobs(slug, key, pageParam ?? undefined),
    initialPageParam: null as { before: string; before_id: string } | null,
    getNextPageParam: (last) =>
      last.next && last.next_id ? { before: last.next, before_id: last.next_id } : null,
    refetchInterval: 15_000,
  });
/** F3.5: what became of a team's finished work in one Brain, newest first, paged (the first page holds the counts). */
export const teamOutputsQuery = (slug: string, key: string) =>
  infiniteQueryOptions({
    queryKey: ["jobs", "team-outputs", slug, key],
    queryFn: ({ pageParam }) => api.teamOutputs(slug, key, pageParam ?? undefined),
    initialPageParam: null as { before: string; before_id: string } | null,
    getNextPageParam: (last) =>
      last.next && last.next_id ? { before: last.next, before_id: last.next_id } : null,
    refetchInterval: 30_000,
  });
/** Contract list 7, line 9: one of our teams' jobs in every Brain, newest first, paged. Founders and engineers only. */
export const ourTeamJobsQuery = (key: string) =>
  infiniteQueryOptions({
    queryKey: ["jobs", "team", "*", key],
    queryFn: ({ pageParam }) => api.ourTeamJobs(key, pageParam ?? undefined),
    initialPageParam: null as { before: string; before_id: string } | null,
    getNextPageParam: (last) =>
      last.next && last.next_id ? { before: last.next, before_id: last.next_id } : null,
    refetchInterval: 30_000,
    retry: false,
  });
/** One step's log (GET /api/tasks/:id), read when the person opens the step on the job page. */
export const taskTraceQuery = (id: string) =>
  queryOptions({ queryKey: ["tasks", id], queryFn: () => api.taskTrace(id) });
/** A step's agent card (contract list 6, A2-R3). A card changes rarely: asked once a page. */
export const workerCardQuery = (worker: string) =>
  queryOptions({
    queryKey: ["workers", worker, "card"],
    queryFn: () => api.workerCard(worker),
    staleTime: 5 * 60_000,
  });
export const brainQuery = (slug: string) =>
  queryOptions({ queryKey: ["brains", slug], queryFn: () => api.brain(slug) });

/**
 * The Map of one Brain: GET /api/brains/:slug/map. Development and tests read an invented answer
 * of the same shape (map/sample.ts) until the route is merged; a production build never holds it.
 */
export const mapQuery = (slug: string) =>
  queryOptions({
    queryKey: ["brains", slug, "map"],
    queryFn: async (): Promise<MapReply> => {
      // The condition is written this way so the build drops the import() with it.
      if (import.meta.env.DEV) {
        const sample = await import("../map/sample.js");
        return { ...sample.sampleMap, brain: { ...sample.sampleMap.brain, slug } };
      }
      return api.map(slug);
    },
  });
/**
 * The company card and phase of one Brain: GET /api/brains/:slug/card. Development and tests read an
 * invented card (frame/sampleCard.ts) until the route is merged and cards are filled; a production
 * build never holds it.
 */
export const cardQuery = (slug: string, name: string) =>
  queryOptions({
    queryKey: ["brains", slug, "card"],
    queryFn: async (): Promise<CardReply> => {
      if (import.meta.env.DEV) {
        const sample = await import("../frame/sampleCard.js");
        return { phase: null, card: sample.sampleCard(name) };
      }
      return api.card(slug);
    },
  });

/** The phase gate of one company Brain, with its ticks and moves: GET /api/brains/:slug/phase. Read from the service in development too. */
export const phaseQuery = (slug: string) =>
  queryOptions({ queryKey: ["brains", slug, "phase"], queryFn: () => api.phase(slug) });

/** What the Brain keeps: GET /api/brains/:slug/storage. Asked again each time the Ekle panel opens. */
/** A Brain's copies (plan 3, U2.1): founders only, read when the danger zone's Kopyala level is open. */
export const dangerQuery = (slug: string) =>
  queryOptions({
    queryKey: ["brains", slug, "danger"],
    queryFn: () => api.danger(slug),
    staleTime: 0,
  });

export const copiesQuery = (slug: string) =>
  queryOptions({
    queryKey: ["brains", slug, "copies"],
    queryFn: () => api.copies(slug),
    staleTime: 0,
  });

export const storageQuery = (slug: string) =>
  queryOptions({
    queryKey: ["brains", slug, "storage"],
    queryFn: () => api.storage(slug),
    staleTime: 0,
  });

/** A Brain's own sections, laid over its kind's (GET /api/brains/:slug/sections; Ayarlar, Alanlar). */
export const sectionsQuery = (slug: string) =>
  queryOptions({ queryKey: ["brains", slug, "sections"], queryFn: () => api.sections(slug) });

/** Kurallar: the house (null) or one Brain, as we read it or as its customer's person does. */
export const rulesQuery = (slug: string | null, view: "ours" | "theirs") =>
  queryOptions({
    // Under the Brain's key, so a change to its package (Ayarlar) asks Sınırlar again.
    queryKey: slug === null ? ["rules", view] : ["brains", slug, "rules", view],
    queryFn: () => api.rules(slug, view),
  });

/** A Brain's package, storage in force and this month's lifts (GET /api/brains/:slug/package; Ayarlar). */
export const packageQuery = (slug: string) =>
  queryOptions({ queryKey: ["brains", slug, "package"], queryFn: () => api.package(slug) });

/** The Brain's newest research rounds (C5), at most 20. */
export const roundsQuery = (slug: string) =>
  queryOptions({ queryKey: ["brains", slug, "research"], queryFn: () => api.rounds(slug) });

/** F11.7: one research round with its open questions, for the road of a cap card. Asked once; no 2 s loop. */
export const roundOpenQuery = (slug: string, id: string) =>
  queryOptions({
    queryKey: ["brains", slug, "research", id, "open"],
    queryFn: () => api.roundOpen(slug, id),
  });

export const useBrainMap = (slug: string) => useAsked(mapQuery(slug));

/**
 * The door: open until any call says "not signed in". It is never asked of the access service.
 * The gate shows the sign-in screen the moment it shuts. A full page load opens it again.
 */
export const doorQuery = queryOptions({
  queryKey: ["door"],
  queryFn: () => true,
  initialData: true,
  staleTime: Number.POSITIVE_INFINITY,
});

export function makeQueryClient(): QueryClient {
  // One place for queries and mutations: whoever is told "not signed in" shuts the door.
  const onError = (error: unknown) => {
    if (failureCode(error) === "not_signed_in") client.setQueryData(doorQuery.queryKey, false);
  };
  const client: QueryClient = new QueryClient({
    defaultOptions: {
      // A failure is shown with "Try again". The screen does not retry behind the person's back.
      // "always": a call is tried without a network too, so the page can say "You are offline."
      queries: {
        retry: false,
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        refetchOnReconnect: true,
        networkMode: "always",
      },
      mutations: { retry: false, networkMode: "always" },
    },
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
  });
  return client;
}

/** The sheets behind a dot (C3). Refetched with the rest of the Brain after a fix (key ["brains", slug]). */
export const thingQuery = (slug: string, id: string) =>
  queryOptions({ queryKey: ["brains", slug, "thing", id], queryFn: () => api.thing(slug, id) });
export const claimQuery = (slug: string, id: string) =>
  queryOptions({ queryKey: ["brains", slug, "claim", id], queryFn: () => api.claim(slug, id) });
export const recordQuery = (slug: string, id: string) =>
  queryOptions({ queryKey: ["brains", slug, "record", id], queryFn: () => api.record(slug, id) });

/** Reports and groups (C4). */
export const reportsQuery = (slug: string, scope: "brain" | "group" | "thing", key = "") =>
  queryOptions({
    queryKey: ["brains", slug, "reports", scope, key],
    queryFn: () => api.reports(slug, scope, key),
  });
/** A Brain's share links (F3.2): newest first, at most 20. */
/** F5.6: Kim ne gördü, the last five openings across a Brain's links. */
export const linksSeenQuery = (slug: string) =>
  queryOptions({ queryKey: ["brains", slug, "links", "seen"], queryFn: () => api.linksSeen(slug) });
export const linksQuery = (slug: string) =>
  queryOptions({ queryKey: ["brains", slug, "links"], queryFn: () => api.links(slug) });
/** The view is in the key: what Biz saw never stands on the screen in Onlar, not even while Onlar's list comes. */
export const reportListQuery = (slug: string, view: "our" | "their") =>
  queryOptions({
    queryKey: ["brains", slug, "reports", "list", view],
    queryFn: () => api.reportList(slug),
  });
export const reportQuery = (slug: string, id: string, view: "our" | "their" = "our") =>
  queryOptions({
    queryKey: ["brains", slug, "report", id, view],
    queryFn: () => api.report(slug, id),
  });
export const groupsQuery = (slug: string) =>
  queryOptions({ queryKey: ["brains", slug, "groups"], queryFn: () => api.groups(slug) });

/** One question to the access service, as a page needs it. */
export type Asked<T> = {
  /** The last good answer. It stays while a later ask fails. */
  data: T | undefined;
  /** Why the last ask failed. It stays while the page asks again, so "Try again" stays put. */
  code: FailureCode | null;
  asking: boolean;
  again: () => void;
};

export function useAsked<T, K extends QueryKey>(
  options: UseQueryOptions<T, Error, T, K>,
): Asked<T> {
  const query = useQuery(options);
  const key = JSON.stringify(options.queryKey);
  const failed = useRef<{ key: string; code: FailureCode | null }>({ key, code: null });
  if (failed.current.key !== key) failed.current = { key, code: null };
  if (query.isError) failed.current.code = failureCode(query.error);
  else if (query.isSuccess) failed.current.code = null;
  return {
    data: query.data,
    code: failed.current.code,
    asking: query.isFetching,
    again: () => void query.refetch(),
  };
}

/** Bekleyen: the open items (C7). One page; the screen asks for the next with `before` and `before_id`. */
export const queueQuery = (which: QueueFilter = {}) =>
  queryOptions({ queryKey: ["queue", which], queryFn: () => api.queue(which) });
/** One clash group and its first ten lines. */
export const clashGroupQuery = (slug: string, id: string) =>
  queryOptions({ queryKey: ["queue", "group", slug, id], queryFn: () => api.clashGroup(slug, id) });

/** Contract line E4: the open questions of one file, for the decision window. */
export const fileAskQuery = (recordId: string) =>
  queryOptions({
    queryKey: ["queue", "file", recordId],
    queryFn: () => api.fileAsk(recordId),
    retry: false,
  });

/** One drop: its counts, whether it is at rest, and its summary (GET batches/:id). */
export const batchQuery = (slug: string, id: string) =>
  queryOptions({ queryKey: ["brains", slug, "batch", id], queryFn: () => api.batch(slug, id) });
/** The Brain's last drops, newest first. */
export const batchesQuery = (slug: string, limit = 5) =>
  queryOptions({
    queryKey: ["brains", slug, "batches", limit],
    queryFn: () => api.batches(slug, limit),
  });

/** F5.2: the newest drops across the Brains (SON YÜKLEMELER at the HQ). */
export const recentBatchesQuery = (limit = 3) =>
  queryOptions({ queryKey: ["batches", "recent", limit], queryFn: () => api.recentBatches(limit) });

/** F5.1: the measured rates of reading a page, for Ekle's "yaklaşık" foot. They move slowly: asked once an hour. */
export const uploadRatesQuery = queryOptions({
  queryKey: ["upload-rates"],
  queryFn: () => api.uploadRates(),
  staleTime: 60 * 60_000,
});

/** The change sets of a Brain, newest first (B10). */
export const changesQuery = (
  slug: string,
  want: { state?: string; before?: string; limit?: number } = {},
) =>
  queryOptions({
    queryKey: ["changes", slug, want],
    queryFn: () => api.changes(slug, want),
  });
/** One change set: its counts by action and its first ten lines. */
export const changeQuery = (slug: string, id: string) =>
  queryOptions({ queryKey: ["changes", slug, "set", id], queryFn: () => api.change(slug, id) });
