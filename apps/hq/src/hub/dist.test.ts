// @vitest-environment node
// The preview's played server and its invented customers never reach what is deployed, and the hub is loaded only on the
// customer's own addresses.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "vite";
import { beforeAll, describe, expect, it } from "vitest";

const app = join(import.meta.dirname, "..", "..");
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
  const made = await build({ root: app, logLevel: "silent", build: { write: false } });
  files = (Array.isArray(made) ? made : [made]).flatMap((one) =>
    "output" in one ? (one.output as unknown as Out[]) : [],
  );
}, 60_000);

describe("what is deployed", () => {
  it("holds nothing of the preview", () => {
    // Words that stand in the preview's own files. Each is looked for there first, so this test cannot pass on a word
    // that is no longer used.
    const played = readFileSync(join(app, "preview", "played.ts"), "utf8");
    const strip = readFileSync(join(app, "preview", "main.tsx"), "utf8");
    const samples = ["ornek-ajans.json", "ornek-uretim.json"].map((name) =>
      readFileSync(
        join(app, "..", "..", "packages", "contracts", "samples", "hub", "screens", name),
        "utf8",
      ),
    );
    const words: [string, string][] = [
      ["the preview calls nothing outside", played],
      ["Preview, invented data", strip],
      ["hub.preview", strip],
      ["Rapor için sunum şablonu", samples[0] ?? ""],
      ["Fabrikadaki sunucu", samples[1] ?? ""],
    ];
    expect(files.length).toBeGreaterThan(5);
    for (const [word, from] of words) {
      expect(from, word).toContain(word);
      const holds = files.filter((file) => String(file.code ?? file.source).includes(word));
      expect(
        holds.map((file) => file.fileName),
        word,
      ).toEqual([]);
    }
  });

  it("is made of files that import nothing from the preview or the samples", () => {
    const shipped = readdirSync(join(app, "src"), { recursive: true, withFileTypes: true })
      .filter((one) => one.isFile() && /\.tsx?$/.test(one.name) && !/\.test\.tsx?$/.test(one.name))
      .map((one) => join(one.parentPath, one.name));
    expect(shipped.length).toBeGreaterThan(100);
    const wrong = shipped.filter((file) =>
      /(from|import)\s*\(?\s*["'][^"']*(preview\/|contracts\/samples)/.test(
        readFileSync(file, "utf8"),
      ),
    );
    expect(wrong).toEqual([]);
    expect(readFileSync(join(app, "vite.config.ts"), "utf8")).not.toContain("preview");
  });

  it("keeps our side out of what a customer's browser loads", () => {
    const of = (start: string) => {
      const all = new Set<string>();
      const walk = (name: string) => {
        if (all.has(name)) return;
        all.add(name);
        const file = files.find((one) => one.fileName === name);
        for (const next of [...(file?.imports ?? []), ...(file?.dynamicImports ?? [])]) walk(next);
      };
      walk(start);
      return [...all].map((name) => files.find((one) => one.fileName === name));
    };
    const start = (page: string) => {
      const html = String(files.find((file) => file.fileName === page)?.source);
      return /src="\/(assets\/[^"]+\.js)"/.exec(html)?.[1] ?? "";
    };
    const holds = (page: string) =>
      of(start(page)).some((one) => one?.code?.includes("Bizim taraf"));
    expect(holds("index.html")).toBe(true);
    expect(holds("door.html")).toBe(false);
    expect(of(start("door.html")).some((one) => one?.code?.includes("hub.typed."))).toBe(true);
  });

  it("loads the hub as a part of its own: no page has it from the start", () => {
    const hub = files.find((file) => file.code?.includes("hub.typed."));
    expect(hub).toBeTruthy();
    const pages = files.filter((file) => file.fileName.endsWith(".html"));
    expect(pages.map((page) => page.fileName).sort()).toEqual([
      "door.html",
      "index.html",
      "share.html",
    ]);
    for (const page of pages) expect(String(page.source)).not.toContain(hub?.fileName);
    const starts = files.filter(
      (file) => file.code && pages.some((page) => String(page.source).includes(file.fileName)),
    );
    for (const start of starts) expect(start.imports ?? []).not.toContain(hub?.fileName);
  });
});
