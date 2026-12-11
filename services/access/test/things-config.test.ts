// config/things.yaml (T8-4): the subgroup line, and one Brain's own line.

import { describe, expect, it } from "vitest";
import { parseThingsConfig, readThingsConfig } from "../src/work/things-config.js";

describe("config/things.yaml", () => {
  it("as shipped: two signs in every Brain (page 8, ruled 11 Dec 2026)", () => {
    const c = readThingsConfig();
    expect(c.subgroupAt("newworker")).toBe(2);
    expect(c.subgroupAt("ornek-gida")).toBe(2);
  });
  it("a Brain's own line wins for that Brain only", () => {
    const c = parseThingsConfig("subgroup_at: 2\nbrains:\n  ornek-gida: 3\n");
    expect(c.subgroupAt("ornek-gida")).toBe(3);
    expect(c.subgroupAt("ornek-liman")).toBe(2);
  });
  it("refuses an unknown key, a line under 1, and a bad slug", () => {
    expect(() => parseThingsConfig("subgroup_at: 2\nbrains: {}\nextra: 1\n")).toThrow(/not valid/);
    expect(() => parseThingsConfig("subgroup_at: 0\nbrains: {}\n")).toThrow(/not valid/);
    expect(() => parseThingsConfig("subgroup_at: 2\nbrains:\n  Örnek: 3\n")).toThrow(/not valid/);
  });
});
