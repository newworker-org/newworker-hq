// A ZIP read from its end: stored, deflated and ZIP64 members, and every kind that is not opened.

import { describe, expect, it } from "vitest";
import { makeZip } from "../test/zip.js";
import { hashHere } from "./hash-core.js";
import { sha256OfBlob } from "./sha256.js";
import { type Source, sliceOf } from "./source.js";
import { check, readZip, vet, type ZipMember } from "./zip.js";

const bytes = (text: string) => new TextEncoder().encode(text);
const hex = (b: ArrayBuffer) =>
  Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
const shaText = async (t: Uint8Array) =>
  hex(await crypto.subtle.digest("SHA-256", t as BufferSource));

const source = (zip: Blob, m: Awaited<ReturnType<typeof readZip>>[number]): Source =>
  m.method === 0
    ? { kind: "blob", blob: zip.slice(m.start, m.start + m.size) }
    : { kind: "deflate", zip, start: m.start, compressed: m.compressed, size: m.size, crc: m.crc };

describe("reading a ZIP's central directory", () => {
  const one = bytes("Örnek içerik bir. ".repeat(50));
  const two = bytes("Örnek iki.");

  it.each([false, true])("lists the members and reads their bytes (ZIP64: %s)", async (zip64) => {
    const zip = makeZip(
      [
        { name: "klasör/bir.txt", data: one },
        { name: "iki.txt", data: two, method: 0 },
        { name: "boş/", data: new Uint8Array(0), method: 0 },
      ],
      { zip64 },
    );
    const members = await readZip(zip);
    expect(members.map((m) => [m.name, m.method, m.size])).toEqual([
      ["klasör/bir.txt", 8, one.length],
      ["iki.txt", 0, two.length],
      ["boş/", 0, 0],
    ]);
    expect(members.every((m) => check(m) === null)).toBe(true);
    expect(new Date(members[0]?.modified ?? 0).getFullYear()).toBe(2026);
    // both kinds hash to what the bytes are, without the member being held whole
    expect(await hashHere(source(zip, members[0] as never))).toBe(await shaText(one));
    expect(await hashHere(source(zip, members[1] as never))).toBe(await shaText(two));
    const back = await sliceOf(source(zip, members[0] as never), 0, one.length);
    expect(back.size).toBe(one.length);
  });

  it("a deflated member is cut into parts in order, and again from the start after a failure", async () => {
    const data = new Uint8Array(20 * 1024 * 1024);
    for (let i = 0; i < data.length; i += 4096) data[i] = (i / 4096) % 251;
    const zip = makeZip([{ name: "büyük.bin", data }]);
    const [m] = await readZip(zip);
    const s = source(zip, m as never);
    const P = 8 * 1024 * 1024;
    // asked together, answered in order
    const parts = await Promise.all([
      sliceOf(s, 0, P),
      sliceOf(s, P, 2 * P),
      sliceOf(s, 2 * P, data.length),
    ]);
    expect(parts.map((p) => p.size)).toEqual([P, P, data.length - 2 * P]);
    expect(await sha256OfBlob(new Blob(parts))).toBe(await shaText(data));
    // part 2 again (a retry after the reader moved on): the member is inflated from its start
    expect(await sha256OfBlob(await sliceOf(s, P, 2 * P))).toBe(
      await shaText(data.subarray(P, 2 * P)),
    );
  }, 30_000);

  it("a member whose CRC-32 is wrong fails when it is read", async () => {
    const zip = makeZip([{ name: "bozuk.txt", data: one, badCrc: true }]);
    const [m] = await readZip(zip);
    await expect(hashHere(source(zip, m as never))).rejects.toThrow(/CRC-32/);
  });

  it("lists, with words, a member that is not opened", async () => {
    const zip = makeZip([
      { name: "gizli.txt", data: two, encrypted: true },
      { name: "iç.zip", data: two },
      { name: "../kaçak.txt", data: two },
      { name: "/mutlak.txt", data: two },
      { name: "a/../b.txt", data: two },
      { name: "garip.txt", data: two, method: 12 },
      { name: "tamam.txt", data: two },
    ]);
    const members = await readZip(zip);
    expect(members.map(check)).toEqual([
      "Parolalı, açılmadı.",
      "ZIP içinde ZIP açılmaz.",
      "Güvenli olmayan yol, açılmadı.",
      "Güvenli olmayan yol, açılmadı.",
      "Güvenli olmayan yol, açılmadı.",
      "Bu sıkıştırma türü açılmaz.",
      null,
    ]);
  });

  it("two entries that point at the same bytes are both refused, with words", async () => {
    const zip = makeZip([
      { name: "bir.txt", data: one, method: 0 },
      { name: "iki.txt", data: one, method: 0 },
      { name: "uc.txt", data: two, method: 0 },
    ]);
    const raw = new Uint8Array(await zip.arrayBuffer());
    const dv = new DataView(raw.buffer);
    // the second central entry's local header offset becomes the first's (the Fifield construction)
    const entries: number[] = [];
    for (let i = 0; i + 4 < raw.length; i++)
      if (dv.getUint32(i, true) === 0x02014b50) entries.push(i);
    dv.setUint32(
      (entries[1] as number) + 42,
      dv.getUint32((entries[0] as number) + 42, true),
      true,
    );
    const members = await readZip(new Blob([raw]));
    expect(check(members[0] as never)).toMatch(/aynı baytları/);
    expect(check(members[1] as never)).toMatch(/aynı baytları/);
    expect(check(members[2] as never)).toBeNull();
  });

  it("a member that runs past the end of the ZIP, or a total no ZIP of this size can hold, is refused", () => {
    const m = (name: string, start: number, compressed: number, size: number): ZipMember => ({
      name,
      method: 8,
      flags: 0,
      crc: 0,
      compressed,
      size,
      start,
      modified: 0,
    });
    const past = [m("a", 90, 20, 20)];
    vet(past, 100);
    expect(check(past[0] as never)).toMatch(/Bozuk/);
    // a 10 MiB ZIP may declare about 1000 MiB in all: 0.9 GiB fits, the third member does not
    const GIB = 1024 * 1024 * 1024;
    const big = [m("a", 0, 10, 0.4 * GIB), m("b", 10, 10, 0.4 * GIB), m("c", 20, 10, GIB)];
    vet(big, 10 * 1024 * 1024);
    expect(big.map((x) => check(x))).toEqual([null, null, expect.stringMatching(/Toplam/)]);
  });

  it("a member over 2 GB is not opened", () => {
    expect(
      check({
        name: "dev.bin",
        method: 8,
        flags: 0,
        crc: 0,
        compressed: 10,
        size: 2 * 1024 ** 3 + 1,
        start: 0,
        modified: 0,
      }),
    ).toMatch(/2 GB/);
  });

  it("a file that is not a ZIP is refused with an error", async () => {
    await expect(readZip(new Blob([bytes("Örnek düz metin")]))).rejects.toThrow(/ZIP/);
  });
});
