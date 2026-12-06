// The TypeScript finders are a copy of the record service's finders. The sample file keeps the
// two equal: the same texts, the same spans (in code points there, converted here). The parity
// file is Python's own answer (eval/pii/parity.py, kept fresh by the record service's
// test_pii_parity.py) on the samples with every separator and on values wrapped across a line.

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

const parity = JSON.parse(
  readFileSync(resolve(here, "../../../eval/pii/parity.ornek.json"), "utf8"),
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

  it("finds exactly what personal.py finds, over every separator", () => {
    expect(parity.length).toBeGreaterThan(1000);
    const differ: string[] = [];
    for (const sample of parity) {
      const found = findIdentifiers(sample.text).map((f) => ({
        kind: f.kind,
        start: inCodePoints(sample.text, f.start),
        end: inCodePoints(sample.text, f.end),
      }));
      if (JSON.stringify(found) !== JSON.stringify(sample.spans)) differ.push(sample.note);
    }
    expect(differ).toEqual([]);
  });

  it("covers NEL, U+001C to U+001F and U+FEFF in the parity file", () => {
    for (const code of ["0085", "001C", "001D", "001E", "001F", "FEFF", "2028", "3000"]) {
      expect(parity.some((s) => s.note.includes(`[U+${code}]`))).toBe(true);
    }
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
