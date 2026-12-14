// Board W1: the store's half of the wipe, against a fake Cloudflare. Örnek keys only.

import { describe, expect, it } from "vitest";
import { wipeBucket } from "./wipe-files.js";

const ACCOUNT = "0123456789abcdef0123456789abcdef";

function fakeCloudflare(
  objects: Record<string, string[]>,
  options: { lockedIn?: string; refuse?: number } = {},
) {
  const calls: { method: string; url: string; headers: Record<string, string> }[] = [];
  const fetcher = async (url: string, init?: RequestInit): Promise<Response> => {
    const method = init?.method ?? "GET";
    calls.push({ method, url, headers: (init?.headers ?? {}) as Record<string, string> });
    const u = new URL(url);
    const m = u.pathname.match(/\/r2\/buckets\/([^/]+)\/objects(?:\/(.*))?$/);
    const bucket = m?.[1] ?? "";
    const keys = objects[bucket] ?? [];
    if (method === "GET") {
      if (options.refuse)
        return Response.json(
          { success: false, errors: [{ code: 10000, message: "no" }] },
          { status: options.refuse },
        );
      const start = Number(u.searchParams.get("cursor") ?? 0);
      const prefix = u.searchParams.get("prefix") ?? "";
      const page = keys.filter((k) => k.startsWith(prefix)).slice(start, start + 2);
      const more = start + 2 < keys.filter((k) => k.startsWith(prefix)).length;
      return Response.json({
        success: true,
        result: page.map((key) => ({ key })),
        result_info: { cursor: more ? String(start + 2) : "", is_truncated: more },
      });
    }
    const key = decodeURIComponent(m?.[2] ?? "");
    if (options.lockedIn === bucket) return Response.json({ success: false }, { status: 403 });
    objects[bucket] = keys.filter((k) => k !== key);
    return Response.json({ success: true, result: {} });
  };
  return { fetcher, calls };
}

describe("wipeBucket", () => {
  it("counts every object under brains/, page after page, and changes nothing", async () => {
    const store = {
      "hq-files": ["brains/a/raw/1", "brains/a/text/2/3.txt", "brains/b/up/4", "brains/b/raw/5"],
    };
    const { fetcher, calls } = fakeCloudflare(store);
    const n = await wipeBucket({
      fetcher,
      token: "ornek",
      account: ACCOUNT,
      bucket: "hq-files",
      remove: false,
    });
    expect(n).toEqual({ bucket: "hq-files", found: 4, deleted: 0, locked: 0, failed: 0 });
    expect(calls.every((c) => c.method === "GET")).toBe(true);
    expect(calls).toHaveLength(2);
    expect(calls[0]?.headers["cf-r2-jurisdiction"]).toBe("eu");
    expect(store["hq-files"]).toHaveLength(4);
  });

  it("deletes them, with the key's slashes sent as they are", async () => {
    const store = { "hq-files": ["brains/a/raw/1", "brains/a/text/2/ö 3.txt", "brains/b/up/4"] };
    const { fetcher, calls } = fakeCloudflare(store);
    const n = await wipeBucket({
      fetcher,
      token: "ornek",
      account: ACCOUNT,
      bucket: "hq-files",
      remove: true,
    });
    expect(n).toMatchObject({ found: 3, deleted: 3, failed: 0 });
    expect(store["hq-files"]).toEqual([]);
    const deleted = calls.filter((c) => c.method === "DELETE").map((c) => new URL(c.url).pathname);
    expect(deleted).toContain(
      `/client/v4/accounts/${ACCOUNT}/r2/buckets/hq-files/objects/brains/a/text/2/%C3%B6%203.txt`,
    );
  });

  it("counts a locked copy as locked, and a refused kept file as a failure", async () => {
    const copies = fakeCloudflare(
      { "hq-copies": ["brains/a/c1", "brains/a/c2"] },
      { lockedIn: "hq-copies" },
    );
    expect(
      await wipeBucket({
        fetcher: copies.fetcher,
        token: "ornek",
        account: ACCOUNT,
        bucket: "hq-copies",
        remove: true,
      }),
    ).toMatchObject({ found: 2, deleted: 0, locked: 2, failed: 0 });
    const files = fakeCloudflare({ "hq-files": ["brains/a/raw/1"] }, { lockedIn: "hq-files" });
    expect(
      await wipeBucket({
        fetcher: files.fetcher,
        token: "ornek",
        account: ACCOUNT,
        bucket: "hq-files",
        remove: true,
      }),
    ).toMatchObject({ found: 1, deleted: 0, locked: 0, failed: 1 });
  });

  it("waits on a 429 and tries again", async () => {
    const store = { "hq-files": ["brains/a/raw/1"] };
    const inner = fakeCloudflare(store);
    let busy = 2;
    const waits: number[] = [];
    const fetcher = async (url: string, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "DELETE" && busy-- > 0)
        return new Response("{}", { status: 429, headers: { "retry-after": "3" } });
      return inner.fetcher(url, init);
    };
    const n = await wipeBucket({
      fetcher,
      token: "ornek",
      account: ACCOUNT,
      bucket: "hq-files",
      remove: true,
      sleep: async (ms) => {
        waits.push(ms);
      },
    });
    expect(n).toMatchObject({ found: 1, deleted: 1, failed: 0 });
    expect(waits).toEqual([3000, 3000]);
  });

  it("stops on a refused list, and on an account id that is not plain", async () => {
    const { fetcher } = fakeCloudflare({}, { refuse: 403 });
    await expect(
      wipeBucket({ fetcher, token: "ornek", account: ACCOUNT, bucket: "hq-files", remove: true }),
    ).rejects.toThrow(/refused the list of hq-files \(403\)/);
    await expect(
      wipeBucket({ fetcher, token: "ornek", account: "../x", bucket: "hq-files", remove: false }),
    ).rejects.toThrow(/32 small hex/);
  });
});
