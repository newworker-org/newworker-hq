// The logo of a company, from its own site (docs/page-reader.md, "A company's logo"): the icon its home page names, or the
// picture it gives for sharing. Only PNG and WebP are kept; an ICO is turned into a PNG. An SVG is a program, so it is never
// taken. At most 200 kB. The same doors as for a page: a site that keeps us out gives no logo.

import { createHash } from "node:crypto";
import { crc32, deflateSync } from "node:zlib";
import { COMPANY_LOGO_MAX_BYTES } from "@hq/contracts";
import type { Doors } from "./doors.js";
import type { Bring, See } from "./reader.js";

export type Icon = {
  type: "image/png" | "image/webp";
  bytes: Buffer;
  sha256: string;
  from: string;
};

const attr = (tag: string, name: string) =>
  new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i")
    .exec(tag)
    ?.slice(1)
    .find((v) => v !== undefined)
    ?.replaceAll("&amp;", "&")
    .trim() ?? null;

/** The pictures a page names for itself, the best first: a large icon, any icon, the sharing picture, the old place. */
export function iconsIn(html: string, at: URL): string[] {
  const head = html.slice(0, 300_000);
  const found: { address: string; rank: number }[] = [];
  const add = (raw: string | null, rank: number) => {
    if (!raw || !URL.canParse(raw, at.href)) return;
    const url = new URL(raw, at);
    if (/^https?:$/.test(url.protocol) && !/\.svgz?$/i.test(url.pathname))
      found.push({ address: url.href, rank });
  };
  for (const [tag] of head.matchAll(/<link\s[^>]*>/gi)) {
    const rel = attr(tag, "rel")?.toLowerCase() ?? "";
    if (/svg/i.test(attr(tag, "type") ?? "") || !/\bicon\b|apple-touch-icon/.test(rel)) continue;
    const size = Number(/(\d+)x\d+/i.exec(attr(tag, "sizes") ?? "")?.[1] ?? 0);
    add(attr(tag, "href"), rel.includes("apple-touch-icon") ? 1000 + size : 100 + size);
  }
  for (const [tag] of head.matchAll(/<meta\s[^>]*>/gi))
    if ((attr(tag, "property") ?? attr(tag, "name"))?.toLowerCase() === "og:image")
      add(attr(tag, "content"), 50);
  add("/favicon.ico", 1);
  const best = found.toSorted((a, b) => b.rank - a.rank).map((f) => f.address);
  return [...new Set(best)].slice(0, 4);
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const SIDE_MOST = 4096;
const isPng = (b: Buffer) => {
  if (b.length < 33 || !b.subarray(0, 8).equals(PNG)) return false;
  const [w, h] = [b.readUInt32BE(16), b.readUInt32BE(20)];
  return w >= 16 && h >= 16 && w <= SIDE_MOST && h <= SIDE_MOST;
};
const isWebp = (b: Buffer) =>
  b.length > 30 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP";

/** What may be kept of a file, by its own bytes and never by what the server calls it. Null: nothing. */
export function pictureOf(b: Buffer): Omit<Icon, "from"> | null {
  const as = (type: Icon["type"], bytes: Buffer) =>
    bytes.length > COMPANY_LOGO_MAX_BYTES
      ? null
      : { type, bytes, sha256: createHash("sha256").update(bytes).digest("hex") };
  if (isPng(b)) return as("image/png", b);
  if (isWebp(b)) return as("image/webp", b);
  const png = pngOfIco(b);
  return png && as("image/png", png);
}

/** The largest picture of an ICO as a PNG. It holds a PNG already, or rows of 24 or 32 bits. Anything else: null. */
function pngOfIco(b: Buffer): Buffer | null {
  if (b.length < 22 || b.readUInt32LE(0) !== 0x00010000) return null;
  const count = Math.min(b.readUInt16LE(4), 64);
  const all: { side: number; bits: number; size: number; at: number }[] = [];
  for (let i = 0; i < count && 22 + i * 16 <= b.length; i += 1) {
    const e = 6 + i * 16;
    const [size, at] = [b.readUInt32LE(e + 8), b.readUInt32LE(e + 12)];
    if (at + size > b.length || size < 40) continue;
    all.push({ side: b[e] || 256, bits: b.readUInt16LE(e + 6), size, at });
  }
  for (const { at, size } of all.toSorted((x, y) => y.side - x.side || y.bits - x.bits)) {
    const one = b.subarray(at, at + size);
    if (isPng(one)) return Buffer.from(one);
    const png = pngOfBitmap(one);
    if (png) return png;
  }
  return null;
}
/** A bitmap inside an ICO: its height counts a mask as well, its rows go up, and its colours stand blue first. */
function pngOfBitmap(b: Buffer): Buffer | null {
  const [head, w, h, bits] = [
    b.readUInt32LE(0),
    b.readInt32LE(4),
    b.readInt32LE(8) / 2,
    b.readUInt16LE(14),
  ];
  if (head !== 40 || b.readUInt32LE(16) !== 0 || (bits !== 32 && bits !== 24)) return null;
  if (w < 16 || h < 16 || w > 256 || h > 256 || !Number.isInteger(h)) return null;
  const step = bits / 8;
  const row = Math.ceil((w * step) / 4) * 4;
  const maskRow = Math.ceil(w / 32) * 4;
  if (head + row * h > b.length) return null;
  const hasMask = head + row * h + maskRow * h <= b.length;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y += 1)
    for (let x = 0; x < w; x += 1) {
      const from = head + (h - 1 - y) * row + x * step;
      const to = y * (w * 4 + 1) + 1 + x * 4;
      const mask = hasMask ? (b[head + row * h + (h - 1 - y) * maskRow + (x >> 3)] ?? 0) : 0;
      raw[to] = b[from + 2] ?? 0;
      raw[to + 1] = b[from + 1] ?? 0;
      raw[to + 2] = b[from] ?? 0;
      raw[to + 3] = bits === 32 ? (b[from + 3] ?? 0) : (mask >> (7 - (x & 7))) & 1 ? 0 : 255;
    }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    PNG,
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
  size.writeUInt32BE(data.length);
  sum.writeUInt32BE(crc32(body));
  return Buffer.concat([size, body, sum]);
}

/** The home page of the company, then the pictures it names, until one may be kept. */
export async function readIcon(
  bring: Bring,
  address: string,
  doors: Doors,
  stopped?: AbortSignal,
): Promise<Icon | null> {
  const home = `${new URL(address).origin}/`;
  type Html = { html: string; at: URL };
  const page: See<Html | null> = (got, url) => {
    const { location } = got.headers;
    if (got.status >= 300 && got.status < 400 && location) return new URL(location, url);
    return got.status === 200 ? { html: got.body.toString("utf8"), at: url } : null;
  };
  const front = await bring(home, doors, page, stopped);
  if (front === null || !("html" in front)) return null;
  const picture: See<{ bytes: Buffer } | null> = (got, url) => {
    const { location } = got.headers;
    if (got.status >= 300 && got.status < 400 && location) return new URL(location, url);
    return got.status === 200 && !got.cut ? { bytes: got.body } : null;
  };
  for (const from of iconsIn(front.html, front.at)) {
    const got = await bring(from, doors, picture, stopped);
    const kept = got !== null && "bytes" in got ? pictureOf(got.bytes) : null;
    if (kept) return { ...kept, from };
  }
  return null;
}
