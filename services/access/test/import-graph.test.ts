// src/app.ts must run on a Cloudflare Worker as well as on Node. This test follows every import
// from src/app.ts through the service's own files and fails on a Node module ("node:fs", or
// "fs" without the prefix) or on a package that is not on the list below.

import { readFileSync } from "node:fs";
import { builtinModules } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(import.meta.dirname, "..", "src");

/** Packages that run on a Worker. A new one is added here on purpose, never by accident. */
const ALLOWED_PACKAGES = ["hono", "jose", "zod", "@hq/contracts", "js-yaml"]; // js-yaml: config/teams.yaml as text

const NODE = new Set([...builtinModules, ...builtinModules.map((m) => `node:${m}`)]);

/** Every module named in an import or export, also "import type" (which leaves no code). */
function specifiers(text: string): { name: string; typeOnly: boolean }[] {
  const found: { name: string; typeOnly: boolean }[] = [];
  const pattern =
    /\b(import|export)\s+(type\s+)?(?:[\w*{}\s,]+?\s+from\s+)?["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;
  for (const m of text.matchAll(pattern)) {
    const name = m[3] ?? m[4];
    if (name) found.push({ name, typeOnly: Boolean(m[2]) });
  }
  return found;
}

function packageOf(name: string): string {
  const parts = name.split("/");
  return name.startsWith("@") ? parts.slice(0, 2).join("/") : (parts[0] ?? name);
}

function walk(start: string) {
  const seen = new Set<string>();
  const outside: { from: string; name: string; typeOnly: boolean }[] = [];
  const queue = [start];
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const spec of specifiers(readFileSync(file, "utf8"))) {
      if (spec.name.startsWith(".")) {
        queue.push(resolve(dirname(file), spec.name.replace(/\.js$/, ".ts")));
      } else {
        outside.push({ from: relative(SRC, file), ...spec });
      }
    }
  }
  return { files: [...seen].map((f) => relative(SRC, f)).sort(), outside };
}

describe("src/app.ts runs on a Worker too", () => {
  const graph = walk(join(SRC, "app.ts"));

  it("the reader sees imports of every form", () => {
    const sample = `import { a } from "node:fs";\nimport type { B } from "pg";\nexport * from "./x.js";
      import x, { y } from 'fs';\nconst m = await import("node:path");\nimport "./side.js";`;
    expect(specifiers(sample).map((s) => s.name)).toEqual([
      "node:fs",
      "pg",
      "./x.js",
      "fs",
      "node:path",
      "./side.js",
    ]);
  });

  it("it reaches the data module, the sign-in and the platform types", () => {
    expect(graph.files).toEqual(
      expect.arrayContaining([
        "app.ts",
        "data/index.ts",
        "data/tx.ts",
        "auth/sign-in.ts",
        "platform/types.ts",
        "settings.ts",
      ]),
    );
    expect(graph.files).not.toContain("platform/node.ts");
    expect(graph.files).not.toContain("server.ts");
  });

  it("no Node module, not even as a type", () => {
    expect(graph.outside.filter((s) => NODE.has(s.name))).toEqual([]);
  });

  it("only packages that run on a Worker", () => {
    const others = graph.outside
      .filter((s) => !s.typeOnly)
      .filter((s) => !ALLOWED_PACKAGES.includes(packageOf(s.name)));
    expect(others).toEqual([]);
    expect(graph.outside.filter((s) => packageOf(s.name) === "pg")).toEqual([]);
  });

  it("@hq/contracts imports nothing but zod and its own files", () => {
    const contracts = walk(join(SRC, "..", "..", "..", "packages", "contracts", "src", "index.ts"));
    expect([...new Set(contracts.outside.map((s) => s.name))]).toEqual(["zod"]);
  });
});

describe("src/worker.ts, the Worker's entry", () => {
  const graph = walk(join(SRC, "worker.ts"));

  it("builds the same app, and never the Node platform or the Node entry", () => {
    expect(graph.files).toEqual(
      expect.arrayContaining(["app.ts", "worker-start.ts", "platform/worker.ts"]),
    );
    expect(graph.files).not.toContain("platform/node.ts");
    expect(graph.files).not.toContain("server.ts");
  });

  it("no Node module, not even as a type", () => {
    expect(graph.outside.filter((s) => NODE.has(s.name))).toEqual([]);
  });

  it("the app's packages, and pg for Hyperdrive in platform/worker.ts only", () => {
    const others = graph.outside
      .filter((s) => !s.typeOnly)
      .filter((s) => ![...ALLOWED_PACKAGES, "pg"].includes(packageOf(s.name)));
    expect(others).toEqual([]);
    expect(graph.outside.filter((s) => packageOf(s.name) === "pg").map((s) => s.from)).toEqual([
      "platform/worker.ts",
    ]);
  });
});
