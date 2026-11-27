// What a call costs, worked out by hand here and by src/model/price.ts. No database.

import { describe, expect, it } from "vitest";
import {
  attoToUsd,
  costOf,
  decimalUnits,
  MissingPrice,
  type PriceRow,
  tierFor,
  usdToAtto,
  worstCase,
} from "../src/model/price.js";

/** A made-up model with every price, and a long tier above 1,000 tokens. */
const ROW: PriceRow = {
  model: "ornek-model",
  valid_from: "2026-11-01",
  usd_in: "2",
  usd_out: "10",
  usd_cache_read: "0.2",
  usd_cache_write: "2.5",
  usd_cache_write_1h: "4",
  long_from_tokens: 1000,
  usd_in_long: "4",
  usd_out_long: "20",
  usd_cache_read_long: "0.4",
  usd_cache_write_long: "5",
  usd_cache_write_1h_long: "8",
};

const tokens = (t: Partial<Parameters<typeof costOf>[1]>) => ({
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite5m: 0,
  cacheWrite1h: 0,
  ...t,
});

describe("money as exact amounts", () => {
  it("reads plain decimals, rounding past the last kept digit as asked", () => {
    expect(decimalUnits("0.125", 3, "down")).toBe(125n);
    expect(decimalUnits("0.1251", 3, "down")).toBe(125n);
    expect(decimalUnits("0.1251", 3, "up")).toBe(126n);
    expect(decimalUnits("0.1250000", 3, "up")).toBe(125n);
    expect(decimalUnits("150", 2, "down")).toBe(15000n);
    expect(usdToAtto("1", "down")).toBe(10n ** 18n);
  });

  it.each(["", "-1", "1e-3", "0x10", "1,5", " ", "NaN", "Infinity"])("refuses %j", (text) => {
    expect(() => decimalUnits(text, 3, "down")).toThrow(/plain amount/);
  });

  it("writes atto-dollars as a plain decimal with no trailing zeros", () => {
    expect(attoToUsd(0n)).toBe("0");
    expect(attoToUsd(1n)).toBe("0.000000000000000001");
    expect(attoToUsd(3_090_000_000_000_000n)).toBe("0.00309");
    expect(attoToUsd(12n * 10n ** 18n)).toBe("12");
    expect(() => attoToUsd(-1n)).toThrow();
  });
});

describe("the cost of one reply", () => {
  it("input, output, cache reads and both cache writes, each at its own price", () => {
    // 100 x 2 + 50 x 10 + 200 x 0.2 + 300 x 2.5 + 400 x 4 = 3,090 dollars per million tokens.
    // The prompt is 100 + 200 + 300 + 400 = 1,000 tokens: not more than 1,000, so the base tier.
    const cost = costOf(
      ROW,
      tokens({ input: 100, output: 50, cacheRead: 200, cacheWrite5m: 300, cacheWrite1h: 400 }),
    );
    expect(cost.tier).toBe("base");
    expect(attoToUsd(cost.atto)).toBe("0.00309");
  });

  it("one token more and every kind pays the long prices, cache reads and writes too", () => {
    // 101 x 4 + 50 x 20 + 200 x 0.4 + 300 x 5 + 400 x 8 = 6,184 per million.
    const cost = costOf(
      ROW,
      tokens({ input: 101, output: 50, cacheRead: 200, cacheWrite5m: 300, cacheWrite1h: 400 }),
    );
    expect(cost.tier).toBe("long");
    expect(attoToUsd(cost.atto)).toBe("0.006184");
  });

  it("cached tokens count for the prompt's length, output does not", () => {
    expect(tierFor(ROW, 1000)).toBe("base");
    expect(tierFor(ROW, 1001)).toBe("long");
    expect(costOf(ROW, tokens({ input: 10, cacheRead: 991 })).tier).toBe("long");
    expect(costOf(ROW, tokens({ input: 10, output: 5000 })).tier).toBe("base");
    expect(tierFor({ ...ROW, long_from_tokens: null }, 10_000_000)).toBe("base");
  });

  it("the real Haiku prices from config/models.yaml, read on 2026-11-26, for a tiny call", () => {
    // Hand-worked: 20 x 0.10 + 10 x 0.50 = 7 dollars per million tokens.
    const haiku: PriceRow = {
      ...ROW,
      usd_in: "0.10",
      usd_out: "0.50",
      usd_cache_read: "0.01",
      usd_cache_write: "0.125",
      usd_cache_write_1h: "0.20",
      long_from_tokens: 100000,
    };
    expect(attoToUsd(costOf(haiku, tokens({ input: 20, output: 10 })).atto)).toBe("0.000007");
    // 5-minute write 1,000 x 0.125 = 125, 1-hour write 1,000 x 0.20 = 200: per million.
    expect(attoToUsd(costOf(haiku, tokens({ cacheWrite5m: 1000 })).atto)).toBe("0.000125");
    expect(attoToUsd(costOf(haiku, tokens({ cacheWrite1h: 1000 })).atto)).toBe("0.0002");
  });

  it("a fraction of an atto-dollar is rounded up, never down to nothing", () => {
    const cheap = { ...ROW, usd_in: "0.000000000001" };
    expect(costOf(cheap, tokens({ input: 1 })).atto).toBe(1n);
  });

  it("a price that is needed and missing is never zero: MissingPrice", () => {
    const noCache = { ...ROW, usd_cache_write_1h: null };
    expect(() => costOf(noCache, tokens({ input: 10, cacheWrite1h: 10 }))).toThrow(MissingPrice);
    expect(() => costOf(noCache, tokens({ input: 10, cacheWrite1h: 10 }))).toThrow(
      /usd_cache_write_1h for ornek-model/,
    );
    const noLong = { ...ROW, usd_cache_read_long: null };
    expect(() => costOf(noLong, tokens({ input: 1000, cacheRead: 10 }))).toThrow(
      /usd_cache_read_long/,
    );
    // Not needed: no tokens of that kind.
    expect(costOf(noCache, tokens({ input: 10 })).atto).toBeGreaterThan(0n);
  });

  it("for a reply already billed, a missing price is guessed high and named, never zero", () => {
    const noRead = { ...ROW, usd_cache_read: null };
    // The dearest input-side price of the base tier is the 1-hour write, 4.
    const base = costOf(noRead, tokens({ cacheRead: 1000 }), { guess: true });
    expect(base.guessed).toEqual(["usd_cache_read"]);
    expect(attoToUsd(base.atto)).toBe("0.004");
    // In the long tier the same kind's base price is used first: 0.2.
    const noLongRead = { ...ROW, usd_cache_read_long: null };
    const long = costOf(noLongRead, tokens({ input: 1000, cacheRead: 1000 }), { guess: true });
    expect(long.guessed).toEqual(["usd_cache_read_long"]);
    // 1,000 x 4 + 1,000 x 0.2 = 4,200 per million.
    expect(attoToUsd(long.atto)).toBe("0.0042");
  });
});

