// The re-sort pass's rule (data/release.ts): which waiting facts are held and which are released. Pure.
import { describe, expect, it } from "vitest";
import { readReleaseArgs } from "../src/cli/engine-release.js";
import { holds, type OpenItem, oldReason } from "../src/data/release.js";

const config = { lowConfidence: { verdicts: new Set(["not_sure"]) } };
const approve = (...reasons: string[]): OpenItem => ({
  kind: "approve",
  reasons,
});

describe("the release rule", () => {
  it.each([
    [["area_money"], "holds", false],
    [["area_people"], "holds", false],
    [["area_money", "area_people"], "holds", false],
    [["low_confidence"], "holds", false],
    [["low_confidence"], null, false],
    [["low_confidence"], "not_sure", true],
    [["area_money", "low_confidence"], "not_sure", true],
    [["clash"], "holds", true],
    [["touches_confirmed"], "holds", true],
    [["low_confidence", "not_compared"], "holds", true],
    [["area_money", "touches_confirmed"], "holds", true],
  ])("reasons %j, verdict %s: held %s", (reasons, verdict, held) => {
    expect(holds([approve(...reasons)], verdict, config)).toBe(held);
  });

  it("an item of kind clash holds, whatever its reasons say", () => {
    expect(holds([{ kind: "clash", reasons: ["area_money"] }], "holds", config)).toBe(true);
  });

  it("an item with no list of reasons is not the Sorter's: it holds", () => {
    expect(holds([{ kind: "approve", reasons: null }], "holds", config)).toBe(true);
  });

  it("an unknown reason, or none at all, holds: the rule is an allow list", () => {
    expect(holds([approve("something_new")], "holds", config)).toBe(true);
    expect(holds([approve("area_money", "something_new")], "holds", config)).toBe(true);
    expect(holds([approve()], "holds", config)).toBe(true);
    expect(holds([], "holds", config)).toBe(true);
  });

  it("with two items, one that holds is enough", () => {
    expect(holds([approve("area_money"), approve("clash")], "holds", config)).toBe(true);
    expect(holds([approve("area_money"), approve("area_people")], "holds", config)).toBe(false);
  });

  it("names a fact by the first reason of its first item", () => {
    expect(oldReason([approve("area_money", "low_confidence")])).toBe("area_money");
    expect(oldReason([])).toBe("none");
  });

  it("reads the runner's arguments", () => {
    expect(readReleaseArgs(["--all"])).toEqual({
      ok: true,
      brain: null,
      apply: false,
    });
    expect(readReleaseArgs(["--brain", "x", "--apply"])).toEqual({
      ok: true,
      brain: "x",
      apply: true,
    });
    expect(readReleaseArgs([]).ok).toBe(false);
    expect(readReleaseArgs(["--all", "--brain", "x"]).ok).toBe(false);
    expect(readReleaseArgs(["--all", "--dry", "--apply"]).ok).toBe(false);
  });
});
