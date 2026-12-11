// The team runner (plan 2, task A3.1): a team's file, config/teams.yaml, says which step comes next. Given a team and
// the step that just finished, it picks the next one: `loop` back while its condition holds and its limit allows, else
// `next` (a step, or a step on a condition), else the step after it in the list, else the job ends. `branch` names
// another team to start as well. A `gate` stops the work for a person first.
//
// The floor of gates (design page 4, ruling 4) is added here whatever the file says: anything leaving the house, a
// fact about a person or about money, a clash the Checker cannot settle, raising a cap, a new card version. A file
// can add gates; it cannot take these away.
//
// Pure: no database, no clock. The loop (src/work/run.ts, team-step.ts) asks it and does what it says.

import type { Team, TeamStep } from "../teams.js";

/**
 * What a step tells the runner about what it made, for the named conditions. Each field is left out when the step
 * has nothing to say about it.
 */
export type StepSays = {
  /** The round asked for a report. */
  report_asked?: boolean;
  /** How many gaps are still open after this step. */
  gaps_left?: number;
  /** A person ticked "make a deck" on the round. */
  deck_ticked?: boolean;
};

/**
 * The named conditions a team file may use in `when`: a fixed list, each a plain function of what the step said. A
 * name not in this list fails the file's parse (src/teams.ts). A new condition is code and a test, never text.
 */
export const CONDITIONS = {
  report_asked: (says: StepSays) => says.report_asked === true,
  gaps_left: (says: StepSays) => (says.gaps_left ?? 0) > 0,
  deck_ticked: (says: StepSays) => says.deck_ticked === true,
} as const satisfies Record<string, (says: StepSays) => boolean>;

export type ConditionName = keyof typeof CONDITIONS;
export const CONDITION_NAMES = Object.keys(CONDITIONS) as ConditionName[];

export function isCondition(name: string): name is ConditionName {
  return Object.hasOwn(CONDITIONS, name);
}

/**
 * The floor of gates: what always needs a person, whoever wrote the team file. A step says which of these its work
 * holds (HandlerResult.floor); a card whose tools reach outside the house holds `leaves_house` by itself.
 */
export const FLOOR_REASONS = [
  "leaves_house",
  "person_fact",
  "money_fact",
  "open_clash",
  "cap_raise",
  "new_card_version",
] as const;
export type FloorReason = (typeof FLOOR_REASONS)[number];

/** The floor's reasons in the words the approval card shows. */
export const FLOOR_WORDS: Record<FloorReason, string> = {
  leaves_house: "Şirketin dışına çıkan bir iş var.",
  person_fact: "Bir kişi hakkında bilgi var.",
  money_fact: "Para hakkında bilgi var.",
  open_clash: "Denetçinin çözemediği bir çelişki var.",
  cap_raise: "Bir sınırın yükselmesi gerekiyor.",
  new_card_version: "Bir ajan kartının yeni sürümü var.",
};

/** Tools that reach outside the house. A step whose card lists one always stops at a gate. */
export const LEAVES_HOUSE_TOOLS: readonly string[] = ["send_email", "share", "export"];

export type Depth = "light" | "standard" | "deep";

export type RunnerInput = {
  /** What the finished step said. */
  says: StepSays;
  /** The job's depth, for a loop whose limit differs by depth. Left out: standard. */
  depth?: Depth;
  /** How many times each step id has run in this job so far, the finished one included. */
  runs: Readonly<Record<string, number>>;
  /** The floor reasons the step's work holds. */
  floor: readonly FloorReason[];
  /** The tools on the finished step's card. */
  tools?: readonly string[];
};

/** Where the work goes once any gate is passed: a step of the team, or nowhere (the job ends), and maybe a branch. */
export type Onward = { to: string | null; branch: string | null; looped: boolean };

export type Gate = {
  /** The Queue item kind the gate asks with. The floor always asks an approval. */
  item: "approve";
  /** The file's words for the gate, when the file has one. */
  label: string | null;
  /** The floor reasons that put the gate here; empty when only the file did. */
  floor: FloorReason[];
};

export type Move = { gate: Gate | null; onward: Onward };

function stepOf(team: Team, id: string): { step: TeamStep; at: number } {
  const at = team.steps.findIndex((s) => s.id === id);
  const step = team.steps[at];
  if (!step) throw new Error(`team ${team.key} has no step "${id}"`);
  return { step, at };
}

function holds(name: string, says: StepSays): boolean {
  if (!isCondition(name)) throw new Error(`"${name}" is not a condition the runner knows`);
  return CONDITIONS[name](says);
}

/** How many times a loop may go back, at this depth. */
export function loopLimit(limit: NonNullable<TeamStep["loop"]>["limit"], depth: Depth): number {
  return typeof limit === "number" ? limit : limit[depth];
}

/** Where the work goes from this step, gates aside. */
export function onward(team: Team, stepId: string, input: RunnerInput): Onward {
  const { step, at } = stepOf(team, stepId);
  const branch = step.branch && holds(step.branch.when, input.says) ? step.branch.team : null;
  if (step.loop && holds(step.loop.when, input.says)) {
    // The first run of the step looped to is not a loop: it may run limit + 1 times in all.
    const done = (input.runs[step.loop.to] ?? 0) - 1;
    if (done < loopLimit(step.loop.limit, input.depth ?? "standard")) {
      return { to: step.loop.to, branch, looped: true };
    }
  }
  if (typeof step.next === "string") return { to: step.next, branch, looped: false };
  if (step.next !== undefined) {
    // A next on a condition that does not hold: the work ends at this step.
    return { to: holds(step.next.when, input.says) ? step.next.to : null, branch, looped: false };
  }
  return { to: team.steps[at + 1]?.id ?? null, branch, looped: false };
}

/** The floor reasons that hold for this step: what it said, and its card's tools. Each once, in the floor's order. */
export function floorOf(input: Pick<RunnerInput, "floor" | "tools">): FloorReason[] {
  const found = new Set<FloorReason>(input.floor.filter((r) => FLOOR_REASONS.includes(r)));
  if ((input.tools ?? []).some((t) => LEAVES_HOUSE_TOOLS.includes(t))) found.add("leaves_house");
  return FLOOR_REASONS.filter((r) => found.has(r));
}

/** The runner: after this step, a gate (the file's, the floor's, or none) and where the work goes then. */
export function nextMove(team: Team, stepId: string, input: RunnerInput): Move {
  const { step } = stepOf(team, stepId);
  const floor = floorOf(input);
  const gate: Gate | null =
    step.gate !== undefined || floor.length > 0
      ? { item: "approve", label: step.gate?.label ?? null, floor }
      : null;
  return { gate, onward: onward(team, stepId, input) };
}

/**
 * The runner team a step of a job belongs to, and its step: a runner team whose first step is in the job's chain (the
 * workers from the job's first task to this one; a step before the team's own, such as reading a file, may lead to it)
 * and which has this worker as a step. Null when no runner team holds the job.
 */
export function placeOf(
  teams: readonly Team[],
  chain: readonly string[],
  worker: string,
): { team: Team; step: TeamStep } | null {
  for (const team of teams) {
    const first = team.steps[0]?.worker;
    if (team.runner !== true || first === undefined || !chain.includes(first)) continue;
    const step = team.steps.find((s) => s.worker === worker);
    if (step) return { team, step };
  }
  return null;
}

/** A team whose steps a runner can run: one of the teams of the file with `runner: true` holds a worker. */
export function runnerWorkers(teams: readonly Team[]): Set<string> {
  return new Set(
    teams.filter((t) => t.runner === true).flatMap((t) => t.steps.map((s) => s.worker)),
  );
}
