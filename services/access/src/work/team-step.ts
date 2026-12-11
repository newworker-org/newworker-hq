// The loop's side of the team runner (plan 2, task A3.1). A step of a job whose team has `runner: true` in
// config/teams.yaml does not start the next step by its events: when it ends, the runner (./team-runner.ts) names the
// next step from the file, and this starts it. A gate (the file's or the floor's) asks a person first: the step waits
// in "Sizi bekliyor" with one approval in Bekleyen. When the answer comes, the loop takes the step again and this goes
// on from the gate, without running the step's work a second time.
//
// Each move is one line of the step's log (run_step), and so one Geçmiş line (migration 0057's step trigger): "gate",
// "next" or "team_done", and the answer's "gate_passed" or "gate_refused". The person's answer is its own Geçmiş line
// (the queue trigger).

import { GATE_TEXT_MAX, type GateView, type ReasonCode } from "@hq/contracts";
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

async function jobDraft(
  deps: TeamStepDeps,
  brainId: string,
  taskId: string,
): Promise<StepDraft | undefined> {
  const root = await deps.data.taskRoot(taskId);
  if (!root) return undefined;
  return (await deps.data.jobs.draftOf(brainId, root)) ?? undefined;
}

/** The worker that grades a team's work (workers/grader.yaml): it is handed what it grades (data/grades.ts). */
const GRADER = "grader";

async function gradedOf(
  deps: TeamStepDeps,
  taskId: string,
  worker: string,
): Promise<{ taskId: string; worker: string; cardN: number } | null> {
  const found = await deps.data.workInChain(taskId, worker);
  return found ? { ...found, worker } : null;
}

/** The gate's words on its approval card. */
export const GATE_TITLE = (team: Team) => `${team.name}: onayınız gerekiyor`;

/** The step's place in a runner team, or null: no runner team holds the job (it goes on by its events). */
export async function teamPlace(deps: TeamStepDeps, task: Task): Promise<TeamPlace | null> {
  const teams = deps.teams ?? [];
  if (!runnerWorkers(teams).has(task.worker)) return null;
  // A job's first step is its own chain: no read.
  const chain = task.parentId === null ? [task.worker] : await deps.data.chainOfTask(task.id);
  const place = placeOf(teams, chain, task.worker);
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
  reason: ReasonCode | null = null,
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
    ...(reason ? { reason } : {}),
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
    draft?: StepDraft;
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
    // A3.3: a step that made no draft of its own (the grader) shows what the job proposed, with its grade.
    const draft =
      result.draft ?? (task.brainId ? await jobDraft(deps, task.brainId, task.id) : undefined);
    // The gate and where the work goes after it are kept on the item, written with the wait in one piece of work: a
    // run that dies after it goes on from the item, never runs the step's work again, never asks twice.
    const gate: GateKept = {
      team: place.team.key,
      step: place.step.id,
      worker: task.worker,
      card_n: card.version,
      floor: move.gate.floor,
      onward: move.onward,
      view: viewOf(move, place, draft, result.handover),
    };
    const item = await deps.data.jobs.ask({
      taskId: own.id,
      attempts: own.attempts,
      ask: {
        reason: "approve",
        title: GATE_TITLE(place.team),
        what: gateWhat(move, place, result.handover),
        gate,
      },
    });
    if (item === null)
      return { state: "lost", why: "the task is no longer this runner's", followUps: [] };
    // The log line names the gate, never its draft: run_step is not sealed (the card's view stays on the item only).
    const { view: _view, ...logged } = gate;
    await step(deps, task, card, "gate", `queue_item:${item}`, { ...logged });
    return { state: "person", why: result.handover, followUps: [] };
  }
  return goOn(deps, task, own, card, place, move.onward, result.handover, dryRun);
}

/**
 * A3.2: what a step made, for its gate's card: the draft before and after the step, its sources, the grader's score
 * (0 to 1) and what the agent was unsure of. Left out: the card shows the step's handover as the draft.
 */
export type StepDraft = {
  before?: string;
  after: string;
  sources?: string[];
  score?: number;
  unsure?: string[];
};

const cutText = (t: string, n: number) => (t.length > n ? t.slice(0, n) : t);

/** The gate card's fixed form (contract gateView), from the move and what the step made. */
function viewOf(
  move: Move,
  place: TeamPlace,
  draft: StepDraft | undefined,
  handover: string,
): GateView {
  const at = place.team.steps.findIndex((s) => s.id === place.step.id);
  const after = cutText(
    (draft?.after ?? handover).trim() || handover || place.step.id,
    GATE_TEXT_MAX,
  );
  const score = draft?.score;
  return {
    team: place.team.key,
    team_name: cutText(place.team.name, 80),
    step: place.step.id,
    label: move.gate?.label ? cutText(move.gate.label, 200) : null,
    floor: (move.gate?.floor ?? []).map((r) => FLOOR_WORDS[r]),
    before: draft?.before ? cutText(draft.before, GATE_TEXT_MAX) : null,
    after,
    sources: (draft?.sources ?? [])
      .filter((x) => x.trim() !== "")
      .slice(0, 20)
      .map((x) => cutText(x, 300)),
    score: typeof score === "number" && score >= 0 && score <= 1 ? score : null,
    unsure: (draft?.unsure ?? [])
      .filter((x) => x.trim() !== "")
      .slice(0, 20)
      .map((x) => cutText(x, 500)),
    // Back to this step or one before it, never on.
    back_to: place.team.steps
      .slice(0, at + 1)
      .map((s) => ({ id: s.id, label: cutText(s.worker, 80) })),
    // Düzelt only when a step after the gate reads the edited draft.
    fix: move.onward.to !== null,
  };
}

