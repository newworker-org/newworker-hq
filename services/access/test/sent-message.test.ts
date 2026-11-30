// B2: the short-search alarm in the "sent" step of a live answer. Made-up ids only.
import { describe, expect, it } from "vitest";
import { MEANING_EXACT_UNDER, meaningIndexName } from "../src/data/passages.js";
import { PASSAGES_ANSWERED, sentMessage } from "../src/work/passages.js";

const ids = (n: number) => Array.from({ length: n }, (_, i) => `id-${i}`);

describe("the sent step's short-search alarm", () => {
  it("says what was asked, what the asker may see, and how the lists were made", () => {
    const m = sentMessage(ids(20), true, { visible: 500, meaningPath: "index", fallbacks: 1 });
    expect(m).toMatchObject({
      asked: PASSAGES_ANSWERED,
      visible: 500,
      short: false,
      meaning_path: "index",
      index_fallbacks: 1,
      meaning: true,
    });
    expect(m.passages).toHaveLength(20);
  });
  it("is short when search by meaning ran and fewer than min(asked, visible) were sent", () => {
    expect(sentMessage(ids(12), true, { visible: 500 }).short).toBe(true);
    expect(sentMessage(ids(7), true, { visible: 7 }).short).toBe(false);
    expect(sentMessage(ids(6), true, { visible: 7 }).short).toBe(true);
  });
  it("is never flagged for a words-only search, or when the search did not say what is visible", () => {
    expect(sentMessage(ids(2), false, { visible: 500 }).short).toBe(false);
    expect(sentMessage(ids(2), true, {}).short).toBe(false);
    expect(sentMessage(ids(2), true, {}).visible).toBeNull();
    expect(sentMessage(ids(0), true, { visible: null }).short).toBe(false);
  });
});

describe("the meaning index's name", () => {
  it("is one name for each Brain, from its id alone", () => {
    const a = "0f8fad5b-d9cb-469f-a165-70867728950e";
    expect(meaningIndexName(a)).toBe("passage_meaning_0f8fad5bd9cb469fa16570867728950e");
    expect(meaningIndexName(a.toUpperCase())).toBe(meaningIndexName(a));
    expect(meaningIndexName(a)).not.toBe(meaningIndexName("1f8fad5b-d9cb-469f-a165-70867728950e"));
  });
  it("the size line is 20,000 visible passages (call)", () => {
    expect(MEANING_EXACT_UNDER).toBe(20_000);
  });
});
