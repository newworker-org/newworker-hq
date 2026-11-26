import { describe, expect, it } from "vitest";
import { brain } from "../src/index.js";

// brain.next_meeting stands for every date column: they share one schema.
const day = brain.shape.next_meeting;

describe("a date column", () => {
  it("takes the text form as it is", () => {
    expect(day.parse("2026-12-01")).toBe("2026-12-01");
  });

  it("takes the Date the driver returns (local midnight) and keeps the same day", () => {
    expect(day.parse(new Date(2026, 11, 1))).toBe("2026-12-01");
    expect(day.parse(new Date(2026, 0, 31))).toBe("2026-01-31");
    expect(day.parse(new Date(2024, 1, 29))).toBe("2024-02-29");
  });

  it("stays empty when empty, and refuses what is not a date", () => {
    expect(day.parse(null)).toBeNull();
    expect(day.safeParse("01.12.2026").success).toBe(false);
    expect(day.safeParse(new Date("nonsense")).success).toBe(false);
    expect(day.safeParse(20261201).success).toBe(false);
  });
});
