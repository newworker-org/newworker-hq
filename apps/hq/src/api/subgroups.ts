// Alt gruplar in Ayarlar, Alanlar (build plan 6, task S6.1): the calls of services/access/src/routes/subgroups.ts.
// Our people only; not in FACE. The shapes live here until the coordinator moves them into packages/contracts.

import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { anId, ask, brainSlug } from "./client.js";

export const subgroupCounts = z.object({
  line: z.object({ value: z.number().int(), house: z.number().int(), own: z.boolean() }),
  sections: z.array(
    z.object({ code: z.string(), subgroups: z.number().int(), candidates: z.number().int() }),
  ),
});
export type SubgroupCounts = z.infer<typeof subgroupCounts>;

export const subgroupItem = z.object({
  id: z.guid(),
  name: z.string(),
  kind: z.string(),
  signs: z.number().int(),
  by_hand: z.boolean(),
  keyed: z.boolean(),
  form: z.string().nullable(),
  at: z.string(),
});
export type SubgroupItem = z.infer<typeof subgroupItem>;

export const sectionSubgroups = z.object({
  code: z.string(),
  line: z.number().int(),
  subgroups: z.array(subgroupItem),
  candidates: z.object({ total: z.number().int(), items: z.array(subgroupItem) }),
});
export type SectionSubgroups = z.infer<typeof sectionSubgroups>;

const merged = z.object({ match_id: z.guid(), kept: z.guid(), merged: z.guid() });
const undone = z.object({ undone: z.literal(true), match_id: z.guid() });
const named = z.object({ id: z.guid(), name: z.string() });
const made = z.object({ id: z.guid() });

/** A section letter goes into an address only when it is one capital. */
const letter = (code: string) => {
  if (!/^[A-Z]$/.test(code)) throw new Error("not a section letter");
  return code;
};

export const subgroupsApi = {
  counts: async (slug: string) => {
    brainSlug(slug);
    return ask(subgroupCounts, `/brains/${slug}/subgroups`);
  },
  section: async (slug: string, code: string) => {
    brainSlug(slug);
    return ask(sectionSubgroups, `/brains/${slug}/subgroups/${letter(code)}`);
  },
  setLine: async (slug: string, value: number) => {
    brainSlug(slug);
    return ask(subgroupCounts, `/brains/${slug}/subgroups/line`, {
      method: "PUT",
      body: { value },
    });
  },
  resetLine: async (slug: string) => {
    brainSlug(slug);
    return ask(subgroupCounts, `/brains/${slug}/subgroups/line`, { method: "DELETE" });
  },
  merge: async (slug: string, a: string, b: string) => {
    brainSlug(slug);
    return ask(merged, `/brains/${slug}/subgroups/merge`, {
      method: "POST",
      body: { a: anId(a), b: anId(b) },
    });
  },
  undoMerge: async (slug: string, matchId: string) => {
    brainSlug(slug);
    return ask(undone, `/brains/${slug}/subgroups/merges/${anId(matchId)}/undo`, {
      method: "POST",
    });
  },
  rename: async (slug: string, id: string, name: string) => {
    brainSlug(slug);
    return ask(named, `/brains/${slug}/subgroups/things/${anId(id)}/name`, {
      method: "POST",
      body: { name },
    });
  },
  make: async (slug: string, id: string) => {
    brainSlug(slug);
    return ask(made, `/brains/${slug}/subgroups/things/${anId(id)}/make`, { method: "POST" });
  },
};

/** Each section's counts at the line in force. Under the Brain's key, so a change in Alanlar asks again. */
export const subgroupCountsQuery = (slug: string) =>
  queryOptions({
    queryKey: ["brains", slug, "subgroups"],
    queryFn: () => subgroupsApi.counts(slug),
  });

/** One section's subgroups and candidates. */
export const sectionSubgroupsQuery = (slug: string, code: string) =>
  queryOptions({
    queryKey: ["brains", slug, "subgroups", code],
    queryFn: () => subgroupsApi.section(slug, code),
  });
