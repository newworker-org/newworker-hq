// The teams the rail lists: the same keys, marks, names and order as config/teams.yaml (T1). The truth is that file
// (docs/contracts/api.md, "A team is a file"): key, mark (two letters), name. When that file is
// served by GET /api/teams, this list goes and the rail reads the answer. What each team holds now
// (working, waiting_for_person) already comes from that call when it answers.
//
// The bottom strip (W2.1) shows the teams of the view one is in. At the HQ those are ours, each with
// the company it works for now ("Araştırma · Örnek Lojistik"). Which company comes from the live feed:
// a step of a worker that only one team has names its Brain. A worker in more than one team (checker,
// reader, matcher, grader) says nothing about which team it worked for, so it is not used.
// teams.test.ts holds `workers` equal to config/teams.yaml.

export type TeamMark = { key: string; mark: string; name: string };

export const TEAMS: readonly TeamMark[] = [
  { key: "arastirma", mark: "AR", name: "Araştırma" },
  { key: "toplanti", mark: "TO", name: "Toplantı" },
  { key: "sunum", mark: "SU", name: "Sunum" },
  { key: "beyin", mark: "BE", name: "Beyin ekibi" },
];

/** Each team's workers, as config/teams.yaml lists its steps. */
export const TEAM_WORKERS: Readonly<Record<string, readonly string[]>> = {
  arastirma: [
    "research-plan",
    "fetcher",
    "reader",
    "checker",
    "matcher",
    "research-close",
    "reporter",
    "grader",
  ],
  toplanti: ["debriefer", "checker", "grader"],
  sunum: ["deck", "critic", "grader"],
  beyin: ["parser", "reader", "checker", "sorter", "matcher"],
};

/** The team a worker tells, when only one team has it; null for a worker shared by teams or none. */
export function teamOfWorker(worker: string): string | null {
  const keys = Object.entries(TEAM_WORKERS)
    .filter(([, workers]) => workers.includes(worker))
    .map(([key]) => key);
  return keys.length === 1 ? (keys[0] ?? null) : null;
}

/** The most team names the strip shows; the rest are "+N ekip". */
export const STRIP_TEAMS = 6;

/** What the strip needs of a team: its name and what it holds now (GET /api/teams). */
export type TeamNow = {
  key: string;
  name: string;
  working: number;
  waiting_for_person: number;
};

/** A team on the strip: its name, the company it works for now (or none), and its state. */
export type StripTeam = {
  key: string;
  name: string;
  company: string | null;
  /** Companies beyond the first. */
  more: number;
  state: "person" | "working" | "idle";
};

/** A step of the live feed, as far as the strip needs it. */
export type TeamStep = { worker: string; brain_slug?: string | null; brain_name?: string | null };

/**
 * The teams for the strip, in the order the read gives, at most STRIP_TEAMS shown and the rest counted.
 * `steps` are the steps of the work going on now; a step on our own Brain names no company (the work is ours).
 */
export function stripTeams(
  teams: readonly TeamNow[],
  steps: readonly TeamStep[],
  ownSlug: string | undefined,
  withCompany: boolean,
): { shown: StripTeam[]; rest: StripTeam[] } {
  const companies = new Map<string, string[]>();
  for (const step of steps) {
    const key = teamOfWorker(step.worker);
    if (!key || !step.brain_name || !step.brain_slug || step.brain_slug === ownSlug) continue;
    const list = companies.get(key) ?? [];
    if (!list.includes(step.brain_name)) list.push(step.brain_name);
    companies.set(key, list);
  }
  const all = teams.map((team): StripTeam => {
    const list = withCompany ? (companies.get(team.key) ?? []) : [];
    return {
      key: team.key,
      name: team.name,
      company: list[0] ?? null,
      more: Math.max(0, list.length - 1),
      state: team.waiting_for_person > 0 ? "person" : team.working > 0 ? "working" : "idle",
    };
  });
  return { shown: all.slice(0, STRIP_TEAMS), rest: all.slice(STRIP_TEAMS) };
}

/** "Araştırma · Örnek Lojistik", "Araştırma · Örnek Lojistik +1", or the name alone. */
export const teamLabel = (team: StripTeam): string =>
  team.company === null
    ? team.name
    : `${team.name} · ${team.company}${team.more > 0 ? ` +${team.more}` : ""}`;
