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
/** At most this many prints a round, failed ones too, so a round holds the loop's other jobs a minute at most. */
export const PRINT_PER_ROUND = 2;
/**
 * Each round looks at a Brain's newest reports that wait for a print ("PDF hazırlanıyor"); once an hour at all of them,
 * printed ones too, so their file is printed again when what a customer may see has changed.
 */
export const PRINT_LOOK_BACK = 50;
export const PRINT_ALL_EVERY_MS = 60 * 60_000;
/** One print may take this long; then its browser is closed, and it is tried again later. */
export const PRINT_LIMIT_MS = 30_000;
/** A file that failed to print waits this long before it is tried again, so it never holds the others back. */
export const PRINT_RETRY_MS = 10 * 60_000;

const THEIR_KINDS = new Set(["guest", "first"]);
const printLast = new WeakMap<object, number>();
const printAllLast = new WeakMap<object, number>();
/** Per loop: when a file that failed may be tried again, by its key. */
const printRetry = new WeakMap<object, Map<string, number>>();

export type Print = (html: string, footer: string, limitMs: number) => Promise<Uint8Array>;

const chromiumPrint: Print = async (html, footer, limitMs) =>
  (await import("../deck/measure.js")).printPdf(html, footer, limitMs);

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
  const limit = deps.limitMs ?? PRINT_LIMIT_MS;
  let retry = printRetry.get(deps.data);
  if (retry === undefined) {
    retry = new Map();
    printRetry.set(deps.data, retry);
  }
  for (const [key, at] of retry) if (at <= now) retry.delete(key);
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
        // A sheet (D-R1, 0090) has no printed file until task R5: it stays "PDF hazırlanıyor", never marked printed.
        if (line.topic !== null) continue;
        if (!all && !line.printing) continue;
        const sides: Side[] = THEIR_KINDS.has(line.kind) ? ["our", "their"] : ["our"];
        // Every side's file is there (kept now or before): the report is marked printed (0065), and its card says PDF.
        let done = 0;
        for (const side of sides) {
          if (tried >= PRINT_PER_ROUND) break;
          try {
            const p = await printable(deps.data, b.slug, line.id, side);
            if (p === null) {
              // A side with nothing to print (a customer may not read this report) has no file to wait for.
              done += 1;
              continue;
            }
            if ((await files.size(p.key)) !== null) {
              done += 1;
              continue;
            }
            if (retry.has(p.key)) continue;
            tried += 1;
            try {
              const pdf = await inTime(
                print(
                  reportPage(p.report, made, b.name),
                  reportFooter(p.report, made, b.name),
                  limit,
                ),
                limit + 5_000,
              );
              await keep(files, p.key, pdf);
            } catch (error) {
              retry.set(p.key, now + PRINT_RETRY_MS);
              throw error;
            }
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
