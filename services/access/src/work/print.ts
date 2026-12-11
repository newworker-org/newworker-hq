// P.3: the round that prints the reports' PDFs (plan 4; docs/contracts/api.md, "Raporlar"). The API runs where no
// browser can, so the worker loop prints, through the service's one Chromium launcher (deck/measure.ts), and keeps the
// file; the API only hands the kept bytes out.
//
// Every frozen whole-Brain report is printed once: "our" for us, and for the guest edition and the first report also
// "their", from exactly what a customer's Üye reads (auth/face.ts reportOne). A kept file is never printed again, so a
// frozen report's PDF never changes. A print that fails is one log line and is tried on a later round: it never
// touches the report. Until the file is kept the screen says "PDF hazırlanıyor".

import { reportOne } from "../auth/face.js";
import type { Data } from "../data/index.js";
import { type Made, type PrintReport, reportPage } from "../deck/report-page.js";
import type { Clock, FileStore } from "../platform/types.js";
import { reportPdfKey } from "../storage-keys.js";

/** Once a minute: a new report waits at most that long, plus its print. */
export const PRINT_EVERY_MS = 60_000;
/** At most this many files a round, so a round never holds the loop long. */
export const PRINT_PER_ROUND = 4;
/** Only the newest reports of a Brain are looked at: older ones were printed on the rounds when they were new. */
export const PRINT_LOOK_BACK = 50;

const THEIR_KINDS = new Set(["guest", "first"]);
const printLast = new WeakMap<object, number>();

export type Print = (html: string) => Promise<Uint8Array>;

const chromiumPrint: Print = async (html) => (await import("../deck/measure.js")).printPdf(html);

async function keep(files: FileStore, key: string, pdf: Uint8Array): Promise<void> {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(pdf);
      controller.close();
    },
  });
  await files.put(key, body, pdf.byteLength);
}

export async function printRound(deps: {
  data: Pick<Data, "brainsForDrift" | "reports" | "hiddenOf">;
  files?: FileStore;
  clock: Clock;
  log: (line: string) => void;
  print?: Print;
  everyMs?: number;
}): Promise<number> {
  const files = deps.files;
  if (files === undefined) return 0;
  const now = deps.clock.now().getTime();
  const every = deps.everyMs ?? PRINT_EVERY_MS;
  if (now - (printLast.get(deps.data) ?? Number.NEGATIVE_INFINITY) < every) return 0;
  printLast.set(deps.data, now);
  const print = deps.print ?? chromiumPrint;
  let printed = 0;
  try {
    for (const b of await deps.data.brainsForDrift()) {
      if (printed >= PRINT_PER_ROUND) break;
      const list = await deps.data.reports.all(b.slug, null);
      if (list === null) continue;
      const made: Made = list.made;
      for (const line of list.reports.slice(0, PRINT_LOOK_BACK)) {
        if (printed >= PRINT_PER_ROUND) break;
        if (!line.frozen) continue;
        try {
          const ourKey = reportPdfKey(b.id, line.id, "our");
          if ((await files.size(ourKey)) === null) {
            const found = await deps.data.reports.byId(b.slug, line.id, null);
            if (found?.report) {
              await keep(
                files,
                ourKey,
                await print(reportPage(asPrint(found.report), made, b.name)),
              );
              printed += 1;
            }
          }
          if (!THEIR_KINDS.has(line.kind)) continue;
          const theirKey = reportPdfKey(b.id, line.id, "their");
          if ((await files.size(theirKey)) !== null) continue;
          const hidden = await deps.data.hiddenOf(b.slug);
          if (hidden === null) continue;
          const found = await deps.data.reports.byId(b.slug, line.id, hidden.view);
          if (!found?.report) continue;
          const theirs = reportOne(
            { report: found.report as unknown as Record<string, unknown> },
            hidden,
          );
          if (theirs === null) continue;
          const report = asPrint(theirs.report as Parameters<typeof asPrint>[0]);
          await keep(files, theirKey, await print(reportPage(report, made, b.name)));
          printed += 1;
        } catch (error) {
          deps.log(
            `print: report ${line.id} of Brain ${b.id} not printed, tried again later: ${String(error)}`,
          );
        }
      }
    }
  } catch (error) {
    deps.log(`print: the round stopped: ${String(error)}`);
  }
  return printed;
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
