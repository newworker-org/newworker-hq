// Builds ZIP files for tests: stored and deflated members, ZIP64 records, an encrypted flag.
// Only what the reader needs to be tested; made-up names only.

import { deflateRawSync } from "node:zlib";
import { crc32 } from "../upload/zip.js";

export type ZipSpec = {
  name: string;
  data?: Uint8Array;
  /** 0 stored, 8 deflated (default), or any other number (the data is stored as it is). */
  method?: number;
  encrypted?: boolean;
  /** A wrong CRC-32 in the directory. */
  badCrc?: boolean;
};

const u16 = (n: number) => new Uint8Array([n & 255, (n >> 8) & 255]);
const u32 = (n: number) =>
  new Uint8Array([n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]);
const u64 = (n: number) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, BigInt(n), true);
  return b;
};
const join = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

export function makeZip(specs: ZipSpec[], options: { zip64?: boolean } = {}): File {
  const text = new TextEncoder();
  const local: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const date = ((2026 - 1980) << 9) | (11 << 5) | 3;
  const time = (9 << 11) | (30 << 5);
  for (const s of specs) {
    const data = s.data ?? new Uint8Array(0);
    const method = s.method ?? 8;
    const body = method === 8 ? new Uint8Array(deflateRawSync(data)) : data;
    const crc = (crc32(0, data) ^ (s.badCrc ? 1 : 0)) >>> 0;
    const name = text.encode(s.name);
    const flags = s.encrypted ? 1 : 0;
    const head = join(
      u32(0x04034b50),
      u16(20),
      u16(flags),
      u16(method),
      u16(time),
      u16(date),
      u32(crc),
      u32(body.length),
      u32(data.length),
      u16(name.length),
      u16(0),
      name,
    );
    // In a ZIP64 file the sizes and the place go in the extra field, and the 32-bit ones say 0xFFFFFFFF.
    const extra = options.zip64
      ? join(u16(1), u16(24), u64(data.length), u64(body.length), u64(offset))
      : new Uint8Array(0);
    const wide = options.zip64 ? 0xffffffff : null;
    central.push(
      join(
        u32(0x02014b50),
        u16(45),
        u16(20),
        u16(flags),
        u16(method),
        u16(time),
        u16(date),
        u32(crc),
        u32(wide ?? body.length),
        u32(wide ?? data.length),
        u16(name.length),
        u16(extra.length),
        u16(0),
        u16(0),
        u16(0),
        u32(0),
        u32(wide ?? offset),
        name,
        extra,
      ),
    );
    local.push(head, body);
    offset += head.length + body.length;
  }
  const dir = join(...central);
  const tail = options.zip64
    ? join(
        // ZIP64 end record, its locator, then the end record with every field at its maximum
        join(
          u32(0x06064b50),
          u64(44),
          u16(45),
          u16(45),
          u32(0),
          u32(0),
          u64(specs.length),
          u64(specs.length),
          u64(dir.length),
          u64(offset),
        ),
        join(u32(0x07064b50), u32(0), u64(offset + dir.length), u32(1)),
        join(
          u32(0x06054b50),
          u16(0xffff),
          u16(0xffff),
          u16(0xffff),
          u16(0xffff),
          u32(0xffffffff),
          u32(0xffffffff),
          u16(0),
        ),
      )
    : join(
        u32(0x06054b50),
        u16(0),
        u16(0),
        u16(specs.length),
        u16(specs.length),
        u32(dir.length),
        u32(offset),
        u16(0),
      );
  return new File([join(...local, dir, tail) as BlobPart], "Örnek.zip", {
    lastModified: Date.UTC(2026, 10, 3),
  });
}
