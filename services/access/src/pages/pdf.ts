// The words of a stranger's PDF, page by page. Node only.
//
// Such a file may be broken, or made to do harm: 3 MB of it can unpack into gigabytes. So a program of its own opens it
// (pdf-inside.mjs), one file at a time, and only that program breaks. It gets the file and nothing else: no setting of ours,
// so no key. The system gives it so much memory and no more, node lets it read its own code and nothing beside it, start no
// program and turn no text into code. After its time it is stopped, and the pages it gave until then count.

import { spawn } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { z } from "zod";
import type { PagesConfig } from "./config.js";

export type Pdf = {
  /** The words of each page we read. "": it shows none. */
  pages: string[];
  /** How many pages the file has. */
  of: number;
  title: string | null;
  /** The day it was made or changed last, as the file says. */
  changed: string | null;
};
/** "unreadable": broken, locked, or more than such a file may take. "time": nothing came in the time it has. */
export type NoPdf = { fault: "unreadable" | "time" };
export type PdfReader = (body: Buffer, stopped?: AbortSignal) => Promise<Pdf | NoPdf>;

const INSIDE = join(import.meta.dirname, "pdf-inside.mjs");
/** What node may read: the program, and in a checkout the package it is made of. */
function codeOf(): string[] {
  const beside = join(import.meta.dirname, "..", "..", "node_modules", "pdfjs-dist");
  // The link, and where it leads.
  const parts = existsSync(beside) ? [beside, realpathSync(beside)] : [];
  return [INSIDE, ...parts.map((folder) => `${folder}/`)];
}

/** How that program is started. */
export const insideOf = (config: PagesConfig["pdf"]) => ({
  // The shell sets the limit and becomes the program. Where it can't, nothing is opened.
  command: "/bin/sh",
  args: [
    ...["-c", 'ulimit -d "$1" && shift && exec "$@"', "sh", String(config.memoryMb * 1024)],
    ...[process.execPath, "--disallow-code-generation-from-strings", "--no-warnings"],
    ...["--permission", ...codeOf().map((path) => `--allow-fs-read=${path}`)],
    ...[`--max-old-space-size=${Math.floor(config.memoryMb / 2)}`, INSIDE],
    ...[String(config.pagesMost), String(config.charsMost)],
  ],
  env: {},
});

const line = z.union([
  z.strictObject({
    of: z.number().int().min(0),
    title: z.string().max(300).nullable(),
    changed: z.string().max(10).nullable(),
  }),
  z.strictObject({ text: z.string() }),
  z.strictObject({ end: z.literal(true) }),
]);

export function pdfReader(config: PagesConfig["pdf"]): PdfReader {
  /** The one before. Each may take all the memory such a program gets, so there is one at a time. */
  let last: Promise<unknown> = Promise.resolve();

  async function open(body: Buffer, stopped?: AbortSignal): Promise<Pdf | NoPdf> {
    stopped?.throwIfAborted();
    const { command, args, env } = insideOf(config);
    const inside = spawn(command, args, { env, cwd: "/", stdio: ["pipe", "pipe", "ignore"] });
    const end = () => inside.kill("SIGKILL");
    const isOver = new Promise<void>((go) => {
      inside.once("close", () => go());
      inside.once("error", () => go());
    });
    let isLate = false;
    const timer = setTimeout(() => {
      isLate = true;
      end();
    }, config.ms);
    stopped?.addEventListener("abort", end, { once: true });
    // It may be gone before it has read the file.
    inside.stdin.on("error", () => {});
    inside.stdin.end(body);

    let file: Pdf | null = null;
    let letters = 0;
    try {
      for await (const said of createInterface({ input: inside.stdout })) {
        const read = line.safeParse(JSON.parse(said));
        if (!read.success) break;
        if ("of" in read.data) file = { pages: [], ...read.data };
        else if ("text" in read.data && file) {
          file.pages.push(read.data.text);
          letters += read.data.text.length + 1;
        }
        if (letters > 2 * config.charsMost) break;
      }
    } catch {
      // Half a line: it was stopped while it spoke.
    } finally {
      clearTimeout(timer);
      stopped?.removeEventListener("abort", end);
      end();
      await isOver;
    }
    stopped?.throwIfAborted();
    if (file === null || (file.pages.length === 0 && file.of > 0))
      return { fault: isLate ? "time" : "unreadable" };
    return file;
  }

  return (body, stopped) => {
    const mine = last.then(() => open(body, stopped));
    last = mine.catch(() => {});
    return mine;
  };
}
