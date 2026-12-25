// Which state follows from a score, who takes the next step and by which day (docs/contracts/customer-files.md, "The
// flow"). Pure. The states and what leads to them stand in the team's file; code knows only their five kinds.

import type { DUTY_TOPICS } from "@hq/contracts";
import type { TeamFile, TeamState } from "./forms.js";
import type { Outcome, Scored } from "./score.js";

/** Where the case stands. */
export type Now = {
  state: string;
  because: Outcome | "opened" | "person";
  /** What the score behind this state asked the customer. */
  asks: string | null;
  /** For a case a stop rule closed: the rule, and the claim it stands on, if any. */
  stop: Scored["stop"];
};

export type Move = {
  state: string;
  because: Outcome;
  result: string | null;
  stop: Scored["stop"];
};

/**
 * Why a score moved nothing: a run still works on the file, a claim waits for the checker, a person has the case in hand, or
 * a check or an answer left it where it was.
 */
export type Stays = "at_work" | "unchecked" | "in_hand" | "same";

export const stateOf = (team: TeamFile, key: string): TeamState => {
  const found = team.states.find((s) => s.key === key);
  if (!found) throw new Error(`the team's file has no state "${key}"`);
  return found;
};

/**
 * A score moves a case only while nobody has it in hand: new, working, resting, or waiting for one answer. A case that
 * waits for a decision or for an outsider, or that a person closed, is moved by a person. A case a stop rule closed opens
 * again by itself when the rule no longer holds.
 */
function isFree(team: TeamFile, now: Now): boolean {
  const s = stateOf(team, now.state);
  if (s.kind === "closed") return now.because === "stopped";
  return s.kind !== "waiting" || s.asks === "answer";
}

/** Where each outcome of a score leads, in one mode. A gate of the score that asks also shows a person what fell under the line. */
export const flowOf = (team: TeamFile, mode: string, stage: "card" | "file") => ({
  ...team.flow[stage],
  ...team.flow.modes[mode]?.[stage],
  ...(stage === "file" && team.gates?.some((g) => g.key === "score" && g.on_fail === "ask")
    ? { under_line: { ...team.flow.file, ...team.flow.modes[mode]?.file }.passed }
    : {}),
});

/** The outcomes of the quick score after which nobody works on the case any more, beside a stop rule. */
export function cardEnds(team: TeamFile, mode: string): Exclude<Outcome, "stopped">[] {
  const flow = flowOf(team, mode, "card");
  return (["passed", "one_answer", "under_line"] as const).filter(
    (o) => stateOf(team, flow[o]).kind !== "working",
  );
}

export function nextState(input: {
  team: TeamFile;
  mode: string;
  stage: "card" | "file";
  scored: Scored;
  now: Now;
  /** How many of an agent's claims behind the score no checker has opened yet. */
  unchecked: number;
  /** New research was handed in, not only a check or an answer. */
  newWork: boolean;
  /** A run works on the case. It moves it when it has finished, and until then only a stop rule does. */
  atWork: boolean;
}): { move: Move } | { stays: Stays } {
  const { team, stage, scored, now } = input;
  if (!isFree(team, now)) return { stays: "in_hand" };
  // The quick score decides only whether research is worth it, so it does not wait for the checker. The file does.
  if (stage === "file" && input.atWork && scored.outcome !== "stopped") return { stays: "at_work" };
  if (stage === "file" && input.unchecked > 0) return { stays: "unchecked" };
  const flow = flowOf(team, input.mode, stage);
  const { outcome } = scored;
  const move: Move =
    outcome === "stopped"
      ? { ...flow.stopped, because: outcome, stop: scored.stop }
      : { state: flow[outcome], because: outcome, result: null, stop: null };
  // New work that ends in the same place starts its state again, so the next step gets a new day.
  const same =
    move.state === now.state &&
    scored.asks === now.asks &&
    scored.stop?.rule === now.stop?.rule &&
    scored.stop?.claim === now.stop?.claim;
  return same && !input.newWork ? { stays: "same" } : { move };
}

export type Duty = {
  side: "ours" | "theirs";
  topic: (typeof DUTY_TOPICS)[number];
  /** The person, in the form of "who". Null when they are not there any more. */
  who: string | null;
  deputy: string | null;
};

/** Who takes the next step. Nobody there for the topic: it goes to our person for daily work. */
export function ownerOf(owner: NonNullable<TeamState["owner"]>, duties: readonly Duty[]): string {
  if ("agent" in owner) return `agent:${owner.agent}`;
  const of = (side: Duty["side"], topic: Duty["topic"]) => {
    const duty = duties.find((d) => d.side === side && d.topic === topic);
    return duty?.who ?? duty?.deputy ?? null;
  };
  const found =
    ("theirs" in owner ? of("theirs", owner.theirs) : of("ours", owner.ours)) ??
    of("ours", "daily");
  if (found === null) throw new Error("nobody of ours answers for daily: load the customer again");
  return found;
}

/** The day that many days later, both written 2026-12-25. */
export const plusDays = (day: string, days: number): string =>
  new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);
