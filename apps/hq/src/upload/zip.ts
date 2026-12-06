// A ZIP opened in the browser: its central directory is read from the end of the file with File.slice,
// its members become files of the drop. Nothing is unpacked into memory whole.
// Method: PKWARE APPNOTE.TXT 6.3.10, sections 4.3.6 (the layout), 4.3.14 to 4.3.16 (the end records, ZIP64),
// 4.4 (the fields) and 4.5.3 (the ZIP64 extra field). A deflated member is read with the platform's
// DecompressionStream("deflate-raw") (WHATWG Compression Streams), its CRC-32 and size checked as it streams.

import { MAX_FILE_BYTES } from "@hq/contracts";

export type ZipMember = {
  /** The name as the ZIP has it, "/" between folders. */
  name: string;
  method: number;
  flags: number;
  crc: number;
  compressed: number;
  size: number;
  /** Where the member's bytes start in the ZIP. */
  start: number;
  /** The member's own date, in milliseconds since 1970. */
  modified: number;
  /** Set by readZip when the directory as a whole shows the member cannot be trusted: the words. */
  bad?: string;
};

/** The sum of the sizes a ZIP may declare is at most this many times the ZIP's own size... */
const MAX_EXPANSION = 100;
/** ...and never more than this many bytes in all (a ZIP of the 2 GiB limit, times a few). */
const MAX_TOTAL = 16 * 1024 * 1024 * 1024;

/** Why a member is not opened, in words. */
export type NotOpened = { name: string; why: string };

const EOCD = 0x06054b50;
const EOCD64 = 0x06064b50;
const LOCATOR64 = 0x07064b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const read = async (blob: Blob, from: number, to: number) =>
  new Uint8Array(await blob.slice(from, to).arrayBuffer());
