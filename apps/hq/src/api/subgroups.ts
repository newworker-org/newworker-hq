// Alt gruplar in Ayarlar, Alanlar (build plan 6, task S6.1): the calls of services/access/src/routes/subgroups.ts.
// Our people only; not in FACE. The shapes are in packages/contracts (api.md, "Alt gruplar").

import {
  type SubgroupItem as Item,
  mergeUndoReply,
  type SectionSubgroupsReply,
  type SubgroupCountsReply,
  sectionSubgroupsReply,
  subgroupCountsReply,
  subgroupMakeReply,
  subgroupMergeReply,
  subgroupNameReply,
} from "@hq/contracts";
import { queryOptions } from "@tanstack/react-query";
import { anId, ask, brainSlug } from "./client.js";

export type SubgroupCounts = SubgroupCountsReply;
export type SubgroupItem = Item;
export type SectionSubgroups = SectionSubgroupsReply;

/** A section letter goes into an address only when it is one capital. */
const letter = (code: string) => {
  if (!/^[A-Z]$/.test(code)) throw new Error("not a section letter");
  return code;
};

export const subgroupsApi = {
  counts: async (slug: string) => {
    brainSlug(slug);
    return ask(subgroupCountsReply, `/brains/${slug}/subgroups`);
  },
  section: async (slug: string, code: string) => {
    brainSlug(slug);
    return ask(sectionSubgroupsReply, `/brains/${slug}/subgroups/${letter(code)}`);
  },
  setLine: async (slug: string, value: number) => {
    brainSlug(slug);
    return ask(subgroupCountsReply, `/brains/${slug}/subgroups/line`, {
      method: "PUT",
      body: { value },
    });
  },
  resetLine: async (slug: string) => {
    brainSlug(slug);
    return ask(subgroupCountsReply, `/brains/${slug}/subgroups/line`, { method: "DELETE" });
  },
  merge: async (slug: string, a: string, b: string) => {
    brainSlug(slug);
    return ask(subgroupMergeReply, `/brains/${slug}/subgroups/merge`, {
      method: "POST",
      body: { a: anId(a), b: anId(b) },
    });
  },
  undoMerge: async (slug: string, matchId: string) => {
    brainSlug(slug);
    return ask(mergeUndoReply, `/brains/${slug}/subgroups/merges/${anId(matchId)}/undo`, {
      method: "POST",
    });
  },
  rename: async (slug: string, id: string, name: string) => {
    brainSlug(slug);
    return ask(subgroupNameReply, `/brains/${slug}/subgroups/things/${anId(id)}/name`, {
      method: "POST",
      body: { name },
    });
  },
  make: async (slug: string, id: string) => {
    brainSlug(slug);
    return ask(subgroupMakeReply, `/brains/${slug}/subgroups/things/${anId(id)}/make`, {
      method: "POST",
    });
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
