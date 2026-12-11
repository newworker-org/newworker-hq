// One door (R3.3): only one path in the HQ makes a Brain. The client's one POST /api/brains is called
// from one place, research/StartWindow.tsx's makeBrain, and nothing else sends a POST to /brains.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const src = join(import.meta.dirname, "..");
const code = readdirSync(src, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && /\.tsx?$/.test(f.name) && !/\.test\.tsx?$/.test(f.name))
  .map((f) => join(f.parentPath, f.name))
  .filter((file) => !relative(src, file).startsWith("test/"))
  .map((file) => ({ file: relative(src, file), text: readFileSync(file, "utf8") }));

const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;

describe("one door", () => {
  it("has one POST brains in the client, and one caller of it", () => {
    // Any file outside the client that names the brains address and a POST, in any order or form.
    const posts = code.filter(
      (f) => /["'`](\/api)?\/brains["'`?]/.test(f.text) && /["'`]POST["'`]/.test(f.text),
    );
    expect(posts.map((f) => f.file)).toEqual(["api/client.ts"]);
    // The client's call, taken from api in any form: api.newBrain, api["newBrain"], { newBrain } = api.
    const callers = code
      .filter((f) => f.file !== "api/client.ts")
      .map((f) => ({
        file: f.file,
        n: count(f.text, /\bnewBrain\b(?!\s*[,}]?\s*from\s+["']@hq\/contracts)/g),
      }))
      .filter((f) => f.n > 0 && /\bapi\b/.test(code.find((c) => c.file === f.file)?.text ?? ""));
    expect(callers.map((f) => f.file)).toEqual(["research/StartWindow.tsx"]);
    const start = code.find((f) => f.file === "research/StartWindow.tsx")?.text ?? "";
    expect(count(start, /\bapi\.newBrain\b|\bapi\[["']newBrain["']\]/g)).toBe(1);
  });

  it("has no second window that makes a Brain", () => {
    expect(code.map((f) => f.file)).not.toContain("places/NewBrain.tsx");
  });
});
