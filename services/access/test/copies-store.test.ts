// Plan 3, task U2.1: the copy store's folder stand-in (COPIES_DIR, folderStore) passes the same check as the bucket
// (test/r2-store.test.ts runs it on the local R2). And the pieces of a copy: packed lines, the key, the fingerprint.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { copyFirst, copyKey, packLines, unpackLines } from "../src/data/copies.js";
import { copiesDir, folderStore } from "../src/platform/node.js";
import { COPY_CHECK_WANT, copyStoreCheck } from "./support/copy-check.js";

describe("the copy store on this machine", () => {
  it("keeps packed files whole under a copy's key, gives them back, and removes them", async () => {
    const got = await copyStoreCheck(folderStore(mkdtempSync(join(tmpdir(), "hq-copies-"))));
    expect(got).toEqual(COPY_CHECK_WANT(got.key));
  });

  it("is COPIES_DIR, or .copies at the repository's root, never the folder of kept files", () => {
    expect(copiesDir({ COPIES_DIR: "/srv/kopya" })).toBe("/srv/kopya");
    expect(copiesDir({})).toMatch(/\/\.copies$/);
    expect(copiesDir({ STORAGE_DIR: "/srv/dosya" })).not.toBe("/srv/dosya");
  });
});

describe("a copy's pieces", () => {
  it("packs no lines into an empty file that unpacks to nothing", async () => {
    const packed = await packLines(async () => null);
    expect(packed.rows).toBe(0);
    expect(await unpackLines(packed.body)).toEqual([]);
  });

  it("names a copy's folder by its Brain and its own id, and nothing else", () => {
    const b = "00000000-0000-4000-8000-00000000000a";
    const c = "00000000-0000-4000-8000-0000000000c1";
    expect(copyKey(b, c)).toBe(`brains/${b}/${c}`);
    expect(() => copyKey("../x", c)).toThrow();
    expect(() => copyKey(b, "ornek")).toThrow();
  });

  it("starts no act when its copy fails, and runs it with the copy when it is made", async () => {
    let ran = 0;
    const act = async () => {
      ran += 1;
      return "done" as const;
    };
    expect(await copyFirst(() => Promise.reject(new Error("bucket down")), act)).toBe(
      "copy_failed",
    );
    expect(ran).toBe(0);
    const made = { id: "x", key: "k", made_at: new Date(), bytes: 1, counts: {} };
    expect(await copyFirst(async () => made, act)).toBe("done");
    expect(ran).toBe(1);
  });
});
