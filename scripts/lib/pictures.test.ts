import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { compareRaw, decode, fails, type Raw, toKept } from "./pictures.js";

const flat = (w: number, h: number, v: number): Raw => ({
  width: w,
  height: h,
  data: new Uint8Array(w * h * 4).fill(v),
});

describe("compareRaw", () => {
  it("finds nothing between two equal pictures", () => {
    const d = compareRaw(flat(100, 100, 30), flat(100, 100, 30));
    expect(d).toMatchObject({ sameSize: true, changed: 0, total: 10_000, diff: null });
    expect(fails(d)).toBe(false);
  });

  it("forgives a channel moved by the tolerance, not more", () => {
    expect(compareRaw(flat(10, 10, 30), flat(10, 10, 32)).changed).toBe(0);
    expect(compareRaw(flat(10, 10, 30), flat(10, 10, 33)).changed).toBe(100);
  });

  it("fails above one changed pixel in ten thousand, and draws the change in red", () => {
    const a = flat(100, 100, 30);
    const b = flat(100, 100, 30);
    b.data[0] = 200;
    const one = compareRaw(a, b);
    expect(one.changed).toBe(1);
    expect(fails(one)).toBe(false);
    expect([...(one.diff?.data.slice(0, 4) ?? [])]).toEqual([255, 0, 0, 255]);
    b.data[4] = 200;
    expect(fails(compareRaw(a, b))).toBe(true);
  });

  it("fails a picture whose size changed", () => {
    const d = compareRaw(flat(10, 10, 0), flat(10, 11, 0));
    expect(d.sameSize).toBe(false);
    expect(fails(d)).toBe(true);
  });
});

describe("the kept form", () => {
  it("gives back the same pixels as the PNG it was made from", async () => {
    // noise, the hardest case for a lossless coder
    const noise = Buffer.alloc(64 * 64 * 3);
    for (let i = 0, x = 7; i < noise.length; i++) {
      x = (x * 1103515245 + 12345) >>> 0;
      noise[i] = x >>> 24;
    }
    const png = await sharp(noise, { raw: { width: 64, height: 64, channels: 3 } })
      .png()
      .toBuffer();
    const kept = await toKept(png);
    expect(compareRaw(await decode(png), await decode(kept), 0).changed).toBe(0);
  });
});