describe("the worst case of a call", () => {
  it("every input token at the input price and max_tokens at the output price", () => {
    // 900 x 2 + 100 x 10 = 2,800 per million.
    const worst = worstCase(ROW, { inputTokens: 900, maxTokens: 100, cache: NONE });
    expect(attoToUsd(worst.atto)).toBe("0.0028");
  });

  it("a request that marks a cache pays the dearest write it asks for", () => {
    // 1-hour write: 900 x 4 + 100 x 10 = 4,600. 5-minute: 900 x 2.5 + 1,000 = 3,250.
    expect(attoToUsd(worstCase(ROW, { inputTokens: 900, maxTokens: 100, cache: H1 }).atto)).toBe(
      "0.0046",
    );
    expect(attoToUsd(worstCase(ROW, { inputTokens: 900, maxTokens: 100, cache: M5 }).atto)).toBe(
      "0.00325",
    );
  });

  it("a long prompt is worked out at the long prices", () => {
    // 2,000 x 4 + 100 x 20 = 10,000 per million.
    const worst = worstCase(ROW, { inputTokens: 2000, maxTokens: 100, cache: NONE });
    expect(worst.tier).toBe("long");
    expect(attoToUsd(worst.atto)).toBe("0.01");
  });

  it("a cache price the call may need is checked before it is made", () => {
    expect(() =>
      worstCase({ ...ROW, usd_cache_write: null }, { inputTokens: 1, maxTokens: 1, cache: M5 }),
    ).toThrow(/usd_cache_write for/);
    expect(() =>
      worstCase({ ...ROW, usd_cache_read: null }, { inputTokens: 1, maxTokens: 1, cache: H1 }),
    ).toThrow(/usd_cache_read for/);
    expect(() =>
      worstCase({ ...ROW, usd_in_long: null }, { inputTokens: 5000, maxTokens: 1, cache: NONE }),
    ).toThrow(/usd_in_long/);
    // Without cache marks, cache prices are not asked for.
    expect(
      worstCase(
        { ...ROW, usd_cache_write: null, usd_cache_read: null },
        { inputTokens: 1, maxTokens: 1, cache: NONE },
      ).atto,
    ).toBeGreaterThan(0n);
  });
});

const NONE = { m5: false, h1: false };
const M5 = { m5: true, h1: false };
const H1 = { m5: false, h1: true };
