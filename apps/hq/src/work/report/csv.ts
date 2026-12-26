// The findings of a report as a table a spreadsheet opens.

import type { WorkClaim } from "@hq/contracts";
import { W } from "../words.js";

/** A leading =, +, - or @ would be read as a formula: the words come from web pages. */
const cell = (value: string) => `"${value.replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;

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
  const head = ["No", "Konu", "Bulgu", "Denetim", "Alıntı", "Kaynak", "Adres", "Okundu"];
  // The byte order mark makes Excel read the Turkish letters.
  return `\uFEFF${[head, ...rows].map((row) => row.map(cell).join(";")).join("\r\n")}\r\n`;
}
