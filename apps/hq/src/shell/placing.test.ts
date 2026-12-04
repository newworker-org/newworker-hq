// @vitest-environment node
// Measures the real page in Chrome: from 1600 px the page middle does not move when the panel
// opens, on every page (Home, a Brain, Brains, Live). jsdom has no layout, so this builds the app,
// serves it from memory with the app's test fixtures, and drives headless Chrome over its debug
// port. It is skipped, and says so, where there is no Chrome (CHROME, or google-chrome).

import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as sample from "../test/fixtures.js";

const chrome = process.env.CHROME ?? "google-chrome";
const has = spawnSync(chrome, ["--version"]).status === 0;
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** True while any process of the group is alive (signal 0 only asks). */
function alive(group: number): boolean {
  try {
    process.kill(-group, 0);
    return true;
  } catch {
    return false;
  }
}

/** Stops every process of Chrome's group, and waits until none is left to write to the profile. */
async function stopGroup(group: number): Promise<void> {
  for (const signal of ["SIGTERM", "SIGKILL"] as const) {
    if (!alive(group)) return;
    try {
      process.kill(-group, signal);
    } catch {}
    for (let i = 0; i < 50 && alive(group); i++) await sleep(100);
  }
  if (alive(group)) throw new Error("Chrome's processes did not exit");
}

describe.skipIf(!has)("the page middle in Chrome", () => {
  let server: Server;
  let proc: ChildProcess;
  let dir: string;
  let ws: WebSocket;
  let id = 0;
  const waits = new Map<number, (value: { result?: { result?: { value?: unknown } } }) => void>();
  const send = (method: string, params: object = {}) =>
    new Promise<{ result?: { result?: { value?: unknown } } }>((done) => {
      const n = ++id;
      waits.set(n, done);
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  const run = async (expression: string) =>
    (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result
      ?.result?.value;
  let base = "";

  beforeAll(async () => {
    const made = await build({
      root: join(import.meta.dirname, "..", ".."),
      logLevel: "silent",
      build: { write: false },
    });
    const files = new Map<string, { type: string; body: string | Uint8Array }>();
    for (const one of Array.isArray(made) ? made : [made]) {
      if (!("output" in one)) continue;
      for (const file of one.output) {
        const type = file.fileName.endsWith(".js")
          ? "text/javascript"
          : file.fileName.endsWith(".css")
            ? "text/css"
            : file.fileName.endsWith(".woff2")
              ? "font/woff2"
              : "text/html";
        files.set(`/${file.fileName}`, {
          type,
          body: file.type === "asset" ? file.source : file.code,
        });
      }
    }
    const json = (body: unknown) => ({ type: "application/json", body: JSON.stringify(body) });
    const routes: Record<string, unknown> = {
      "/api/me": sample.me,
      "/api/month": sample.month,
      "/api/brains": { brains: sample.brains },
      "/api/brains/ornek-danismanlik": sample.brain,
      "/api/live": { steps: [], cursor: "0", reset: false },
    };
    server = createServer((req, res) => {
      const path = (req.url ?? "/").split("?")[0] ?? "/";
      const answer =
        path in routes ? json(routes[path]) : (files.get(path) ?? files.get("/index.html"));
      res.writeHead(200, { "content-type": answer?.type ?? "text/html" });
      res.end(answer?.body ?? "");
    }).listen(0);
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    dir = mkdtempSync(join(tmpdir(), "f1-chrome-"));
    proc = spawn(
      chrome,
      [
        "--headless=new",
        "--no-sandbox",
        "--disable-gpu",
        "--remote-debugging-port=0",
        `--user-data-dir=${dir}`,
        "about:blank",
      ],
      // Its own process group, so the renderer, GPU and crashpad helpers can be stopped with it.
      { stdio: "ignore", detached: true },
    );
    let port = "";
    for (let i = 0; i < 100 && !port; i++) {
      await sleep(150);
      try {
        port = readFileSync(join(dir, "DevToolsActivePort"), "utf8").split("\n")[0] ?? "";
      } catch {}
    }
    const list = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()) as {
      type: string;
      webSocketDebuggerUrl: string;
    }[];
    ws = new WebSocket(list.find((t) => t.type === "page")?.webSocketDebuggerUrl ?? "");
    await new Promise((done) => {
      ws.onopen = done;
    });
    ws.onmessage = (event) => {
      const message = JSON.parse(String(event.data));
      waits.get(message.id)?.(message);
      waits.delete(message.id);
    };
  }, 60_000);

  afterAll(async () => {
    ws?.close();
    server?.close();
    if (proc?.pid !== undefined) await stopGroup(proc.pid);
    if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }, 30_000);

  /** Left edge and width of every page middle, and the right edge of the bar's last block. */
  const measure = () =>
    run(`JSON.stringify([...document.querySelectorAll('[data-middle]')].map((e) => {
      const r = e.getBoundingClientRect();
      return [Math.round(r.left), Math.round(r.width)];
    }))`);

  const open = async () => {
    // `,` is "Sor": it opens the panel on every page (the top bar has no Sor button since frame round 3).
    await run(
      `document.activeElement?.blur(); document.dispatchEvent(new KeyboardEvent("keydown", { key: ",", bubbles: true }))`,
    );
    await sleep(700);
  };

  // A Brain (Home is our own) fills the whole width since frame round 3: its bar and Map have no
  // page middle, so only the pages with one are measured here.
  const pages = ["/brains", "/live"];
  const widths: [number, number][] = [
    [1600, 0],
    [1920, 320],
    [2560, 696],
  ];

  for (const path of pages) {
    for (const [width, left] of widths) {
      it(`${path} at ${width} px: left edge ${left}, width 1168, the same with the panel open`, async () => {
        await send("Emulation.setDeviceMetricsOverride", {
          width,
          height: 900,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await send("Page.navigate", { url: base + path });
        await sleep(1500);
        const closed = JSON.parse(String(await measure())) as number[][];
        expect(closed.length).toBeGreaterThan(0);
        for (const [x, w] of closed) {
          // The left edge is the rule's. The width is 1168, less the scrollbar's 10 px when the page
          // is tall (Beyinler and Geçmiş are: the scrollbar takes its width from the middle).
          expect(x).toBe(left);
          expect([1168, 1158]).toContain(w);
        }
        await open();
        expect(await run(`document.querySelector('aside').getAttribute('data-open')`)).toBe("true");
        const opened = JSON.parse(String(await measure())) as number[][];
        // The left edge never moves. On a tall page the panel's 432 px leaves 1168 for main, and the
        // scrollbar takes its 10 px from the middle: the width may lose that much, no more.
        expect(opened.map(([x]) => x)).toEqual(closed.map(([x]) => x));
        for (const [i, [, w]] of opened.entries()) {
          expect(closed[i]?.[1] as number).toBeGreaterThanOrEqual(w as number);
          expect((closed[i]?.[1] as number) - (w as number)).toBeLessThanOrEqual(10);
        }
        // The panel sits to the right of the page, in the margin.
        const panel = Number(
          await run(`Math.round(document.querySelector('aside').getBoundingClientRect().left)`),
        );
        expect(panel).toBeGreaterThanOrEqual(left + 1168);
      }, 20_000);
    }
  }
});
