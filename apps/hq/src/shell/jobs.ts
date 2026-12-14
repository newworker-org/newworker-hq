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
import { useQueries, useQuery } from "@tanstack/react-query";
import type { z } from "zod";
import { api } from "../api/client.js";
import { jobsQuery, meQuery, teamsQuery } from "../api/queries.js";
import { age } from "../waiting/words.js";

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
  // Queued is waiting its turn, not stuck.
  if (job.state === "queued") return "running";
  const still = minutesStill(job, now);
  return still !== null && still >= STUCK_MINUTES ? "stuck" : "running";
}

/**
 * What a queued job not yet taken says: what it waits for, and since when ("Sırada · 3 sa bekliyor").
 * Why it waits is not in any read: the loop's working hours and its next start are in no field of
 * GET /api/jobs or /api/queues, so the screen cannot say "08:00'de başlar" (reported to the lead).
 * Nothing pretends to move: no count, no bar.
 */
export function queuedLine(since: string, now: number): string {
  const waited = age(since, new Date(now));
  return waited === "şimdi" ? "Sırada · yeni girdi" : `Sırada · ${waited} bekliyor`;
}

/** A queued research round's line, where its head already says "Sırada": "3 sa bekliyor". */
export function waitedLine(since: string, now: number): string {
  const waited = age(since, new Date(now));
  return waited === "şimdi" ? "yeni girdi" : `${waited} bekliyor`;
}

/** When a job joined the line: its last move, else its start. */
export const queuedSince = (job: JobLine): string => job.at?.since ?? job.started_at;

/** What a job is, in a word, by its kind. */
export const KIND_WORD: Record<JobLine["kind"], string> = {
  research: "Araştırma",
  move: "Aşama",
  manual: "Elle iş",
  intake: "Okuma",
  ask: "Soru",
  test: "Deneme",
  summary: "Özet",
  check: "Kontrol",
  match: "Eşleştirme",
  exam: "Sınav",
  upload: "Ekle",
};

/**
 * What a job is about, when the read says (contract list 7, line 8): a research round's company, a meeting's or a
 * file's title. Null for a drop (its files are named apart) and when the read names nothing, or a customer's face
 * dropped a subject of ours.
 */
export function subjectWord(job: JobLine): string | null {
  const s = job.subject;
  if (!s || s.kind === "drop") return null;
  const name = s.name?.trim();
  return name ? name : null;
}

/** A drop's files: from its counts, else from its subject ("Ekle · 3 dosya"). */
function dropWord(job: JobLine): string | null {
  if (job.kind !== "upload") return null;
  const files = job.upload?.files ?? (job.subject?.kind === "drop" ? job.subject.files : null);
  return files == null ? null : `Ekle · ${files} dosya`;
}

/**
 * Line 1 of a tile: the job, then what it is about, then its Brain: "Araştırma · Örnek Kimya" (a round's company is its
 * Brain), "Özet · Örnek görüşme · Örnek Gıda", "Ekle · 3 dosya · Örnek Gıda".
 */
export function jobName(job: JobLine): string {
  const what = dropWord(job) ?? KIND_WORD[job.kind];
  const about = subjectWord(job);
  // A round's company is its Brain, said better; a meeting or a file keeps its Brain beside it.
  const parts = [what, about, job.subject?.kind === "company" && about ? null : job.brain?.name];
  return parts.filter(Boolean).join(" · ");
}

/**
 * A tile's name. Inside the job's own Brain the Brain's name adds nothing: the tile names what differs
 * (a research round's depth, a meeting's or a file's title). Elsewhere it is jobName.
 */
export function tileName(job: JobLine, scope: string | null, depth?: string): string {
  if (scope === null || job.brain?.slug !== scope) return jobName(job);
  const drop = dropWord(job);
  if (drop) return drop;
  // A round's company is the Brain itself: its depth says more.
  const about = job.subject?.kind === "company" ? null : subjectWord(job);
  if (about) return `${KIND_WORD[job.kind]} · ${about}`;
  return depth ? `${KIND_WORD[job.kind]} · ${depth}` : KIND_WORD[job.kind];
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
    // Mine; and work an agent started by itself, only when it waits for a person. Someone else's job
    // waiting for them is theirs.
    .filter((job) =>
      job.started_by === null
        ? job.state === "person"
        : me === undefined || job.started_by.id === me,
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
        // The longest stuck first.
        (b.minutes ?? 0) * Number(b.state === "stuck") -
          (a.minutes ?? 0) * Number(a.state === "stuck") ||
        Date.parse(b.job.started_at) - Date.parse(a.job.started_at),
    );
  return { tiles: all.slice(0, MAX_TILES), more: Math.max(0, all.length - MAX_TILES) };
}

/** The strip's jobs, read every 15 s. Undefined until the read answers; a failed read draws no tiles. */
export function useJobs(): readonly JobLine[] | undefined {
  return useQuery(jobsQuery).data?.jobs;
}

/** The states of a job that has not ended. */
const OPEN_STATES: ReadonlySet<JobLine["state"]> = new Set(["queued", "running", "person"]);
/** Roles that may read our teams' jobs in every Brain (GET /api/teams/:key/jobs, contract list 7, line 9). */
const ALL_ROLES: ReadonlySet<string> = new Set(["founder", "engineer"]);

/**
 * Every open job İşler can name, so "Hepsi" lists what the bottom strip counts (his word of 14 Dec: the strip says
 * jobs run, its panel showed none). GET /api/jobs gives only my jobs and those waiting for a person; a research
 * round or a reading started by the loop is in neither. So for a founder or an engineer the newest jobs of each of
 * our teams in every Brain are read too, and their open ones joined in, once each. Asked again every 15 s.
 */
export function useOpenJobs(): readonly JobLine[] | undefined {
  const mine = useJobs();
  const role = useQuery(meQuery).data?.person.role;
  const wide = role !== undefined && ALL_ROLES.has(role);
  const teams = useQuery({ ...teamsQuery, enabled: wide }).data?.teams;
  const reads = useQueries({
    queries: (wide ? (teams ?? []) : []).map((t) => ({
      queryKey: ["jobs", "our-team", t.key],
      queryFn: () => api.ourTeamJobs(t.key),
      refetchInterval: 15_000,
      retry: false,
    })),
  });
  if (mine === undefined) return undefined;
  const seen = new Set(mine.map((j) => j.id));
  const more: JobLine[] = [];
  for (const r of reads)
    for (const j of r.data?.jobs ?? [])
      if (OPEN_STATES.has(j.state) && !seen.has(j.id)) {
        seen.add(j.id);
        more.push(j);
      }
  if (more.length === 0) return mine;
  return [...mine, ...more].sort(
    (a, b) => Date.parse(b.started_at) - Date.parse(a.started_at) || b.id.localeCompare(a.id),
  );
}
