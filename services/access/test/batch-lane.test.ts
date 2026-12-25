// CA4: the batch door's price and which drops take it. No database, no provider.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { attoToUsd, batchPriceOf, costOf, type PriceRow, worstCase } from "../src/model/price.js";
import {
  batchBrainsFromEnv,
  batchLaneFromEnv,
  readSearchConfig,
} from "../src/work/search-config.js";
import { byBatchDoor } from "../src/work/search-setting.js";

const REPO = join(import.meta.dirname, "..", "..", "..");

/** Haiku 5.5's row of config/models.yaml, 2026-12-10, as the database gives it. */
const HAIKU: PriceRow = {
  model: "ornek-haiku",
  valid_from: "2026-12-10",
  usd_in: "0.10",
  usd_out: "0.50",
  usd_cache_read: "0.01",
  usd_cache_write: "0.125",
  usd_cache_write_1h: "0.20",
  long_from_tokens: 100000,
  usd_in_long: "0.50",
  usd_out_long: "2.50",
  usd_cache_read_long: "0.05",
  usd_cache_write_long: "0.625",
  usd_cache_write_1h_long: "1",
  batch_percent: "50",
};

const tokens = (t: Partial<Parameters<typeof costOf>[1]>) => ({
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite5m: 0,
  cacheWrite1h: 0,
  ...t,
});

describe("the batch price", () => {
  it("is half of every price of the row, as the provider's page says for Haiku 5.5 ($0.05 / $0.25, $0.25 / $1.25 long)", () => {
    const half = batchPriceOf(HAIKU);
    expect(half).toMatchObject({
      usd_in: "0.05",
      usd_out: "0.25",
      usd_cache_read: "0.005",
      usd_cache_write: "0.0625",
      usd_cache_write_1h: "0.1",
      usd_in_long: "0.25",
      usd_out_long: "1.25",
      usd_cache_read_long: "0.025",
      usd_cache_write_long: "0.3125",
      usd_cache_write_1h_long: "0.5",
      long_from_tokens: 100000,
      batch_percent: null,
    });
  });

  it("prices a reply and a worst case at half, by hand", () => {
    const half = batchPriceOf(HAIKU) as PriceRow;
    // 2,000 in at $0.05 and 1,000 out at $0.25 per million: 0.0001 + 0.00025.
    expect(attoToUsd(costOf(half, tokens({ input: 2000, output: 1000 })).atto)).toBe("0.00035");
    // The long tier: 200,000 in at $0.25 and 1,000 out at $1.25: 0.05 + 0.00125.
    expect(attoToUsd(costOf(half, tokens({ input: 200_000, output: 1000 })).atto)).toBe("0.05125");
    const worst = worstCase(half, {
      inputTokens: 1000,
      maxTokens: 1000,
      cache: { m5: true, h1: false },
    });
    // Every input token at the dearest input-side price (the 5-minute write, $0.0625), 1,000 out at $0.25.
    expect(attoToUsd(worst.atto)).toBe("0.0003125");
  });

  it("is none for a row with no batch price, and rounds an odd share up", () => {
    expect(batchPriceOf({ ...HAIKU, batch_percent: null })).toBeNull();
    expect(batchPriceOf({ ...HAIKU, batch_percent: undefined })).toBeNull();
    expect(batchPriceOf({ ...HAIKU, batch_percent: "33.333333" })?.usd_in).toBe("0.033333333");
    // Half of 3 atto-dollars is never priced below it: 2.
    expect(batchPriceOf({ ...HAIKU, usd_in: "0.000000000000000003" })?.usd_in).toBe(
      "0.000000000000000002",
    );
    expect(() => batchPriceOf({ ...HAIKU, batch_percent: "101" })).toThrow();
  });

  it("the repository's batch prices: three entries at 50 from 2026-12-10 and two from 2026-12-25, each from the provider's page", () => {
    const text = readFileSync(join(REPO, "config", "models.yaml"), "utf8");
    const entries = text.split("\n  - model: ").slice(1);
    const batch = entries.filter((e) => /\n {4}batch_percent: /.test(e));
    const days = batch.map((e) => /\n {4}valid_from: "([\d-]+)"/.exec(e)?.[1]);
    expect(days.toSorted()).toEqual([
      ...["2026-12-10", "2026-12-10", "2026-12-10", "2026-12-25", "2026-12-25"],
    ]);
    for (const e of batch) {
      expect(e).toMatch(/\n {4}batch_percent: 50(\n|$)/);
      expect(e).toContain("source: https://platform.claude.com/docs/en/about-claude/pricing");
    }
  });
});

