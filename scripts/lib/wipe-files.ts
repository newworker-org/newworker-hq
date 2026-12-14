// The wipe to day 0, the store's half (board W1): every kept file of every Brain, through Cloudflare's API.
//
// Every key the HQ writes for a Brain starts with "brains/<brain id>/" (services/access/src/storage-keys.ts,
// services/record/src/record_service/storage.py, data/copies.ts), so the wipe deletes every object under "brains/"
// in the bucket of kept files (hq-files) and in the bucket of copies (hq-copies). Objects outside "brains/" are not
// touched. A copy is locked against deletion for 35 days (0064): Cloudflare refuses those, and they are counted as
// locked, not as a failure. An upload in parts that never finished is not an object; R2 ends it by itself after
// seven days.
//
// The calls (checked against developers.cloudflare.com/api/resources/r2/subresources/buckets/subresources/objects on
// 14 Dec 2026): GET /accounts/{account}/r2/buckets/{bucket}/objects?prefix=&per_page=&cursor= lists, with the cursor
// in result_info; DELETE /accounts/{account}/r2/buckets/{bucket}/objects/{key} deletes one, the slashes of the key
// sent as they are. Both with the header cf-r2-jurisdiction: eu, where both buckets are. The token needs
// "Workers R2 Storage Write". Counts only are printed: a key names a Brain's id.

import type { Fetch } from "./deploy.js";

export const WIPE_PREFIX = "brains/";
export const WIPE_BUCKETS = ["hq-files", "hq-copies"] as const;

const API = "https://api.cloudflare.com/client/v4";

/**
 * Cloudflare's API takes 1,200 requests in five minutes from one user (developers.cloudflare.com/fundamentals/api/
 * reference/limits, read 14 Dec 2026) and answers 429 past that. A 429 waits (Retry-After, or a minute) and tries again,
 * five times at most. Every other answer goes back as it came.
 */
async function patient(
  fetcher: Fetch,
  url: string,
  init: RequestInit,
  sleep: (ms: number) => Promise<void>,
): Promise<Response> {
  for (let n = 1; ; n++) {
    const answer = await fetcher(url, init);
    if (answer.status !== 429 || n > 5) return answer;
    const after = Number(answer.headers.get("retry-after") ?? "");
    await sleep(Number.isFinite(after) && after > 0 ? Math.min(after, 300) * 1000 : 60_000);
  }
}

type Listed = {
  success?: boolean;
  errors?: { code?: number; message?: string }[];
  result?: { key?: string }[];
  result_info?: { cursor?: string; is_truncated?: boolean | string };
};

export type BucketCount = {
  bucket: string;
  found: number;
  deleted: number;
  locked: number;
  failed: number;
};

function keyPath(key: string): string {
  // Slashes stay; every other reserved letter is escaped.
  return key.split("/").map(encodeURIComponent).join("/");
}

async function list(
  fetcher: Fetch,
  sleep: (ms: number) => Promise<void>,
  token: string,
  account: string,
  bucket: string,
  cursor: string | undefined,
): Promise<{ keys: string[]; cursor: string | undefined }> {
  const q = new URLSearchParams({ prefix: WIPE_PREFIX, per_page: "1000" });
  if (cursor) q.set("cursor", cursor);
  const answer = await patient(
    fetcher,
    `${API}/accounts/${account}/r2/buckets/${bucket}/objects?${q}`,
    {
      headers: {
        authorization: `Bearer ${token}`,
        "cf-r2-jurisdiction": "eu",
        accept: "application/json",
      },
    },
    sleep,
  );
  let body: Listed;
  try {
    body = (await answer.json()) as Listed;
  } catch {
    throw new Error(`Cloudflare answered the list of ${bucket} with ${answer.status}, not JSON.`);
  }
  if (!answer.ok || body.success === false) {
    const e = body.errors?.[0];
    throw new Error(
      `Cloudflare refused the list of ${bucket} (${answer.status}): ${e?.code ?? "?"} ${e?.message ?? "no reason given"}.`,
    );
  }
  const keys = (body.result ?? []).map((o) => o.key ?? "").filter((k) => k.startsWith(WIPE_PREFIX));
  const truncated = body.result_info?.is_truncated;
  const more = truncated === true || truncated === "true";
  return { keys, cursor: more ? body.result_info?.cursor || undefined : undefined };
}

/**
 * Counts, or deletes, every object under "brains/" in one bucket. With `remove` false nothing is changed.
 * A bucket that is not there (404 on the list) counts as empty.
 */
export async function wipeBucket(options: {
  fetcher: Fetch;
  token: string;
  account: string;
  bucket: string;
  remove: boolean;
  sleep?: (ms: number) => Promise<void>;
}): Promise<BucketCount> {
  const { fetcher, token, account, bucket, remove } = options;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  if (!/^[0-9a-f]{32}$/.test(account))
    throw new Error("CLOUDFLARE_ACCOUNT_ID is not 32 small hex letters.");
  const out: BucketCount = { bucket, found: 0, deleted: 0, locked: 0, failed: 0 };
  const keys: string[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 10_000; page++) {
    const got = await list(fetcher, sleep, token, account, bucket, cursor);
    keys.push(...got.keys);
    cursor = got.cursor;
    if (!cursor) break;
  }
  out.found = keys.length;
  if (!remove) return out;
  for (const key of keys) {
    const answer = await patient(
      fetcher,
      `${API}/accounts/${account}/r2/buckets/${bucket}/objects/${keyPath(key)}`,
      {
        method: "DELETE",
        headers: {
          authorization: `Bearer ${token}`,
          "cf-r2-jurisdiction": "eu",
          accept: "application/json",
        },
      },
      sleep,
    );
    if (answer.ok) out.deleted++;
    // R2 refuses an object under a lock rule (only the copies have one) with 403 or 409. In the bucket of kept
    // files a 403 is the token's: a failure.
    else if (bucket === "hq-copies" && (answer.status === 403 || answer.status === 409))
      out.locked++;
    else out.failed++;
  }
  return out;
}
