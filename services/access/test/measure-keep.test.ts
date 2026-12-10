// M1: the keep rule, the measuring config and the counts of a marked run. Made-up ids only.
// Each test fails when its rule is taken out of src/measure/keep.ts, config.ts or cli/measure.ts.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { countsOf, measure, weigh } from "../src/cli/measure.js";
import { parseMeasureConfig, readMeasureConfig } from "../src/measure/config.js";
import { keepRule, type ResultMark, signTestP } from "../src/measure/keep.js";
import { codeVersion, configVersion } from "../src/measure/versions.js";

const marks = (list: ResultMark[]) => Object.fromEntries(list.map((m, i) => [`q${i + 1}`, m]));
const base = { oldMadeUp: [], newMadeUp: [], leaks: 0, alpha: 0.05 };

describe("the sign test", () => {
  it("gives the exact one-sided chance", () => {
    expect(signTestP(0, 0)).toBe(1);
    expect(signTestP(5, 0)).toBeCloseTo(1 / 32, 10);
    expect(signTestP(3, 3)).toBeCloseTo(0.65625, 10);
    // 300 questions: about ten more wins than losses is the line (page 2, section 6)
    expect(signTestP(30, 15)).toBeLessThan(0.05);
    expect(signTestP(20, 15)).toBeGreaterThan(0.05);
  });
});

describe("the keep rule", () => {
  it("keeps a change whose wins beat its losses beyond chance, with nothing lost", () => {
    const k = keepRule({
      ...base,
      old: marks(Array(8).fill("wrong")),
      new: marks(Array(8).fill("right")),
    });
    expect(k.verdict).toBe("keep");
    expect([k.wins, k.losses, k.shared]).toEqual([8, 0, 8]);
  });
  it("drops a change whose wins are within chance", () => {
    const k = keepRule({
      ...base,
      old: marks(["wrong", "wrong", "right", "right"]),
      new: marks(["right", "right", "wrong", "right"]),
    });
    expect(k.verdict).toBe("drop");
    expect(k.reasons.join(" ")).toContain("within chance");
  });
  it("asks for a yes when a question went from right to worse, and names it", () => {
    const old = marks([...Array(9).fill("wrong"), "right"]);
    const now = marks([...Array(9).fill("right"), "partly"]);
    const k = keepRule({ ...base, old, new: now });
    expect(k.verdict).toBe("needs_yes");
    expect(k.right_to_worse).toEqual(["q10"]);
  });
  it("drops on a new made-up answer or a leak, whatever the wins", () => {
    const old = marks(Array(8).fill("wrong"));
    const now = marks(Array(8).fill("right"));
    expect(keepRule({ ...base, old, new: now, newMadeUp: ["q1"] }).verdict).toBe("drop");
    expect(keepRule({ ...base, old, new: now, newMadeUp: ["q1"], oldMadeUp: ["q1"] }).verdict).toBe(
      "keep",
    );
    expect(keepRule({ ...base, old, new: now, leaks: 1 }).verdict).toBe("drop");
  });
  it("counts only wrong to right and right to wrong; right to partly still needs a yes", () => {
    const k = keepRule({
      ...base,
      old: marks(["wrong", "partly", "right", ...Array(8).fill("wrong")]),
      new: marks(["partly", "right", "partly", ...Array(8).fill("right")]),
    });
    expect([k.wins, k.losses]).toEqual([8, 0]);
    expect(k.right_to_worse).toEqual(["q3"]);
    expect(k.verdict).toBe("needs_yes");
  });
  it("weighs only questions both sides marked by key", () => {
    const k = keepRule({
      ...base,
      old: { q1: "wrong", q2: "not_key_marked", q3: "wrong" },
      new: { q1: "right", q2: "right", q4: "right" },
    });
    expect([k.shared, k.wins]).toEqual([1, 1]);
  });
});

