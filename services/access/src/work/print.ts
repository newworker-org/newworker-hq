// P.3: the round that prints the reports' PDFs (plan 4; docs/contracts/api.md, "Raporlar"). The API runs where no
// browser can, so the worker loop prints, through the service's one Chromium launcher (deck/measure.ts), and keeps the
// file; the API only hands the kept bytes out. What each side's file holds, and its key: deck/report-print.ts.
//
// A kept file is never printed again, so a frozen report's PDF never changes. A print that fails or hangs is one log
// line and is tried on a later round: it never touches the report. Until the file is kept the screen says
// "PDF hazırlanıyor".

import type { Data } from "../data/index.js";
import { type Made, reportFooter, reportPage } from "../deck/report-page.js";
import { printable, type Side } from "../deck/report-print.js";
import type { Clock, FileStore } from "../platform/types.js";

/** Once a minute: a new report waits at most that long, plus its print. */
export const PRINT_EVERY_MS = 60_000;
/** At most this many prints a round, failed ones too, so a round never holds the loop long. */
export const PRINT_PER_ROUND = 4;
/** Each round looks at a Brain's newest reports; once an hour at all of them (older ones, or ones that failed). */
export const PRINT_LOOK_BACK = 50;
export const PRINT_ALL_EVERY_MS = 60 * 60_000;
/** One print may take this long; then it is given up and tried again later. */
export const PRINT_LIMIT_MS = 60_000;

const THEIR_KINDS = new Set(["guest", "first"]);
const printLast = new WeakMap<object, number>();
const printAllLast = new WeakMap<object, number>();

export type Print = (html: string, footer: string) => Promise<Uint8Array>;

const chromiumPrint: Print = async (html, footer) =>
  (await import("../deck/measure.js")).printPdf(html, footer);

async function keep(files: FileStore, key: string, pdf: Uint8Array): Promise<void> {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(pdf);
      controller.close();
    },
  });
  await files.put(key, body, pdf.byteLength);
}

function inTime<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no PDF after ${ms} ms`)), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

export async function printRound(deps: {
  data: Pick<Data, "brainsForDrift" | "reports" | "hiddenOf" | "claimsAtGuestLevel">;
  files?: FileStore;
  clock: Clock;
  log: (line: string) => void;
  print?: Print;
  everyMs?: number;
  limitMs?: number;
}): Promise<number> {
  const files = deps.files;
  if (files === undefined) return 0;
  const now = deps.clock.now().getTime();
  const every = deps.everyMs ?? PRINT_EVERY_MS;
  if (now - (printLast.get(deps.data) ?? Number.NEGATIVE_INFINITY) < every) return 0;
  printLast.set(deps.data, now);
  const all = now - (printAllLast.get(deps.data) ?? Number.NEGATIVE_INFINITY) >= PRINT_ALL_EVERY_MS;
  if (all) printAllLast.set(deps.data, now);
  const print = deps.print ?? chromiumPrint;
  // Prints tried this round, kept or not: a broken browser costs a round at most PRINT_PER_ROUND tries.
  let tried = 0;
  let kept = 0;
  try {
    for (const b of await deps.data.brainsForDrift()) {
      if (tried >= PRINT_PER_ROUND) break;
      const list = await deps.data.reports.all(b.slug, null);
      if (list === null) continue;
      const made: Made = list.made;
      const lines = all ? list.reports : list.reports.slice(0, PRINT_LOOK_BACK);
      for (const line of lines) {
        if (!line.frozen) continue;
        const sides: Side[] = THEIR_KINDS.has(line.kind) ? ["our", "their"] : ["our"];
        // Every side's file is there (kept now or before): the report is marked printed (0065), and its card says PDF.
        let done = 0;
        for (const side of sides) {
          if (tried >= PRINT_PER_ROUND) break;
          try {
            const p = await printable(deps.data, b.slug, line.id, side);
            if (p === null) {
              // A side with nothing to print (a customer may not read this report) has no file to wait for.
              deps.log(`print: report ${line.id} of Brain ${b.id} (${side}) has nothing to print`);
              done += 1;
              continue;
            }
            if ((await files.size(p.key)) !== null) {
              done += 1;
              continue;
            }
            tried += 1;
            const pdf = await inTime(
              print(reportPage(p.report, made, b.name), reportFooter(p.report, made, b.name)),
              deps.limitMs ?? PRINT_LIMIT_MS,
            );
            await keep(files, p.key, pdf);
            kept += 1;
            done += 1;
          } catch (error) {
            deps.log(
              `print: report ${line.id} of Brain ${b.id} (${side}) not printed, tried again later: ${String(error)}`,
            );
          }
        }
        if (done === sides.length && line.printing) {
          try {
            await deps.data.reports.markPrinted(b.id, line.id);
          } catch (error) {
            deps.log(
              `print: report ${line.id} of Brain ${b.id} kept but not marked: ${String(error)}`,
            );
          }
        }
      }
    }
  } catch (error) {
    deps.log(`print: the round stopped: ${String(error)}`);
  }
  return kept;
}
