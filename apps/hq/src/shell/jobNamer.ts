// One name for one job wherever it shows (the design thread's word on PR 296): inside the job's own
// Brain a tile, the strip's news line and Sorunlar name what differs (a research round's depth, from
// that Brain's rounds); at the HQ and in another Brain the Brain's name stays (jobs.ts, tileName).

import { useQuery } from "@tanstack/react-query";
import { useLocation } from "@tanstack/react-router";
import { meQuery, roundsQuery } from "../api/queries.js";
import { scopeSlug } from "../frame/scope.js";
import { DEPTHS } from "../research/words.js";
import { type JobLine, tileName } from "./jobs.js";

export function useJobNamer(jobs: readonly JobLine[] | undefined): (job: JobLine) => string {
  const own = useQuery(meQuery).data?.own_brain?.slug;
  const path = useLocation({ select: (l) => l.pathname });
  const scope = scopeSlug(path, own);
  const rounds = useQuery({
    ...roundsQuery(scope ?? ""),
    enabled: scope !== null && (jobs?.some((j) => j.kind === "research") ?? false),
  }).data?.rounds;
  return (job) => {
    const depth = rounds?.find((r) => r.task_id === job.id)?.depth;
    return tileName(job, scope, depth ? DEPTHS[depth].word : undefined);
  };
}
