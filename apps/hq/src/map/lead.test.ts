import { describe, expect, it } from "vitest";
import { wholeSentences } from "./QuickCard.js";

const lead =
  "Örnek Kimya, 2021'den beri Örnek Lojistik'in müşterisi ve yılda 18.000 ton taşıtıyor. Sözleşmenin yenileme tarihi iki belgede farklı yazıyor.";

describe("the quick card's lead", () => {
  it("keeps whole sentences that fit, so no cut falls after a full stop", () => {
    expect(wholeSentences(lead)).toBe(
      "Örnek Kimya, 2021'den beri Örnek Lojistik'in müşterisi ve yılda 18.000 ton taşıtıyor.",
    );
  });
  it("keeps both when there is room, and reads 18.000 as one number", () => {
    expect(wholeSentences(lead, 400)).toBe(lead);
  });
  it("leaves a long first sentence whole, for the clamp to cut", () => {
    expect(wholeSentences("Uzun bir cümle.", 5)).toBe("Uzun bir cümle.");
  });
});
