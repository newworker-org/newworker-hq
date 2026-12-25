// What templates and a new customer ask. They stand beside all customers, so their calls name none.
//
//   GET  /api/customers/templates     the newest template of every product, and whose plan stands on which version
//   POST /api/customers/templates     its next version

import {
  type HubTemplates,
  type hubTemplateBody,
  hubTemplateReply,
  hubTemplates,
} from "@hq/contracts";
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import { ApiFailure, ask } from "../../../api/client.js";
import { sayFailure } from "../../api.js";

export type Template = HubTemplates["templates"][number];

export const templatesQuery = queryOptions({
  queryKey: ["templates"],
  queryFn: ({ signal }) => ask(hubTemplates, "/customers/templates", undefined, signal),
});

export function useSaveTemplate() {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: (body: z.input<typeof hubTemplateBody>) =>
      ask(hubTemplateReply, "/customers/templates", { method: "POST", body }),
    // Also after a refusal: the page may be behind.
    onSettled: () => queries.invalidateQueries({ queryKey: templatesQuery.queryKey }),
  });
}

/** The service's own word for a refusal, or null. */
export const wordOf = (error: unknown): string | null =>
  error instanceof ApiFailure ? (error.said?.error ?? null) : null;
export { sayFailure };
