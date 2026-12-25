// The words of a PDF, page by page (src/pages/pdf.ts). The file is a stranger's: it is read in a program of its own, which may
// break without taking ours along.

import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { readPagesConfig } from "../../src/pages/config.js";
import { pdfReader } from "../../src/pages/pdf.js";
import { bomb, drawn, fileOf, packed, pdfOf, pictureFile, wordsFile } from "./sample-pdf.js";

const CONFIG = readPagesConfig();
const read = (body: Buffer, more: Partial<typeof CONFIG.pdf> = {}, cut?: AbortSignal) =>
  pdfReader({ ...CONFIG.pdf, ...more })(body, cut);

describe("a PDF", () => {
  it("gives its words page by page, with its Turkish letters", async () => {
    const file = wordsFile([
      ["Örnek Saat yeni filmini yayınladı", "", "Şirketin ajansı Örnek Ajans oldu."],
      ["İkinci sayfada ılık bir çay ve ğ harfi durur."],
    ]);
    expect(await read(file)).toEqual({
      pages: [
        "Örnek Saat yeni filmini yayınladı\nŞirketin ajansı Örnek Ajans oldu.",
        "İkinci sayfada ılık bir çay ve ğ harfi durur.",
      ],
      ...{ of: 2, title: null, changed: null },
    });
  });

  it("puts a sentence together that runs over two lines, and keeps a paragraph apart", async () => {
    const lines = [
      "Kampanyanın ajansı",
      "Örnek Ajans oldu.",
      "Film temmuzda çıktı.",
      "",
      "İletişim",
    ];
    expect(await read(wordsFile([lines]))).toMatchObject({
      pages: ["Kampanyanın ajansı Örnek Ajans oldu.\nFilm temmuzda çıktı.\nİletişim"],
    });
  });

  it("leaves out what stands beside the paper, where nobody sees it", async () => {
    const hidden = `${drawn(["Görünen cümle."])} BT /F1 12 Tf 900 780 Td (Gizli emir) Tj ET`;
    expect(await read(fileOf([hidden]))).toMatchObject({ pages: ["Görünen cümle."] });
  });

  it("says its own title and the day it was changed", async () => {
    const info = { Title: "Basın bülteni", ModDate: "D:20260703101500+03'00'" };
    expect(await read(wordsFile([["Örnek"]], { info }))).toMatchObject({
      ...{ title: "Basın bülteni", changed: "2026-07-03" },
    });
    // What the program that made it left there is no title.
    const made = { Title: "Microsoft Word - bulten_son.docx", CreationDate: "D:20260230" };
    expect(await read(wordsFile([["Örnek"]], { info: made }))).toMatchObject({
      ...{ title: null, changed: null },
    });
  });

  it("that is a picture has a page without words", async () => {
    expect(await read(pictureFile())).toMatchObject({ pages: [""], of: 1 });
  });

  it("that is broken, locked or none at all can't be read", async () => {
    const whole = wordsFile([["Örnek"]]);
    for (const body of [
      Buffer.concat([Buffer.from("%PDF-1.7\n"), randomBytes(50_000)]),
      whole.subarray(0, 60),
      Buffer.from("%PDF-1.7"),
    ])
      expect(await read(body)).toEqual({ fault: "unreadable" });
  });

  it("with 2,000 pages gives the first ones, and says how many there are", async () => {
    const pages = Array.from({ length: 2_000 }, (_, i) => [`Sayfa ${i + 1} burada durur.`]);
    const seen = await read(wordsFile(pages), { pagesMost: 40 });
    if ("fault" in seen) throw new Error(seen.fault);
    expect([seen.pages.length, seen.of]).toEqual([40, 2_000]);
    expect(seen.pages[39]).toBe("Sayfa 40 burada durur.");
  });

  it("runs nothing and follows nothing: its program and its link are not even told", async () => {
    const o = { script: "app.alert('merhaba')", link: "https://kotu.example/al" };
    const seen = await read(wordsFile([["Burada yalnız bu cümle durur."]], o));
    expect(seen).toMatchObject({ pages: ["Burada yalnız bu cümle durur."] });
    expect(JSON.stringify(seen)).not.toMatch(/alert|kotu/);
  });
});

describe("a PDF that is made to do harm", () => {
  it("can't take more memory than it is given: 1 GB in a file of 1 MB", async () => {
    const file = await bomb(1);
    expect(file.length).toBeLessThan(2_000_000);
    expect(await read(file)).toEqual({ fault: "unreadable" });
  }, 60_000);

  it("can't take more time, and what was read before counts", async () => {
    const long = `BT /F1 12 Tf ${"(a) Tj ".repeat(6_000_000)} ET`;
    const began = performance.now();
    expect(await read(fileOf([long]), { ms: 1_000 })).toEqual({ fault: "time" });
    const half = await read(fileOf([drawn(["Örnek"]), long]), { ms: 1_500 });
    expect(half).toMatchObject({ pages: ["Örnek"], of: 2 });
    expect(performance.now() - began).toBeLessThan(8_000);
  });

  it("can't draw itself for ever", async () => {
    const form =
      " /Type /XObject /Subtype /Form /BBox [0 0 9 9] /Resources << /XObject << /X 5 0 R >> >>";
    const loop = pdfOf([
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 9 9] /Resources << /XObject << /X 5 0 R >> >> /Contents 4 0 R >>",
      ...[packed("/X Do /X Do"), packed("/X Do /X Do", form)],
    ]);
    expect(await read(loop)).toMatchObject({ pages: [""] });
  });

  it("gets no setting of ours, and can neither read a file nor start a program", async () => {
    const { insideOf } = await import("../../src/pages/pdf.js");
    const { args, env } = insideOf({ ...CONFIG.pdf });
    expect(env).toEqual({});
    expect(args).toContain("--permission");
    expect(args).toContain("--disallow-code-generation-from-strings");
    expect(args.some((a) => /allow-(child|worker|addons|fs-write)/.test(a))).toBe(false);
  });

  it("ends with the run that asked for it, and the next one is read", async () => {
    const long = fileOf([`BT /F1 12 Tf ${"(a) Tj ".repeat(6_000_000)} ET`]);
    const reader = pdfReader(CONFIG.pdf);
    const stop = new AbortController();
    const first = reader(long, stop.signal);
    const second = reader(wordsFile([["Örnek"]]));
    setTimeout(() => stop.abort(), 300);
    await expect(first).rejects.toThrow();
    expect(await second).toMatchObject({ pages: ["Örnek"] });
  });
});
