// The way of a measure: the word and the part of the way, from values somebody wrote down.

import type { HubMeasure } from "@hq/contracts";
import { describe, expect, it } from "vitest";
import { wayOf } from "./Results.js";
import { W } from "./words.js";

const measure = (values: number[], goal: number | null, direction: "down" | "up" = "down") =>
  ({
    goal,
    direction,
    values: values.map((value, i) => ({ on: `2026-12-0${i + 1}`, value })),
  }) as HubMeasure;

describe("where a measure stands", () => {
  it("is at its goal once the last value reaches it, in either direction", () => {
    expect(wayOf(measure([18, 3], 3))).toMatchObject({ word: W.way.there, part: 1 });
    expect(wayOf(measure([10, 25], 20, "up"))).toMatchObject({ word: W.way.there });
  });
  it("is part of the way between its beginning and its goal", () => {
    expect(wayOf(measure([20, 15], 10))).toMatchObject({ word: W.way.better, part: 0.5 });
    expect(wayOf(measure([20, 20], 10))).toMatchObject({ word: W.way.same, part: 0 });
  });
  it("says plainly that it is worse, that there is one value, or none", () => {
    expect(wayOf(measure([20, 26], 10))).toMatchObject({ word: W.way.back, part: null });
    expect(wayOf(measure([20], 10))).toMatchObject({ word: W.way.first, part: null });
    expect(wayOf(measure([], 10))).toMatchObject({ word: W.way.none, part: null });
  });
  it("claims no part of a way that has no goal", () => {
    expect(wayOf(measure([20, 15], null))).toMatchObject({ word: W.way.better, part: null });
  });
});
