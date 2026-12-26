// The logo a company's site gives: which picture is asked for first, and what is kept of it. All pages are invented.

import { describe, expect, it } from "vitest";
import { iconsIn, pictureOf, readIcon } from "../../src/pages/icon.js";
import type { Bring } from "../../src/pages/reader.js";

const AT = new URL("https://ornek-firin.example/");
/** An ICO with one picture of 16 by 16 points, 32 bits each. */
function ico(): Buffer {
  const head = Buffer.alloc(22);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(1, 4);
  head.set([16, 16], 6);
  const bmp = Buffer.alloc(40 + 16 * 16 * 4 + 16 * 4, 0x7f);
  bmp.fill(0, 0, 40);
  bmp.writeUInt32LE(40, 0);
  bmp.writeInt32LE(16, 4);
  bmp.writeInt32LE(32, 8);
  bmp.writeUInt16LE(32, 14);
  head.writeUInt32LE(bmp.length, 14);
  head.writeUInt32LE(22, 18);
  return Buffer.concat([head, bmp]);
}

describe("the logo of a company", () => {
  it("asks for the largest icon first and never for an SVG", () => {
    const html = `<link rel="icon" href="/a.svg" type="image/svg+xml"><link rel="icon" sizes="32x32" href="/k.png">
      <link rel="apple-touch-icon" href="/b.png"><meta property="og:image" content="https://ornek-firin.example/og.png">`;
    expect(iconsIn(html, AT).map((a) => new URL(a).pathname)).toEqual([
      ...["/b.png", "/k.png", "/og.png", "/favicon.ico"],
    ]);
  });
  it("turns an ICO into a PNG, and keeps nothing that is a program, too large or no picture", () => {
    const png = pictureOf(ico());
    expect(png?.type).toBe("image/png");
    expect(png?.bytes.subarray(1, 4).toString()).toBe("PNG");
    expect(pictureOf(png?.bytes ?? Buffer.alloc(0))?.sha256).toBe(png?.sha256);
    expect(
      pictureOf(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script/></svg>")),
    ).toBeNull();
    const big = Buffer.concat([png?.bytes ?? Buffer.alloc(0), Buffer.alloc(205_000)]);
    expect(pictureOf(big)).toBeNull();
  });
  it("comes through the same doors as a page", async () => {
    const asked: string[] = [];
    const site = (isOpen: boolean): Bring =>
      (async (address, _doors, see) => {
        asked.push(address);
        if (!isOpen) return { address, at: "", opened: "shut", why: "terms" };
        const body = address.endsWith(".ico") ? ico() : Buffer.from("<html></html>");
        const got = { status: 200, headers: {}, body, cut: false };
        return see(got, new URL(address), { address, at: "", final: address, status: 200 });
      }) as Bring;
    expect(await readIcon(site(false), AT.href, {} as never)).toBeNull();
    expect(asked).toEqual([AT.href]);
    expect((await readIcon(site(true), `${AT.href}urunler`, {} as never))?.from).toBe(
      `${AT.href}favicon.ico`,
    );
  });
});
