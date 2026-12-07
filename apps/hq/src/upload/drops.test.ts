import { describe, expect, it } from "vitest";
import { dropWords } from "./drops.js";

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
