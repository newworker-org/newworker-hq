import { describe, expect, it } from "vitest";
import { type Line, litLines } from "./lit.js";

// Dot 0 the centre; dots 1, 2, 6 hubs of things 0, 1, 2; 3 and 4 bilgi of thing 0; 5 of thing 1.
const thingOf = [-1, 0, 1, 0, 0, 1, 2];
const level = [0, 1, 1, 2, 2, 2, 1];
const rel: Line[] = [
  [1, 2, 0, 3], // a link from thing 0 to thing 1
  [2, 6, 1, 2], // a link from thing 1 to thing 2
];

describe("litLines", () => {
  it("with a topic selected, lights its own links only", () => {
    expect([...litLines(rel, 1, thingOf, level)]).toEqual([2, 0]);
    expect([...litLines(rel, 2, thingOf, level)]).toEqual([2, 2]);
  });

  it("with one of a topic's facts selected, lights the topic's links", () => {
    expect([...litLines(rel, 3, thingOf, level)]).toEqual([2, 0]);
    expect([...litLines(rel, 5, thingOf, level)]).toEqual([2, 2]);
  });

  it("with the company in the middle selected, lights no link (the map keeps its rest look)", () => {
    expect([...litLines(rel, 0, thingOf, level)]).toEqual([0, 0]);
  });

  it("with no links there is nothing to light", () => {
    expect([...litLines([], 1, thingOf, level)]).toEqual([]);
  });
});
