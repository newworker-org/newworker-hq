// Where kept files go: the key layout both services share, and the folder store on Node.

import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { copyAndHash, localDay, printable } from "../src/cli/files.js";
import { folderStore } from "../src/platform/node.js";
import { isPlainKey, rawKey, textKey } from "../src/storage-keys.js";

const BRAIN = "00000000-0000-4000-8000-00000000000a";
const RECORD = "00000000-0000-4000-8000-0000000000b1";
const SHA = "ab".repeat(32);

const stream = (text: string) => new Blob([text]).stream() as ReadableStream<Uint8Array>;

describe("the key layout", () => {
  it("is the one the record service reads (services/record/tests/test_storage.py)", () => {
    expect(rawKey(BRAIN, SHA)).toBe(`brains/${BRAIN}/raw/${SHA}`);
    expect(textKey(BRAIN, RECORD, SHA)).toBe(`brains/${BRAIN}/text/${RECORD}/${SHA}.txt`);
  });

  it("takes only ids", () => {
    expect(() => rawKey("../..", SHA)).toThrow();
    expect(() => rawKey(BRAIN, SHA.toUpperCase())).toThrow();
    expect(() => textKey(BRAIN, "örnek", SHA)).toThrow();
    expect(() => textKey(BRAIN, RECORD, "örnek")).toThrow();
  });

  it.each(["", "/etc/passwd", "../x", "a/../../x", "a//b", "a/./b", "a\\b", "a/b\0", "ö/x", "a b"])(
    "refuses a key that is not plain: %j",
    (key) => {
      expect(isPlainKey(key)).toBe(false);
    },
  );
});

describe("the folder store", () => {
  it("keeps a file whole and leaves no part behind", async () => {
    const root = mkdtempSync(join(tmpdir(), "hq-store-"));
    await folderStore(root).put(rawKey(BRAIN, SHA), stream("Örnek içerik"), 14);
    const folder = join(root, "brains", BRAIN, "raw");
    expect(readFileSync(join(folder, SHA), "utf8")).toBe("Örnek içerik");
    expect(readdirSync(folder)).toEqual([SHA]);
  });

  it("refuses a file that is not the size it said, and keeps nothing", async () => {
    const root = mkdtempSync(join(tmpdir(), "hq-store-"));
    await expect(folderStore(root).put(rawKey(BRAIN, SHA), stream("Örnek"), 99)).rejects.toThrow(
      /changed while it was kept/,
    );
    expect(readdirSync(join(root, "brains", BRAIN, "raw"))).toEqual([]);
  });

  it("refuses a key that is not plain, or leads out of the store through a link", async () => {
    const root = mkdtempSync(join(tmpdir(), "hq-store-"));
    await expect(folderStore(root).put("../outside", stream("x"), 1)).rejects.toThrow(/plain/);
    const outside = mkdtempSync(join(tmpdir(), "hq-outside-"));
    mkdirSync(join(root, "brains", BRAIN), { recursive: true });
    symlinkSync(outside, join(root, "brains", BRAIN, "raw"));
    await expect(folderStore(root).put(rawKey(BRAIN, SHA), stream("x"), 1)).rejects.toThrow(
      /out of the store/,
    );
    expect(readdirSync(outside)).toEqual([]);
  });

  it("makes no folder through a link before it refuses the key", async () => {
    const root = mkdtempSync(join(tmpdir(), "hq-store-"));
    const outside = mkdtempSync(join(tmpdir(), "hq-outside-"));
    symlinkSync(outside, join(root, "brains"));
    await expect(folderStore(root).put(rawKey(BRAIN, SHA), stream("x"), 1)).rejects.toThrow(
      /out of the store/,
    );
    expect(readdirSync(outside)).toEqual([]);
  });
});

describe("how pnpm file:keep reads a file", () => {
  it("copies it once while it hashes it", async () => {
    const drop = mkdtempSync(join(tmpdir(), "hq-drop-"));
    const copies = mkdtempSync(join(tmpdir(), "hq-keep-"));
    writeFileSync(join(drop, "örnek.txt"), "Örnek içerik");
    const got = await copyAndHash(join(drop, "örnek.txt"), copies);
    if ("tooLarge" in got) throw new Error("too large");
    expect(readFileSync(got.copy, "utf8")).toBe("Örnek içerik");
    expect(got.bytes).toBe(14);
    expect(got.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("does not follow a link put in the file's place after the folder was walked", async () => {
    const drop = mkdtempSync(join(tmpdir(), "hq-drop-"));
    const copies = mkdtempSync(join(tmpdir(), "hq-keep-"));
    const secret = join(mkdtempSync(join(tmpdir(), "hq-outside-")), "gizli.txt");
    writeFileSync(secret, "Örnek gizli");
    symlinkSync(secret, join(drop, "örnek.txt"));
    await expect(copyAndHash(join(drop, "örnek.txt"), copies)).rejects.toThrow(/ELOOP/);
    expect(readdirSync(copies)).toEqual([]);
  });
});

describe("what pnpm file:keep prints and dates", () => {
  it("shows a file name without its control signs", () => {
    expect(printable("örnek\u001b[31m.txt\n")).toBe("örnek?[31m.txt?");
  });

  it("dates a file by the day on the clock of the machine it was kept from", () => {
    expect(localDay(new Date(2024, 0, 5, 23, 59))).toBe("2024-01-05");
  });
});
