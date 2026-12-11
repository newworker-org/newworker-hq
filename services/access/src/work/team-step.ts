// The loop's side of the team runner (plan 2, task A3.1). A step of a job whose team has `runner: true` in
// config/teams.yaml does not start the next step by its events: when it ends, the runner (./team-runner.ts) names the
// next step from the file, and this starts it. A gate (the file's or the floor's) asks a person first: the step waits
// in "Sizi bekliyor" with one approval in Bekleyen. When the answer comes, the loop takes the step again and this goes
// on from the gate, without running the step's work a second time.
//
// Each move is one line of the step's log (run_step), and so one Geçmiş line (migration 0057's step trigger): "gate",
// "next" or "team_done", and the answer's "gate_passed" or "gate_refused". The person's answer is its own Geçmiş line
// (the queue trigger).

import type { Data } from "../data/index.js";
import { MONTH_LOCK_WAIT_MS, monthWindow } from "../model/index.js";
import type { Clock } from "../platform/types.js";
import type { Team, TeamStep } from "../teams.js";
import type { LoopCard } from "./card.js";
import {
  type Depth,
  FLOOR_WORDS,
  type FloorReason,
  type Move,
  nextMove,
  type Onward,
  placeOf,
  runnerWorkers,
  type StepSays,
} from "./team-runner.js";

/** What this needs of the loop. */
export type TeamStepDeps = {
  data: Data;
  clock: Clock;
  log: (line: string) => void;
  teams?: readonly Team[];
  lockWaitMs?: number;
};

type Task = {
  id: string;
  parentId: string | null;
  brainId: string | null;
  worker: string;
  kind: string;
  input: Record<string, unknown>;
};
type Own = { id: string; attempts: number };

/** Where a step stands in its runner team. */
export type TeamPlace = { team: Team; step: TeamStep; runs: Record<string, number> };

/** The end of a step the runner moved, as the loop reports it. */
export type TeamEnd = {
  state: "done" | "person" | "failed" | "lost";
  why: string;
  followUps: string[];
};

/** The ids a next step is handed: the job's thing, as the step's own input holds it (data/loop.ts, INPUT_IDS). */
const PASSED_IDS = ["record_id", "thing_id", "claim_id"] as const;

/** The gate's words on its approval card. */
export const GATE_TITLE = (team: Team) => `${team.name}: onayınız gerekiyor`;

/** The step's place in a runner team, or null: no runner team holds the job (it goes on by its events). */
export async function teamPlace(deps: TeamStepDeps, task: Task): Promise<TeamPlace | null> {
  const teams = deps.teams ?? [];
  if (!runnerWorkers(teams).has(task.worker)) return null;
  // A job's first step is its own chain: no read.
  const chain = task.parentId === null ? [task.worker] : await deps.data.chainOfTask(task.id);
  const root = chain[0];
  if (root === undefined) return null;
  const place = placeOf(teams, root, task.worker);
  if (!place) return null;
  const runs: Record<string, number> = {};
  for (const worker of chain) {
    const step = place.team.steps.find((s) => s.worker === worker);
    if (step) runs[step.id] = (runs[step.id] ?? 0) + 1;
  }
  return { ...place, runs };
}

const step = (
  deps: TeamStepDeps,
  task: Task,
  card: LoopCard,
  verb: string,
  target: string | null,
  message: Record<string, unknown>,
  state: "ok" | "skipped" = "ok",
  error: string | null = null,
) =>
  deps.data.writeStep({
    taskId: task.id,
    worker: task.worker,
    workerVersion: card.version,
    kind: "note",
    verb,
    target,
    state,
    model: null,
    tokensIn: null,
    tokensOut: null,
    tokensCacheRead: null,
    tokensCacheWrite: null,
    tokensCacheWrite1h: null,
    costUsd: "0",
    ms: null,
    error,
    message,
    at: deps.clock.now(),
  });

/** What the gate's approval says: the file's words, then each floor reason in plain words. */
function gateWhat(move: Move, place: TeamPlace, handover: string): string {
  const lines = [
    move.gate?.label ?? null,
    ...(move.gate?.floor ?? []).map((r) => FLOOR_WORDS[r]),
    `Adım: ${place.step.id}. ${handover}`,
  ];
  return lines
    .filter((l): l is string => l !== null && l.trim() !== "")
    .join("\n")
    .slice(0, 2000);
}

/**
 * The step's work is done: the runner picks the move. A gate makes the step wait for a person; otherwise the next
 * step starts (or the job ends) and the step ends done.
 */
