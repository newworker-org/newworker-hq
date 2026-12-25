// The customer's own name in words that leave the house (src/case-run/secret.ts). Pure.

import { expect, it } from "vitest";
import { namesCustomer } from "../../src/case-run/secret.js";

const customer = { names: ["Örnek Ajans", "ornek-ajans"], site: "ornekdefter.example" };
const says = (text: string, brand = ["Örnek Saat"]) => namesCustomer(text, customer, brand);

it("is found however it is written", () => {
  for (const text of [
    "Örnek Ajans",
    "ORNEK AJANS müşterileri",
    "örnek ajans'ın işleri",
    "ornekajans örnek saat",
    "ornekdefter.example",
  ])
    expect(says(text), text).toBe(true);
});
it("is not seen in words that only look like it", () => {
  for (const text of [
    "örnek saat reklam ajansı",
    "örnek",
    "ajans değişikliği",
    "örnek saat ajans",
    "",
  ])
    expect(says(text), text).toBe(false);
});
it("may stand in the brand's own name", () => {
  expect(says("örnek ajans kahvesi", ["Örnek Ajans Kahvesi"])).toBe(false);
  expect(says("örnek ajans kahvesi örnek ajans", ["Örnek Ajans Kahvesi"])).toBe(true);
});
