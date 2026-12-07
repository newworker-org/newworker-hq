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
  });
});