export async function afterTeamStep(
  deps: TeamStepDeps,
  task: Task,
  own: Own,
  card: LoopCard,
  place: TeamPlace,
  result: {
    handover: string;
    says?: StepSays;
    floor?: FloorReason[];
    depth?: Depth;
  },
  dryRun: boolean,
): Promise<TeamEnd> {
  const move = nextMove(place.team, place.step.id, {
    says: result.says ?? {},
    runs: place.runs,
    floor: result.floor ?? [],
    tools: card.tools,
    ...(result.depth ? { depth: result.depth } : {}),
  });
  if (move.gate !== null && !dryRun) {
    const item = await deps.data.jobs.ask({
      taskId: own.id,
      attempts: own.attempts,
      ask: {
        reason: "approve",
        title: GATE_TITLE(place.team),
        what: gateWhat(move, place, result.handover),
      },
    });
    if (item === null)
      return { state: "lost", why: "the task is no longer this runner's", followUps: [] };
    await step(deps, task, card, "gate", `queue_item:${item}`, {
      team: place.team.key,
      step: place.step.id,
      floor: move.gate.floor,
      onward: move.onward,
    });
    return { state: "person", why: result.handover, followUps: [] };
  }
  return goOn(deps, task, own, card, place, move.onward, result.handover, dryRun);
}

/** On from the step: the next step starts, or the job ends here. The step ends done. */
async function goOn(
  deps: TeamStepDeps,
  task: Task,
  own: Own,
  card: LoopCard,
  place: TeamPlace,
  onward: Onward,
  handover: string,
  dryRun: boolean,
): Promise<TeamEnd> {
  const followUps: string[] = [];
  const next = onward.to === null ? null : place.team.steps.find((s) => s.id === onward.to);
  if (next && !dryRun) {
    const input: Record<string, string> = {};
    for (const key of PASSED_IDS) {
      const v = task.input[key];
      if (typeof v === "string") input[key] = v;
    }
    const round = await deps.data.startFollowUps({
      parent: { id: task.id, brainId: task.brainId, worker: task.worker, kind: task.kind },
      event: `team.${place.team.key.replaceAll("-", "_")}`,
      worker: next.worker,
      taskInput: input,
      month: monthWindow(deps.clock.now()),
      lockWaitMs: deps.lockWaitMs ?? MONTH_LOCK_WAIT_MS,
    });
    const why =
      "kind" in round
        ? round.kind === "busy"
          ? "the month's lock was busy"
          : round.why
        : round.started.length === 0
          ? (round.notStarted[0]?.why ?? "it did not start")
          : null;
    if ("started" in round) for (const s of round.started) followUps.push(s.task);
    if (why !== null)
      deps.log(`task ${task.id}: the team's next step ${next.id} did not start (${why})`);
    await step(
      deps,
      task,
      card,
      "next",
      `step:${next.id}`,
      { team: place.team.key, step: next.id, looped: onward.looped, task: followUps[0] ?? null },
      why === null ? "ok" : "skipped",
      why,
    );
  } else if (!dryRun) {
    await step(deps, task, card, "team_done", `team:${place.team.key}`, { team: place.team.key });
  }
  if (!(await deps.data.endRun(own, "done", handover))) {
    return { state: "lost", why: "the task is no longer this runner's", followUps: [] };
  }
  return { state: "done", why: handover, followUps };
}

/**
 * Taken again after a gate: when the step has asked at a gate and the person has answered, go on from there without
 * running the step's work again. Null when the step has no gate to go on from (its work runs as usual).
 */
export async function resumeAtGate(
  deps: TeamStepDeps,
  task: Task,
  own: Own,
  card: LoopCard,
  place: TeamPlace,
): Promise<TeamEnd | null> {
  const steps = await deps.data.stepsOfTask(task.id);
  const gate = steps.filter((s) => s.verb === "gate").at(-1);
  if (!gate || steps.some((s) => s.n > gate.n && s.verb.startsWith("gate_"))) return null;
  const itemId = gate.target?.replace(/^queue_item:/, "") ?? "";
  const answer = (await deps.data.jobs.answers(task.id)).find((a) => a.item_id === itemId);
  const message = (gate.message ?? {}) as { onward?: Onward };
  if (!answer || !message.onward) {
    const why = "The gate's answer could not be read.";
    await step(deps, task, card, "gate_lost", gate.target, {}, "skipped", why);
    if (!(await deps.data.endRun(own, "failed", why))) {
      return { state: "lost", why: "the task is no longer this runner's", followUps: [] };
    }
    return { state: "failed", why, followUps: [] };
  }
  if (answer.decision === "approve") {
    await step(deps, task, card, "gate_passed", gate.target, { decision: answer.decision });
    return goOn(
      deps,
      task,
      own,
      card,
      place,
      message.onward,
      "Onaylandı; iş sıradaki adıma geçti.",
      false,
    );
  }
  // A3.1: any other answer ends the job at the gate. A3.2 adds Düzelt, Geri gönder and Reddet with its reason.
  const why = "Bir kişi onaylamadı; iş burada bitti.";
  await step(deps, task, card, "gate_refused", gate.target, { decision: answer.decision });
  if (!(await deps.data.endRun(own, "done", why))) {
    return { state: "lost", why: "the task is no longer this runner's", followUps: [] };
  }
  return { state: "done", why, followUps: [] };
}
