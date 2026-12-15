// config/sorter.yaml and its reader (job B3).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { riskyAreasFromText, riskyCodes } from "../src/work/risky-areas-text.js";
import {
  parseSorterConfig,
  readSectionCodes,
  readSorterConfig,
  riskyAreasOf,
} from "../src/work/sorter-config.js";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const FILE = readFileSync(join(ROOT, "config", "sorter.yaml"), "utf8");
const parse = (text: string) => parseSorterConfig(loadYaml(text));

// A tiny YAML reader through the same loader the reader uses.
import { CORE_SCHEMA, load } from "js-yaml";

const loadYaml = (text: string) => load(text, { schema: CORE_SCHEMA });

describe("config/sorter.yaml", () => {
  it("the repository's file reads, with the areas of the plan", () => {
    const c = readSorterConfig();
    for (const kind of ["company", "own", "sector"] as const) {
      expect([...c.riskyAreas[kind].people]).toEqual([]);
      expect([...c.riskyAreas[kind].money]).toEqual([]);
    }
    expect([...c.guardedAreas.company.people]).toEqual(["P"]);
    expect([...c.guardedAreas.company.money]).toEqual(["Y"]);
    expect([...c.guardedAreas.own.people]).toEqual(["R"]);
    expect([...c.guardedAreas.own.money]).toEqual(["Y"]);
    expect([...c.guardedAreas.sector.people]).toEqual([]);
    expect([...c.guardedAreas.sector.money]).toEqual([]);
    expect([...c.lowConfidence.verdicts]).toEqual(["not_sure"]);
    expect([...c.lowConfidence.dateBases]).toEqual([]);
    expect(c.compare).toEqual({
      readPerFact: 20,
      overlapMin: 0.3,
      maxCandidates: 5,
      factsPerCall: 20,
    });
    expect(c.spotCheck).toEqual({ oneIn: 10, perBatch: 0, perRecord: 2 });
    expect(c.page).toBe(500);
  });
  it("pins the guarded areas exactly", () => {
    const g = readSorterConfig().guardedAreas;
    const plain = (k: "company" | "own" | "sector") => ({
      people: [...g[k].people],
      money: [...g[k].money],
    });
    expect(plain("company")).toEqual({ people: ["P"], money: ["Y"] });
    expect(plain("own")).toEqual({ people: ["R"], money: ["Y"] });
    expect(plain("sector")).toEqual({ people: [], money: [] });
  });
  it("refuses an empty money list in the guarded areas of a company or our own Brain", () => {
    expect(() =>
      parse(
        FILE.replace('company: {people: [P], money: ["Y"]}', "company: {people: [P], money: []}"),
      ),
    ).toThrow(/guarded_areas\.company\.money/);
    expect(() =>
      parse(FILE.replace('own: {people: [R], money: ["Y"]}', "own: {people: [R], money: []}")),
    ).toThrow(/guarded_areas\.own\.money/);
  });
  it("names no model", () => {
    expect(FILE).not.toMatch(/claude|haiku|sonnet|opus|gpt/i);
  });
  it("refuses an unknown key, at the top and inside", () => {
    expect(() => parse(`${FILE}\ncolour: red\n`)).toThrow();
    expect(() => parse(FILE.replace("page: 500", "page: 500\npages: 3"))).toThrow();
    expect(() => parse(FILE.replace("one_in: 10", "one_in: 10\n  two_in: 3"))).toThrow();
    // inside an entry of risky_areas
    expect(() =>
      parse(FILE.replace("company: {people: [P]", "company: {peple: [R], people: [P]")),
    ).toThrow();
  });
  it("has no setting for how sure the model must be: the floor of 0.7 is in code (SURE_MIN)", () => {
    expect(FILE).not.toMatch(/sure_min/);
    expect(() =>
      parse(FILE.replace("  first_chars:", "  sure_min: 0.3\n  first_chars:")),
    ).toThrow();
    expect(readSorterConfig().fileLevel).not.toHaveProperty("sureMin");
  });
  it("refuses an area that config/sections.yaml does not have for that kind of Brain", () => {
    expect(() => parse(FILE.replace("company: {people: [P]", "company: {people: [Z]"))).toThrow(
      /area "Z"/,
    );
    // R is an area of our own Brain only.
    expect(() => parse(FILE.replace("company: {people: [P]", "company: {people: [R]"))).toThrow(
      /area "R"/,
    );
    expect(() => parse(FILE.replace("sector: {people: []", "sector: {people: [P]"))).toThrow(
      /area "P"/,
    );
  });
  it("refuses a negative or zero number, a fraction where a count goes, and an overlap above 1", () => {
    expect(() => parse(FILE.replace("page: 500", "page: -1"))).toThrow();
    expect(() => parse(FILE.replace("page: 500", "page: 0"))).toThrow();
    expect(() => parse(FILE.replace("per_batch: 0 ", "per_batch: -1"))).toThrow();
    expect(() => parse(FILE.replace("per_batch: 0 ", "per_batch: 2.5"))).toThrow();
    expect(() => parse(FILE.replace("read_per_fact: 20", "read_per_fact: -20"))).toThrow();
    expect(() => parse(FILE.replace("overlap_min: 0.3", "overlap_min: -0.1"))).toThrow();
    expect(() => parse(FILE.replace("overlap_min: 0.3", "overlap_min: 1.5"))).toThrow();
  });
  it("refuses a verdict or a date basis the contract does not have", () => {
    expect(() => parse(FILE.replace("verdicts: [not_sure]", "verdicts: [unsure]"))).toThrow();
    expect(() => parse(FILE.replace("date_bases: []", "date_bases: [fyle]"))).toThrow();
  });
  it("the section file has the codes the areas use", () => {
    const s = readSectionCodes();
    expect(s.company).toContain("P");
    expect(s.company).toContain("Y");
    expect(s.own).toContain("R");
  });
});

describe("the money and people areas for the Map (B-S5)", () => {
  it("the Worker's reading of the text is the Node reading of the file", () => {
    expect(riskyAreasFromText(FILE)).toEqual(riskyAreasOf());
    expect(riskyCodes(riskyAreasOf(), "company")).toEqual(["P", "Y"]);
    expect(riskyCodes(riskyAreasOf(), "sector")).toEqual([]);
    expect(riskyCodes(riskyAreasOf(), "nothing")).toEqual([]);
  });

  it("refuses a file without them", () => {
    expect(() => riskyAreasFromText("page: 10\n")).toThrow(/sorter.yaml is not valid/);
  });
});
