// Contract line F5.1, the pure part: the two rates from the sums of the files measured.

import { UPLOAD_RATE_MIN_PAGES } from "@hq/contracts";
import { describe, expect, it } from "vitest";
import { uploadRates } from "../src/data/uploads.js";

const NOW = new Date("2026-12-13T19:00:00Z");
const NONE = { value: null, measured_on: null, source: null };

describe("uploadRates", () => {
  it("gives no rate, in any field, below the pages it needs", () => {
    const r = uploadRates(
      { files: 4, pages: UPLOAD_RATE_MIN_PAGES - 1, usd: 1, seconds: 100 },
      NOW,
      true,
    );
    expect(r.seconds_per_page).toEqual(NONE);
    expect(r.usd_per_page).toEqual(NONE);
    expect([r.files, r.pages]).toEqual([4, UPLOAD_RATE_MIN_PAGES - 1]);
  });

  it("from the pages it needs on, gives each rate with the day and what it was measured on", () => {
    const r = uploadRates({ files: 3, pages: 300, usd: 0.9, seconds: 180 }, NOW, true);
    const source = "3 PDF and deck files, 300 pages, uploaded in the last 30 days";
    expect(r.seconds_per_page).toEqual({ value: 0.6, measured_on: "2026-12-13", source });
    expect(r.usd_per_page).toEqual({ value: 0.003, measured_on: "2026-12-13", source });
  });

  it("keeps dollars to the millionth and seconds to the hundredth", () => {
    const r = uploadRates({ files: 1, pages: 300, usd: 1, seconds: 100 }, NOW, true);
    expect(r.usd_per_page.value).toBe(0.003333);
    expect(r.seconds_per_page.value).toBe(0.33);
  });

  it("leaves the dollars out for a role that sees no money, and keeps the time", () => {
    const r = uploadRates({ files: 3, pages: 300, usd: 0.9, seconds: 180 }, NOW, false);
    expect(r.usd_per_page).toEqual(NONE);
    expect(r.seconds_per_page.value).toBe(0.6);
  });
});
