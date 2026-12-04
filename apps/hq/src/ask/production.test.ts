// @vitest-environment node
// Recorded data loads only in development and tests. A production build holds none of it:
// nothing fake is ever shown (the coordinator's call, review of PR 99).

import { join } from "node:path";
import { build } from "vite";
import { describe, expect, it } from "vitest";

describe("the production build", () => {
  it("never imports the recordings: no chunk holds them, and no recorded word is in the code", async () => {
    // Vite takes "development or not" from NODE_ENV, which vitest sets to "test".
    const before = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    const made = await build({
      root: join(import.meta.dirname, "..", ".."),
      logLevel: "silent",
      mode: "production",
      build: { write: false },
    });
    process.env.NODE_ENV = before;
    const output = (Array.isArray(made) ? made : [made]).flatMap((one) =>
      "output" in one ? one.output : [],
    );
    const chunks = output.filter((file) => file.type === "chunk");
    expect(chunks.length).toBeGreaterThan(0);
    for (const chunk of chunks) {
      expect(chunk.fileName).not.toMatch(/recordings/);
      expect(chunk.moduleIds.filter((id) => /ask\/recordings/.test(id))).toEqual([]);
      // Nor the Map's invented answer (map/sample.ts), until the map route is merged.
      expect(chunk.moduleIds.filter((id) => /map\/sample/.test(id))).toEqual([]);
      for (const word of [
        "Örnek sözleşme",
        "Sözleşme 31 Mart 2027",
        "Örnek Tekstil",
        "ornek-model",
        "Örnek Kurucu",
      ]) {
        expect(chunk.code).not.toContain(word);
      }
    }
    // The Map's drawing part (three.js) is its own chunk, loaded after the first screen.
    const entry = chunks.find((chunk) => chunk.isEntry);
    expect(entry?.moduleIds.filter((id) => /node_modules[/\\]three[/\\]/.test(id))).toEqual([]);
    expect(
      chunks.some((chunk) => chunk.moduleIds.some((id) => /map[/\\]BrainMap\.ts$/.test(id))),
    ).toBe(true);
  }, 60_000);
});
