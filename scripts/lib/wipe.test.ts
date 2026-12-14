// Board W1: the shape of the wipe's workflow. The wipe itself runs against a real database in
// services/access/test/db/wipe.test.ts.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "./config.js";

const workflow = readFileSync(join(REPO_ROOT, ".github", "workflows", "wipe.yml"), "utf8");

describe("the workflow wipe", () => {
  it("runs by hand only, from main only, and reads only by default", () => {
    expect(workflow).toMatch(/^on:\n {2}workflow_dispatch:\n/m);
    expect(workflow).not.toMatch(/^ {2}(push|pull_request|schedule|workflow_run):/m);
    expect(workflow).toContain("if: github.ref == 'refs/heads/main'");
    expect(workflow).toMatch(/default: count\n/);
  });

  it("changes nothing unless WIPE was typed, checked before any secret is read", () => {
    const stop = workflow.indexOf("- name: Stop unless WIPE was typed");
    expect(stop).toBeGreaterThan(0);
    expect(stop).toBeLessThan(workflow.indexOf("secrets."));
    for (const step of [
      "Delete every Brain in the database",
      "Delete the kept files under brains/",
    ]) {
      const at = workflow.indexOf(`- name: ${step}`);
      const body = workflow.slice(at, workflow.indexOf("\n      - ", at + 1));
      expect(body).toMatch(/WIPE_CONFIRM: \$\{\{ inputs\.confirm \}\}/);
    }
  });

  it("never runs beside a deploy, and pins every action to a commit", () => {
    expect(workflow).toMatch(/concurrency:\n {2}group: deploy\n/);
    for (const line of workflow.split("\n").filter((l) => l.includes("uses:")))
      expect(line).toMatch(/@[0-9a-f]{40} # v/);
  });
});
