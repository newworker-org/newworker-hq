import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const START = join(import.meta.dirname, "start.mjs");
let folder: string;
beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "hq-start-"));
  const file = (name: string, text: string) => writeFileSync(join(folder, name), text);
  // Stays until it is asked to end, and says so.
  const stays = (name: string) =>
    `process.on("SIGTERM", () => { console.log("${name} ends"); process.exit(0); });
     setInterval(() => {}, 1000); console.log("${name} is up");`;
  file("a.mjs", stays("a"));
  file("b.mjs", stays("b"));
  file("c.mjs", stays("c"));
  file("falls.mjs", `setTimeout(() => process.exit(3), 100);`);
});
afterAll(() => rmSync(folder, { recursive: true, force: true }));

/** Runs these files under the parent. "when" is asked with each new piece of output. */
function run(files: string[], when: (out: string, stop: () => void) => void = () => {}) {
  return new Promise<{ code: number | null; out: string }>((done) => {
    const p = spawn(process.execPath, [START, ...files.map((f) => join(folder, f))]);
    let out = "";
    p.stdout.on("data", (d) => {
      out += d;
      when(out, () => p.kill("SIGTERM"));
    });
    p.once("exit", (code) => done({ code, out }));
  });
}

describe("the container's first process", () => {
  it("passes the end on to all three, and ends well after them", async () => {
    let asked = false;
    const { code, out } = await run(["a.mjs", "b.mjs", "c.mjs"], (text, stop) => {
      if (asked || !["a", "b", "c"].every((x) => text.includes(`${x} is up`))) return;
      asked = true;
      stop();
    });
    expect(out).toMatch(/a ends/);
    expect(out).toMatch(/b ends/);
    expect(out).toMatch(/c ends/);
    expect(code).toBe(0);
  });

  it("when one falls the others end too, and the container with them", async () => {
    const { code, out } = await run(["a.mjs", "falls.mjs"]);
    expect(out).toMatch(/falls\.mjs ended by itself \(3\)/);
    expect(out).toMatch(/a ends/);
    expect(code).toBe(1);
  });
});
