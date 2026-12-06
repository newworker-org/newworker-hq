import { describe, expect, it } from "vitest";
import { markSpans } from "./pii.js";

describe("markSpans", () => {
  it("leaves a text with no span as one plain piece", () => {
    expect(markSpans("Örnek metin", undefined)).toEqual([{ text: "Örnek metin", marked: false }]);
    expect(markSpans("Örnek metin", [])).toEqual([{ text: "Örnek metin", marked: false }]);
  });
  it("splits plain, marked, plain", () => {
    expect(markSpans("Ara: 0555 000 00 00 ile.", [{ start: 5, end: 19 }])).toEqual([
      { text: "Ara: ", marked: false },
      { text: "0555 000 00 00", marked: true },
      { text: " ile.", marked: false },
    ]);
  });
  it("counts code points: an emoji before a span is one step", () => {
    expect(markSpans("😀 Örnek Kişi", [{ start: 2, end: 13 }])).toEqual([
      { text: "😀 ", marked: false },
      { text: "Örnek Kişi", marked: true },
    ]);
  });
  it("clamps a span past the end and skips an empty, a backwards and an overlapping one", () => {
    expect(markSpans("abcdef", [{ start: 4, end: 99 }])).toEqual([
      { text: "abcd", marked: false },
      { text: "ef", marked: true },
    ]);
    expect(markSpans("abcdef", [{ start: 3, end: 3 }])).toEqual([
      { text: "abcdef", marked: false },
    ]);
    expect(markSpans("abcdef", [{ start: 4, end: 2 }])).toEqual([
      { text: "abcdef", marked: false },
    ]);
    expect(markSpans("abcdef", [{ start: 90, end: 99 }])).toEqual([
      { text: "abcdef", marked: false },
    ]);
    expect(
      markSpans("abcdef", [
        { start: 1, end: 4 },
        { start: 3, end: 5 },
      ]),
    ).toEqual([
      { text: "a", marked: false },
      { text: "bcd", marked: true },
      { text: "ef", marked: false },
    ]);
  });
});
