// R4.3: a found mark is yellow for 4 s and fades back in 600 ms (flash.ts). Pure.

import { describe, expect, it } from "vitest";
import { FLASH_FADE_MS, FLASH_HOLD_MS, flashColour, newlyFound } from "./flash.js";

const BASE = [0, 0, 1] as const;
const YELLOW = [1, 1, 0] as const;

describe("a found mark's yellow", () => {
  it("is yellow for 4 s, half way back 300 ms into the fade, and its own colour after", () => {
    expect(flashColour(BASE, YELLOW, 0)).toEqual([1, 1, 0]);
    expect(flashColour(BASE, YELLOW, FLASH_HOLD_MS - 1)).toEqual([1, 1, 0]);
    expect(flashColour(BASE, YELLOW, FLASH_HOLD_MS + FLASH_FADE_MS / 2)).toEqual([0.5, 0.5, 0.5]);
    expect(flashColour(BASE, YELLOW, FLASH_HOLD_MS + FLASH_FADE_MS)).toBeNull();
  });

  it("with reduced motion, stays yellow 4 s and then is its own colour at once", () => {
    expect(flashColour(BASE, YELLOW, FLASH_HOLD_MS - 1, true)).toEqual([1, 1, 0]);
    expect(flashColour(BASE, YELLOW, FLASH_HOLD_MS, true)).toBeNull();
  });
});

describe("what was just found", () => {
  it("is a question open in the read before and answered in this one", () => {
    const before = [{ question_code: "I3" }, { question_code: "B3" }];
    const now = [{ question_code: "I3" }, { question_code: "K1" }];
    expect(newlyFound(before, now)).toEqual(["I3"]);
  });

  it("is nothing on the first read of the page: what stands is not news", () => {
    expect(newlyFound(null, [{ question_code: "I3" }])).toEqual([]);
  });
});
