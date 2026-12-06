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
import { copyAndHash, printable, trustedDate } from "../src/cli/files.js";
import { folderStore } from "../src/platform/node.js";
import { isPlainKey, rawKey, textKey, upKey } from "../src/storage-keys.js";

const BRAIN = "00000000-0000-4000-8000-00000000000a";
const RECORD = "00000000-0000-4000-8000-0000000000b1";
const SHA = "ab".repeat(32);

const stream = (text: string) => new Blob([text]).stream() as ReadableStream<Uint8Array>;

describe("the key layout", () => {
  it("is the one the record service reads (services/record/tests/test_storage.py)", () => {
    expect(rawKey(BRAIN, SHA)).toBe(`brains/${BRAIN}/raw/${SHA}`);
    expect(textKey(BRAIN, RECORD, SHA)).toBe(`brains/${BRAIN}/text/${RECORD}/${SHA}.txt`);
    expect(upKey(BRAIN, RECORD)).toBe(`brains/${BRAIN}/up/${RECORD}`);
  });

  it("takes only ids", () => {
    expect(() => rawKey("../..", SHA)).toThrow();
    expect(() => rawKey(BRAIN, SHA.toUpperCase())).toThrow();
    expect(() => textKey(BRAIN, "örnek", SHA)).toThrow();
    expect(() => textKey(BRAIN, RECORD, "örnek")).toThrow();
    expect(() => upKey(BRAIN, "../x")).toThrow();
    expect(() => upKey(`${BRAIN}\n`, RECORD)).toThrow();
    expect(() => rawKey(`${BRAIN}\n`, SHA)).toThrow();
    expect(() => rawKey(BRAIN, `${SHA}\n`)).toThrow();
  });

  it.each([
    "",
    "/etc/passwd",
    "../x",
    "a/../../x",
    "a//b",
    "a/./b",
    "a\\b",
    "a/b\0",
    "ö/x",
    "a b",
    "a/b\n",
    "a\n/b",
    "\n",
  ])("refuses a key that is not plain: %j", (key) => {
    expect(isPlainKey(key)).toBe(false);
  });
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

describe("the folder store, in parts", () => {
  const MIB = 1024 * 1024;
  const UP = `brains/${BRAIN}/up/${RECORD}`;
  const part = (n: number, bytes: number) =>
    new Blob([new Uint8Array(bytes).fill(n)]).stream() as ReadableStream<Uint8Array>;

  it("joins parts sent out of order and removes its folder", async () => {
    const root = mkdtempSync(join(tmpdir(), "hq-store-"));
    const store = folderStore(root);
    const { uploadId } = await store.startParts(UP, SHA);
    const two = await store.putPart(UP, uploadId, 2, part(2, 10), 10);
    const one = await store.putPart(UP, uploadId, 1, part(1, 20), 20);
    expect(await store.size(UP)).toBeNull();
    await store.finishParts(UP, uploadId, [
      { n: 2, etag: two.etag },
      { n: 1, etag: one.etag },
    ]);
    const bytes = readFileSync(join(root, UP));
    expect(bytes.length).toBe(30);
    expect([...new Set(bytes.subarray(0, 20))]).toEqual([1]);
    expect([...new Set(bytes.subarray(20))]).toEqual([2]);
    expect(await store.size(UP)).toBe(30);
    expect(readdirSync(join(root, ".parts"))).toEqual([]);
  });

  it("keeps nothing of a part of the wrong length, and refuses a wrong etag", async () => {
    const root = mkdtempSync(join(tmpdir(), "hq-store-"));
    const store = folderStore(root);
    const { uploadId } = await store.startParts(UP, SHA);
    await expect(store.putPart(UP, uploadId, 1, part(1, 9), 10)).rejects.toThrow(/changed/);
    expect(readdirSync(join(root, ".parts", uploadId))).toEqual([]);
    const ok = await store.putPart(UP, uploadId, 1, part(1, 10), 10);
    await expect(
      store.finishParts(UP, uploadId, [{ n: 1, etag: "00".repeat(32) }]),
    ).rejects.toThrow(/not what was kept/);
    expect(await store.size(UP)).toBeNull();
    expect(ok.etag).toMatch(/^[0-9a-f]{64}$/);
  });

  it("aborts twice without error and refuses an id that is not 32 hex letters", async () => {
    const root = mkdtempSync(join(tmpdir(), "hq-store-"));
    const store = folderStore(root);
    const { uploadId } = await store.startParts(UP, SHA);
    await store.abortParts(UP, uploadId);
    await store.abortParts(UP, uploadId);
    expect(readdirSync(join(root, ".parts"))).toEqual([]);
    await expect(store.abortParts(UP, "../..")).rejects.toThrow(/upload id/);
    await expect(store.putPart(UP, uploadId, 1, part(1, 1), 1)).rejects.toThrow(/No such/);
  });

  it("assembles 200 MiB from 25 parts without holding the file in memory", async () => {
    const root = mkdtempSync(join(tmpdir(), "hq-store-"));
    const store = folderStore(root);
    const { uploadId } = await store.startParts(UP, SHA);
    const size = 8 * MIB;
    const generated = (n: number) => {
      let sent = 0;
      return new ReadableStream<Uint8Array>({
        pull(controller) {
          if (sent >= size) return controller.close();
          controller.enqueue(new Uint8Array(MIB).fill(n));
          sent += MIB;
        },
      });
    };
    const parts: { n: number; etag: string }[] = [];
    const before = process.memoryUsage().rss;
    let peak = before;
    for (let n = 1; n <= 25; n++) {
      parts.push({ n, etag: (await store.putPart(UP, uploadId, n, generated(n), size)).etag });
      peak = Math.max(peak, process.memoryUsage().rss);
    }
    await store.finishParts(UP, uploadId, parts);
    peak = Math.max(peak, process.memoryUsage().rss);
    expect(await store.size(UP)).toBe(25 * size);
    expect(peak - before).toBeLessThan(64 * MIB);
  }, 60_000);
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
