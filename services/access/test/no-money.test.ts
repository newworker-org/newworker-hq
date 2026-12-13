// Contract line F3.6: a role that sees no money gets `today.usd` null; the jobs stay. No database.

import { describe, expect, it } from "vitest";
import { noMoney } from "../src/routes/api.js";

describe("today's money on a Brain card", () => {
  const card = { slug: "ornek", today: { jobs: 3, usd: 1.25 } };

  it("stays for a role that sees money", () => {
    expect(noMoney(card, true)).toEqual(card);
  });

  it("is null for a role that sees no money, and the jobs stay", () => {
    expect(noMoney(card, false)).toEqual({ slug: "ornek", today: { jobs: 3, usd: null } });
  });

  it("leaves a card with no today as it is", () => {
    const bare: { slug: string; today?: { jobs: number; usd: number | null } } = { slug: "ornek" };
    expect(noMoney(bare, false)).toBe(bare);
  });
});
