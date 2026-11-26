// Every section must say whether it is for us only. A forgotten line must not quietly
// mean "may be shared".

import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { CONFIG_DIR, loadConfig } from "./config.js";

const root = mkdtempSync(join(tmpdir(), "hq-config-us-only-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("us_only in config/sections.yaml", () => {
  it("is stated by every section in the real file", () => {
    const text = readFileSync(join(CONFIG_DIR, "sections.yaml"), "utf8");
    const sections = text.match(/^ {2}- code:/gm) ?? [];
    const stated = text.match(/^ {4}us_only: (true|false)$/gm) ?? [];
    expect(sections.length).toBeGreaterThan(0);
    expect(stated).toHaveLength(sections.length);
  });

  it("stops the loader when one section leaves it out", () => {
    const dir = join(root, "left-out");
    cpSync(CONFIG_DIR, dir, { recursive: true });
    const file = join(dir, "sections.yaml");
    const text = readFileSync(file, "utf8");
    const without = text.replace(/^ {4}us_only: false\n/m, ""); // the first one only
    expect(without).not.toBe(text);
    writeFileSync(file, without);
    expect(() => loadConfig(dir)).toThrow(/config\/sections\.yaml is not valid[\s\S]*us_only/);
  });
});
