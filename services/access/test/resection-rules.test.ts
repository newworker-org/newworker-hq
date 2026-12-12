// Plan 6, S3.1: the pure parts of a re-sort's preview (src/work/resection-rules.ts). No database, no model.

import { describe, expect, it } from "vitest";
import type { PriceRow } from "../src/model/price.js";
import {
  budgetFor,
  callsOf,
  estimateResection,
  FACTS_PER_CALL,
  fenceIn,
  readPlaces,
  resectionRequest,
} from "../src/work/resection-rules.js";

const PRICE: PriceRow = {
  model: "ornek-model",
  valid_from: "2026-11-26",
  usd_in: "0.10",
  usd_out: "0.50",
  usd_cache_read: null,
  usd_cache_write: null,
  usd_cache_write_1h: null,
  long_from_tokens: null,
  usd_in_long: null,
  usd_out_long: null,
  usd_cache_read_long: null,
  usd_cache_write_long: null,
  usd_cache_write_1h_long: null,
};

describe("the price before a preview runs", () => {
  it("is nothing for a Brain with no live fact", () => {
    expect(estimateResection({ facts: 0, chars: 0 }, 500, PRICE)).toEqual({
      usd: "0",
      calls: 0,
      tokensIn: 0,
      tokensOut: 0,
    });
  });

  it("counts one call a FACTS_PER_CALL facts, and prices it as the wrapper prices a reply", () => {
    const e = estimateResection({ facts: 4000, chars: 4000 * 400 }, 3000, PRICE);
    expect(e.calls).toBe(Math.ceil(4000 / FACTS_PER_CALL));
    // 27 calls of 2,200 fixed tokens, 533,334 tokens of words, 48,000 for the lines; 32,000 + 1,350 out.
    expect(e.tokensIn).toBe(27 * 2200 + 533_334 + 48_000);
    expect(e.tokensOut).toBe(33_350);
    expect(Number(e.usd)).toBeCloseTo((e.tokensIn * 0.1 + e.tokensOut * 0.5) / 1_000_000, 9);
  });

  it("caps the task at twice the price, a cent at least, never above the card", () => {
    expect(budgetFor("0.0812", 2)).toBe(0.17);
    expect(budgetFor("0", 2)).toBe(0.01);
    expect(budgetFor("5", 2)).toBe(2);
  });
});

describe("one call", () => {
  const areas = [
    { code: "B", name: "Örnek İş", definition: "Örnek: satış", draft: false },
    { code: "N", name: "Örnek Tesis", definition: "Örnek: kira", draft: true },
  ];
  const facts = [
    { id: "1", section: "B", body: "Örnek satış\nikinci satır" },
    { id: "2", section: "B", body: "Örnek kira" },
  ];

  it("puts the areas above the fence and the facts inside it, one a line", () => {
    const text = resectionRequest(areas, facts, "ORNEKFENCE");
    const lines = text.split("\n");
    expect(lines).toContain("N: Örnek Tesis: Örnek: kira");
    const start = lines.indexOf("=== DATA ORNEKFENCE ===");
    expect(lines.slice(start + 1, start + 3)).toEqual([
      "F1 [B] Örnek satış ikinci satır",
      "F2 [B] Örnek kira",
    ]);
    expect(lines.at(-1)).toBe("=== END DATA ORNEKFENCE ===");
    expect(fenceIn([{ id: "3", section: "B", body: "x ORNEKFENCE" }], "ORNEKFENCE")).toBe(true);
  });

  it("reads each ref's code, leaving out refs it did not send, codes the kind has not, and anything not in the form", () => {
    const codes = new Set(["B", "N"]);
    expect(
      readPlaces('```json\n{"F1": "b", "F2": "N", "F3": "N", "F4": 1}\n```', 2, codes),
    ).toEqual(
      new Map([
        [0, "B"],
        [1, "N"],
      ]),
    );
    expect(readPlaces('{"F1": "Z"}', 2, codes)).toEqual(new Map());
    expect(readPlaces("not json", 2, codes)).toBeNull();
    expect(readPlaces('["F1"]', 2, codes)).toBeNull();
  });

  it("makes one level a call: a new call where the level changes, so level 2 never shares a call with level 3", () => {
    const facts = [
      ...Array.from({ length: 3 }, (_, i) => ({ level: 3, id: `t${i}` })),
      ...Array.from({ length: 5 }, (_, i) => ({ level: 2, id: `s${i}` })),
      { level: 1, id: "o0" },
    ];
    const calls = callsOf(facts, 4);
    expect(calls.map((c) => c.map((f) => f.id))).toEqual([
      ["o0"],
      ["s0", "s1", "s2", "s3"],
      ["s4"],
      ["t0", "t1", "t2"],
    ]);
    for (const call of calls) expect(new Set(call.map((f) => f.level)).size).toBe(1);
  });
});
