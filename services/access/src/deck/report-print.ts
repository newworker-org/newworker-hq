// P.3: what one side's PDF of a report holds, and the key it is kept under. The worker loop (work/print.ts) prints
// from it and the API (routes/reports.ts) finds the file by it, so both always name the same file. No Node module:
// the API runs on a Worker.
//
// "our": the whole report as we read it. "their": exactly what a customer's Üye reads (auth/face.ts reportOne), only
// for the guest edition and the first report. A guest edition goes outside the company, so on its paper every line
// that rests on a fact above a share link's level (a person's facts are level 3 or more) is left out, on both sides.
// The key carries a hash of what is printed: when what a side may see changes, the old file is simply never asked
// for again, and the loop prints the new one.

import { isReportSheet } from "@hq/contracts";
import { reportOne } from "../auth/face.js";
import type { Data } from "../data/index.js";
import { reportPdfKey } from "../storage-keys.js";
import { HIDDEN_LEAD, type PrintReport } from "./report-shape.js";

export type Side = "our" | "their";
type Line = { text: string; claims: readonly string[] };

const THEIR_KINDS = new Set(["guest", "first"]);

export type Printable = { key: string; report: PrintReport };

async function hash16(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest).slice(0, 8), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

function asPrint(r: {
  number?: number | null;
  kind?: string | null;
  written_at: string;
  body: PrintReport["body"];
}): PrintReport {
  const kind = r.kind === "guest" || r.kind === "first" ? r.kind : "our_view";
  return { number: r.number ?? null, kind, written_at: r.written_at, body: r.body };
}

/** A guest edition's paper: no line resting on a fact above a share link's level. */
async function forGuest(
  data: Pick<Data, "claimsAtGuestLevel">,
  slug: string,
  r: PrintReport,
): Promise<PrintReport> {
  if (r.kind !== "guest") return r;
  const b = r.body;
  const all = [b.lead, ...b.notable, ...b.people, ...b.changed, ...b.gaps, ...b.next].flatMap(
    (l) => l.claims,
  );
  const low = new Set((await data.claimsAtGuestLevel(slug, [...new Set(all)])) ?? []);
  const rests = (l: Line) => l.claims.some((c) => !low.has(c));
  const keep = (lines: PrintReport["body"]["notable"]) => lines.filter((l) => !rests(l));
  return {
    ...r,
    body: {
      lead: rests(b.lead) ? { text: HIDDEN_LEAD, claims: [] } : b.lead,
      notable: keep(b.notable),
      people: [],
      changed: keep(b.changed),
      gaps: keep(b.gaps),
      next: keep(b.next),
    },
  };
}

/**
 * What `side` prints of report `id`, and its key. Null: no frozen whole-Brain report that side may read. `view` is the
 * customer's (null for us); "their" always reads as the customer, whoever asks.
 */
export async function printable(
  data: Pick<Data, "reports" | "hiddenOf" | "claimsAtGuestLevel">,
  slug: string,
  id: string,
  side: Side,
): Promise<Printable | null> {
  if (side === "our") {
    const found = await data.reports.byId(slug, id, null);
    const r = found?.report;
    if (!found || !r || r.scope !== "brain" || !r.frozen) return null;
    // A sheet (D-R1, 0090) is printed from its own page, task R5; until then it has no file.
    if (isReportSheet(r.body)) return null;
    const report = await forGuest(data, slug, asPrint({ ...r, body: r.body }));
    const key = reportPdfKey(found.brainId, id, "our", await hash16(JSON.stringify(report)));
    return { key, report };
  }
  const hidden = await data.hiddenOf(slug);
  if (hidden === null) return null;
  const found = await data.reports.byId(slug, id, hidden.view);
  const r = found?.report;
  if (!found || !r || r.scope !== "brain" || !r.frozen || !THEIR_KINDS.has(r.kind ?? ""))
    return null;
  if (isReportSheet(r.body)) return null;
  const scrubbed = reportOne({ report: r as unknown as Record<string, unknown> }, hidden);
  if (scrubbed === null) return null;
  const report = await forGuest(
    data,
    slug,
    asPrint(scrubbed.report as Parameters<typeof asPrint>[0]),
  );
  const key = reportPdfKey(found.brainId, id, "their", await hash16(JSON.stringify(report)));
  return { key, report };
}
