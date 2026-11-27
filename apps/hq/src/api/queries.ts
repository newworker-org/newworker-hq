// What the screen keeps of the access service's answers, and when it asks again.

import {
  MutationCache,
  QueryCache,
  QueryClient,
  type QueryKey,
  queryOptions,
  type UseQueryOptions,
  useQuery,
} from "@tanstack/react-query";
import { useRef } from "react";
import { api, type FailureCode, failureCode } from "./client.js";

export const meQuery = queryOptions({ queryKey: ["me"], queryFn: api.me });
export const brainsQuery = queryOptions({ queryKey: ["brains"], queryFn: api.brains });
/** The month's money for the top bar. Live asks it again when it sees a new step. */
export const monthQuery = queryOptions({ queryKey: ["month"], queryFn: api.month });
export const brainQuery = (slug: string) =>
  queryOptions({ queryKey: ["brains", slug], queryFn: () => api.brain(slug) });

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
