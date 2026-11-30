// C1: the free reading check. Made-up "Örnek" passages only. Each test fails when its rule is
// taken out of src/measure/reading-check.ts.

import { describe, expect, it } from "vitest";
import { checkRecord, formatOf, totals, totalsLine } from "../src/measure/reading-check.js";

const at = (start: number, body: string) => ({ start, end: start + body.length, body });

describe("gaps and overlaps", () => {
  it("counts the text between passages, the biggest gaps first, and says where", () => {
    const a = at(0, "Örnek bir.");
    const b = at(a.end + 2, "Örnek iki.");
    const c = at(b.end + 40, "Örnek üç.");
    const r = checkRecord([c, a, b]);
    expect(r.gap_chars).toBe(42);
    expect(r.biggest_gaps).toEqual([
      [40, b.end],
      [2, a.end],
    ]);
    expect(r.span_chars).toBe(c.end);
    expect(r.overlap_chars).toBe(0);
    expect(r.length_mismatch).toBe(0);
  });
  it("counts overlaps and a body that is not the length its offsets say", () => {
    const r = checkRecord([at(0, "Örnek uzun bir cümle."), { start: 10, end: 40, body: "kısa" }]);
    expect(r.overlap_chars).toBeGreaterThan(0);
    expect(r.length_mismatch).toBe(1);
  });
});

describe("what reading left in the passages", () => {
  const one = (body: string) => checkRecord([at(0, body)]);
  it("ligature letters", () => {
    expect(one("Örnek ﬁyat ve ﬂuor").ligature_passages).toBe(1);
    expect(one("Örnek fiyat").ligature_passages).toBe(0);
  });
  it("a word broken by a hyphen at a line end, not a dash inside a line", () => {
    expect(one("Örnek bel-\nge okundu").hyphen_break_passages).toBe(1);
    expect(one("Örnek bel- \n  ge okundu").hyphen_break_passages).toBe(1);
    expect(one("Örnek A-B ve C-D").hyphen_break_passages).toBe(0);
    expect(one("Örnek -\nGe").hyphen_break_passages).toBe(0);
  });
  it("soft hyphens", () => {
    expect(one("Örnek bel­ge").soft_hyphen_passages).toBe(1);
    expect(one("Örnek belge").soft_hyphen_passages).toBe(0);
  });
});

describe("repeated lines (headers and footers)", () => {
  const body = (n: number) =>
    `Örnek Şirket gizli rapor\nbu sayfanın kendi cümlesi sayı ${n}.\nSayfa`;
  const make = (count: number) => {
    let pos = 0;
    return Array.from({ length: count }, (_, i) => {
      const p = at(pos, body(i));
      pos = p.end + 2;
      return p;
    });
  };
  it("a line in five passages or more counts, once, with the passages it touches", () => {
    const r = checkRecord(make(6));
    expect(r.repeated_lines).toBe(1);
    expect(r.repeated_line_passages).toBe(6);
  });
  it("four passages are not enough, and a short line like 'Sayfa' never counts", () => {
    expect(checkRecord(make(4)).repeated_lines).toBe(0);
  });
});

describe("totals by format", () => {
  it("names a format from its mime type", () => {
    expect(formatOf("application/pdf")).toBe("pdf");
    expect(formatOf("text/html")).toBe("html");
    expect(formatOf("text/markdown")).toBe("markdown");
    expect(formatOf("text/plain")).toBe("text");
    expect(formatOf(null)).toBe("unknown");
  });
  it("adds files up and prints counts only", () => {
    const a = checkRecord([at(0, "Örnek ﬁyat"), at(30, "Örnek iki.")]);
    const b = checkRecord([at(0, "Örnek bir."), at(200, "Örnek iki.")]);
    const t = totals([a, b]);
    expect(t).toMatchObject({
      files: 2,
      passages: 4,
      ligature_passages: 1,
      files_with_gap_over_50: 1,
    });
    const line = totalsLine("All", t);
    expect(line).toContain("ligature passages 1");
    expect(line).not.toContain("Örnek");
  });
});
