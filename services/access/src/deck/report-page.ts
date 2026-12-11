// The page a report's PDF is printed from (plan 4, task P.3): the same lines as the report window (apps/hq
// reports/OneReport.tsx), in the same order, on A4. Black on white for paper; Archivo, the deck's own font, inside the
// page, so the page asks nobody for anything. No script.
//
// A guest edition ("Misafir sürümü") goes to people outside the company: its PDF holds no person's name, so its
// İnsanlar lines are never printed, and no page says who of us wrote a report.

import type { ReportBody } from "@hq/contracts";
import { fontFaceCss } from "./fonts.js";

export type PrintKind = "guest" | "first" | "our_view";
export type Made = "research" | "files";

/** The words a customer gets for a lead that rests on a fact only we see (auth/face.ts): nothing is drawn for it. */
export const HIDDEN_LEAD = "—";

export const KIND_NAME = (kind: PrintKind, made: Made): string =>
  kind === "guest"
    ? "Misafir sürümü"
    : kind === "our_view"
      ? "Bizim görüşümüz"
      : made === "research"
        ? "İlk araştırma raporu"
        : "İlk okuma raporu";

const SECTIONS = [
  ["notable", "Öne çıkanlar"],
  ["people", "İnsanlar"],
  ["changed", "Ne değişti"],
  ["next", "Sıradaki adımlar"],
  ["gaps", "Bilmediklerimiz"],
] as const;

export type PrintReport = {
  number: number | null;
  kind: PrintKind;
  written_at: string;
  body: ReportBody;
};

/** gün.ay.yıl in Istanbul's day, as the screen writes it. */
export function dotDay(at: string): string {
  const parts = new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).formatToParts(new Date(at));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("day")}.${get("month")}.${get("year")}`;
}

export const reportNumber = (n: number) => `R-${String(n).padStart(4, "0")}`;

/** The sections a report prints, with their lines: the window's, but a guest edition's İnsanlar never. */
export function printedSections(r: PrintReport): { title: string; lines: string[] }[] {
  return SECTIONS.filter(([key]) => !(key === "people" && r.kind === "guest"))
    .map(([key, title]) => ({ title, lines: r.body[key].map((l) => l.text) }))
    .filter((s) => s.lines.length > 0);
}

/** Every line of text the page holds, in order: what a test reads back out of the PDF. */
export function printedLines(r: PrintReport, made: Made, brainName: string): string[] {
  const head =
    r.number === null
      ? KIND_NAME(r.kind, made)
      : `${reportNumber(r.number)} · ${KIND_NAME(r.kind, made)}`;
  const out = [brainName, head, dotDay(r.written_at)];
  if (r.body.lead.text !== HIDDEN_LEAD) out.push(r.body.lead.text);
  for (const s of printedSections(r)) out.push(s.title, ...s.lines);
  return out;
}

const escapeHtml = (text: string) =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const CSS = `
@page{size:A4;margin:20mm 22mm}
*{box-sizing:border-box;margin:0;padding:0}
html{font-family:"Archivo",sans-serif;font-size:11pt;line-height:1.5;color:#000;background:#fff}
header{display:grid;gap:2mm;padding-bottom:6mm}
.brain{font-size:9pt}
h1{font-size:18pt;font-weight:500;line-height:1.15}
.day{font-size:9pt;font-variant-numeric:tabular-nums}
.lead{font-size:13pt;line-height:1.55;padding-top:6mm;border-top:0.5pt solid #000}
section{margin-top:7mm;padding-top:3mm;border-top:0.5pt solid #999;break-inside:auto}
h2{font-size:9pt;font-weight:500;margin-bottom:2mm}
li{list-style:none;margin-top:1.5mm;break-inside:avoid}
.keep{break-inside:avoid}
header+section{margin-top:0}
`;

/**
 * The foot of every page, as Chromium's footer template: "Örnek Lojistik · R-0012 · 1/2". Chromium fills the two
 * page numbers. The template reaches no font of the page, so it carries Archivo itself.
 */
export function reportFooter(r: PrintReport, made: Made, brainName: string): string {
  const what = r.number === null ? KIND_NAME(r.kind, made) : reportNumber(r.number);
  return `<style>${fontFaceCss()}</style><div style="width:100%;padding:0 22mm;font-family:Archivo,sans-serif;font-size:8pt;color:#000;font-variant-numeric:tabular-nums">${escapeHtml(`${brainName} · ${what} · `)}<span class="pageNumber"></span>/<span class="totalPages"></span></div>`;
}

/** The whole page, text only. `brainName` is the Brain's name as the person who gets the file sees it. */
export function reportPage(r: PrintReport, made: Made, brainName: string): string {
  const [brain, head, day, ...rest] = printedLines(r, made, brainName);
  const lead = r.body.lead.text !== HIDDEN_LEAD ? rest[0] : undefined;
  const sections = printedSections(r)
    .map(
      (s) =>
        // A heading never ends a page apart from its first line: the two are kept together.
        `<section><div class="keep"><h2>${escapeHtml(s.title)}</h2><ul><li>${escapeHtml(s.lines[0] ?? "")}</li></ul></div><ul>${s.lines
          .slice(1)
          .map((l) => `<li>${escapeHtml(l)}</li>`)
          .join("")}</ul></section>`,
    )
    .join("");
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:"><title>${escapeHtml(head ?? "")}</title><style>${fontFaceCss()}${CSS}</style></head><body><header><p class="brain">${escapeHtml(brain ?? "")}</p><h1>${escapeHtml(head ?? "")}</h1><p class="day">${escapeHtml(day ?? "")}</p></header>${lead === undefined ? "" : `<p class="lead">${escapeHtml(lead)}</p>`}${sections}</body></html>`;
}
