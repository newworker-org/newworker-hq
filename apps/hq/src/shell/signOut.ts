// Signing out: end the HQ session, then go where the access service says.

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client.js";
import { doorQuery } from "../api/queries.js";

/** A full page load to another address. In its own object so a test can watch it. */
export const browser = {
  go(address: string) {
    window.location.assign(address);
  },
};

/**
 * In production "next" is Cloudflare's own sign-out address, because Cloudflare keeps a session
 * too. Without a "next" the door shuts and the sign-in screen shows.
 * A failure stays on the result as "isError": the caller says "Sign out did not work."
 */
export function useSignOut() {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: api.signOut,
    onSuccess: ({ next }) => {
      if (next) browser.go(next);
      else queries.setQueryData(doorQuery.queryKey, false);
    },
  });
}
