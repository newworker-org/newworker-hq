// The six-digit code (S4 rule 2, threat T5). No database.

import { describe, expect, it } from "vitest";
import { CODE_LIMIT, sixDigits } from "../src/share/code.js";

describe("sixDigits", () => {
  it("keeps leading zeros and is six digits", () => {
    const feed = (v: number) => (a: Uint32Array) => {
      a[0] = v;
      return a;
    };
    expect(sixDigits(feed(0))).toBe("000000");
    expect(sixDigits(feed(42))).toBe("000042");
    expect(sixDigits(feed(CODE_LIMIT - 1))).toBe("999999");
  });

  it("draws again for a value at or above 4,294,000,000", () => {
    const values = [4_294_000_000, 4_294_967_295, 4_294_000_001, 1_234_567];
    let at = 0;
    const code = sixDigits((a) => {
      a[0] = values[at++] as number;
      return a;
    });
    expect(at).toBe(4);
    expect(code).toBe("234567");
  });

  it("is uniform in every position over 100,000 codes (chi-square under 27.88, 9 degrees, p 0.001)", () => {
    const counts = Array.from({ length: 6 }, () => new Array<number>(10).fill(0));
    const N = 100_000;
    for (let i = 0; i < N; i++) {
      const code = sixDigits();
      expect(code).toMatch(/^\d{6}$/);
      for (let p = 0; p < 6; p++) {
        const column = counts[p] as number[];
        const digit = Number(code.charAt(p));
        column[digit] = (column[digit] ?? 0) + 1;
      }
    }
    for (const position of counts) {
      const expected = N / 10;
      const chi = position.reduce((sum, n) => sum + (n - expected) ** 2 / expected, 0);
      expect(chi).toBeLessThan(27.88);
    }
  });
});
