// The loop's two doors in work-run (task G7C): which file store it takes, and the "still busy" call.

import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loopFiles, loopKeep } from "../src/cli/work-run.js";

const KEY = "brains/00000000-0000-4000-8000-000000000001/search/ornek.txt";
const stream = (text: string) => new Response(text).body as ReadableStream<Uint8Array>;

function fakeFetch(status = 204) {
  const urls: string[] = [];
  const fn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    urls.push(`${init?.method ?? "GET"} ${String(input)}`);
    if (init?.body instanceof ReadableStream) await new Response(init.body).text();
    return new Response(null, { status });
  });
  return { urls, fn: fn as unknown as typeof fetch };
}

describe("loopFiles", () => {
  let dir = "";
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "g7c-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("with HQ_FILES_URL a kept list goes to the gate, and nothing to the folder", async () => {
    const said: string[] = [];
    const f = fakeFetch();
    const store = loopFiles(
      { HQ_FILES_URL: "http://files.hq-work.internal", STORAGE_DIR: dir },
      (l) => said.push(l),
      f.fn,
    );
    await store.put(KEY, stream("Örnek"), 6);
    expect(f.urls).toEqual([`PUT http://files.hq-work.internal/${KEY}`]);
    await expect(readFile(join(dir, KEY))).rejects.toThrow();
    expect(said).toEqual(["Files: kept in R2 through the file gate of hq-work."]);
  });

  it("without it a kept list goes to the folder, whose address is not said", async () => {
    const said: string[] = [];
    const f = fakeFetch();
    const store = loopFiles({ HQ_FILES_URL: " ", STORAGE_DIR: dir }, (l) => said.push(l), f.fn);
    await store.put(KEY, stream("Örnek"), 6);
    expect(await readFile(join(dir, KEY), "utf8")).toBe("Örnek");
    expect(f.urls).toEqual([]);
    expect(said.join("\n")).not.toContain(dir);
  });

  it("with the four R2 settings the loop's own key wins over the gate, and its log line names no key (thread J)", async () => {
    const said: string[] = [];
    const f = fakeFetch(200);
    const env = {
      HQ_FILES_URL: "http://files.hq-work.internal",
      R2_ENDPOINT: "https://0123456789abcdef0123456789abcdef.eu.r2.cloudflarestorage.com",
      R2_BUCKET: "hq-files",
      R2_ACCESS_KEY_ID: "a".repeat(32),
      R2_SECRET_ACCESS_KEY: "b".repeat(64),
    };
    const store = loopFiles(env, (l) => said.push(l), f.fn);
    await store.put(KEY, stream("Örnek"), 6);
    expect(f.urls).toEqual([`PUT ${env.R2_ENDPOINT}/hq-files/${KEY}`]);
    expect(said).toEqual(["Files: kept in R2 with the loop's own key."]);
    // R2_BUCKET alone (a var of wrangler.jsonc) is no key: the gate, as before.
    const g = fakeFetch();
    loopFiles({ HQ_FILES_URL: env.HQ_FILES_URL, R2_BUCKET: "hq-files" }, () => {}, g.fn);
    // Some of a key is refused, not quietly dropped.
    expect(() => loopFiles({ ...env, R2_SECRET_ACCESS_KEY: "" }, () => {})).toThrow(
      "R2_SECRET_ACCESS_KEY",
    );
  });

  it("refuses a gate address that is not .internal", () => {
    expect(() => loopFiles({ HQ_FILES_URL: "https://example.com" }, () => {})).toThrow(
      "file gate's address",
    );
  });
});

describe("the still-busy call", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is not made without HQ_WORK_KEEP_URL", () => {
    expect(loopKeep({}, () => {})).toBeNull();
    expect(loopKeep({ HQ_WORK_KEEP_URL: "" }, () => {})).toBeNull();
  });

  it("refuses an address that is not http://<name>.internal", () => {
    for (const url of [
      "https://keep.hq-work.internal",
      "http://ornek.example.com",
      "http://keep.internal.example.com/",
    ]) {
      expect(() => loopKeep({ HQ_WORK_KEEP_URL: url }, () => {}), url).toThrow(".internal");
    }
  });

  it("posts at once and every 5 minutes while a task runs, and never while idle", async () => {
    const f = fakeFetch();
    const keep = loopKeep({ HQ_WORK_KEEP_URL: "http://keep.hq-work.internal" }, () => {}, f.fn);
    if (!keep) throw new Error("no keep call");
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    expect(f.urls).toEqual([]);
    keep.busy(1);
    expect(f.urls).toEqual(["POST http://keep.hq-work.internal"]);
    keep.busy(2);
    await vi.advanceTimersByTimeAsync(15 * 60_000);
    expect(f.urls).toHaveLength(4);
    keep.busy(0);
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(f.urls).toHaveLength(4);
    keep.stop();
  });

  it("says a failure at most once an hour and goes on", async () => {
    const said: string[] = [];
    const f = fakeFetch(500);
    const keep = loopKeep(
      { HQ_WORK_KEEP_URL: "http://keep.hq-work.internal" },
      (l) => said.push(l),
      f.fn,
    );
    if (!keep) throw new Error("no keep call");
    keep.busy(1);
    await vi.advanceTimersByTimeAsync(55 * 60_000);
    expect(f.urls).toHaveLength(12);
    expect(said).toEqual([
      'The keep door did not take "still busy" (it answered 500). The loop goes on.',
    ]);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(said).toHaveLength(2);
    keep.stop();
  });
});
