import { describe, expect, it } from "vitest";
import { STEPS } from "../upload/steps.js";
import { RECORD_STATE_WORD, TRUST_WORD } from "./wordlist.js";

describe("one word for one state", () => {
  it("the upload panel's four steps are the record's four states", () => {
    const { received, parsed, sorted, read } = RECORD_STATE_WORD;
    expect([...STEPS]).toEqual([received, parsed, sorted, read]);
  });

  it("no two trust states share a word", () => {
    const words = Object.values(TRUST_WORD);
    expect(new Set(words).size).toBe(words.length);
  });
});
