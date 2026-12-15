// The words of the heat map's key and chips (B5).

import { describe, expect, it } from "vitest";
import { ageText, barEnds, chipLine } from "./keys.js";

describe("the heat map's words", () => {
  it("say an age in days, months and years", () => {
    expect(ageText(0)).toBe("bugün");
    expect(ageText(12)).toBe("12 gün");
    expect(ageText(90)).toBe("3 ay");
    expect(ageText(365)).toBe("1 yıl");
    expect(ageText(800)).toBe("2 yıl");
  });

  it("name the two ends of the legend bar", () => {
    expect(barEnds("dikkat", 24)).toEqual(["0", "24"]);
    expect(barEnds("yas", 400)).toEqual(["bugün", "1 yıl"]);
  });

  it("give the chips in words, only those with a value", () => {
    expect(chipLine({ waiting: 3, days: 90, source: "Şirket belgesi" })).toBe(
      "Dikkat: 3 bekliyor · Yaş: 3 ay · Kaynak: Şirket belgesi",
    );
    expect(chipLine({ days: 0 })).toBe("Yaş: bugün");
    expect(chipLine({})).toBe("");
  });
});
