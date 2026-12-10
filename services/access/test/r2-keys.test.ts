// The loop's own way into R2 (thread J): Signature Version 4 pinned to Amazon's own examples, and the store's calls
// against a fake fetch. No network.

import { describe, expect, it } from "vitest";
import { keySettings, keyStore, sign } from "../src/platform/r2-keys.js";

// Amazon's page "Authenticating Requests: Using the Authorization Header (AWS Signature Version 4)", with Amazon's
// published example key pair, not ours (the same examples as services/record/tests/test_r2.py).
const AMAZON = {
  accessKeyId: "AKIAIOSFODNN7EXAMPLE",
  secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
};

describe("Signature Version 4", () => {
  it("gives Amazon's own GET example", () => {
    const signed = sign({
      method: "GET",
      host: "examplebucket.s3.amazonaws.com",
      path: "/test.txt",
      headers: { Range: "bytes=0-9" },
      payloadSha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      when: new Date(Date.UTC(2013, 4, 24)),
      region: "us-east-1",
      ...AMAZON,
    });
    expect(signed.authorization).toBe(
      "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, " +
        "SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, " +
        "Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41",
    );
  });

  it("gives Amazon's own PUT example", () => {
    const signed = sign({
      method: "PUT",
      host: "examplebucket.s3.amazonaws.com",
      path: "/test%24file.text",
      headers: {
        Date: "Fri, 24 May 2013 00:00:00 GMT",
        "x-amz-storage-class": "REDUCED_REDUNDANCY",
      },
      payloadSha256: "44ce7dd67c959e0d3524ffac1771dfbba87d2b6b4b4e99e42034a8b803f8b072",
      when: new Date(Date.UTC(2013, 4, 24)),
      region: "us-east-1",
      ...AMAZON,
    });
    expect(signed["x-amz-date"]).toBe("20130524T000000Z");
    expect(signed.authorization).toMatch(
      /SignedHeaders=date;host;x-amz-content-sha256;x-amz-date;x-amz-storage-class, Signature=98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd$/,
    );
  });
});

const SETTINGS = {
  endpoint: "https://0123456789abcdef0123456789abcdef.eu.r2.cloudflarestorage.com",
  bucket: "hq-files",
  accessKeyId: "a".repeat(32),
  secretAccessKey: "b".repeat(64),
};

function fake(status: number, headers: Record<string, string> = {}) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(status === 204 || (status === 404 && init.method === "HEAD") ? null : "", {
      status,
      headers,
    });
  }) as unknown as typeof fetch;
  return { calls, fetchFn };
}

const stream = (text: string) => new Blob([text]).stream();

describe("the loop's key store", () => {
  it("puts a whole body to the bucket's path, signed, with its MD5", async () => {
    const f = fake(200);
    await keyStore(SETTINGS, f.fetchFn).put("brains/x/lookups/ornek.json", stream("Örnek"), 6);
    const call = f.calls[0];
    expect(call?.url).toBe(`${SETTINGS.endpoint}/hq-files/brains/x/lookups/ornek.json`);
    expect(call?.init.method).toBe("PUT");
    const h = call?.init.headers as Record<string, string>;
    expect(h.authorization).toMatch(
      /^AWS4-HMAC-SHA256 Credential=a{32}\/\d{8}\/auto\/s3\/aws4_request, /,
    );
    expect(h["content-md5"]).toBeTruthy();
    expect(h["content-length"]).toBe("6");
    expect(h).not.toHaveProperty("host");
  });

  it("refuses a body of another length, and a key that is not plain, before any call", async () => {
    const f = fake(200);
    const store = keyStore(SETTINGS, f.fetchFn);
    await expect(store.put("a/b", stream("Örnek"), 3)).rejects.toThrow("longer");
    await expect(store.put("a/b", stream("ab"), 3)).rejects.toThrow("shorter");
    await expect(store.put("../x", stream("ab"), 2)).rejects.toThrow("plain");
    expect(f.calls).toHaveLength(0);
  });

  it("says only the status when R2 refuses, never the key or the address", async () => {
    const f = fake(403);
    const err = await keyStore(SETTINGS, f.fetchFn)
      .put("brains/gizli/x", stream("a"), 1)
      .catch((e: Error) => e.message);
    expect(err).toBe("R2 answered 403.");
  });

  it("reads a size, and null for none; deletes; aborts an upload with its id in the signed query", async () => {
    expect(
      await keyStore(SETTINGS, fake(200, { "content-length": "42" }).fetchFn).size("a/b"),
    ).toBe(42);
    expect(await keyStore(SETTINGS, fake(404).fetchFn).size("a/b")).toBeNull();
    await keyStore(SETTINGS, fake(204).fetchFn).remove("a/b");
    const f = fake(204);
    await keyStore(SETTINGS, f.fetchFn).abortParts("a/b", "abc+/=");
    expect(f.calls[0]?.url).toBe(`${SETTINGS.endpoint}/hq-files/a/b?uploadId=abc%2B%2F%3D`);
    expect(f.calls[0]?.init.method).toBe("DELETE");
  });

  it("is used only with all four settings, each well formed", () => {
    expect(keySettings({})).toBeNull();
    const env = {
      R2_ENDPOINT: SETTINGS.endpoint,
      R2_BUCKET: "hq-files",
      R2_ACCESS_KEY_ID: SETTINGS.accessKeyId,
      R2_SECRET_ACCESS_KEY: SETTINGS.secretAccessKey,
    };
    expect(keySettings(env)).toEqual(SETTINGS);
    expect(() => keySettings({ ...env, R2_BUCKET: "" })).toThrow("R2_BUCKET");
    expect(() => keySettings({ ...env, R2_ENDPOINT: "http://ornek.example.com" })).toThrow(
      "R2_ENDPOINT",
    );
  });
});
