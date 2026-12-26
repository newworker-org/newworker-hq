// The findings of a report as a table a spreadsheet opens.

import type { WorkClaim } from "@hq/contracts";
import { W } from "../words.js";

/** A leading =, +, - or @ would be read as a formula: the words come from web pages. */
const cell = (value: string) => `"${value.replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;

/** Columns parted as Excel reads them in Turkish; the byte order mark keeps the Turkish letters. */
export const csvText = (head: string[], rows: string[][]) =>
  `\uFEFF${[head, ...rows].map((row) => row.map(cell).join(";")).join("\r\n")}\r\n`;

/** Hands the text to the browser as a file of that name. */
export function saveCsv(name: string, text: string) {
  const address = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = address;
  link.download = name;
  link.click();
  URL.revokeObjectURL(address);
}

export function csvOf(claims: WorkClaim[]): string {
  const rows = claims.map((claim) => [
    String(claim.no),
    claim.part.name,
    claim.text,
    claim.mark === "sourced" ? W.check[claim.check] : W.mark[claim.mark],
    claim.quote ?? "",
    claim.source?.name ?? "",
    claim.source?.address ?? "",
    claim.source?.readOn ?? "",
  ]);
  return csvText(["No", "Konu", "Bulgu", "Denetim", "Alıntı", "Kaynak", "Adres", "Okundu"], rows);
}
