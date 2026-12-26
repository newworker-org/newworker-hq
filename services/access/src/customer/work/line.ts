// A team's line of work: its stages, where a case stands in it, and what a person may decide at its end. From the team's
// file, or worked out from its states where the file names none. Pure.

import type { TeamFile, TeamState } from "../forms.js";
import { STAGE } from "./gates.js";

export type LineStage = {
  key: string;
  name: string;
  does: string;
  states: string[];
  gate: string | null;
};
export type StageKind = TeamState["kind"];
export type StageRef = { key: string; name: string; kind: StageKind };

export function stagesOf(team: TeamFile): LineStage[] {
  if (team.stages) return team.stages.map((s) => ({ ...s, gate: s.gate ?? null }));
  const states = (kind: StageKind) => team.states.filter((s) => s.kind === kind).map((s) => s.key);
  const work = (key: string, name: string, does: string, gate: string, on: string[] = []) => ({
    ...{ key, name, does, gate, states: on },
  });
  return [
    work(STAGE.new, "Aday", "Şirketin doğru şirket olduğu kesinleşir.", "scope", states("new")),
    work(STAGE.quick, "Ön bakış", "Birkaç soruyla araştırmaya değip değmediğine bakılır.", "quick"),
    work(
      STAGE.gather,
      "Araştırma",
      "Bütün sorular kaynaklarda aranır.",
      "coverage",
      states("working"),
    ),
    work(
      STAGE.check,
      "Denetim",
      "İkinci bir ajan her bulgunun kaynağını yeniden açar.",
      "evidence",
    ),
    work(STAGE.score, "Puan", "Doğrulanan bulgulardan puan hesaplanır, rapor yazılır.", "score"),
    {
      ...{ key: STAGE.decide, name: "Karar", gate: null, states: states("waiting") },
      does: "Sizin kararınızı ya da yanıtınızı bekler.",
    },
  ];
}

/** Which stage of the line a part of a run belongs to: by the default keys, or by place in a line of the file's own. */
export function stageOfPart(stages: readonly LineStage[], part: string | null): LineStage | null {
  const key =
    part === "gather"
      ? STAGE.gather
      : part === "check" || part === "repair" || part === "recheck"
        ? STAGE.check
        : ["sceptic", "ideas", "attack", "write", "file"].includes(part ?? "")
          ? STAGE.score
          : STAGE.quick;
  return stages.find((s) => s.key === key) ?? null;
}

/**
 * Where a case stands, for a row and a filter. While a run works on it, that is the stage of the run. A case that waits
 * stands in the stage its state belongs to and says the state's own name. One that rests or is closed left the line: its
 * state is all there is to say.
 */
export function stageOf(
  team: TeamFile,
  stages: readonly LineStage[],
  now: { state: string; part: string | null; atWork: boolean },
): StageRef {
  const state = team.states.find((s) => s.key === now.state);
  const kind = state?.kind ?? "working";
  if (now.atWork) {
    const stage = stageOfPart(stages, now.part);
    if (stage) return { key: stage.key, name: stage.name, kind: "working" };
  }
  const stage = stages.find((s) => s.states.includes(now.state));
  if (stage) return { key: stage.key, name: state?.name ?? stage.name, kind };
  return { key: now.state, name: state?.name ?? now.state, kind };
}

/** The names a filter shows: the line's own, then each state that stands outside it. */
export const stageNames = (team: TeamFile, stages: readonly LineStage[]): Map<string, string> =>
  new Map([
    ...team.states.map((s) => [s.key, s.name] as const),
    ...stages.map((s) => [s.key, s.name] as const),
  ]);

export type Decision = {
  key: string;
  label: string;
  kind: "main" | "quiet" | "danger";
  leads: string;
  needsReason: boolean;
  to: string;
  result: string | null;
};

/** What a person may do with a case in this state: the file's own buttons, or one for each state it may move to. */
export function decisionsOf(team: TeamFile, state: string): Decision[] {
  // A state that rests or is closed can be reached from everywhere, so a file does not list it under "moves".
  const ends = team.states.filter((s) => s.kind === "resting" || s.kind === "closed");
  const next = [...new Set([...(team.moves[state] ?? []), ...ends.map((s) => s.key)])];
  if (team.decisions)
    return team.decisions
      .filter((d) => next.includes(d.to))
      .map((d) => ({ ...d, needsReason: d.needs_reason, result: d.result ?? null }));
  const found = next.flatMap((to): Decision[] => {
    const s = team.states.find((x) => x.key === to);
    if (!s) return [];
    if (s.kind !== "closed")
      return [
        {
          ...{
            key: `to_${to}`,
            label: s.name,
            kind: "quiet",
            needsReason: false,
            to,
            result: null,
          },
          leads: `Dosya “${s.name}” durumuna geçer.`,
        },
      ];
    const result = team.results.find((r) => r.kind === "refused" || r.kind === "bad");
    if (!result) return [];
    return [
      {
        ...{ key: `to_${to}`, label: s.name, kind: "danger", needsReason: true, to },
        ...{ result: result.key, leads: `Dosya “${result.name}” sonucuyla kapanır.` },
      },
    ];
  });
  const main = found.findIndex((d) => d.kind === "quiet");
  return found.map((d, i) => (i === main ? { ...d, kind: "main" } : d));
}
