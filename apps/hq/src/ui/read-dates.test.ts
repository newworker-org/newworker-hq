import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readDates } from "./read-dates";

describe("readDates", () => {
  it("writes an ISO day as a day in words", () => {
    expect(readDates("2022-07-15 tarihinde işe başlamıştır")).toBe(
      "15 Tem 2022 tarihinde işe başlamıştır",
    );
    expect(readDates("2025-03-01 tarihinden beri geçerlidir, 2026-01-09 öncesi değil")).toBe(
      "1 Mar 2025 tarihinden beri geçerlidir, 9 Oca 2026 öncesi değil",
    );
  });
  it("leaves what is not a day alone", () => {
    expect(readDates("2025-13-40 ve 12345-01-01 ve 2025-02-30")).toBe(
      "2025-13-40 ve 12345-01-01 ve 2025-02-30",
    );
    expect(readDates("Fatura 2024-0001")).toBe("Fatura 2024-0001");
    // Review SW6, 7: a day with a time after it is a timestamp, left whole.
    expect(readDates("2022-07-15T10:00 ve 2022-07-15:x")).toBe("2022-07-15T10:00 ve 2022-07-15:x");
  });
});

describe("where a fact's short line is drawn", () => {
  // Review SW6, 6: every screen file that draws "claim.short || …" draws it through readDates.
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((n) => {
      const p = join(dir, n);
      if (statSync(p).isDirectory()) return files(p);
      return /\.tsx$/.test(n) && !/\.test\./.test(n) ? [p] : [];
    });
  it("goes through readDates", () => {
    const drawing = files(join(import.meta.dirname, "..")).filter((p) =>
      /claim\.short (\|\||\?\?)/.test(readFileSync(p, "utf8")),
    );
    expect(drawing.length).toBeGreaterThanOrEqual(2);
    for (const p of drawing) {
      expect(readFileSync(p, "utf8"), p).toMatch(/readDates\(\s*(read\.data\?\.)?claim\.short/);
    }
  });
});
