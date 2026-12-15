// The road of a cap card (sitting 2, "Sınır"): the job's steps with their counts, the step it stopped at lit, and
// for a research round "Tur 3 / 3" and the questions left open. Pure: the window only draws what this returns.
// (The view is CapRoad.tsx.) Task F11.7 serves the reads: `cap.job` on the line, GET jobs/:id, GET research/:id/live?open=1.

import type { brainTeamLine, jobView, roundLiveReply } from "@hq/contracts";
import type { z } from "zod";
import { workerWord } from "../ui/words.js";

type Live = z.infer<typeof roundLiveReply>;
type Team = Pick<z.infer<typeof brainTeamLine>, "key" | "steps">;
type Job = z.infer<typeof jobView>;

export type CapStep = { name: string; count: string | null };
export type CapRoad = {
  steps: CapStep[];
  /** The step it stopped at, or -1 when the road cannot tell. */
  at: number;
  /** "Tur 3 / 3" for a research round; null otherwise. */
  pass: string | null;
  /** The questions left open, a research round only. */
  open: string[];
};

/** The worker of a research round's first task: its road is read from the round, not from the job's steps. */
export const ROUND_WORKER = "research-plan";

const n = (x: number) => x.toLocaleString("tr-TR");

/** A research round's four steps: Ara, Oku, Yaz, Denetle (Liste stands with Ara, Birleştir with Yaz). */
const ROUND_AT: Record<string, number> = {
  list: 0,
  search: 0,
  read: 1,
  write: 2,
  merge: 2,
  check: 3,
};

/** "12 geçti · 3 atıldı": what Denetle did; null before it judged anything, or from a server that does not say. */
function checkCount(c: Live["round"]["counts"]): string | null {
  const passed = c.passed ?? 0;
  const thrown = c.thrown ?? 0;
  if (c.passed === undefined && c.thrown === undefined) return null;
  if (passed + thrown === 0) return null;
  return thrown > 0 ? `${n(passed)} geçti · ${n(thrown)} atıldı` : `${n(passed)} geçti`;
}

export function roundRoad(live: Live): CapRoad {
  const r = live.round;
  const c = r.counts;
  const steps: CapStep[] = [
    { name: "Ara", count: `${n(c.sites)} site` },
    { name: "Oku", count: `${n(c.pages)} sayfa` },
    { name: "Yaz", count: `${n(c.facts)} bilgi` },
    { name: "Denetle", count: checkCount(c) },
  ];
  // A round that waits on its cap runs no step: it stopped after the last step that left something behind.
  const at =
    r.step !== null
      ? (ROUND_AT[r.step] ?? -1)
      : c.facts > 0
        ? 2
        : c.pages > 0
          ? 1
          : c.sites > 0
            ? 0
            : -1;
  const pass = r.pass > 0 && r.passes > 0 ? `Tur ${r.pass} / ${r.passes}` : null;
  return { steps, at, pass, open: (live.open_questions ?? []).map((q) => q.text) };
}

/**
 * A team's job: the team's steps in file order, each with what the job's steps of that worker wrote (today the facts,
 * "bilgi"), the step that waits lit. Null when the team has no steps.
 */
export function teamRoad(team: Team, job: Job): CapRoad | null {
  const steps = team.steps ?? [];
  if (steps.length === 0) return null;
  const waiting = job.steps.find((s) => s.state === "waiting" && s.wait_reason === "cap");
  const worker = waiting?.worker ?? job.at?.worker ?? null;
  return {
    steps: steps.map((s) => {
      const mine = job.steps.filter((j) => j.worker === s.worker && j.last?.count !== undefined);
      const total = mine.reduce((sum, j) => sum + (j.last?.count ?? 0), 0);
      const unit = mine[0]?.last?.unit;
      return {
        name: s.name?.trim() || workerWord(s.worker),
        count: mine.length > 0 && unit ? `${n(total)} ${unit}` : null,
      };
    }),
    at: worker === null ? -1 : steps.findIndex((s) => s.worker === worker),
    pass: null,
    open: [],
  };
}