/** A 64-bit field as a number: more than 2^53 is not a size this page can hold. */
const big = (v: DataView, at: number) => {
  const n = v.getBigUint64(at, true);
  if (n > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("A ZIP number is too large.");
  return Number(n);
};

/** A DOS date and time as milliseconds, in the reader's own time zone as the ZIP means it. */
const dosTime = (date: number, time: number) =>
  new Date(
    1980 + (date >> 9),
    ((date >> 5) & 15) - 1,
    date & 31,
    time >> 11,
    (time >> 5) & 63,
    (time & 31) * 2,
  ).getTime();

/** The central directory's place and size, from the end records. */
async function endOf(zip: Blob): Promise<{ at: number; size: number; entries: number }> {
  const tail = Math.min(zip.size, 22 + 0xffff);
  const bytes = await read(zip, zip.size - tail, zip.size);
  const v = view(bytes);
  let found = -1;
  for (let i = bytes.length - 22; i >= 0; i--) {
    if (v.getUint32(i, true) === EOCD) {
      found = i;
      break;
    }
  }
  if (found < 0) throw new Error("Not a ZIP: no end record.");
  let entries = v.getUint16(found + 10, true);
  let size = v.getUint32(found + 12, true);
  let at = v.getUint32(found + 16, true);
  const needs64 = entries === 0xffff || size === 0xffffffff || at === 0xffffffff;
  if (needs64) {
    // The ZIP64 locator stands right before the end record, and names the ZIP64 end record.
    const loc = zip.size - tail + found - 20;
    if (loc < 0) throw new Error("Not a ZIP: no ZIP64 locator.");
    const l = view(await read(zip, loc, loc + 20));
    if (l.getUint32(0, true) !== LOCATOR64) throw new Error("Not a ZIP: no ZIP64 locator.");
    const rec = big(l, 8);
    const r = view(await read(zip, rec, rec + 56));
    if (r.getUint32(0, true) !== EOCD64) throw new Error("Not a ZIP: no ZIP64 end record.");
    entries = big(r, 32);
    size = big(r, 40);
    at = big(r, 48);
  }
  if (at + size > zip.size) throw new Error("Not a ZIP: the directory is outside the file.");
  return { at, size, entries };
}

/** Every member the central directory lists, with the place of its bytes. */
export async function readZip(zip: Blob): Promise<ZipMember[]> {
  const end = await endOf(zip);
  const dir = await read(zip, end.at, end.at + end.size);
  const v = view(dir);
  const members: ZipMember[] = [];
  const names = new TextDecoder("utf-8");
  let at = 0;
  for (let n = 0; n < end.entries; n++) {
    if (at + 46 > dir.length || v.getUint32(at, true) !== CENTRAL) {
      throw new Error("Not a ZIP: the directory is damaged.");
    }
    const flags = v.getUint16(at + 8, true);
    const method = v.getUint16(at + 10, true);
    const time = v.getUint16(at + 12, true);
    const date = v.getUint16(at + 14, true);
    const crc = v.getUint32(at + 16, true);
    let compressed = v.getUint32(at + 20, true);
    let size = v.getUint32(at + 24, true);
    const nameLength = v.getUint16(at + 28, true);
    const extraLength = v.getUint16(at + 30, true);
    const commentLength = v.getUint16(at + 32, true);
    let offset = v.getUint32(at + 42, true);
    const name = names.decode(dir.subarray(at + 46, at + 46 + nameLength));
    // The ZIP64 extra field (id 1) holds, in this order, the fields that are 0xFFFFFFFF above.
    const extra = at + 46 + nameLength;
    for (let e = extra; e + 4 <= extra + extraLength; ) {
      const id = v.getUint16(e, true);
      const len = v.getUint16(e + 2, true);
      if (id === 1) {
        let p = e + 4;
        if (size === 0xffffffff) {
          size = big(v, p);
          p += 8;
        }
        if (compressed === 0xffffffff) {
          compressed = big(v, p);
          p += 8;
        }
        if (offset === 0xffffffff) offset = big(v, p);
      }
      e += 4 + len;
    }
    at += 46 + nameLength + extraLength + commentLength;
    // The local header says how long its own name and extra are; the data follows them.
    const local = view(await read(zip, offset, offset + 30));
    if (local.getUint32(0, true) !== LOCAL) throw new Error("Not a ZIP: a member is damaged.");
    const start = offset + 30 + local.getUint16(26, true) + local.getUint16(28, true);
    members.push({
      name,
      method,
      flags,
      crc,
      compressed,
      size,
      start,
      modified: dosTime(date, time),
    });
  }
  vet(members, zip.size);
  return members;
}

/**
 * The directory may lie. A member whose bytes run past the file, or share bytes with another
 * member (the overlapping-members ZIP: a few MB that lists terabytes), is marked bad, and so is
 * every member after the declared sizes together pass what a ZIP of this size can honestly hold.
 */
export function vet(members: ZipMember[], zipSize: number): void {
  const bytes = members.filter((m) => m.compressed > 0);
  for (const m of bytes) {
    if (m.start + m.compressed > zipSize) m.bad = "Bozuk, açılmadı.";
  }
  const byStart = [...bytes].sort((x, y) => x.start - y.start);
  let end = 0;
  let last: ZipMember | undefined;
  for (const m of byStart) {
    if (last !== undefined && m.start < end) {
      m.bad = "Başka bir dosyayla aynı baytları paylaşıyor, açılmadı.";
      last.bad = m.bad;
    }
    if (m.start + m.compressed > end) {
      end = m.start + m.compressed;
      last = m;
    }
  }
  const ceiling = Math.min(zipSize * MAX_EXPANSION, MAX_TOTAL);
  let total = 0;
  for (const m of members) {
    if (m.bad !== undefined) continue;
    total += m.size;
    if (total > ceiling) m.bad = "Toplam boyut ZIP'in boyuna göre çok büyük, açılmadı.";
  }
}

/** A member that can be opened as it is, or the words for why not. */
export function check(member: ZipMember): string | null {
  if (member.bad !== undefined) return member.bad;
  const parts = member.name.replace(/\\/g, "/").split("/");
  // biome-ignore lint/suspicious/noControlCharactersInRegex: a name with a control character is refused
  if (/[\u0000-\u001f\u007f]/.test(member.name)) return "Adında geçersiz bir işaret var.";
  if (member.name.startsWith("/") || /^[A-Za-z]:/.test(member.name) || parts.includes("..")) {
    return "Güvenli olmayan yol, açılmadı.";
  }
  if (member.flags & 1) return "Parolalı, açılmadı.";
  if (member.method !== 0 && member.method !== 8) return "Bu sıkıştırma türü açılmaz.";
  if (/\.zip$/i.test(member.name)) return "ZIP içinde ZIP açılmaz.";
  if (member.size > MAX_FILE_BYTES) return "2 GB'tan büyük, açılmadı.";
  return null;
}

// ---------- CRC-32 ----------
const TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
export const crc32 = (crc: number, bytes: Uint8Array): number => {
  let c = ~crc >>> 0;
  for (let i = 0; i < bytes.length; i++)
    c = (TABLE[(c ^ (bytes[i] as number)) & 0xff] as number) ^ (c >>> 8);
  return ~c >>> 0;
};

/** What the bytes of a deflated member are, as plain data (it goes to the hashing worker). */
export type Deflated = { zip: Blob; start: number; compressed: number; size: number; crc: number };

/** A blob read in pieces as a stream, so it is never held whole. */
function pieces(blob: Blob, size = 1024 * 1024): ReadableStream<Uint8Array> {
  let at = 0;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (at >= blob.size) return controller.close();
      controller.enqueue(new Uint8Array(await blob.slice(at, at + size).arrayBuffer()));
      at += size;
    },
  });
}

/**
 * The member's bytes, inflated. The stream fails at its end when the CRC-32 or the size is not the
 * one the ZIP declared.
 */
export function inflate(d: Deflated): ReadableStream<Uint8Array> {
  let crc = 0;
  let seen = 0;
  const check = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      crc = crc32(crc, chunk);
      seen += chunk.length;
      if (seen > d.size) throw new Error("A member is longer than its ZIP says.");
      controller.enqueue(chunk);
    },
    flush() {
      if (seen !== d.size) throw new Error("A member is shorter than its ZIP says.");
      if (crc !== d.crc) throw new Error("A member does not match its CRC-32.");
    },
  });
  return pieces(d.zip.slice(d.start, d.start + d.compressed))
    .pipeThrough(
      new DecompressionStream("deflate-raw") as unknown as ReadableWritablePair<
        Uint8Array,
        Uint8Array
      >,
    )
    .pipeThrough(check);
}
