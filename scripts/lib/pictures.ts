// Comparing two pictures of the screen book, pixel by pixel. Used by scripts/screen-book.ts.
// Pictures are decoded with sharp (PNG or lossless WebP) into raw RGBA, so the format a picture is
// kept in does not change the answer.

import sharp from "sharp";

// A pixel counts as changed when one of its four channels moved by more than this (0 to 255).
// Lossless storage gives back the same bytes, so this only forgives the smallest rendering noise.
export const CHANNEL_TOLERANCE = 2;
// A picture fails when more than this share of its pixels changed: 0.01 %, 133 pixels at 1536 × 900.
export const MAX_CHANGED_SHARE = 0.0001;

export type Raw = { width: number; height: number; data: Uint8Array };

export async function decode(file: string | Buffer): Promise<Raw> {
  const { data, info } = await sharp(file)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: new Uint8Array(data) };
}

export type Difference = {
  sameSize: boolean;
  changed: number; // pixels
  total: number; // pixels
  diff: Raw | null; // the new picture greyed, with changed pixels in red; null when nothing changed
};

export function compareRaw(a: Raw, b: Raw, tolerance = CHANNEL_TOLERANCE): Difference {
  if (a.width !== b.width || a.height !== b.height) {
    const total = Math.max(a.width * a.height, b.width * b.height);
    return { sameSize: false, changed: total, total, diff: null };
  }
  const total = a.width * a.height;
  const out = new Uint8Array(total * 4);
  let changed = 0;
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    let moved = false;
    for (let c = 0; c < 4; c++) {
      if (Math.abs((a.data[o + c] ?? 0) - (b.data[o + c] ?? 0)) > tolerance) {
        moved = true;
        break;
      }
    }
    if (moved) {
      changed++;
      out[o] = 255;
      out[o + 1] = 0;
      out[o + 2] = 0;
    } else {
      // the new picture, faint, so the red reads against it
      const grey = Math.round(
        0.3 * (b.data[o] ?? 0) + 0.59 * (b.data[o + 1] ?? 0) + 0.11 * (b.data[o + 2] ?? 0),
      );
      const faint = 192 + (grey >> 2);
      out[o] = faint;
      out[o + 1] = faint;
      out[o + 2] = faint;
    }
    out[o + 3] = 255;
  }
  return {
    sameSize: true,
    changed,
    total,
    diff: changed ? { width: a.width, height: a.height, data: out } : null,
  };
}

export function fails(d: Difference, maxShare = MAX_CHANGED_SHARE): boolean {
  return !d.sameSize || d.changed / d.total > maxShare;
}

export async function writePng(raw: Raw, file: string): Promise<void> {
  await sharp(Buffer.from(raw.data), {
    raw: { width: raw.width, height: raw.height, channels: 4 },
  })
    .png()
    .toFile(file);
}

// The kept form of a picture: lossless WebP at the strongest effort. Decodes to the same pixels.
export async function toKept(png: Buffer): Promise<Buffer> {
  return sharp(png).webp({ lossless: true, effort: 6 }).toBuffer();
}
