// The Brain line's marks (config/brain-line.yaml) and their verdicts. No database.

import { describe, expect, it } from "vitest";
import {
  parseBrainLineConfig,
  readBrainLineConfig,
  verdictLine1,
  verdictLine2,
  verdictLine5,
  verdictLine6,
  verdictLine7,
  verdictLinks,
} from "../src/measure/brain-line.js";

const c = readBrainLineConfig();

describe("config/brain-line.yaml", () => {
  it("holds the ruled marks, and no mark for lines 7 and 9", () => {
    expect(c.lines["1"].bad_subgroups_max).toBe(0);
    expect(c.lines["2"]).toMatchObject({ cut_names_max: 0, own_balls: 1 });
    expect(c.lines["3"]).toMatchObject({ found_min_percent: 90, wrong_max_percent: 5 });
    expect(c.lines["4"]).toMatchObject({ found_min_percent: 50, wrong_max_percent: 20 });
    expect(c.lines["5"].merged_max).toBe(0);
    expect(c.lines["6"]).toMatchObject({ right_min: 40, of: 60 });
    expect(c.lines["7"].found_min).toBeNull();
    expect(c.lines["9"].right_min).toBeNull();
  });
  it("refuses a file with a line missing or an unknown key", () => {
    expect(parseBrainLineConfig("version: 1\nlines: {}").ok).toBe(false);
    expect(parseBrainLineConfig(": : :").ok).toBe(false);
  });
});

describe("the verdicts", () => {
  it("lines 1, 2 and 5 pass only on zero (and one ball)", () => {
    expect(verdictLine1(c, 0)).toBe("PASS");
    expect(verdictLine1(c, 1)).toBe("FAIL");
    expect(verdictLine2(c, 0, 1)).toBe("PASS");
    expect(verdictLine2(c, 1, 1)).toBe("FAIL");
    expect(verdictLine2(c, 0, 2)).toBe("FAIL");
    expect(verdictLine2(c, 0, 0)).toBe("FAIL");
    expect(verdictLine2(c, null, 1)).toBe("PASS");
    expect(verdictLine5(c, 0)).toBe("PASS");
    expect(verdictLine5(c, 1)).toBe("FAIL");
  });
  it("line 3 and 4: found decides a fail; wrong waits for marks unless even the unknown ones pass", () => {
    const l3 = c.lines["3"];
    expect(verdictLinks(l3, 72, 81, 80, null, 0)).toBe("FAIL"); // 72 of 81 is 88.9%
    expect(verdictLinks(l3, 73, 81, 80, null, 0)).toBe("PASS"); // 90.1%, and nothing unknown
    expect(verdictLinks(l3, 73, 81, 100, null, 4)).toBe("PASS"); // 4 unknown of 100: at most 4%
    expect(verdictLinks(l3, 73, 81, 100, null, 6)).toBe("waits for a person's marks");
    expect(verdictLinks(l3, 73, 81, 100, 5, 40)).toBe("PASS"); // marks: 5 of 100
    expect(verdictLinks(l3, 73, 81, 100, 6, 40)).toBe("FAIL");
    const l4 = c.lines["4"];
    expect(verdictLinks(l4, 82, 171, 100, 20, 30)).toBe("FAIL"); // 48%: under 50
    expect(verdictLinks(l4, 86, 171, 100, 20, 30)).toBe("PASS"); // 50.3%, 1 in 5 wrong
    expect(verdictLinks(l4, 86, 171, 100, 21, 30)).toBe("FAIL");
  });
  it("line 6 passes from 40 right; line 7 has no mark until one is set", () => {
    expect(verdictLine6(c, 40)).toBe("PASS");
    expect(verdictLine6(c, 39)).toBe("FAIL");
    expect(verdictLine7(c, 220)).toBe("no mark");
  });
});
