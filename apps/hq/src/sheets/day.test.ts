// @vitest-environment node
// The fix form's days are written as a Turkish reader writes them, gün.ay.yıl, in every browser.
import { describe, expect, it } from "vitest";
import { readDay } from "./FixForm.js";
import { findQuote, markText } from "./quote.js";

describe("readDay", () => {
  it("reads gün.ay.yıl as the contract's day, and leaves an empty field empty", () => {
    expect(readDay("31.03.2027")).toBe("2027-03-31");
    expect(readDay(" 1.2.2026 ")).toBe("2026-02-01");
    expect(readDay("")).toBe("");
  });
  it("refuses what is not a real day, and the browser's other orders", () => {
    for (const text of ["31.02.2027", "2027-03-31", "03/31/2027", "12.13.2026", "31.03.27"])
      expect(readDay(text), text).toBeNull();
  });
});

describe("the quote in its lines", () => {
  it("is found by code points and marked beside personal data, which wins inside it", () => {
    const text = "😀 Madde 9. Arayın 0555 tarihinde.";
    const at = findQuote(text, "Madde 9. Arayın 0555");
    expect(at).toEqual({ start: 2, end: 22 });
    const pieces = markText(text, at, [{ start: 18, end: 22 }]);
    expect(pieces.map((p) => [p.text, p.mark])).toEqual([
      ["😀 ", null],
      ["Madde 9. Arayın ", "quote"],
      ["0555", "pii"],
      [" tarihinde.", null],
    ]);
  });
  it("is not marked when the lines do not hold it word for word", () => {
    expect(findQuote("Başka bir metin.", "Madde 9.")).toBeNull();
  });
});
