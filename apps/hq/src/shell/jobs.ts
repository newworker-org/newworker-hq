// My jobs on the left strip (work area, designs/work-area.md parts 3 and 9 point 4), from GET /api/jobs:
// my open jobs and every open job that waits for a person. At most five tiles, in the order stuck,
// waiting for me, running, finished; the rest fold into "+N". Work an agent started by itself enters
// only when it waits for a person.
//
// Stuck: an open job that has not moved (`at.since`) for STUCK_MINUTES. The read only tells the truth
// and says the limit per step belongs in config; no such config value exists yet (designs/work-area.md
// part 5: "no number is proposed before the loop is timed"), so this one number stands in until it does.
// Finished: the read sends open jobs only today, so a finished tile appears only if a reply carries one.

import type { jobLine } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import type { z } from "zod";
import { jobsQuery } from "../api/queries.js";

export type JobLine = z.infer<typeof jobLine>;
export type TileState = "stuck" | "person" | "running" | "done";

/** The stand-in limit for "Takıldı", until config holds one per step. */
export const STUCK_MINUTES = 10;
/** The most job tiles the strip shows; the rest are "+N". */
export const MAX_TILES = 5;
/** A finished job leaves after a day. */
const DAY_MS = 24 * 60 * 60 * 1000;

const ORDER: Record<TileState, number> = { stuck: 0, person: 1, running: 2, done: 3 };

/** Minutes since the job last moved, for an open job; null for an ended one. */
export function minutesStill(job: JobLine, now: number): number | null {
  if (!job.at) return null;
  return Math.max(0, Math.floor((now - Date.parse(job.at.since)) / 60_000));
}

export function tileState(job: JobLine, now: number): TileState {
  if (job.state === "person") return "person";
  if (job.state === "done" || job.state === "failed" || job.state === "stopped") return "done";
  const still = minutesStill(job, now);
  return still !== null && still >= STUCK_MINUTES ? "stuck" : "running";
}

export type Tile = { job: JobLine; state: TileState; minutes: number | null };

/** The tiles in their order, at most five, and how many more fold into "+N". */
export function jobTiles(
  jobs: readonly JobLine[],
  now: number,
  opened: ReadonlySet<string> = new Set(),
  me?: string,
): { tiles: Tile[]; more: number } {
  const all = jobs
    // Mine, and any job that waits for a person. Work an agent started by itself enters only then.
    .filter(
      (job) =>
        job.state === "person" ||
        (job.started_by !== null && (me === undefined || job.started_by.id === me)),
    )
    .map((job) => ({ job, state: tileState(job, now), minutes: minutesStill(job, now) }))
    // A finished tile leaves once opened, or after a day.
    .filter(
      (t) =>
        t.state !== "done" ||
        (!opened.has(t.job.id) && now - Date.parse(t.job.ended_at ?? t.job.started_at) < DAY_MS),
    )
    .sort(
      (a, b) =>
        ORDER[a.state] - ORDER[b.state] ||
        Date.parse(b.job.started_at) - Date.parse(a.job.started_at),
    );
  return { tiles: all.slice(0, MAX_TILES), more: Math.max(0, all.length - MAX_TILES) };
}

/** The strip's jobs, read every 15 s. Undefined until the read answers; a failed read draws no tiles. */
export function useJobs(): readonly JobLine[] | undefined {
  return useQuery(jobsQuery).data?.jobs;
}
