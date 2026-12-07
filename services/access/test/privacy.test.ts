import { describe, expect, it } from "vitest";
import { mayHold } from "../src/data/privacy.js";
import { levelOf } from "../src/model/index.js";

describe("who may change the level 3 switch", () => {
  it("level 3 may not, level 4 may", () => {
    expect(mayHold(3)).toBe(false);
    expect(mayHold(2)).toBe(false);
    expect(mayHold(4)).toBe(true);
  });
});

describe("the level a model call carries", () => {
  it("is 1 or 2 only when stated so", () => {
    expect(levelOf(1)).toBe(1);
    expect(levelOf(2)).toBe(2);
  });

  it("is 4 for anything else, so a held Brain refuses it", () => {
    for (const stated of [undefined, 3, 4, 0, null, "3", "1", 2.5, -1, Number.NaN, 5]) {
      expect(levelOf(stated)).toBe(4);
    }
  });
});
