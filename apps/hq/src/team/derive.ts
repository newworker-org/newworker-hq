// The road of a team and the job in hand, worked out from what the reads give (sitting 1, B5). Pure: the
// window only draws what these return.

import type { brainTeamLine, teamOutput } from "@hq/contracts";
import type { z } from "zod";
import { jobWord } from "../places/Job.js";
import { type JobLine, subjectWord, tileName } from "../shell/jobs.js";
import { workerWord } from "../ui/words.js";
import { STEPS } from "../upload/steps.js";
import { tw } from "./words.js";

export type TeamLine = z.infer<typeof brainTeamLine>;
export type TeamOutput = z.infer<typeof teamOutput>;
export type RoadNode = {
  name: string;
  state: "done" | "on" | "wait" | "todo";
  /** The one sentence under the node at work. */
  sub: string | null;
};
export type Road = { nodes: RoadNode[]; gate: boolean };

/** Where the Beyin ekibi's workers stand on its four steps: Geldi, Okundu, Ayrıldı, Anlaşıldı. */
const BEYIN_AT: Record<string, number> = {
  parser: 1,
  reader: 1,
  sorter: 2,
  checker: 3,
  matcher: 3,
};

/** Open jobs: the newest one is the job in hand. */
export const isOpen = (job: JobLine) =>
  job.state === "queued" || job.state === "running" || job.state === "person";

/** The index of the step a job is at, or -1 when it is at none. */
export function stepAt(team: Pick<TeamLine, "key" | "steps">, job: JobLine | null): number {
  if (!job?.at) return -1;
  if (team.key === "beyin") return BEYIN_AT[job.at.worker] ?? 0;
  return (team.steps ?? []).findIndex((s) => s.worker === job.at?.worker);
}

export function roadOf(
  team: Pick<TeamLine, "key" | "steps">,
  job: JobLine | null,
  now: number,
): Road {
  const names =
    team.key === "beyin" ? [...STEPS] : (team.steps ?? []).map((s) => workerWord(s.worker));
  const gate = team.key !== "beyin" && (team.steps ?? []).some((s) => s.gate);
  const at = stepAt(team, job);
  const nodes = names.map((name, k): RoadNode => {
    if (job && at === k)
      return {
        name,
        state: job.state === "person" ? "wait" : "on",
        sub: jobWord(job, now),
      };
    return { name, state: job && k < at ? "done" : "todo", sub: null };
  });
  return { nodes, gate };
}

export type NowCard = {
  id: string;
  name: string;
  who: string;
  /** "1/4 adım": null when the job is at no step the road knows. */
  step: string | null;
  /** Where it is on the road and how long the road is, for the thin bar; null when `step` is. */
  bar: { at: number; of: number } | null;
  /** Null for a role that sees no money. */
  cost: string | null;
  waiting: boolean;
};

export function cardOf(
  team: Pick<TeamLine, "key" | "steps">,
  job: JobLine,
  slug: string,
  dollars: (usd: number) => string,
): NowCard {
  const at = stepAt(team, job);
  const of = team.key === "beyin" ? STEPS.length : (team.steps ?? []).length;
  const whom = subjectWord(job) ?? job.brain?.name ?? null;
  return {
    id: job.id,
    name: tileName(job, slug),
    who: whom ? tw.forWhom(whom) : "",
    step: at >= 0 && of > 0 ? tw.stepOf(at + 1, of) : null,
    bar: at >= 0 && of > 0 ? { at: at + 1, of } : null,
    cost: job.cost_usd === null ? null : dollars(job.cost_usd) || null,
    waiting: job.state === "person",
  };
}

/** The state word after the title. A paused team wins, then a job that runs, else ready. */
export function stateOf(team: Pick<TeamLine, "paused">, jobs: readonly JobLine[]): string {
  if (team.paused) return tw.paused;
  if (jobs.some((j) => j.state === "running")) return tw.working;
  return jobs.some((j) => j.state === "person") ? tw.asks : tw.ready;
}

/** Where an output opens, as the app opens what a job made today (places/Job.tsx, Result). */
export function outputTarget(
  slug: string,
  o: { job_id: string; result: { kind: "batch" | "report" | "output"; id: string } | null },
):
  | { to: "/brains/$slug/uploads/$batch"; params: { slug: string; batch: string } }
  | { to: "/brains/$slug/reports"; params: { slug: string }; search: { baski: string } }
  | { to: "/jobs/$id"; params: { id: string } } {
  if (o.result?.kind === "batch")
    return { to: "/brains/$slug/uploads/$batch", params: { slug, batch: o.result.id } };
  if (o.result?.kind === "report")
    return { to: "/brains/$slug/reports", params: { slug }, search: { baski: o.result.id } };
  return { to: "/jobs/$id", params: { id: o.job_id } };
}
