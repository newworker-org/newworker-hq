// A file the Brain already had is a repeat (Tekrar), never an unread one (Okunamayan).
import { describe, expect, it } from "vitest";
import { eleven, repeatOf, unreadOf } from "./counts.js";

describe("seen files in the counts of a review", () => {
  it("counts a refused-as-seen upload under Tekrar and not under Okunamayan", () => {
    const counts = {
      "upload:refused:seen": 1,
      "upload:refused:damaged": 2,
      "upload:seen": 3,
      "file:skipped": 1,
    };
    expect(repeatOf(counts)).toBe(4);
    expect(unreadOf(counts)).toBe(3);
    const by = Object.fromEntries(eleven(counts).map((k) => [k.key, k.n]));
    expect(by["upload:seen"]).toBe(4);
    expect(by.unread).toBe(3);
  });
});
