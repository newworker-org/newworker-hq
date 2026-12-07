import { describe, expect, it } from "vitest";
import { dropWords, halfDone, REOPEN_WITHIN_MS } from "./drops.js";

const at = new Date(2026, 11, 7, 11, 21).toISOString();

describe("a past drop's name", () => {
  it("is its time, its first file and how many more", () => {
    expect(dropWords(at, "Örnek Fatura 1.pdf", 44)).toBe(
      "7 Ara 11:21 · Örnek Fatura 1.pdf ve 43 dosya",
    );
    expect(dropWords(at, "Örnek Fatura 1.pdf", 1)).toBe("7 Ara 11:21 · Örnek Fatura 1.pdf");
    expect(dropWords(at, undefined, 44)).toBe("7 Ara 11:21 · 44 dosya");
    expect(dropWords(at, undefined, null)).toBe("7 Ara 11:21");
  });
});

describe("a drop whose sending was cut", () => {
  const made = "2026-12-07T08:00:00Z";
  const later = (ms: number) => Date.parse(made) + ms;
  it("is Yarım kaldı when a file is still marked as being sent 10 minutes on, and not before", () => {
    const cut = { files: 3, "upload:sending": 1 };
    expect(halfDone(false, cut, made, later(REOPEN_WITHIN_MS + 1))).toBe(true);
    expect(halfDone(false, cut, made, later(60_000))).toBe(false);
    expect(halfDone(true, cut, made, later(REOPEN_WITHIN_MS + 1))).toBe(false);
    expect(halfDone(false, { files: 3 }, made, later(REOPEN_WITHIN_MS + 1))).toBe(false);
  });
});
