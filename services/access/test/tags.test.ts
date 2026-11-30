// Task B1b, condition 3: counts of passages by kind of record, from a tag list outside the repository.
// A made-up tag list; counts only.

import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dump } from "js-yaml";
import { describe, expect, it } from "vitest";
import { addKinds, countKinds, readTags, refusedTags } from "../src/measure/tags.js";

const dir = mkdtempSync(join(tmpdir(), "b1b-tags-"));
const write = (name: string, value: unknown) => {
  const p = join(dir, name);
  writeFileSync(p, dump(value));
  return p;
};

describe("the tag list", () => {
  it("reads a list of {id, kind}, {records: [...]}, and an object id to kind", () => {
    const lines = [
      { id: "r1", kind: "original", original: "x" },
      { id: "r2", kind: "look-alike" },
      { id: "r3", kind: "legislation" },
    ];
    for (const value of [
      lines,
      { records: lines },
      { r1: "original", r2: "look-alike", r3: "legislation" },
    ]) {
      const tags = readTags(write("t.yaml", value));
      expect([...tags.entries()]).toEqual([
        ["r1", "original"],
        ["r2", "look-alike"],
        ["r3", "legislation"],
      ]);
    }
  });
  it("refuses a kind it does not know", () => {
    expect(() => readTags(write("bad.yaml", [{ id: "r1", kind: "copy" }]))).toThrow();
  });
  it("counts the passages sent by kind; a record that is not listed is untagged", () => {
    const tags = readTags(
      write("t2.yaml", { r1: "original", r2: "look-alike", r3: "legislation" }),
    );
    const a = countKinds(["r1", "r2", "r2", "r9"], tags);
    expect(a).toEqual({ original: 1, "look-alike": 2, legislation: 0, untagged: 1 });
    const all = addKinds(addKinds({}, a), countKinds(["r3", "r2"], tags));
    expect(all).toEqual({ original: 1, "look-alike": 3, legislation: 1, untagged: 1 });
  });
  it("a tag list inside the repository is refused", () => {
    expect(refusedTags(join(import.meta.dirname, "tags.test.ts"))).toContain(
      "inside the repository",
    );
    mkdirSync(join(dir, "x"), { recursive: true });
    expect(refusedTags(join(dir, "t.yaml"))).toBeNull();
  });
});
