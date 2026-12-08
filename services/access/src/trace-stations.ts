// The station of a step in a task's trace (docs/contracts/api.md, C6, GET /api/tasks/:id; brief T3).
// Pure: no database and no Node import, so it runs on the Worker as well.
//
// The root task's team is the first team in config/teams.yaml that lists the root's worker. A step's
// station is the step id of its worker in that team; a worker not in that team takes its id in the first
// team that lists it; a worker in no team (the answerer, the Düzeltici) takes its own name.

/** What the rules read of a team: its steps, each a worker and its id, in flow order. */
export type StationTeam = { key: string; steps: readonly { id: string; worker: string }[] };

/** The first team that lists the worker, or null. */
export function teamOf<T extends StationTeam>(rootWorker: string, teams: readonly T[]): T | null {
  return teams.find((t) => t.steps.some((s) => s.worker === rootWorker)) ?? null;
}

/** The station of a worker's step, in the root's team first, then in the first team that lists it. */
export function stationOf(
  worker: string,
  team: StationTeam | null,
  teams: readonly StationTeam[],
): string {
  const own = team?.steps.find((s) => s.worker === worker);
  if (own) return own.id;
  for (const t of teams) {
    const step = t.steps.find((s) => s.worker === worker);
    if (step) return step.id;
  }
  return worker;
}
