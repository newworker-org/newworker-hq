// Plan 6, task S4.1, design check 5: an agent or an Ask command cannot ask for a danger act. The acts are
// reached only through routes/danger.ts (founders, a person's session); nothing in the worker loop, the
// Ask code, the jobs or the model wrapper names them. The database adds its own check: danger_request and
// danger_act take founders only.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(import.meta.dirname, "..", "src");

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return files(path);
    return entry.name.endsWith(".ts") ? [path] : [];
  });
}

describe("who can reach a danger act", () => {
  const sources = files(SRC).map((path) => ({
    path: relative(SRC, path).split("\\").join("/"),
    text: readFileSync(path, "utf8"),
  }));

  it("only the data module, the one route file and the place it is mounted name the acts", () => {
    const naming = sources
      .filter(({ text }) => /danger\.js"|\.danger\.(ask|confirm|cancel)\b|DANGER_RUNS/.test(text))
      .map(({ path }) => path)
      .sort();
    expect(naming).toEqual([
      // E1: pnpm proof run empties its one proof Brain (olcum-testi, guardSlug) through the Boşalt door, as the brief
      // E1-proof says, signed as the proof person. It is a person's command, never an agent's; it names no other Brain.
      "cli/proof.ts",
      "data/danger.ts",
      "data/index.ts",
      "routes/api.ts",
      "routes/danger.ts",
    ]);
  });

  it("no SQL outside the data module asks, confirms or runs one", () => {
    const writing = sources
      .filter(({ text }) =>
        /\b(insert into|update)\s+(public\.)?danger_(request|act)\b/i.test(text),
      )
      .map(({ path }) => path)
      .sort();
    expect(writing).toEqual(["data/copies.ts", "data/danger.ts"]);
  });

  it("the routes are founders' alone", () => {
    const route = sources.find(({ path }) => path === "routes/danger.ts")?.text ?? "";
    const roles = [...route.matchAll(/"(\w+Danger)"/g)].map((m) => m[1]);
    expect(new Set(roles)).toEqual(
      new Set(["readDanger", "askDanger", "confirmDanger", "cancelDanger"]),
    );
    const table = sources.find(({ path }) => path === "auth/roles.ts")?.text ?? "";
    for (const role of new Set(roles)) {
      expect(table).toMatch(new RegExp(`${role}: FOUNDER,`));
    }
    const face = sources.find(({ path }) => path === "auth/face.ts")?.text ?? "";
    expect(face).not.toMatch(/danger/i);
  });
});