describe("which drops take the batch door", () => {
  const on = { batchLaneFromFiles: 200, batchBrains: ["ornek-test"] };

  it("a Brain not on the list never batches, whatever its drop's size", () => {
    for (const dropFiles of [201, 5_000, 1_000_000]) {
      expect(byBatchDoor(on, { brainSlug: "ornek-musteri", dropFiles })).toBe(false);
      expect(byBatchDoor({ ...on, batchBrains: [] }, { brainSlug: "ornek-test", dropFiles })).toBe(
        false,
      );
    }
  });

  it("a Brain on the list batches a drop of more files than the setting, and no other", () => {
    expect(byBatchDoor(on, { brainSlug: "ornek-test", dropFiles: 201 })).toBe(true);
    expect(byBatchDoor(on, { brainSlug: "ornek-test", dropFiles: 200 })).toBe(false);
    expect(byBatchDoor(on, { brainSlug: "ornek-test", dropFiles: 1 })).toBe(false);
    expect(byBatchDoor(on, { brainSlug: "ornek-test", dropFiles: null })).toBe(false);
    expect(byBatchDoor(on, { brainSlug: "ornek-test", dropFiles: undefined })).toBe(false);
    expect(byBatchDoor(on, { brainSlug: null, dropFiles: 5000 })).toBe(false);
    expect(
      byBatchDoor(
        { ...on, batchLaneFromFiles: null },
        { brainSlug: "ornek-test", dropFiles: 5000 },
      ),
    ).toBe(false);
  });

  it("the repository ships it off: 200 files, and an empty list of Brains", () => {
    const c = readSearchConfig(undefined, {});
    expect(c.batchLaneFromFiles).toBe(200);
    expect(c.batchBrains).toEqual([]);
    expect(byBatchDoor(c, { brainSlug: "ornek-test", dropFiles: 1_000_000 })).toBe(false);
  });

  it("the environment names a test Brain and the drop size; empty keeps the file's, off turns it off", () => {
    const c = readSearchConfig(undefined, {
      HQ_BATCH_BRAINS: "ornek-test, ornek-ikinci",
      HQ_BATCH_LANE_FROM_FILES: "250",
    });
    expect(c.batchBrains).toEqual(["ornek-test", "ornek-ikinci"]);
    expect(c.batchLaneFromFiles).toBe(250);
    expect(byBatchDoor(c, { brainSlug: "ornek-test", dropFiles: 300 })).toBe(true);
    expect(batchBrainsFromEnv({ HQ_BATCH_BRAINS: "" }, ["a"])).toEqual(["a"]);
    expect(batchBrainsFromEnv({ HQ_BATCH_BRAINS: "off" }, ["a"])).toEqual([]);
    expect(batchLaneFromEnv({ HQ_BATCH_LANE_FROM_FILES: "" }, 200)).toBe(200);
    expect(batchLaneFromEnv({ HQ_BATCH_LANE_FROM_FILES: "off" }, 200)).toBeNull();
    expect(() => batchLaneFromEnv({ HQ_BATCH_LANE_FROM_FILES: "0" }, 200)).toThrow();
    expect(() => batchBrainsFromEnv({ HQ_BATCH_BRAINS: "Örnek Test" }, [])).toThrow();
  });
});
