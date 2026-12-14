import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  STEP_LINE_MAX,
  STEP_NAME_MAX,
  stuckMinutesFromText,
  teamOfBrain,
  teamsFromText,
} from "../src/teams.js";
import { readResearchConfig } from "../src/work/research-config.js";

// The Worker has no workers/ folder: it parses the bundled text without the cards check.
describe("config/teams.yaml as text, as the Worker reads it", () => {
  const text = readFileSync(
    join(import.meta.dirname, "..", "..", "..", "config", "teams.yaml"),
    "utf8",
  );

  it("parses to the four teams without a list of cards", () => {
    expect(teamsFromText(text).map((t) => t.mark)).toEqual(["AR", "TO", "SU", "BE"]);
  });

  it("loops Araştırma back one time fewer than each depth's passes in config/research.yaml", () => {
    const close = teamsFromText(text)
      .find((t) => t.key === "arastirma")
      ?.steps.find((s) => s.id === "close");
    const { depths } = readResearchConfig();
    expect(close?.loop?.limit).toEqual({
      light: depths.light.passes - 1,
      standard: depths.standard.passes - 1,
      deep: depths.deep.passes - 1,
    });
  });

  it("still refuses a wrong edge", () => {
    expect(() => teamsFromText(text.replace("next: {to: report,", "next: {to: plan,"))).toThrow(
      /itself or an earlier step/,
    );
  });

  it("gives the Brain crew to every Brain and the other teams to our own Brain only (CA1)", () => {
    const own = { slug: "newworker", kind: "own" };
    const customer = { slug: "ornek-tekstil", kind: "company" };
    const teams = teamsFromText(text);
    expect(teams.filter((t) => teamOfBrain(t, own)).map((t) => t.key)).toEqual([
      "arastirma",
      "toplanti",
      "sunum",
      "beyin",
    ]);
    expect(teams.filter((t) => teamOfBrain(t, customer)).map((t) => t.key)).toEqual(["beyin"]);
    expect(teamOfBrain({ brains: ["ornek-tekstil"] }, customer)).toBe(true);
    expect(teamOfBrain({ brains: ["ornek-tekstil"] }, own)).toBe(false);
  });

  it("refuses a Brain list that is not slugs, or empty", () => {
    const bad = (brains: string) => teamsFromText(text.replace("brains: all", `brains: ${brains}`));
    expect(() => bad("[Örnek Tekstil]")).toThrow(/not valid/);
    expect(() => bad("[]")).toThrow(/not valid/);
    expect(() => bad("some")).toThrow(/not valid/);
    expect(bad("[ornek-tekstil]").at(-1)?.brains).toEqual(["ornek-tekstil"]);
  });

  it("names stuck_minutes, the limit Tekrar dene uses (CA3)", () => {
    expect(stuckMinutesFromText(text)).toBe(10);
    expect(() => stuckMinutesFromText(text.replace("stuck_minutes: 10", ""))).toThrow(
      /stuck_minutes/,
    );
    expect(() => teamsFromText(text.replace("stuck_minutes: 10", "stuck_minutes: 0"))).toThrow(
      /not valid/,
    );
  });
  it("gives every step an agent's name and one sentence, in Turkish, within their lengths (F7.3)", () => {
    for (const team of teamsFromText(text)) {
      for (const s of team.steps) {
        expect(s.name, `${team.key}/${s.id}`).toMatch(/\S/);
        expect(s.name?.length ?? 0).toBeLessThanOrEqual(STEP_NAME_MAX);
        expect(s.line, `${team.key}/${s.id}`).toMatch(/\.$/);
        expect(s.line?.length ?? 0).toBeLessThanOrEqual(STEP_LINE_MAX);
      }
    }
    const read = teamsFromText(text)
      .find((t) => t.key === "beyin")
      ?.steps.find((s) => s.id === "read");
    expect(read?.name).toBe("Okuyucu");
  });

  it("refuses a step sentence that is too long or empty (F7.3)", () => {
    const long = "a".repeat(STEP_LINE_MAX + 1);
    expect(() =>
      teamsFromText(text.replace("name: Ayırıcı, line: ", `name: Ayırıcı, line: ${long} `)),
    ).toThrow(/not valid/);
    expect(() =>
      teamsFromText(
        text.replace(
          "{id: sort, worker: sorter, name: Ayırıcı,",
          '{id: sort, worker: sorter, name: "",',
        ),
      ),
    ).toThrow(/not valid/);
  });
});
