// The Reader's checks done by code, with no database (src/work/reader-text.ts).

import { describe, expect, it } from "vitest";
import {
  batches,
  dateIn,
  findAll,
  headingDate,
  isTableRow,
  missingFrom,
  normal,
} from "../src/work/reader-text.js";

describe("reader text checks", () => {
  it("Turkish letters match across case", () => {
    expect(findAll("İSTANBUL ışığı ŞİŞE ĞÜZEL", "istanbul IŞIĞI şişe ğüzel")).toHaveLength(1);
    // I and ı are different letters in Turkish: "Istanbul" does not match "İstanbul".
    expect(findAll("İstanbul", "Istanbul")).toHaveLength(0);
  });
  it("ignores spaces, curly quotes and a hyphen at a line break", () => {
    expect(normal("“Örnek”  sözleş-\n  meyi").text).toBe("örnek sözleşmeyi");
    expect(normal("a-b").text).toBe("a-b");
  });
  it("finds a quote twice, and where it is", () => {
    expect(findAll("abc def abc def", "abc def")).toHaveLength(2);
    expect(findAll("xx Örnek yy", "örnek")[0]).toEqual({ start: 3, end: 8 });
  });
  it("knows a table row", () => {
    const body = "Ad | Tutar\nÖrnek | 5";
    expect(isTableRow(body, { start: 11, end: 20 })).toBe(true);
    expect(isTableRow(body, { start: 11, end: 16 })).toBe(false);
  });
  it("numbers and months in a statement must be in the evidence", () => {
    expect(missingFrom("1.250 TL ödendi", "tutar 1250 TL")).toEqual([]);
    expect(missingFrom("2030 yılında", "2026 yılında")).toEqual(["2030"]);
    expect(missingFrom("Mart ayında", "Mart'ta")).toEqual([]);
    expect(missingFrom("Mart ayında", "Nisan'da")).toEqual(["ay 03"]);
  });
  it("reads full dates", () => {
    expect(dateIn("12 Mart 2025")).toBe("2025-03-12");
    expect(dateIn("3.4.2024")).toBe("2024-04-03");
    expect(dateIn("2025-02-30")).toBeNull();
    expect(headingDate(["Belge", "Toplantı 1 Ocak 2026", "Karar"])).toBe("2026-01-01");
  });
  it("cuts batches at page or heading borders", () => {
    const w = (n: number) => Array.from({ length: n }, () => "a").join(" ");
    const p = (page: number, context: string, n: number) => ({
      id: `${page}${context}`,
      record_id: "r",
      page,
      body: w(n),
      context,
    });
    const out = batches([p(1, "A", 2000), p(1, "A", 1500), p(1, "A", 100), p(2, "B", 100)]);
    // Size is reached inside heading A, so it closes where the page changes.
    expect(out.map((b) => b.length)).toEqual([3, 1]);
    expect(batches([p(1, "A", 100)])).toHaveLength(1);
  });
});
