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
    const posts = code.filter((f) =>
      /["'`]\/brains["'`]\s*,\s*\{\s*method:\s*["']POST/.test(f.text),
    );
    expect(posts.map((f) => f.file)).toEqual(["api/client.ts"]);
    const callers = code
      .map((f) => ({ file: f.file, n: count(f.text, /\bapi\.newBrain\b/g) }))
      .filter((f) => f.n > 0);
    expect(callers).toEqual([{ file: "research/StartWindow.tsx", n: 1 }]);
  });

  it("has no second window that makes a Brain", () => {
    expect(code.map((f) => f.file)).not.toContain("places/NewBrain.tsx");
  });
});
