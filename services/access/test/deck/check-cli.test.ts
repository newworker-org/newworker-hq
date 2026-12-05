import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MAX } from "../../src/deck/slots.js";
import { sample } from "./helpers.js";

const root = join(__dirname, "../../../..");
const run = (args: string[]) =>
  spawnSync("pnpm", ["--silent", "deck:check", ...args], { cwd: root, encoding: "utf8" });

describe("pnpm deck:check on a slot longer than its maximum", () => {
  const dir = mkdtempSync(join(tmpdir(), "deck-check-"));
  const s = sample();
  s.company.name = "x".repeat(MAX.companyName + 5);
  const file = join(dir, "long.json");
  writeFileSync(file, JSON.stringify(s));

  it("prints the schema issue as JSON and exits 3", () => {
    const r = run([file, "--json"]);
    expect(r.status).toBe(3);
    const out = JSON.parse(r.stdout);
    expect(out.ok).toBe(false);
    expect(out.schemaIssues).toContainEqual(
      expect.objectContaining({ path: "company.name", maximum: MAX.companyName }),
    );
    expect(r.stdout).not.toContain("    at ");
  }, 60_000);

  it("prints a plain list without --json and exits 3", () => {
    const r = run([file]);
    expect(r.status).toBe(3);
    expect(r.stdout).toContain("company.name");
    expect(r.stderr).not.toContain("    at ");
  }, 60_000);
});
