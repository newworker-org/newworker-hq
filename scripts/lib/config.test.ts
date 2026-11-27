import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BUDGET_SCOPES, ROUTING_JOBS } from "@hq/contracts";
import { describe, expect, it } from "vitest";
import { CONFIG_DIR, loadConfig } from "./config.js";

const of = <T extends { brain_kind: string }>(rows: T[], kind: string) =>
  rows.filter((r) => r.brain_kind === kind);

describe("the files in config/", () => {
  const config = loadConfig();

  it("has the six sections of a company Brain, in order, with Fit for us only", () => {
    const company = of(config.sections, "company");
    expect(company.map((s) => s.code).join("")).toBe("IBPDHF");
    expect(company.map((s) => s.pos)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(company.filter((s) => s.us_only).map((s) => s.code)).toEqual(["F"]);
  });

  it("has the seven sections of our own Brain, in order", () => {
    expect(
      of(config.sections, "own")
        .map((s) => s.code)
        .join(""),
    ).toBe("MRODCYL");
  });

  it("has 25 company questions and 14 of our own, each in a section that exists", () => {
    expect(of(config.questions, "company")).toHaveLength(25);
    expect(of(config.questions, "own")).toHaveLength(14);
    for (const q of config.questions) {
      const section = config.sections.find(
        (s) => s.brain_kind === q.brain_kind && s.code === q.section_code,
      );
      expect(section, `${q.brain_kind} ${q.code}`).toBeDefined();
    }
  });

  it("routes every job from the events contract to a model", () => {
    // Model names live only in config/, so this test names none.
    expect(config.routes.map((r) => r.job).sort()).toEqual([...ROUTING_JOBS].sort());
    for (const r of config.routes) expect(r.model, r.job).not.toBe("");
  });

  it("has the five caps", () => {
    expect(config.budgets.map((b) => b.scope).sort()).toEqual([...BUDGET_SCOPES].sort());
    expect(Object.fromEntries(config.budgets.map((b) => [b.scope, b.usd]))).toEqual({
      "run:light": 3,
      "run:standard": 12,
      "run:deep": 40,
      month: 150,
      ask: 0.5,
    });
  });
});

describe("the loader refuses a broken file", () => {
  const copy = () => {
    const dir = mkdtempSync(join(tmpdir(), "hq-config-"));
    cpSync(CONFIG_DIR, dir, { recursive: true });
    return dir;
  };
  const edit = (dir: string, file: string, change: (text: string) => string) =>
    writeFileSync(join(dir, file), change(readFileSync(join(dir, file), "utf8")));

  it("a job without a model", () => {
    const dir = copy();
    edit(dir, "models.yaml", (t) => t.replace(/^ {2}argue: .*\n/m, ""));
    expect(() => loadConfig(dir)).toThrow(/models\.yaml/);
  });

  it("a question in a section that does not exist", () => {
    const dir = copy();
    edit(dir, "questions.yaml", (t) => t.replace("code: I1", "code: Z1"));
    expect(() => loadConfig(dir)).toThrow(/no section Z/);
  });

  const price =
    'prices:\n  - model: ornek-model\n    valid_from: "2026-11-26"\n    usd_in: 1\n    usd_out: 2\n';

  // The price list in the copy is replaced by one sample entry.
  const onlyPrice = (text: string, entry: string) => {
    const at = text.search(/^prices:$/m);
    if (at < 0) throw new Error("config/models.yaml has no prices list");
    return text.slice(0, at) + entry;
  };

  it("a price without the page it came from", () => {
    const dir = copy();
    edit(dir, "models.yaml", (t) => onlyPrice(t, price));
    expect(() => loadConfig(dir)).toThrow(/models\.yaml/);
  });

  it("and takes a price that names its page", () => {
    const dir = copy();
    const source = "    source: https://example.com/ornek-prices\n";
    edit(dir, "models.yaml", (t) => onlyPrice(t, price + source));
    expect(loadConfig(dir).prices).toEqual([
      {
        model: "ornek-model",
        valid_from: "2026-11-26",
        source: "https://example.com/ornek-prices",
        usd_in: 1,
        usd_out: 2,
      },
    ]);
  });
});
