// P2: the paid measure commands refuse a bad flag before anything is asked or spent.
import { describe, expect, it } from "vitest";
import { engineMeasure } from "../src/cli/engine-measure.js";

const run = async (args: string[]) => {
  const said: string[] = [];
  const code = await engineMeasure({}, args, (l) => said.push(l));
  return { code, said: said.join("\n") };
};

describe("engine:measure flags", () => {
  it("time refuses a count below 1 (a negative count would answer almost every question)", async () => {
    for (const n of ["-1", "0"]) {
      const r = await run(["time", "--brain", "ornek", "--questions", "q.yaml", "--count", n]);
      expect(r.code).not.toBe(0);
      expect(r.said).toMatch(/Use:/);
    }
  });
  it("--sort-words takes on or off and nothing else", async () => {
    const r = await run([
      "grid",
      "--brain",
      "ornek",
      "--questions",
      "q.yaml",
      "--sort-words",
      "of",
    ]);
    expect(r.code).not.toBe(0);
    expect(r.said).toMatch(/Use:/);
  });
  it("a good flag goes on to the next check (here: no key, nothing is asked)", async () => {
    const r = await run([
      "grid",
      "--brain",
      "ornek",
      "--questions",
      "q.yaml",
      "--sort-words",
      "off",
    ]);
    expect(r.said).not.toMatch(/Use:/);
    expect(r.said).toMatch(/No call was made/);
  });
  it("found --no-rewrites asks for no key (it calls no model) and goes on to the database check", async () => {
    const r = await run(["found", "--no-rewrites", "--brain", "ornek", "--questions", "q.yaml"]);
    expect(r.said).not.toMatch(/No call was made/);
    expect(r.said).toMatch(/ACCESS_DATABASE_URL is not set/);
  });
  it("--no-rewrites belongs to found only", async () => {
    const r = await run(["grid", "--no-rewrites", "--brain", "ornek", "--questions", "q.yaml"]);
    expect(r.said).toMatch(/Use:/);
  });
});
