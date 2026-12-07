// The preflight, pure: the copies hold to their files, the page counts, the sentence, the estimate.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MAX_FILE_BYTES } from "@hq/contracts";
import { load } from "js-yaml";
import { describe, expect, it } from "vitest";
import { makeZip } from "../test/zip.js";
import { NEVER_LOAD, underNeverLoadNames } from "./never.js";
import { officePages, PdfCounter, pagesBySize } from "./pages.js";
import {
  accusative,
  estimate,
  folders,
  heldBack,
  type PlanFile,
  sentence,
  sizeWords,
  tally,
  verdictOf,
} from "./preflight.js";
import { RATES, type Rates } from "./rates.js";

const root = join(__dirname, "../../../..");
const read = (p: string) => load(readFileSync(join(root, p), "utf8")) as Record<string, unknown>;

describe("the copies", () => {
  it("rates.ts is config/preflight.yaml, and the measured rates are still null", () => {
    const file = read("config/preflight.yaml") as {
      not_read: string[];
      bytes_per_page: Rates["bytes_per_page"];
      seconds_per_page: Rates["seconds_per_page"];
      usd_per_page: Rates["usd_per_page"];
      readers: number;
    };
    expect(RATES.not_read).toEqual(file.not_read);
    expect(RATES.bytes_per_page).toEqual(file.bytes_per_page);
    expect(RATES.seconds_per_page).toEqual(file.seconds_per_page);
    expect(RATES.usd_per_page).toEqual(file.usd_per_page);
    expect(RATES.readers).toBe(file.readers);
    expect(RATES.seconds_per_page.value).toBeNull();
    expect(RATES.usd_per_page.value).toBeNull();
  });

  it("never.ts holds the list of config/exam-folders.yaml", () => {
    const file = read("config/exam-folders.yaml") as { never_load: string[] };
    expect(NEVER_LOAD.map((f) => f.join("/"))).toEqual(file.never_load);
  });

  it.each([
    [["a", "b", "exam", "x.txt"], "exam"],
    [["a", "b", "Exam", "x.txt"], "exam"],
    [["newworker-hq", "product", "proof", "q.yaml"], "product/proof"],
    [["PRODUCT", "Proof"], "product/proof"],
    [["a", ".~lock.Teklif 0001.docx#"], "lock-file"],
    [["a", "~$Teklif.docx"], "lock-file"],
  ])("%j is refused", (names, folder) => {
    expect(underNeverLoadNames(names)).toBe(folder);
  });

  it.each([
    [["a", "b", "examples", "x.txt"]],
    [["a", "product", "x", "proof", "q.yaml"]],
    [["a", "b", "exam.txt"]],
    [["a", "b", "c.txt"]],
  ])("%j is not", (names) => {
    expect(underNeverLoadNames(names)).toBeNull();
  });
});

describe("page counts", () => {
  const bytes = (text: string) => new TextEncoder().encode(text);
  it("a PDF with /Count 12 gives 12, also when the dictionary is cut between two pieces", () => {
    const pdf =
      "%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Kids [3 0 R] /Type /Pages /Count 12 >>\nendobj\n3 0 obj\n<< /Type /Page /Count 99 >>\nendobj\n";
    const whole = new PdfCounter();
    whole.feed(bytes(pdf));
    expect(whole.result()).toBe(12);
    for (const cut of [10, 77, 95, 110]) {
      const parts = new PdfCounter();
      parts.feed(bytes(pdf.slice(0, cut)));
      parts.feed(bytes(pdf.slice(cut)));
      expect(parts.result()).toBe(12);
    }
  });

  it("takes the largest count of a page tree with branches", () => {
    const pdf =
      "2 0 obj << /Type /Pages /Count 40 /Kids [3 0 R 4 0 R] >> endobj 3 0 obj << /Type /Pages /Count 25 >> endobj 4 0 obj << /Type /Pages /Count 15 >> endobj";
    const c = new PdfCounter();
    c.feed(bytes(pdf));
    expect(c.result()).toBe(40);
  });

  it("a page tree that is hidden gives no count, so the byte rate is used", () => {
    const c = new PdfCounter();
    c.feed(
      bytes(
        "%PDF-1.5\n5 0 obj << /Type /ObjStm /N 3 >> stream\n\u0001\u0002 binary \nendstream endobj",
      ),
    );
    expect(c.result()).toBeNull();
    expect(pagesBySize("Örnek.pdf", 43_000)).toBe(10);
    expect(pagesBySize("Örnek.txt", 10)).toBe(1);
  });

  it("a .pptx says its slides, a .docx its pages, in docProps/app.xml", async () => {
    const pptx = await makeZip([
      {
        name: "docProps/app.xml",
        data: bytes("<Properties><Slides>14</Slides><Pages>3</Pages></Properties>"),
      },
    ]);
    const docx = await makeZip([
      { name: "docProps/app.xml", data: bytes("<Properties><Pages>7</Pages></Properties>") },
    ]);
    expect(await officePages(pptx, "pptx")).toBe(14);
    expect(await officePages(docx, "docx")).toBe(7);
    expect(await officePages(docx, "pptx")).toBeNull();
  });
});

const file = (n: number, rest: Partial<PlanFile> = {}): PlanFile => ({
  key: `k${n}`,
  name: `Örnek ${n}.pdf`,
  path: "Örnek klasör",
  bytes: 4300 * 40,
  verdict: "read",
  pages: 40,
  out: false,
  ...rest,
});