/** What the runner keeps on a gate's item for after it (payload.team_gate); the person's answer adds to it. */
type GateKept = {
  team: string;
  step: string;
  worker: string;
  card_n: number;
  floor: string[];
  onward: Onward;
  view: GateView;
  fixed?: boolean;
  back?: { to: string };
};

const LOST: TeamEnd = { state: "lost", why: "the task is no longer this runner's", followUps: [] };

/** Why a next step did not start, as a reason code a screen names. */
function reasonOf(why: string): ReasonCode {
  if (why === "month") return "no_room";
  return "other";
}

/**
 * On from the step: the next step starts, or the job ends here, and the step ends done. Safe to repeat: a next step
 * already started for this step is not started again (task_one_follow_up). A next step that cannot start ends the step
 * failed with the reason, so the job does not end quietly.
 */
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
    // A3.3: the grader grades the team's own work: the nearest task of the team's first step in the chain.
    const graded =
      next.worker === GRADER && place.team.steps[0]
        ? await gradedOf(deps, task.id, place.team.steps[0].worker)
        : null;
    const round = await deps.data.startFollowUps({
      parent: { id: task.id, brainId: task.brainId, worker: task.worker, kind: task.kind },
      event: `team.${place.team.key.replaceAll("-", "_")}`,
      worker: next.worker,
      taskInput: input,
      ...(graded ? { graded } : {}),
      month: monthWindow(deps.clock.now()),
      lockWaitMs: deps.lockWaitMs ?? MONTH_LOCK_WAIT_MS,
    });
    let why: string | null = null;
    if ("kind" in round) why = round.kind === "busy" ? "busy" : round.why;
    else {
      for (const s of round.started) followUps.push(s.task);
      const not = round.notStarted[0]?.why;
      if (round.started.length === 0 && not !== "there_already") why = not ?? "no_card";
    }
    if (why !== null) {
      const words = `The team's next step ${next.id} did not start (${why}).`;
      deps.log(`task ${task.id}: ${words}`);
      await step(
        deps,
        task,
        card,
        "next",
        `step:${next.id}`,
        { team: place.team.key, step: next.id },
        "skipped",
        words,
        reasonOf(why),
      );
      if (!(await deps.data.endRun(own, "failed", `${words} ${handover}`))) return LOST;
      return { state: "failed", why: words, followUps: [] };
    }
    await step(deps, task, card, "next", `step:${next.id}`, {
      team: place.team.key,
      step: next.id,
      looped: onward.looped,
      task: followUps[0] ?? null,
    });
  } else if (!dryRun) {
    await step(deps, task, card, "team_done", `team:${place.team.key}`, { team: place.team.key });
  }
  if (!(await deps.data.endRun(own, "done", handover))) return LOST;
  return { state: "done", why: handover, followUps };
}

/**
 * Taken again after a gate: the step's newest gate item, read from the database. Answered: go on from it without
 * running the step's work again (again after a run that died half way: each line is written once, a next step started
 * once). Still open: the step goes back to waiting on it. Null when the step asked at no gate: its work runs as usual.
 */
export async function resumeAtGate(
  deps: TeamStepDeps,
  task: Task,
  own: Own,
  card: LoopCard,
  place: TeamPlace,
): Promise<TeamEnd | null> {
  const gate = await deps.data.jobs.gateOf(task.id);
  if (gate === null) return null;
  const target = `queue_item:${gate.item_id}`;
  if (gate.state === "open") {
    const back = await deps.data.jobs.waitForPerson({
      taskId: own.id,
      attempts: own.attempts,
      reason: "approve",
      itemId: gate.item_id,
    });
    return back ? { state: "person", why: "Waiting at the team's gate.", followUps: [] } : LOST;
  }
  const kept = (gate.gate ?? {}) as Partial<GateKept>;
  const steps = await deps.data.stepsOfTask(task.id);
  const once = async (verb: string, message: Record<string, unknown>) => {
    if (!steps.some((s) => s.verb === verb && s.target === target)) {
      await step(deps, task, card, verb, target, message);
    }
  };
  // The line of the gate itself, if the run that asked died before it was written.
  const { view: _view, ...logged } = kept;
  await once("gate", { ...logged });
  if (!kept.onward) {
    const why = "The gate's item does not say where the work goes after it.";
    await step(deps, task, card, "gate_lost", target, {}, "skipped", why);
    if (!(await deps.data.endRun(own, "failed", why))) return LOST;
    return { state: "failed", why, followUps: [] };
  }
  if (gate.decision === "approve" || gate.decision === "fix") {
    await once("gate_passed", { decision: gate.decision });
    const words =
      gate.decision === "fix"
        ? "Düzeltildi; düzeltilmiş taslak sıradaki adıma geçti."
        : "Onaylandı; iş sıradaki adıma geçti.";
    return goOn(deps, task, own, card, place, kept.onward, words, false);
  }
  // A3.2: Geri gönder: the step the person named starts again, with their note on top of its input (a job note).
  if (
    gate.decision === "send_back" &&
    kept.back &&
    place.team.steps.some((s) => s.id === kept.back?.to)
  ) {
    await once("gate_sent_back", { decision: gate.decision, to: kept.back.to });
    const back: Onward = { to: kept.back.to, branch: null, looped: true };
    return goOn(
      deps,
      task,
      own,
      card,
      place,
      back,
      "Geri gönderildi; adım notla yeniden çalışacak.",
      false,
    );
  }
  // Reddet (its case is written with the answer, data/gates.ts), or any other answer: the job ends at the gate.
  const why = "Bir kişi onaylamadı; iş burada bitti.";
  await once("gate_refused", { decision: gate.decision });
  if (!(await deps.data.endRun(own, "done", why))) return LOST;
  return { state: "done", why, followUps: [] };
}
