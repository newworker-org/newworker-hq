// Task F11.1: a spend item's title is Turkish, from fixed words, never the model's or the database's reason.
import { describe, expect, it } from "vitest";
import { spendTitle } from "../src/model/spend-title.js";

describe("spendTitle", () => {
  it("names the cap when one refused the call, else the rule", () => {
    expect(spendTitle("model", "cap", "run")).toBe("Model çağrısı yapılmadı: turun sınırı doldu.");
    expect(spendTitle("model", "cap", "month")).toBe(
      "Model çağrısı yapılmadı: bu ayın sınırı doldu.",
    );
    expect(spendTitle("search", "cap", "worker")).toBe(
      "Web araması yapılmadı: ajanın sınırı doldu.",
    );
    expect(spendTitle("meaning", "no_route")).toBe(
      "Anlam çağrısı yapılmadı: bu iş için model seçilmemiş.",
    );
    expect(spendTitle("model", "no_price")).toBe(
      "Model çağrısı yapılmadı: modelin bugün için fiyatı yok.",
    );
    expect(spendTitle("model", "cap", "unknown")).toBe(
      "Model çağrısı yapılmadı: harcama sınırı doldu.",
    );
    expect(spendTitle("model", "cap")).toBe("Model çağrısı yapılmadı: harcama sınırı doldu.");
  });

  it("holds no English and no reason text", () => {
    for (const cap of [
      "worker",
      "run",
      "named_run",
      "round",
      "team",
      "ask_reserve",
      "brain_month",
      "month",
    ]) {
      expect(spendTitle("model", "cap", cap)).not.toMatch(/\b(was|not|made|by|the)\b/);
    }
  });
});
