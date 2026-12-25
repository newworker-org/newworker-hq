// What a run leaves behind when its words are gone: how each way of searching went, and which questions lost an answer
// because it could not be shown on its page. Numbers, and keys of the team's file. Pure.

import type { StepSaid } from "../data/customer/index.js";
import { same } from "./answers.js";
import { RESEARCH } from "./steps.js";
import type { Said, Tally, Way } from "./talk.js";

export function tallyOf(
  steps: readonly StepSaid[],
  claims: readonly { address: string | null; holds: boolean }[],
): Tally {
  const none = () => ({ made: 0, found: 0, opened: 0, held: 0 });
  const searches: Tally["searches"] = { our_sites: none(), web: none() };
  const left: Tally["left"] = {};
  const by = new Map<string, Way>();
  const opened = new Set<string>();
  for (const s of steps) {
    const said = (s.message ?? {}) as Said;
    for (const { question } of said.left ?? []) left[question] = (left[question] ?? 0) + 1;
    if (s.talk !== RESEARCH) continue;
    if (said.where) {
      searches[said.where].made += 1;
      searches[said.where].found += said.found ?? 0;
      for (const address of Object.values(said.knows ?? {})) {
        const page = same(address);
        if (page !== null && !by.has(page)) by.set(page, said.where);
      }
    }
    const page = said.page ? same(said.page.address) : null;
    const way = page === null ? undefined : by.get(page);
    if (page === null || way === undefined || opened.has(page)) continue;
    if (said.page?.opened !== "content" && said.page?.opened !== "part") continue;
    opened.add(page);
    searches[way].opened += 1;
  }
  for (const c of claims) {
    const way = c.holds && c.address !== null ? by.get(same(c.address) ?? "") : undefined;
    if (way) searches[way].held += 1;
  }
  return { searches, left };
}
