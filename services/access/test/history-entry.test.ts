// Geçmiş's entries and CSV (plan 4, task G.2): a role that does not see money gets no cost and no model's name,
// and its CSV has no cost column. No database.

import { historyEntry } from "@hq/contracts";
import { describe, expect, it } from "vitest";
import type { HistoryRow } from "../src/data/history.js";
import { csvOf, entryOf } from "../src/routes/history.js";

const row: HistoryRow = {
  id: "00000000-0000-0000-0000-0000000000a1",
  job: true,
  steps: 3,
  at: new Date("2026-12-11T09:00:00Z"),
  kind: "step",
  act: "read",
  person_id: null,
  person_name: null,
  worker: "reader",
  target: '=HYPERLINK("x")',
  result: "failed",
  cost_usd: "0.75",
  source: "run_step",
  source_id: null,
  detail: { model: "ornek-model", amount_usd: 5, claims: 2 },
  brain_slug: "ornek-a",
  brain_name: "Örnek A",
  total: "1",
};

describe("one entry of Geçmiş", () => {
  it("keeps the cost and the model for a role that sees money", () => {
    const e = historyEntry.parse(entryOf(row, true));
    expect(e).toMatchObject({
      cost_usd: 0.75,
      detail: { model: "ornek-model", amount_usd: 5, claims: 2 },
    });
  });

  it("drops the cost, the model and a lift's amount for a role that does not", () => {
    const e = historyEntry.parse(entryOf(row, false));
    expect(e.cost_usd).toBeNull();
    expect(e.detail).toEqual({ claims: 2 });
  });

  it("gives a cost of 0 as none", () => {
    expect(entryOf({ ...row, cost_usd: "0" }, true).cost_usd).toBeNull();
  });
});

describe("the CSV", () => {
  it("has a cost column only for a role that sees money, and makes a formula plain text", () => {
    const ours = csvOf([entryOf(row, true)], true).split("\r\n");
    expect(ours[0]).toBe('"zaman","beyin","tür","ne","kim","neyi","sonuç","adım","usd"');
    expect(ours[1]).toContain(`"'=HYPERLINK(""x"")"`);
    expect(ours[1]?.endsWith('"0.75"')).toBe(true);
    const theirs = csvOf([entryOf(row, false)], false).split("\r\n");
    expect(theirs[0]).not.toContain("usd");
    expect(theirs[1]).not.toContain("0.75");
  });
});
