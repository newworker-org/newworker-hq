import { describe, expect, it } from "vitest";
import { mayHold } from "../src/data/privacy.js";

describe("who may change the level 3 switch", () => {
  it("level 3 may not, level 4 may", () => {
    expect(mayHold(3)).toBe(false);
    expect(mayHold(2)).toBe(false);
    expect(mayHold(4)).toBe(true);
  });
});
