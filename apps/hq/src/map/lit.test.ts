import { describe, expect, it } from "vitest";
import { type Line, litLines } from "./lit.js";

// Dot 0 the centre; dots 1 and 2 hubs of things 0 and 1 (area 0 and 1); 3 and 4 bilgi of thing 0; 5 of thing 1.
const thingOf = [-1, 0, 1, 0, 0, 1];
const level = [0, 1, 1, 2, 2, 2];
const rel: Line[] = [
  [0, 1, 0, 1], // sheaf to thing 0
  [0, 2, 1, 1], // sheaf to thing 1
  [1, 3, 0, 0], // thing 0's bilgi
  [1, 4, 0, 0],
  [2, 5, 1, 0], // thing 1's bilgi
  [1, 2, 0, 3], // a tie
];

describe("litLines", () => {
  it("with a thing selected, lights its bilgi lines and ties, never the sheaf line to it", () => {
    expect([...litLines(rel, 1, thingOf, level)]).toEqual([0, 0, 2, 2, 0, 2]);
  });

  it("with a bilgi dot selected, lights only its own line", () => {
    expect([...litLines(rel, 3, thingOf, level)]).toEqual([0, 0, 2, 0, 0, 0]);
  });

  it("with the centre selected, the sheaf is its own", () => {
    expect([...litLines(rel, 0, thingOf, level)]).toEqual([2, 2, 0, 0, 0, 0]);
  });
});
