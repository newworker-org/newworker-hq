// The teams the rail lists: the same keys, marks, names and order as config/teams.yaml (T1). The truth is that file
// (docs/contracts/api.md, "A team is a file"): key, mark (two letters), name. When that file is
// served by GET /api/teams, this list goes and the rail reads the answer. What each team holds now
// (working, waiting_for_person) already comes from that call when it answers.

export type TeamMark = { key: string; mark: string; name: string };

export const TEAMS: readonly TeamMark[] = [
  { key: "arastirma", mark: "AR", name: "Araştırma" },
  { key: "toplanti", mark: "TO", name: "Toplantı" },
  { key: "sunum", mark: "SU", name: "Sunum" },
  { key: "beyin", mark: "BE", name: "Beyin ekibi" },
];
