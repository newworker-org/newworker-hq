// config/case-run.yaml and the set-ups in config/models.yaml (src/case-run/config.ts).

import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CONFIG,
  EXAMPLE_PARALLEL_KEY,
  readCaseRunConfig,
  readParallelKey,
} from "../../src/case-run/config.js";
import { MAX_TOKENS_LIMIT } from "../../src/model/index.js";

/** The two files as they stand, with one of them changed. */
function changed(name: "case-run.yaml" | "models.yaml", from: string | RegExp, to: string) {
  const dir = mkdtempSync(join(tmpdir(), "case-run-"));
  for (const f of ["case-run.yaml", "models.yaml"]) cpSync(join(CONFIG, f), join(dir, f));
  const before = readFileSync(join(dir, name), "utf8");
  const after = before.replace(from, to);
  if (after === before) throw new Error(`${name} has no ${from}`);
  writeFileSync(join(dir, name), after);
  return () => readCaseRunConfig(dir);
}

describe("how a customer's run asks and searches", () => {
  const c = readCaseRunConfig();

  it("names a model for each part of a run, and the one that checks never gathered", () => {
    expect(Object.keys(c.setups).length).toBeGreaterThanOrEqual(2);
    for (const s of Object.values(c.setups)) {
      expect(Object.keys(s).sort()).toEqual([
        ...["attack", "check", "gather", "ideas", "sceptic", "write"],
      ]);
      // Whoever argues against writes sentences the checker reads, so it is another model too.
      expect(s.sceptic).not.toBe(s.check);
      expect(s.check).not.toBe(s.gather);
    }
  });
  it("refuses a set-up whose checker gathered, and one with a model that has no price", () => {
    expect(changed("models.yaml", /(a: \{gather: )[\w-]+(, check: )([\w-]+)/, "$1$3$2$3")).toThrow(
      /a: the model that checks may not be the one that gathers/,
    );
    expect(changed("models.yaml", /(a: \{gather: )[\w-]+/, "$1ornek-model")).toThrow(
      /a: there is no price for ornek-model/,
    );
  });
  it("asks for no more than the wrapper sends, and for more once an answer was cut off", () => {
    expect(c.answerTokensCut).toBeLessThanOrEqual(MAX_TOKENS_LIMIT);
    expect(c.answerTokens).toBeLessThan(c.answerTokensCut);
    expect(changed("case-run.yaml", /answer_tokens_cut: \d+/, "answer_tokens_cut: 16001")).toThrow(
      /answer_tokens_cut/,
    );
  });
  it("has a price for a search, with its page and its day", () => {
    expect(c.search.usd).toBe("0.005");
    expect(c.search.validFrom).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(c.search.source).toMatch(/^https:\/\//);
    expect(changed("case-run.yaml", /usd_per_search: .*/, "usd_per_search: 0")).toThrow(
      /usd_per_search/,
    );
  });
  it("knows how much is checked at once, how much more a repair may look up, and when waiting ends", () => {
    expect(c).toMatchObject({ absentNeedsChars: 600, checkClaims: 10, checkLookups: 30 });
    expect(c).toMatchObject({ repairLookups: 10, waitHours: 6 });
    expect(changed("case-run.yaml", /^wait_hours: .*/m, "wait_hours: 0")).toThrow(/wait_hours/);
  });
  it("knows how many runs go at once, and the highest limit an order may ask for", () => {
    expect(c).toMatchObject({ runsAtOnce: 3, limitUsdMost: 10 });
    for (const [key, wrong] of [
      ["runs_at_once", "0"],
      ["limit_usd_most", "0"],
    ])
      expect(changed("case-run.yaml", new RegExp(`^${key}: .*`, "m"), `${key}: ${wrong}`)).toThrow(
        new RegExp(String(key)),
      );
  });
  it("knows how the terms of a site are read, for how long that counts, and by a model with a price", () => {
    expect(c.terms).toMatchObject({ charsMost: 100_000, days: 180, sitesMost: 20 });
    expect(Object.values(c.setups).flatMap((s) => Object.values(s))).toContain(c.terms.model);
    expect(changed("models.yaml", /^case_terms: .*/m, "case_terms: ornek-model")).toThrow(
      /case_terms: there is no price for ornek-model/,
    );
    expect(changed("case-run.yaml", /^( +days): 180/m, "$1: 0")).toThrow(/terms\.days/);
  });
  it("takes the search's key from its setting, and neither a missing nor the example's one", () => {
    const read = (PARALLEL_API_KEY?: string) => readParallelKey({ PARALLEL_API_KEY });
    expect(read(" ornek-key ")).toEqual({ key: "ornek-key", missing: null });
    expect(read()).toEqual({ key: null, missing: "PARALLEL_API_KEY is not set." });
    expect(read(EXAMPLE_PARALLEL_KEY).missing).toMatch(/still the fake value/);
    const example = readFileSync(join(CONFIG, "..", ".env.example"), "utf8");
    expect(example).toContain(`PARALLEL_API_KEY=${EXAMPLE_PARALLEL_KEY}\n`);
    // Two lines pasted together. What is said about it holds none of it.
    expect(read("ornek\nkey").missing).toBe(
      "PARALLEL_API_KEY holds a space or a sign that is not printable ASCII.",
    );
  });
  it("refuses a key nobody knows", () => {
    expect(changed("case-run.yaml", /^page_chars/m, "extra: 1\npage_chars")).toThrow(/extra/);
  });
});