describe("the page estimate of small text files", () => {
  it("78,4 MB over 1,150 small text files is about 26,000 pages, not 183,000", () => {
    const files: PlanFile[] = [];
    for (let i = 0; i < 1150; i++)
      files.push(
        file(i, {
          name: `Örnek ${i}.txt`,
          pages: null,
          bytes: Math.round((78.4 * 1024 * 1024) / 1150),
        }),
      );
    const t = tally(files);
    expect(t.pages).toBeGreaterThan(20_000);
    expect(t.pages).toBeLessThan(30_000);
    expect(t.pages).toBe(1150 * Math.ceil(Math.round((78.4 * 1024 * 1024) / 1150) / 3000));
  });
  it("a one-line text file is one page, and a 1 MB table is hundreds of pages, not thousands", () => {
    expect(tally([file(1, { name: "Örnek a.txt", pages: null, bytes: 40 })]).pages).toBe(1);
    expect(
      tally([file(2, { name: "Örnek b.csv", pages: null, bytes: 1024 * 1024 })]).pages,
    ).toBeLessThan(400);
  });
});

describe("the held-back sentence", () => {
  it("names the files that will not be sent, and is null when none are held back", () => {
    expect(heldBack(tally([file(1)]))).toBeNull();
    const t = tally([file(1, { verdict: "never" }), file(2, { verdict: "unsupported" })]);
    expect(heldBack(t)).toMatch(
      /^1 dosya gönderilmeyecek ve incelemede görünmeyecek\. Desteklenmeyen olabilir/,
    );
  });
});

describe("the plan's sentence", () => {
  it("1,240 files with 52 seen, 6 unknown, 2 under exam/ and 1 over 2 GB", () => {
    const files: PlanFile[] = [];
    for (let i = 0; i < 1179; i++) files.push(file(i));
    for (let i = 0; i < 52; i++) files.push(file(2000 + i, { verdict: "seen" }));
    for (let i = 0; i < 6; i++) files.push(file(3000 + i, { verdict: "unsupported" }));
    for (let i = 0; i < 2; i++) files.push(file(4000 + i, { verdict: "never" }));
    files.push(file(5000, { verdict: "too_large", bytes: MAX_FILE_BYTES + 1 }));
    expect(files).toHaveLength(1240);
    const t = tally(files);
    expect(t.read).toBe(1179);
    expect(sentence(t)).toMatch(
      /^1\.240 dosya, [\d,.]+ [MG]B: 1\.179 okunacak \(yaklaşık 47\.160 sayfa\), 52 zaten Beyinde, 6 desteklenmeyen olabilir, 2 yasak klasörde, 1 çok büyük\.$/,
    );
  });

  it("leaves a part with zero out", () => {
    expect(sentence(tally([file(1)]))).toBe("1 dosya, 168 KB: 1 okunacak (yaklaşık 40 sayfa).");
  });

  it("taking files out changes the counts at once", () => {
    const files = [file(1), file(2, { path: "Başka" }), file(3, { path: "Başka" })];
    expect(tally(files).read).toBe(3);
    for (const f of files) if (f.path === "Başka") f.out = true;
    const t = tally(files);
    expect(t.read).toBe(1);
    expect(t.out).toBe(2);
    expect(folders(files).map((f) => [f.name, f.count, f.out])).toEqual([
      ["Başka", 2, 2],
      ["Örnek klasör", 1, 0],
    ]);
  });

  it("counts folders below the picked folder's own name", () => {
    const files = [
      file(1, { path: "Örnek yükleme/A" }),
      file(2, { path: "Örnek yükleme/A/alt" }),
      file(3, { path: "Örnek yükleme/B" }),
      file(4, { path: "Örnek yükleme" }),
    ];
    expect(folders(files).map((f) => [f.name, f.count])).toEqual([
      ["A", 2],
      ["", 1],
      ["B", 1],
    ]);
  });

  it("classifies by ending, folder and size", () => {
    const v = (name: string, path = "", bytes = 10) => verdictOf({ name, path, bytes });
    expect(v("a.pdf")).toBe("read");
    expect(v("a.DOC")).toBe("unsupported");
    expect(v("a.pdf", "x/exam/y")).toBe("never");
    expect(v("a.pdf", "", MAX_FILE_BYTES + 1)).toBe("too_large");
    expect(v("Not")).toBe("read");
    expect(sizeWords(3.8 * 1024 ** 3)).toBe("3,8 GB");
  });
});

describe("time and share of the cap", () => {
  const set = (seconds: number | null, usd: number | null): Rates => ({
    ...RATES,
    seconds_per_page: {
      value: seconds,
      measured_on: seconds === null ? null : "2026-12-20",
      source: "P1",
    },
    usd_per_page: { value: usd, measured_on: usd === null ? null : "2026-12-20", source: "P1" },
  });

  it("with the rates null there is no time line and no share line", () => {
    expect(estimate(46_000, RATES, 150, true)).toEqual({ time: null, share: null, money: null });
  });

  it("with both set and a cap there are, and the dollar figure is for the money roles only", () => {
    const rates = set(9, 0.0004);
    // 46,000 pages x 9 s over 3 readers = 38 hours
    expect(estimate(46_000, rates, 100, true)).toEqual({
      time: "Tahmini süre 38 saat.",
      share: "Aylık sınırın %18'i.",
      money: "Tahmini maliyet $18.40.",
    });
    expect(estimate(46_000, rates, 100, false).money).toBeNull();
    expect(estimate(46_000, rates, null, true).share).toBeNull();
  });

  it("the Turkish ending follows how the number is said", () => {
    expect(
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 18, 20, 30, 40, 50, 60, 70, 80, 90, 100].map(accusative),
    ).toEqual([
      "i",
      "si",
      "ü",
      "ü",
      "i",
      "sı",
      "si",
      "i",
      "u",
      "u",
      "i",
      "si",
      "u",
      "ı",
      "si",
      "ı",
      "i",
      "i",
      "ı",
      "ü",
    ]);
  });
});
