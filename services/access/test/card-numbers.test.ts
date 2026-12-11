// R4.2: no number on the company card without its scope and its date (src/work/card-numbers.ts). Made-up data.

import type { CompanyCard } from "@hq/contracts";
import { describe, expect, it } from "vitest";
import { numberFacts, withScopeAndDate } from "../src/work/card-numbers.js";

const A = "00000000-0000-0000-0000-0000000000a1";
const B = "00000000-0000-0000-0000-0000000000a2";
const card = (): CompanyCard => ({
  title: "Örnek Franchise A.Ş.",
  tags: [],
  groups: [
    {
      key: "shape",
      fields: [
        { label: "Şube", value: "85 şube", state: null, claims: [A, B] },
        { label: "Merkez", value: "Örnek Şehir", state: null, claims: [A] },
        { label: "Kuruluş", value: "2019", state: null },
      ],
    },
  ],
  voice: { label: "Ses", value: "12 yeni şube", state: null, claims: [B] },
  for_us: [],
});

describe("numbers on the card (R4.2)", () => {
  it("asks only for the facts under values that hold a number", () => {
    expect(numberFacts(card())).toEqual([A, B, B]);
  });

  it("shows a number with the scope and day of the first fact that has both", () => {
    const out = withScopeAndDate(card(), new Map([[B, { scope: "company", asOf: "2025-05-10" }]]));
    expect(out.groups[0]?.fields[0]).toMatchObject({
      value: "85 şube",
      scope: "company",
      as_of: "2025-05-10",
    });
    expect(out.voice).toMatchObject({
      value: "12 yeni şube",
      scope: "company",
      as_of: "2025-05-10",
    });
  });

  it("hides a number whose facts have no scope or no date", () => {
    const out = withScopeAndDate(card(), new Map());
    expect(out.groups[0]?.fields[0]).toMatchObject({ value: null, state: null });
    expect(out.voice?.value).toBeNull();
  });

  it("leaves words, and a number we typed ourselves with no fact behind it, as they are", () => {
    const out = withScopeAndDate(card(), new Map());
    expect(out.groups[0]?.fields[1]).toEqual(card().groups[0]?.fields[1]);
    expect(out.groups[0]?.fields[2]).toEqual(card().groups[0]?.fields[2]);
  });
});
