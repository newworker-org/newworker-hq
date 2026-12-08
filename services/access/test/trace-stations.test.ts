// The station of a step in a trace (src/trace-stations.ts), against the real config/teams.yaml.

import { describe, expect, it } from "vitest";
import { readTeams } from "../src/teams-file.js";
import { stationOf, teamOf } from "../src/trace-stations.js";

const teams = readTeams();

describe("teamOf and stationOf", () => {
  it("a research-plan root: its team is Araştırma, and a worker outside it takes its first team's id", () => {
    const team = teamOf("research-plan", teams);
    expect(team?.key).toBe("arastirma");
    expect(stationOf("research-plan", team, teams)).toBe("plan");
    expect(stationOf("checker", team, teams)).toBe("check");
    expect(stationOf("reporter", team, teams)).toBe("report");
    expect(stationOf("grader", team, teams)).toBe("grade");
    expect(stationOf("parser", team, teams)).toBe("parse");
  });

  it("a parser root: its team is Beyin ekibi; the grader, not in it, takes its first team's id", () => {
    const team = teamOf("parser", teams);
    expect(team?.key).toBe("beyin");
    expect(stationOf("reader", team, teams)).toBe("read");
    expect(stationOf("sorter", team, teams)).toBe("sort");
    expect(stationOf("grader", team, teams)).toBe("grade");
  });

  it("a worker in no team takes its own name", () => {
    expect(teamOf("answerer", teams)).toBeNull();
    expect(stationOf("answerer", teamOf("answerer", teams), teams)).toBe("answerer");
    expect(stationOf("answerer", teamOf("research-plan", teams), teams)).toBe("answerer");
  });

  it("no teams: every station is the worker's name", () => {
    expect(teamOf("research-plan", [])).toBeNull();
    for (const w of ["research-plan", "checker", "parser", "grader"]) {
      expect(stationOf(w, null, [])).toBe(w);
    }
  });

  it("the root's team wins over an earlier team that also lists the worker", () => {
    const own = [
      { key: "a", steps: [{ id: "a-check", worker: "checker" }] },
      {
        key: "b",
        steps: [
          { id: "start", worker: "root" },
          { id: "b-check", worker: "checker" },
        ],
      },
    ];
    expect(stationOf("checker", teamOf("root", own), own)).toBe("b-check");
    expect(stationOf("checker", null, own)).toBe("a-check");
  });
});
