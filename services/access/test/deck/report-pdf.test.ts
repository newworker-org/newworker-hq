// P.3: the report's PDF holds the same lines as the report window, and a guest edition's holds no person's name.
// These print with Chromium; where there is none the file says so and skips.

import { existsSync } from "node:fs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { chromium } from "playwright-core";
import { describe, expect, it } from "vitest";
import { printPdf } from "../../src/deck/measure.js";
import {
  dotDay,
  type PrintReport,
  printedLines,
  reportFooter,
  reportPage,
} from "../../src/deck/report-page.js";

const hasChromium = existsSync(process.env.HQ_CHROMIUM || chromium.executablePath());
if (!hasChromium) console.log("report PDF tests skipped: no Chromium found.");

const line = (text: string) => ({ text, claims: ["00000000-0000-4000-8000-000000005001"] });
const report = (more: Partial<PrintReport> = {}): PrintReport => ({
  number: 2,
  kind: "first",
  written_at: "2026-11-21T10:00:00+03:00",
  body: {
    lead: line("Örnek Lojistik üç depoyla çalışıyor; en büyüğü Gebze'de."),
    notable: [
      line("Gebze deposunun kira sözleşmesi Mart'ta bitiyor."),
      line("Örnek Kimya en büyük müşteri."),
    ],
    people: [line("Örnek Ayşe operasyon müdürü; depo kararlarını o veriyor.")],
    changed: [line("İki depo için yeni kira teklifi geldi.")],
    gaps: [line("Üçüncü deponun kira bedeli bilinmiyor.")],
    next: [line("Gebze sözleşmesi için görüşme ayarlayın.")],
  },
  ...more,
});

/** The PDF's text, one string per line as pdf.js reads it. */
async function pdfLines(pdf: Uint8Array): Promise<string[]> {
  const doc = await getDocument({ data: pdf, useSystemFonts: false }).promise;
  const out: string[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const content = await (await doc.getPage(n)).getTextContent();
    let current = "";
    for (const item of content.items) {
      if (!("str" in item)) continue;
      current += item.str;
      if (item.hasEOL) {
        out.push(current);
        current = "";
      }
    }
    if (current !== "") out.push(current);
  }
  return out.map((l) => l.replace(/\s+/g, " ").trim()).filter((l) => l !== "");
}

describe("the report's print page", () => {
  it("names the number and kind, the day, then the window's lines in its order", () => {
    expect(printedLines(report(), "research", "Örnek Lojistik")).toEqual([
      "Örnek Lojistik",
      "R-0002 · İlk araştırma raporu",
      "21.11.2026",
      "Örnek Lojistik üç depoyla çalışıyor; en büyüğü Gebze'de.",
      "Öne çıkanlar",
      "Gebze deposunun kira sözleşmesi Mart'ta bitiyor.",
      "Örnek Kimya en büyük müşteri.",
      "İnsanlar",
      "Örnek Ayşe operasyon müdürü; depo kararlarını o veriyor.",
      "Ne değişti",
      "İki depo için yeni kira teklifi geldi.",
      "Sıradaki adımlar",
      "Gebze sözleşmesi için görüşme ayarlayın.",
      "Bilmediklerimiz",
      "Üçüncü deponun kira bedeli bilinmiyor.",
    ]);
    expect(dotDay("2026-11-30T23:30:00Z")).toBe("01.12.2026");
  });

  it("draws nothing for a hidden lead, and a file's Brain names its first report 'İlk okuma raporu'", () => {
    const lines = printedLines(
      report({ body: { ...report().body, lead: line("—") } }),
      "files",
      "Örnek",
    );
    expect(lines).not.toContain("—");
    expect(lines[1]).toBe("R-0002 · İlk okuma raporu");
  });

  it("keeps text as text: markup in a line is printed, never run", () => {
    const html = reportPage(
      report({ body: { ...report().body, lead: line("<script>x()</script> & <b>") } }),
      "research",
      "Örnek",
    );
    expect(html).not.toContain("<script>x()");
    expect(html).toContain("&lt;script&gt;x()&lt;/script&gt; &amp; &lt;b&gt;");
  });
});

describe.skipIf(!hasChromium)("the report's PDF", () => {
  it("holds the same lines as the window, in order", async () => {
    const r = report();
    const pdf = await printPdf(
      reportPage(r, "research", "Örnek Lojistik"),
      reportFooter(r, "research", "Örnek Lojistik"),
    );
    expect(Buffer.from(pdf.subarray(0, 5)).toString()).toBe("%PDF-");
    const lines = await pdfLines(pdf);
    // Every page ends with its foot.
    expect(lines.filter((l) => l.startsWith("Örnek Lojistik · R-0002 · "))).toEqual([
      "Örnek Lojistik · R-0002 · 1/1",
    ]);
    expect(lines.filter((l) => !l.startsWith("Örnek Lojistik · R-0002 · "))).toEqual(
      printedLines(r, "research", "Örnek Lojistik"),
    );
  }, 60_000);

  it("a long one runs over pages, each with its foot", async () => {
    const many = Array.from({ length: 60 }, (_, i) => line(`Örnek satır ${i + 1}.`));
    const r = report({ number: 12, kind: "our_view", body: { ...report().body, notable: many } });
    const lines = await pdfLines(
      await printPdf(reportPage(r, "research", "Örnek"), reportFooter(r, "research", "Örnek")),
    );
    const feet = lines.filter((l) => l.startsWith("Örnek · R-0012 · "));
    expect(feet.length).toBeGreaterThan(1);
    expect(feet).toEqual(feet.map((_, i) => `Örnek · R-0012 · ${i + 1}/${feet.length}`));
    expect(lines.filter((l) => !l.startsWith("Örnek · R-0012 · "))).toEqual(
      printedLines(r, "research", "Örnek"),
    );
  }, 60_000);

  it("a guest edition's holds no person's name", async () => {
    const r = report({ number: 1, kind: "guest" });
    const lines = await pdfLines(await printPdf(reportPage(r, "research", "Örnek Lojistik")));
    expect(lines).toEqual(printedLines(r, "research", "Örnek Lojistik"));
    expect(lines.join("\n")).not.toContain("Örnek Ayşe");
    expect(lines).not.toContain("İnsanlar");
  }, 60_000);
});
