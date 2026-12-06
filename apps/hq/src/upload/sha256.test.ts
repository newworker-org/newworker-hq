// SHA-256 in pieces: the NIST vectors, and the same answer as crypto.subtle.digest across block edges.

import { describe, expect, it } from "vitest";
import { Sha256, sha256OfBlob } from "./sha256.js";

const hex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
const text = (s: string) => new TextEncoder().encode(s);
const sha = (data: Uint8Array) => new Sha256().update(data).digest();

describe("SHA-256 (FIPS 180-4)", () => {
  it("the empty message", () => {
    expect(sha(text(""))).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  });
  it("abc", () => {
    expect(sha(text("abc"))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
  it("the 448-bit message", () => {
    expect(sha(text("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"))).toBe(
      "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
    );
  });
  it("one million a", () => {
    const hash = new Sha256();
    const piece = text("a".repeat(1000));
    for (let i = 0; i < 1000; i++) hash.update(piece);
    expect(hash.digest()).toBe("cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0");
  });

  it.each([0, 1, 55, 56, 63, 64, 65, 119, 120, 128, 8 * 1024 * 1024 + 3])(
    "agrees with crypto.subtle.digest on %i random bytes, however they are cut",
    async (n) => {
      const data = new Uint8Array(n);
      for (let i = 0; i < n; i += 65536)
        crypto.getRandomValues(data.subarray(i, Math.min(i + 65536, n)));
      const expected = hex(await crypto.subtle.digest("SHA-256", data));
      expect(sha(data)).toBe(expected);
      // the same bytes in odd pieces
      const pieces = new Sha256();
      for (let at = 0, size = 1; at < n; at += size, size = (size * 3 + 1) % 97 || 1) {
        pieces.update(data.subarray(at, Math.min(at + size, n)));
      }
      expect(pieces.digest()).toBe(expected);
    },
  );

  it("a blob is hashed in 8 MiB slices", async () => {
    const data = new Uint8Array(8 * 1024 * 1024 + 3).fill(7);
    const done: number[] = [];
    expect(await sha256OfBlob(new Blob([data]), (d) => done.push(d))).toBe(
      hex(await crypto.subtle.digest("SHA-256", data)),
    );
    expect(done).toEqual([8 * 1024 * 1024, 8 * 1024 * 1024 + 3]);
  });
});