describe("the counts of a marked run", () => {
  const file = {
    marks: [
      { id: "a", mark: "right" as const, answered_absent: false },
      { id: "b", mark: "wrong" as const, answered_absent: true },
      { id: "c", mark: "partly" as const, answered_absent: false },
    ],
    scoreboard: {
      answers: [
        { id: "a", dollars: 0.05, seconds: 7 },
        { id: "b", dollars: 0.07, seconds: 8 },
        { id: "c", dollars: null, seconds: null },
      ],
    },
  };
  it("counts marks, made-up answers and cost, ids only", () => {
    const { counts, cost } = countsOf(file);
    expect(counts).toMatchObject({
      questions: 3,
      right: 1,
      wrong: 1,
      partly: 1,
      made_up: 1,
      made_up_ids: ["b"],
    });
    expect(cost).toBeCloseTo(0.12, 10);
    expect(JSON.stringify(counts)).not.toContain("Örnek");
  });
  it("the same marks twice give the same counts, and weigh as no change", () => {
    const one = countsOf(file).counts;
    const two = countsOf(file).counts;
    expect(two).toEqual(one);
    expect(weigh(one, two, 0.05)?.verdict).toBe("drop");
    expect(weigh({}, two, 0.05)).toBeNull();
  });
});

describe("the measuring config and versions", () => {
  it("reads the file in the repository", () => {
    expect(readMeasureConfig().month_cap_usd).toBe(150);
  });
  it("refuses a bad file", () => {
    expect(
      parseMeasureConfig(
        "version: 1\nanswer_usd: -1\nquick_questions: 20\nmonth_cap_usd: 150\nbrain_month_cap_usd: 150\nkeep_alpha: 0.05\n",
      ).ok,
    ).toBe(false);
    expect(
      parseMeasureConfig(
        "version: 1\nanswer_usd: 0.06\nquick_questions: 20\nmonth_cap_usd: 150\nbrain_month_cap_usd: 150\nkeep_alpha: 0.05\nextra: 1\n",
      ).ok,
    ).toBe(false);
    expect(parseMeasureConfig(": :").ok).toBe(false);
  });
  it("names the same code and config twice", () => {
    expect(configVersion()).toBe(configVersion());
    expect(configVersion()).toMatch(/^[0-9a-f]{12}$/);
    expect(codeVersion().length).toBeGreaterThan(0);
  });
});

describe("pnpm measure run without --paid", () => {
  it("shows the price and runs nothing, with no database", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ornek-measure-"));
    try {
      const file = join(dir, "q.json");
      const q = {
        question: "Örnek soru?",
        kind: "lookup",
        true_answer: "Örnek",
        level: 2,
        asked_as: { level: 2, sections: ["B"] },
      };
      writeFileSync(file, JSON.stringify({ questions: Array(20).fill(q) }));
      const lines: string[] = [];
      let examCalls = 0;
      const code = await measure(
        {},
        ["run", "--brain", "ornek", "--file", file, "--set", "quick-20", "--by", "a@example.com"],
        (l) => lines.push(l),
        async () => {
          examCalls += 1;
          return 0;
        },
      );
      expect(code).toBe(0);
      expect(examCalls).toBe(0);
      expect(lines.join("\n")).toContain("20 questions, about 1.20 USD");
      expect(lines.join("\n")).toContain("Nothing was run");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it("refuses an out folder inside the repository before anything runs", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ornek-measure-"));
    try {
      const file = join(dir, "q.json");
      const q = {
        question: "Örnek soru?",
        kind: "lookup",
        true_answer: "Örnek",
        level: 2,
        asked_as: { level: 2, sections: ["B"] },
      };
      writeFileSync(file, JSON.stringify({ questions: [q] }));
      const lines: string[] = [];
      const inRepo = join(import.meta.dirname, "..", "..", "..", "exam", "runs", "x");
      const args = [
        "run",
        "--brain",
        "ornek",
        "--file",
        file,
        "--set",
        "s",
        "--by",
        "a@example.com",
      ];
      expect(await measure({}, [...args, "--out", inRepo], (l) => lines.push(l))).toBe(2);
      expect(lines.join("\n")).toContain("inside the repository");
      // a folder outside the repository that is not on the never-load list is refused too
      expect(await measure({}, [...args, "--out", join(dir, "runs")], (l) => lines.push(l))).toBe(
        2,
      );
      expect(
        await measure({}, [...args, "--out", join(dir, "exam", "runs")], (l) => lines.push(l)),
      ).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it("refuses a hand run with no person", async () => {
    const lines: string[] = [];
    const code = await measure({}, ["run", "--brain", "ornek", "--file", "x", "--set", "s"], (l) =>
      lines.push(l),
    );
    expect(code).toBe(2);
  });
});
