// The first process of the test copy's container: the page with its API, and beside it the worker loop and the
// program that works on the runs of customers' teams.
//
//   node start.mjs <server file> <loop file> <runner file>
//
// When one of them ends, the others are asked to end too and this one ends with them: half a copy would look alive and do
// nothing. The next visit starts all again (keep.ts). SIGTERM goes to all: the loop gives its running tasks back, and the
// runner its runs.

import { spawn } from "node:child_process";

const files = process.argv.slice(2);
/** The loop and the runner need up to 30 seconds to give back what they hold. */
const LAST_WORDS_MS = 40_000;

let ending = false;
let status = 0;
const children = files.map((file) => {
  const child = spawn(process.execPath, [file], { stdio: "inherit" });
  child.once("exit", (code) => {
    if (!ending) {
      console.log(`${file.split("/").at(-1)} ended by itself (${code ?? "a signal"})`);
      status = 1;
    }
    end();
  });
  child.once("error", () => {
    status = 1;
    end();
  });
  return child;
});
const alive = () =>
  children.filter((c) => c.pid !== undefined && c.exitCode === null && c.signalCode === null);

function end() {
  if (!ending) {
    ending = true;
    for (const c of alive()) c.kill("SIGTERM");
    setTimeout(() => {
      for (const c of alive()) c.kill("SIGKILL");
    }, LAST_WORDS_MS).unref();
  }
  if (alive().length === 0) process.exit(status);
}
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, end);
