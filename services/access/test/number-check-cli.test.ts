// N2: the free sheet command prints counts only. The sheet here is made up.

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { engineNumberCheck, shapeOf } from "../src/cli/engine-number-check.js";

const SHEET = `run: "r"
brain: "örnek"
exam: "brain"
questions:
  - n: 1
    id: "q1"
    known:
      - "Örnek Ltd. 5 çalışan aldı."
    thinking_not_graded: "Örnek Ltd. 3.000.000 TL ödedi. [code check (number): the number 3000000 is not in its fact]\\ncode check (date): the date 2027-02-01 is not in its fact"
  - n: 2
    id: "q2"
    known: []
    thinking_not_graded: "code check (number): the word \\"kilogram\\" next to 50 is not next to it in its fact\\ncode check (number): the number 17 is not in its fact"
`;

describe("pnpm engine:number-check sheet", () => {
  it("says it is an upper bound first, and prints counts only", async () => {
    const dir = mkdtempSync(join(tmpdir(), "n2-"));
    writeFileSync(join(dir, "a.yaml"), SHEET);
    const lines: string[] = [];
    expect(await engineNumberCheck({}, ["sheet", dir], (l) => lines.push(l))).toBe(0);
    expect(lines[0]).toMatch(/upper bound/);
    expect(lines.join("\n")).toContain("refused blocks: number 3  date 1");
    expect(lines.join("\n")).toContain("known filled: 1 of 2 questions");
    expect(lines.join("\n")).toContain("could clear (upper bound): 2  cannot clear: 2");
    expect(lines.join("\n")).not.toMatch(/Örnek|3000000|2027|kilogram|çalışan/);
  });
  it("reads a reason line by its shape", () => {
    expect(shapeOf("the number 1.25 is not in its fact")).toEqual({
      shape: "number",
      couldClear: true,
    });
    expect(shapeOf("the number 17 is not in its fact").couldClear).toBe(false);
    expect(shapeOf('the number word "bes" is not in its fact').shape).toBe("number_word");
    expect(shapeOf("the date 2027-02-01 is not in its fact").couldClear).toBe(false);
  });
  it("refuses a path that is not there", async () => {
    expect(await engineNumberCheck({}, ["sheet", "/nowhere/x.yaml"], () => {})).toBe(1);
  });
});
