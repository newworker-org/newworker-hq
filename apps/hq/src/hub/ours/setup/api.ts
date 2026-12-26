// What templates and a new customer ask. They stand beside all customers, so their calls name none.
//
//   GET  /api/customers/templates     the newest template of every product, and whose plan stands on which version
//   POST /api/customers/templates     its next version
//   POST /api/customers/plan          the days a plan would have. Writes nothing
//   POST /api/customers               a new customer with its whole plan, nobody invited

import {
  type HubTemplates,
  type hubNewCustomerBody,
  hubNewCustomerReply,
  type hubPlanBody,
  hubPlanReply,
  type hubTemplateBody,
  hubTemplateReply,
  hubTemplates,
} from "@hq/contracts";
import { keepPreviousData, queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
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

/** What the plan would be. While another one is worked out the last one stands. */
export const planQuery = (body: z.input<typeof hubPlanBody> | null) =>
  queryOptions({
    queryKey: ["new-plan", body],
    queryFn: ({ signal }) =>
      ask(hubPlanReply, "/customers/plan", { method: "POST", body: body ?? {} }, signal),
    enabled: body !== null,
    placeholderData: keepPreviousData,
  });

export function useMakeCustomer() {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: (body: z.input<typeof hubNewCustomerBody>) =>
      ask(hubNewCustomerReply, "/customers", { method: "POST", body }),
    // A template may have changed under the plan that was seen.
    onError: () => {
      queries.invalidateQueries({ queryKey: templatesQuery.queryKey });
      queries.invalidateQueries({ queryKey: ["new-plan"] });
    },
  });
}

/** The service's own word for a refusal, or null. */
export const wordOf = (error: unknown): string | null =>
  error instanceof ApiFailure ? (error.said?.error ?? null) : null;
export { sayFailure };
