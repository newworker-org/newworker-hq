// What the screen keeps of the access service's answers, and when it asks again.

import { QueryCache, QueryClient, queryOptions } from "@tanstack/react-query";
import { api, failureCode } from "./client.js";

export const meQuery = queryOptions({ queryKey: ["me"], queryFn: api.me });
export const brainsQuery = queryOptions({ queryKey: ["brains"], queryFn: api.brains });
export const brainQuery = (slug: string) =>
  queryOptions({ queryKey: ["brains", slug], queryFn: () => api.brain(slug) });

export function makeQueryClient(): QueryClient {
  const client: QueryClient = new QueryClient({
    // A failure is shown with "Try again". The screen does not retry behind the person's back.
    defaultOptions: {
      queries: { retry: false, staleTime: 30_000, refetchOnWindowFocus: false },
      mutations: { retry: false },
    },
    queryCache: new QueryCache({
      // The session ended while the page was open: ask who is there, which shows the sign-in screen.
      onError: (error, query) => {
        if (failureCode(error) === "not_signed_in" && query.queryKey[0] !== "me") {
          void client.invalidateQueries({ queryKey: meQuery.queryKey });
        }
      },
    }),
  });
  return client;
}
