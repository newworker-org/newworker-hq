import { readFileSync } from "node:fs";
import { join } from "node:path";
import { load } from "js-yaml";
import { describe, expect, it } from "vitest";
import { STRIP_TEAMS, stripTeams, TEAM_WORKERS, TEAMS, teamLabel, teamOfWorker } from "./teams.js";

type File = { teams: { key: string; name: string; line: string; steps: { worker: string }[] }[] };
const file = load(
  readFileSync(join(import.meta.dirname, "../../../../config/teams.yaml"), "utf8"),
) as File;

describe("the teams the strip knows", () => {
  it("are config/teams.yaml's teams, with its workers", () => {
    expect(TEAMS.map((t) => t.key)).toEqual(file.teams.map((t) => t.key));
    // The bottom strip's team list says what each does, in the file's own words.
    expect(TEAMS.map((t) => [t.name, t.line])).toEqual(file.teams.map((t) => [t.name, t.line]));
    for (const team of file.teams)
      expect(TEAM_WORKERS[team.key], team.key).toEqual(team.steps.map((s) => s.worker));
  });

  it("a worker shared by teams tells no team", () => {
    expect(teamOfWorker("research-plan")).toBe("arastirma");
    expect(teamOfWorker("sorter")).toBe("beyin");
    expect(teamOfWorker("checker")).toBeNull();
    expect(teamOfWorker("nobody")).toBeNull();
  });
});

const team = (i: number, over: Partial<{ working: number; waiting_for_person: number }> = {}) => ({
  key: i < 4 ? (TEAMS[i]?.key ?? `t${i}`) : `t${i}`,
  name: i < 4 ? (TEAMS[i]?.name ?? "") : `Örnek ekip ${i}`,
  working: 0,
  waiting_for_person: 0,
  ...over,
});

describe("stripTeams", () => {
  it("at the HQ: our team with the company it works for; our own Brain names no company", () => {
    const { shown } = stripTeams(
      [team(0, { working: 1 }), team(3, { waiting_for_person: 2 }), team(1)],
      [
        { worker: "research-plan", brain_slug: "ornek-lojistik", brain_name: "Örnek Lojistik" },
        { worker: "reporter", brain_slug: "ornek-gida", brain_name: "Örnek Gıda" },
        { worker: "parser", brain_slug: "ornek-sirket", brain_name: "newworker" },
        // A shared worker tells nothing.
        { worker: "checker", brain_slug: "ornek-market", brain_name: "Örnek Market" },
      ],
      "ornek-sirket",
      true,
    );
    expect(shown.map(teamLabel)).toEqual([
      "Araştırma · Örnek Lojistik +1",
      "Beyin ekibi",
      "Toplantı",
    ]);
    expect(shown.map((t) => t.state)).toEqual(["working", "person", "idle"]);
  });

  it("inside our own Brain: names only", () => {
    const { shown } = stripTeams(
      [team(0, { working: 1 })],
      [{ worker: "research-plan", brain_slug: "ornek-lojistik", brain_name: "Örnek Lojistik" }],
      "ornek-sirket",
      false,
    );
    expect(shown.map(teamLabel)).toEqual(["Araştırma"]);
  });

  it("with 12 teams: six shown, six more", () => {
    const { shown, rest } = stripTeams(
      Array.from({ length: 12 }, (_, i) => team(i)),
      [],
      undefined,
      true,
    );
    expect(shown).toHaveLength(STRIP_TEAMS);
    expect(rest).toHaveLength(6);
  });

  it("a paused team is paused, whatever it holds; a team's line comes from the read, else from the file", () => {
    const { shown } = stripTeams(
      [
        { ...team(0, { working: 1, waiting_for_person: 1 }), paused: true },
        { ...team(4), line: "Örnek satır." },
        team(3),
      ],
      [],
      undefined,
      false,
    );
    expect(shown.map((t) => t.state)).toEqual(["paused", "idle", "idle"]);
    expect(shown.map((t) => t.line)).toEqual([
      TEAMS[0]?.line,
      "Örnek satır.",
      "Eklenen dosyaları okur, sıralar ve Beyni düzenli tutar.",
    ]);
  });
});
