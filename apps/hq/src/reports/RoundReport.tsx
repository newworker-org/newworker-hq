// The first report opens by itself at a round's end (plan 1, task R5.1), over whatever page is open.
//
// The frame watches my open research rounds in the jobs read (GET /api/jobs, every 15 s). When one leaves it, or ends
// done, the round's Brain is asked for its rounds every WATCH_MS until the round's close names its report
// (`close.report_id`, contract PR 4): then that report's window opens (Raporlar's openReport), with its number and kind
// from Raporlar's list. A round that failed or was stopped, a close that ended with no report (too few facts), or
// GIVE_UP_MS with none, opens nothing: Raporlar still lists what was written. Ids only; nothing is kept past the tab.

import type { BrainCard } from "@hq/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { brainQuery, reportListQuery, roundsQuery } from "../api/queries.js";
import { type JobLine, useJobs } from "../shell/jobs.js";
import { openReport } from "./Raporlar.js";

/** How often a round that ended asks whether its report is written. */
export const WATCH_MS = 5_000;
/** The close waits for the round and the writer takes minutes; after this long nothing opens. */
export const GIVE_UP_MS = 30 * 60_000;
/** The worker of a research round's root task (services/access/src/data/rounds.ts, ROUND_WORKER). */
const ROUND_WORKER = "research-plan";
const OPEN = new Set(["queued", "running", "waiting", "person"]);
const ENDED_BADLY = new Set(["failed", "stopped"]);

type Watched = { id: string; slug: string; since: number };

/** The rounds to watch, from the jobs read: those seen open that left it or ended done. */
export function endedRounds(
  jobs: readonly JobLine[],
  open: Map<string, string>,
  me: string | undefined,
): { ended: { id: string; slug: string }[]; open: Map<string, string> } {
  const next = new Map<string, string>();
  const ended: { id: string; slug: string }[] = [];
  const byId = new Map(jobs.map((j) => [j.id, j]));
  // Only my own rounds: the read also lists another person's job while it waits for a person.
  for (const j of jobs)
    if (
      j.worker === ROUND_WORKER &&
      j.brain &&
      OPEN.has(j.state) &&
      me !== undefined &&
      j.started_by?.id === me
    )
      next.set(j.id, j.brain.slug);
  for (const [id, slug] of open) {
    if (next.has(id)) continue;
    const now = byId.get(id);
    if (now && ENDED_BADLY.has(now.state)) continue;
    ended.push({ id, slug });
  }
  return { ended, open: next };
}

export function RoundReport({ me }: { me: string | undefined }) {
  const jobs = useJobs();
  const open = useRef(new Map<string, string>());
  const [watched, setWatched] = useState<Watched[]>([]);
  useEffect(() => {
    if (!jobs) return;
    const { ended, open: next } = endedRounds(jobs, open.current, me);
    open.current = next;
    if (ended.length === 0) return;
    const since = Date.now();
    setWatched((was) => [
      ...was,
      ...ended.filter((e) => !was.some((w) => w.id === e.id)).map((e) => ({ ...e, since })),
    ]);
  }, [jobs, me]);
  const done = (id: string) => setWatched((was) => was.filter((w) => w.id !== id));
  return (
    <>
      {watched.map((w) => (
        <Watch key={w.id} round={w} onDone={() => done(w.id)} />
      ))}
    </>
  );
}

function Watch({ round, onDone }: { round: Watched; onDone: () => void }) {
  const queries = useQueryClient();
  const rounds = useQuery({ ...roundsQuery(round.slug), refetchInterval: WATCH_MS }).data?.rounds;
  const finished = useRef(false);
  const mine = rounds?.find((r) => r.task_id === round.id);
  const reportId = mine?.close?.report_id ?? null;
  const closeState = mine?.close?.state;
  // The time limit runs on its own clock: a poll that brings the same reply draws nothing new.
  const left = useRef(onDone);
  left.current = onDone;
  useEffect(() => {
    const t = setTimeout(
      () => {
        if (finished.current) return;
        finished.current = true;
        left.current();
      },
      Math.max(0, GIVE_UP_MS - (Date.now() - round.since)),
    );
    return () => clearTimeout(t);
  }, [round.since]);
  useEffect(() => {
    if (finished.current) return;
    const stop = () => {
      finished.current = true;
      onDone();
    };
    if (rounds === undefined) return;
    // Not in the newest rounds any more, or it did not end done: there is no report of this round to open.
    if (!mine || (!OPEN.has(mine.state) && mine.state !== "done")) return stop();
    if (reportId === null) {
      if (closeState && !OPEN.has(closeState)) stop();
      return;
    }
    finished.current = true;
    void (async () => {
      try {
        const [list, brain] = await Promise.all([
          queries.fetchQuery({ ...reportListQuery(round.slug, "our"), staleTime: 0 }),
          queries.fetchQuery(brainQuery(round.slug)),
        ]);
        const line = list.reports.find((r) => r.id === reportId);
        if (line)
          openReport({
            slug: round.slug,
            brain: brain.brain as BrainCard,
            line,
            made: list.made,
          });
      } catch {
        // Not read: Raporlar still lists it.
      }
      onDone();
    })();
  }, [rounds, mine, reportId, closeState, round, queries, onDone]);
  return null;
}
