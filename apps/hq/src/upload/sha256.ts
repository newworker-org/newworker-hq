// SHA-256 that takes its input in pieces, so a file of 2 GB can be hashed 8 MiB at a time.
// crypto.subtle.digest wants the whole buffer, which a big file cannot be.
// Method: FIPS 180-4, Secure Hash Standard (NIST, 2015), section 6.2 (the 64 rounds, the
// constants of section 4.2.2, the padding of section 5.1.1).

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

export class Sha256 {
  private h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  private block = new Uint8Array(64);
  private filled = 0;
  private length = 0; // bytes taken so far
  private w = new Uint32Array(64);

  update(chunk: Uint8Array): this {
    this.length += chunk.length;
    let at = 0;
    if (this.filled > 0) {
      const take = Math.min(64 - this.filled, chunk.length);
      this.block.set(chunk.subarray(0, take), this.filled);
      this.filled += take;
      at = take;
      if (this.filled < 64) return this;
      this.compress(this.block, 0);
      this.filled = 0;
    }
    for (; at + 64 <= chunk.length; at += 64) this.compress(chunk, at);
    if (at < chunk.length) {
      this.block.set(chunk.subarray(at), 0);
      this.filled = chunk.length - at;
    }
    return this;
  }

  /** The hash as 64 small hex letters. The object cannot be used again. */
  digest(): string {
    const bits = this.length * 8;
    const pad = new Uint8Array(this.filled < 56 ? 64 : 128);
    pad.set(this.block.subarray(0, this.filled), 0);
    pad[this.filled] = 0x80;
    const view = new DataView(pad.buffer);
    view.setUint32(pad.length - 8, Math.floor(bits / 2 ** 32));
    view.setUint32(pad.length - 4, bits >>> 0);
    for (let at = 0; at < pad.length; at += 64) this.compress(pad, at);
    return Array.from(this.h, (x) => x.toString(16).padStart(8, "0")).join("");
  }

  private compress(data: Uint8Array, at: number): void {
    const w = this.w;
    for (let i = 0; i < 16; i++) {
      const j = at + i * 4;
      w[i] =
        ((data[j] as number) << 24) |
        ((data[j + 1] as number) << 16) |
        ((data[j + 2] as number) << 8) |
        (data[j + 3] as number);
    }
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15] as number;
      const b = w[i - 2] as number;
      const s0 = rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3);
      const s1 = rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10);
      w[i] = ((w[i - 16] as number) + s0 + (w[i - 7] as number) + s1) | 0;
    }
    let [a, b, c, d, e, f, g, h] = this.h as unknown as number[] as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    for (let i = 0; i < 64; i++) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + s1 + ch + (K[i] as number) + (w[i] as number)) | 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (s0 + maj) | 0;
      h = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    const x = this.h;
    x[0] = ((x[0] as number) + a) | 0;
    x[1] = ((x[1] as number) + b) | 0;
    x[2] = ((x[2] as number) + c) | 0;
    x[3] = ((x[3] as number) + d) | 0;
    x[4] = ((x[4] as number) + e) | 0;
    x[5] = ((x[5] as number) + f) | 0;
    x[6] = ((x[6] as number) + g) | 0;
    x[7] = ((x[7] as number) + h) | 0;
  }
}

/** The pieces a file is read in: 8 MiB. */
export const HASH_PIECE = 8 * 1024 * 1024;

/** Hashes a blob, 8 MiB at a time. `progress` is called with the bytes done. */
export async function sha256OfBlob(
  blob: Blob,
  progress?: (done: number) => void,
  each?: (piece: Uint8Array) => void,
): Promise<string> {
  const hash = new Sha256();
  for (let at = 0; at < blob.size; at += HASH_PIECE) {
    const piece = new Uint8Array(await blob.slice(at, at + HASH_PIECE).arrayBuffer());
    each?.(piece);
    hash.update(piece);
    progress?.(Math.min(at + HASH_PIECE, blob.size));
  }
  return hash.digest();
}
