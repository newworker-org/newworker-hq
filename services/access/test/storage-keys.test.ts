// Where kept files go: the key layout both services share, and the folder store on Node.

import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { copyAndHash, printable, trustedDate, utcDay } from "../src/cli/files.js";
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

  it("returns the modified time of the file it copied, as it is when opened", async () => {
    const drop = mkdtempSync(join(tmpdir(), "hq-drop-"));
    const copies = mkdtempSync(join(tmpdir(), "hq-keep-"));
    const file = join(drop, "örnek.txt");
    writeFileSync(file, "Örnek içerik");
    const before = new Date("2020-01-01T00:00:00Z");
    utimesSync(file, before, before);
    // The file is edited after it was walked and before it is copied: the date follows the bytes.
    writeFileSync(file, "Örnek içerik, düzeltildi");
    const after = new Date("2021-02-03T04:05:06.789Z");
    utimesSync(file, after, after);
    const got = await copyAndHash(file, copies);
    if ("tooLarge" in got) throw new Error("too large");
    expect(readFileSync(got.copy, "utf8")).toBe("Örnek içerik, düzeltildi");
    expect(got.mtime.toISOString()).toBe("2021-02-03T04:05:06.789Z");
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

  it("names the day in UTC, whatever zone the command runs in", () => {
    expect(utcDay(new Date("2024-01-04T21:30:00Z"))).toBe("2024-01-04");
    expect(utcDay(new Date("2024-01-05T00:00:00Z"))).toBe("2024-01-05");
  });

  it("keeps no date before 1980 or more than a day ahead", () => {
    const now = new Date("2026-11-27T12:00:00Z");
    expect(trustedDate(new Date(0), now)).toBeNull();
    expect(trustedDate(new Date("1979-12-31T23:59:59Z"), now)).toBeNull();
    expect(trustedDate(new Date("2100-01-01T00:00:00Z"), now)).toBeNull();
    expect(trustedDate(new Date(Number.NaN), now)).toBeNull();
    const ok = new Date("1980-01-01T00:00:00Z");
    expect(trustedDate(ok, now)).toBe(ok);
    const soon = new Date("2026-11-28T11:59:59Z");
    expect(trustedDate(soon, now)).toBe(soon);
  });
});
