// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TEAM_WORDS, teamWord } from "./words.js";

describe("a worker's team", () => {
  it("names the team in Turkish", () => {
    expect(teamWord("model-try")).toBe("Alım ekibi");
    expect(teamWord("Checker")).toBe("Denetim ekibi");
    expect(teamWord("answerer")).toBe("Düşünme ekibi");
  });
  it("a worker with no card has no team", () => {
    expect(teamWord("analyst")).toBeNull();
  });
  it("matches the worker cards, and every team has a word", () => {
    const dir = join(__dirname, "../../../../workers");
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".yaml"))) {
      const text = readFileSync(join(dir, file), "utf8");
      const worker = /^worker:\s*(\S+)/m.exec(text)?.[1] as string;
      const team = /^team:\s*(\S+)/m.exec(text)?.[1] as string;
      expect(TEAM_WORDS[team]).toBeTruthy();
      expect(teamWord(worker)).toBe(TEAM_WORDS[team]);
    }
  });
  it("the page source never imports a worker card (they hold prompts)", () => {
    const src = join(__dirname, "..");
    const bad: string[] = [];
    const walk = (d: string) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.tsx?$/.test(e.name) && !e.name.endsWith(".test.ts"))
          if (/workers\/[^"']*\.ya?ml|\?raw/.test(readFileSync(p, "utf8"))) bad.push(p);
      }
    };
    walk(src);
    expect(bad).toEqual([]);
  });
});
