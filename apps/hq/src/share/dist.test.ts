// @vitest-environment node
// What the prospect's page ships: its own metas, and none of the HQ's own screens or calls.

import { join } from "node:path";
import { build } from "vite";
import { beforeAll, describe, expect, it } from "vitest";

type Out = {
  fileName: string;
  type: string;
  source?: string | Uint8Array;
  code?: string;
  imports?: string[];
  dynamicImports?: string[];
};
let files: Out[] = [];

beforeAll(async () => {
  const made = await build({
    root: join(import.meta.dirname, "..", ".."),
    logLevel: "silent",
    build: { write: false },
  });
  files = (Array.isArray(made) ? made : [made]).flatMap((one) =>
    "output" in one ? (one.output as unknown as Out[]) : [],
  );
}, 60_000);

describe("share.html", () => {
  it("holds both metas, a title, and no outside source", () => {
    const html = String(files.find((f) => f.fileName === "share.html")?.source);
    expect(html).toContain('<meta name="robots" content="noindex, nofollow"');
    expect(html).toContain('<meta name="referrer" content="no-referrer"');
    expect(html).not.toMatch(/(?:src|href)="https?:/);
  });

  it("T25: none of the chunks it loads holds the HQ's own words or calls", () => {
    const html = String(files.find((f) => f.fileName === "share.html")?.source);
    const first = /src="\/(assets\/[^"]+\.js)"/.exec(html)?.[1] as string;
    const chunks = new Map(files.filter((f) => f.type === "chunk").map((f) => [f.fileName, f]));
    const seen = new Set<string>();
    const todo = [first];
    while (todo.length) {
      const name = todo.pop() as string;
      if (seen.has(name)) continue;
      seen.add(name);
      const chunk = chunks.get(name);
      expect(chunk, name).toBeTruthy();
      const one = chunk as Out;
      for (const dep of [...(one.imports ?? []), ...(one.dynamicImports ?? [])]) todo.push(dep);
    }
    expect(seen.size).toBeGreaterThan(1);
    for (const name of seen) {
      const code = (chunks.get(name) as Out).code ?? "";
      for (const word of ["Bekleyen", "Düzeltici", "/api/brains"]) {
        expect(code, `${name} holds ${word}`).not.toContain(word);
      }
    }
  });
});
