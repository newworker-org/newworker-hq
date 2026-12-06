// The TypeScript finders are a copy of the record service's finders. The sample file keeps the
// two equal: the same texts, the same spans (in code points there, converted here).

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { findIdentifiers } from "../src/model/finders.js";

type Sample = {
  note: string;
  text: string;
  spans: { kind: string; start: number; end: number }[];
};

const here = dirname(fileURLToPath(import.meta.url));
const samples = JSON.parse(
  readFileSync(resolve(here, "../../../eval/pii/samples.ornek.json"), "utf8"),
) as Sample[];

const inCodePoints = (text: string, i: number) => Array.from(text.slice(0, i)).length;

describe("findIdentifiers", () => {
  it("has samples to hold the two copies together", () => {
    expect(samples.length).toBeGreaterThan(20);
  });

  it.each(samples.map((s) => [s.note, s] as const))("%s", (_note, sample) => {
    const found = findIdentifiers(sample.text).map((f) => ({
      kind: f.kind,
      start: inCodePoints(sample.text, f.start),
      end: inCodePoints(sample.text, f.end),
    }));
    expect(found).toEqual(sample.spans);
  });

  it("returns on a text of 200,000 digits and separators", () => {
    const groups = ["123", "45", "6789", "0", "98765"];
    const seps = [" ", "-", ". ", "\n"];
    let text = "";
    for (let i = 0; text.length < 200_000; i++) {
      text += `${groups[i % groups.length]}${seps[i % seps.length]}`;
    }
    const found = findIdentifiers(text);
    expect(found.length).toBeLessThanOrEqual(500);
    const digits = "7".repeat(200_000);
    expect(findIdentifiers(digits)).toEqual([]);
    const spaced = "1 ".repeat(100_000);
    expect(Array.isArray(findIdentifiers(spaced))).toBe(true);
  });
});
