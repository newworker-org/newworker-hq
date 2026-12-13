// S1.5: pnpm engine:relink without a database: its words, its cap, its price, and its refusals before it signs in.
// The run on a real database is test/db/relink.test.ts.

import { describe, expect, it } from "vitest";
import { capUsd, engineRelink, expectedCents, relinkArgs } from "../src/cli/engine-relink.js";

const env = { ACCESS_DATABASE_URL: "postgres://hq_access:x@127.0.0.1:1/none" };
const run = async (args: string[], e: NodeJS.ProcessEnv = env) => {
  const lines: string[] = [];
  const status = await engineRelink(e, args, (l) => lines.push(l));
  return { status, text: lines.join("\n") };
};

describe("pnpm engine:relink, its words (S1.5)", () => {
  it("takes a slug and --plan alone, or --run with --cap", () => {
    expect(relinkArgs(["ornek", "--plan"])).toEqual({ ok: true, brain: "ornek", mode: "plan" });
    expect(relinkArgs(["ornek", "--run", "--cap", "1.50"])).toEqual({
      ok: true,
      brain: "ornek",
      mode: "run",
      capUsd: 1.5,
    });
    expect(relinkArgs(["ornek", "--cap", "2", "--run"])).toMatchObject({ ok: true, capUsd: 2 });
  });

  it("refuses anything else", () => {
    for (const args of [
      [],
      ["--plan"],
      ["ornek"],
      ["ornek", "--plan", "--run"],
      ["ornek", "--plan", "--cap", "1"],
      ["ornek", "--run", "--cap", "1", "--plan"],
      ["ornek", "--run", "--cap", "1", "extra"],
      ["ornek", "--list"],
      ["00000000-0000-0000-0000-000000000001", "--plan"],
    ])
      expect(relinkArgs(args).ok).toBe(false);
  });

  it("refuses a run without a cap, or with a cap that is not a plain number above 0", () => {
    expect(relinkArgs(["ornek", "--run"])).toEqual({
      ok: false,
      why: "--run needs --cap <usd>, the most the run may cost. Nothing was queued.",
    });
    for (const cap of [
      "",
      "0",
      "0.00",
      "-1",
      "1e2",
      "1,50",
      "$1",
      " ",
      "abc",
      "1.",
      ".5",
      "Infinity",
    ]) {
      expect(capUsd(cap.trim())).toBeNull();
      expect(relinkArgs(["ornek", "--run", "--cap", cap]).ok).toBe(false);
    }
    expect(capUsd("0.75")).toBe(0.75);
    expect(capUsd("12")).toBe(12);
  });

  it("prices pieces at piece_usd, rounded up to the cent", () => {
    // run 6 of T8-3: 88 pieces at 0.0076 is 0.6688, so 0.67
    expect(expectedCents(88, 0.0076)).toBe(67);
    expect(expectedCents(0, 0.0076)).toBe(0);
    expect(expectedCents(100, 0.01)).toBe(100);
    expect(expectedCents(1, 0.0076)).toBe(1);
  });
});

describe("pnpm engine:relink, its refusals before it signs in (S1.5)", () => {
  it("says the use and exits 2, with no word it was given in its answer", async () => {
    const r = await run(["Örnek Gizli Ad"]);
    expect(r.status).toBe(2);
    expect(r.text).toBe("Use: pnpm engine:relink <brain> --plan | --run --cap <usd>");
    const cap = await run(["ornek-gizli", "--run", "--cap", "Örnek"]);
    expect(cap.status).toBe(2);
    expect(cap.text).toBe(
      "The cap must be a plain number of dollars above 0, like 1.50. Nothing was queued.",
    );
    expect(cap.text).not.toMatch(/ornek|Örnek/);
  });

  it("needs the hq_access login", async () => {
    const r = await run(["ornek", "--plan"], {});
    expect(r.status).toBe(2);
    expect(r.text).toContain("ACCESS_DATABASE_URL is not set");
  });
});
