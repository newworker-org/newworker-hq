// The screen book's frozen pictures (task S2.6). The ruled page of sitting 1
// (design/screen-book/sitting-1/index.html, ruled by esad on 13 Dec 2026) is walked through every
// state of window.BOOK, then the index, the States and motion page, the tasks and the two
// simulations, at 1536 and 2570 wide. The walk is the sitting's tools/steps-book.js, with a fixed
// clock so the same machine gives the same pictures every time.
//
//   pnpm pictures make <dir>                  every picture, as PNG, into <dir>/<width>/<name>.png
//   pnpm pictures make <dir> --only a3-       only the states whose id holds "a3-" (no zz- pictures)
//   pnpm pictures keep <dir>                  <dir>'s PNGs become the baselines (lossless WebP)
//   pnpm pictures check [--diff <dir>]        make the pictures and compare them with the baselines
//
// What makes it repeatable: the page's clock is installed and stands still, and the walk moves it
// on by hand (page.clock.runFor), finishing every finite animation on each step, as the book's own
// finishMotion does; Math.random is seeded; Archivo is served from @fontsource on this disk, and
// every other request outside the file is refused, so no network is needed. Pictures are taken with
// animations disabled. Fonts and rendering differ between machines: baselines come only from the
// image mcr.microsoft.com/playwright:v1.63.0-noble (.github/workflows/ci.yml, job "pictures").
//
// The console names only state ids, picture names and counts.

import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { type Browser, chromium, type Page } from "playwright-core";
import { compareRaw, decode, fails, toKept, writePng } from "./lib/pictures.js";

const ROOT = join(import.meta.dirname, "..");
export const BOOK_DIR = join(ROOT, "design/screen-book/sitting-1");
export const BASELINES = join(BOOK_DIR, "pictures");
const PAGE = join(BOOK_DIR, "index.html");

// The sitting's two widths: the app fills the window under the preview's 36 px bar.
export const WIDTHS = [
  { width: 1536, height: 900 },
  { width: 2570, height: 1336 },
] as const;

// 13 Dec 2026, 09:00 Istanbul: the morning of the ruling. The page reads no other date.
const CLOCK_START = new Date("2026-12-13T06:00:00Z").getTime();
const SEED = 20261213;

const FONT_HOST = "https://fonts.screen-book.local/";
function fontFiles(): Map<string, Buffer> {
  const req = createRequire(join(ROOT, "apps/hq/package.json"));
  const dir = join(dirname(req.resolve("@fontsource/archivo/package.json")), "files");
  const files = new Map<string, Buffer>();
  for (const sub of ["latin", "latin-ext"])
    for (const w of [400, 500]) {
      const name = `archivo-${sub}-${w}-normal.woff2`;
      files.set(name, readFileSync(join(dir, name)));
    }
  return files;
}
// The ranges are @fontsource's, as in apps/hq/src/fonts.css.
const LATIN =
  "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD";
const LATIN_EXT =
  "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF";
const FONT_CSS = [400, 500]
  .flatMap((w) =>
    [
      ["latin", LATIN],
      ["latin-ext", LATIN_EXT],
    ].map(
      ([sub, range]) =>
        `@font-face{font-family:'Archivo';font-style:normal;font-weight:${w};font-display:block;` +
        `src:url(${FONT_HOST}archivo-${sub}-${w}-normal.woff2) format('woff2');unicode-range:${range};}`,
    ),
  )
  .join("\n");

type Shot = (name: string) => Promise<void>;

async function openBook(browser: Browser, width: number, height: number): Promise<Page> {
  const fonts = fontFiles();
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    locale: "en-US",
    timezoneId: "Europe/Istanbul",
    colorScheme: "dark",
    reducedMotion: "no-preference",
  });
  await context.route("**/*", async (route) => {
    const url = route.request().url();
    if (url.startsWith("file:")) return route.continue();
    if (url.startsWith("https://fonts.googleapis.com/css2"))
      return route.fulfill({ status: 200, contentType: "text/css", body: FONT_CSS });
    if (url.startsWith(FONT_HOST)) {
      const body = fonts.get(url.slice(FONT_HOST.length));
      if (body) return route.fulfill({ status: 200, contentType: "font/woff2", body });
    }
    return route.abort();
  });
  await context.addInitScript((seed: number) => {
    // mulberry32: the same numbers on every run
    let a = seed >>> 0;
    Math.random = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }, SEED);
  // No CSS transitions: a state change lands at once. CI twice drew 2570 b4-source's source chip
  // in two ways (about 1,000 pixels of its text) after a color transition, though both ended "on".
  // #rail keeps its own, because the book waits for its transitionend to redraw the card.
  await context.addInitScript({
    content: `document.addEventListener("DOMContentLoaded", () => {
      const s = document.createElement("style");
      s.textContent = ${JSON.stringify(NO_TRANSITIONS)};
      document.head.append(s);
    });`,
  });
  const page = await context.newPage();
  await page.clock.install({ time: CLOCK_START });
  await page.clock.pauseAt(CLOCK_START + 1000);
  page.on("pageerror", () => errors.push(1));
  await page.goto(pathToFileURL(PAGE).href, { waitUntil: "load" });
  await page.evaluate(FONTS_IN);
  await page.evaluate(PIN_TURN);
  await tick(page, 900);
  return page;
}
const errors: number[] = [];

// Move the page's clock on by ms, in steps of one frame, finishing every finite animation first.
async function tick(page: Page, ms: number): Promise<void> {
  for (let left = ms; left > 0; left -= 16) {
    await finish(page);
    await page.clock.runFor(Math.min(16, left));
  }
  await finish(page);
}
// In the page, as text: the root project's types know no DOM.
const FONTS_IN = `Promise.all([
  document.fonts.load("400 14px Archivo", "Aa İğş"),
  document.fonts.load("500 14px Archivo", "Aa İğş"),
]).then(() => document.fonts.ready).then(() => true)`;
// The Map's slow turn stands still in the walk. Its loop adds a fixed step to the angle on every
// frame it gets, so the angle at a picture is the number of frames since the page opened. At 2570 the
// page draws the Map again when a resize observer fires on real time (the wide switch), which starts
// or skips frames from run to run: CI drew 56 Map states (a2 to b6) with the dots turned a little
// apart. So while nothing is chosen the angle is held at 0 on every frame; a chosen konu still turns
// the Map to face it, as the ruled page does, and that turn ends at the same angle every time.
// mapAng and S are the page's own globals (s1-map.js, base.js); drawDots is reassigned there too.
const PIN_TURN = `{
  const inner = drawDots;
  drawDots = function (cv, b, ang, scale, mini) {
    if (!mini && cv && cv.id === "map" && !(S.sel && S.sel.b === b.id)) mapAng = 0;
    return inner.apply(this, arguments);
  };
  true;
}`;
// No rise either: an element that rose (ak-rise, fill "both") stays on a compositor layer at its end,
// and whether Chromium keeps that layer when the picture is taken differs from run to run. Its text
// is then drawn a fraction of a pixel apart: 2570 b4-source's source chip, 970 pixels, about one CI run
// in four (reproduced on a laptop, same layout each time). Without the rise it is drawn one way. The
// book listens to no animationend, so a state lands the same.
const RISE = ".ak-q, .ak-s, .ak-srcs, .ak-acts, .tm-card, .tm-me, .tm-it";
const NO_TRANSITIONS = `*:not(#rail), *::before, *::after { transition: none !important; } ${RISE} { animation: none !important; }`;
// The book's own finishMotion: every animation with an end is set at its end.
const FINISH = `{
  for (const a of document.getAnimations()) {
    try {
      const t = a.effect && a.effect.getComputedTiming();
      if (t && Number.isFinite(t.endTime) && a.playState !== "finished") a.finish();
    } catch (e) { /* an animation without an end */ }
  }
}`;
async function finish(page: Page): Promise<void> {
  await page.evaluate(FINISH);
}

// Before a picture: the browser's own frames (resize observers, the end of a transition) still run
// on real time, and a resize observer may draw again a moment later. So wait until the page is
// quiet: no change to the document for 120 ms of real time (at most 3 s), ending every finite
// animation on the way. Without this, CI once caught 2570 b4-source before its source chip was
// drawn as open (970 pixels), while the baseline run had caught it after.
const WATCH = `{
  const w = globalThis;
  if (!w.__sbChanges) {
    w.__sbChanges = 0;
    new MutationObserver((m) => { w.__sbChanges += m.length; }).observe(document, {
      subtree: true, childList: true, attributes: true, characterData: true,
    });
  }
  w.__sbChanges;
}`;
async function steady(page: Page): Promise<void> {
  let seen = (await page.evaluate(WATCH)) as number;
  for (let waited = 0; waited < 3_000; waited += 120) {
    await finish(page);
    await page.waitForTimeout(120);
    const now = (await page.evaluate(WATCH)) as number;
    if (now === seen) break;
    seen = now;
  }
  await finish(page);
}

// BOOK.go(id), or BOOK.clean() when id is null, moving the clock on until it settles: both wait on
// the page's own timers. Returns the error's first line, or null.
async function settle(page: Page, id: string | null): Promise<string | null> {
  await page.evaluate((x) => {
    const w = globalThis as unknown as {
      __sb: { done: boolean; err: string | null };
      BOOK: { go: (id: string) => Promise<void>; clean: () => Promise<void> };
    };
    w.__sb = { done: false, err: null };
    Promise.resolve(x === null ? w.BOOK.clean() : w.BOOK.go(x)).then(
      () => {
        w.__sb.done = true;
      },
      (e: unknown) => {
        w.__sb.done = true;
        w.__sb.err = e instanceof Error ? e.message.split("\n")[0] || "error" : "error";
      },
    );
  }, id);
  for (let t = 0; t < 60_000; t += 16) {
    const s = await page.evaluate(
      () => (globalThis as unknown as { __sb: { done: boolean; err: string | null } }).__sb,
    );
    if (s.done) return s.err;
    await tick(page, 16);
  }
  return "did not finish in 60 s of page time";
}
const goState = (page: Page, id: string) => settle(page, id);

type State = { id: string; part: string; hold: number };

async function walk(page: Page, shot: Shot, only: RegExp | null): Promise<number> {
  let failed = 0;
  await shot("00-first");
  await page.mouse.move(1, 1);
  const states = await page.evaluate(() =>
    (
      globalThis as unknown as { BOOK: { states: { id: string; part: string; hold: number }[] } }
    ).BOOK.states.map((s) => ({ id: s.id, part: s.part, hold: s.hold })),
  );
  for (const s of states as State[]) {
    if (only && !only.test(s.id)) continue;
    const before = errors.length;
    const err = await goState(page, s.id);
    await tick(page, s.hold);
    await shot(s.id);
    if (err || errors.length > before) {
      failed++;
      console.log(`FAIL ${s.id}${err ? "" : " (page error)"}`);
    }
  }
  if (only) return failed;

  const click = async (sel: string, ms: number) => {
    await page.click(sel);
    await tick(page, ms);
  };

  // the index, open on the group of the state shown
  await goState(page, "a3-editing");
  await tick(page, 300);
  await click("#bkIdxB", 450);
  await shot("zz-01-index");
  await page.fill("#bkIdxQ", "sor");
  await tick(page, 150);
  await shot("zz-02-index-search");
  await page.keyboard.press("Escape");
  await tick(page, 300);
  // a press in the index shows the state
  await click("#bkIdxB", 400);
  await page.fill("#bkIdxQ", "");
  await click('#bkIdx .bi-r[data-i="20"]', 1500);
  // the States and motion page
  await click("#pvRules", 300);
  await shot("zz-03-states-top");
  await page.evaluate(
    "{ const r = document.getElementById('rules'); r.scrollTop = document.getElementById('bm-A3').offsetTop - 24; }",
  );
  await tick(page, 200);
  await shot("zz-04-states-a3");
  await page.evaluate(
    "{ const r = document.getElementById('rules'); r.scrollTop = document.getElementById('bm-rules').offsetTop - 24; }",
  );
  await tick(page, 200);
  await shot("zz-05-states-rules");
  await click("#rules .bm-show >> nth=2", 1500);
  // the tasks
  await click("#bkTasksB", 800);
  await shot("zz-06-task-1");
  for (let i = 0; i < 7; i++) await click('[data-do="bkTkOk"]', 400);
  await tick(page, 2500);
  await shot("zz-07-task-8");
  for (let i = 0; i < 7; i++) await click(i % 3 ? '[data-do="bkTkOk"]' : '[data-do="bkTkNo"]', 500);
  await tick(page, 400);
  await shot("zz-08-tasks-done");
  await click("#bkTasksB", 300);
  // the two simulations
  await click("#bkDrop", 300);
  await shot("zz-09-try-drop");
  await click("#bkDrop", 1900);
  await shot("zz-10-try-dropped");
  await settle(page, null);
  await tick(page, 200);
  const wideBar = (await page.evaluate("matchMedia('(min-width:2200px)').matches")) === true;
  if (!wideBar) {
    await click("#bkDis .sbk-sl", 250);
    await shot("zz-11-try-dis-menu");
    await page.click('#bkDisPop [data-v="last"]');
  } else await page.click('#bkDis .sbk-dv[data-v="last"]');
  await tick(page, 500);
  await shot("zz-12-try-dis-last");
  return failed;
}

// Every picture of the walk, as PNG, into <dir>/<width>/. Returns the count of failed states.
export async function make(dir: string, only: RegExp | null = null): Promise<number> {
  const browser = await chromium.launch({
    ...(process.env.HQ_E2E_CHROMIUM ? { executablePath: process.env.HQ_E2E_CHROMIUM } : {}),
  });
  let failed = 0;
  try {
    for (const { width, height } of WIDTHS) {
      const out = join(dir, String(width));
      mkdirSync(out, { recursive: true });
      const page = await openBook(browser, width, height);
      let n = 0;
      const shot: Shot = async (name) => {
        await steady(page);
        await page.screenshot({ path: join(out, `${name}.png`), animations: "disabled" });
        n++;
      };
      const t0 = Date.now();
      const f = await walk(page, shot, only);
      failed += f;
      console.log(
        `${width}: ${n} pictures, ${f} failed states, ${Math.round((Date.now() - t0) / 1000)} s`,
      );
      await page.context().close();
    }
  } finally {
    await browser.close();
  }
  return failed;
}

const KEPT = ".webp";
const listed = (dir: string, ext: string) => {
  try {
    return readdirSync(dir)
      .filter((f) => f.endsWith(ext))
      .sort();
  } catch {
    return [];
  }
};

// <dir>'s PNGs become the baselines: lossless WebP in design/screen-book/sitting-1/pictures/.
async function keep(dir: string): Promise<void> {
  let bytes = 0;
  let count = 0;
  for (const { width } of WIDTHS) {
    const from = join(dir, String(width));
    const to = join(BASELINES, String(width));
    rmSync(to, { recursive: true, force: true });
    mkdirSync(to, { recursive: true });
    for (const f of listed(from, ".png")) {
      const kept = await toKept(readFileSync(join(from, f)));
      writeFileSync(join(to, basename(f, ".png") + KEPT), kept);
      bytes += kept.length;
      count++;
    }
  }
  console.log(`kept ${count} baselines, ${(bytes / 1e6).toFixed(1)} MB`);
}

// Compare <dir>'s pictures with the baselines. Writes a diff picture for each one that fails.
export async function compare(dir: string, diffDir: string | null): Promise<number> {
  let bad = 0;
  let same = 0;
  for (const { width } of WIDTHS) {
    const base = join(BASELINES, String(width));
    const made = join(dir, String(width));
    const want = new Set(listed(base, KEPT).map((f) => basename(f, KEPT)));
    const got = new Set(listed(made, ".png").map((f) => basename(f, ".png")));
    for (const name of [...new Set([...want, ...got])].sort()) {
      if (!want.has(name) || !got.has(name)) {
        bad++;
        console.log(`${width} ${name}: ${want.has(name) ? "not made" : "no baseline"}`);
        continue;
      }
      const d = compareRaw(
        await decode(join(base, name + KEPT)),
        await decode(join(made, `${name}.png`)),
      );
      if (!fails(d)) {
        same++;
        continue;
      }
      bad++;
      console.log(
        `${width} ${name}: ${d.sameSize ? `${d.changed} of ${d.total} pixels changed` : "size changed"}`,
      );
      if (diffDir && d.diff) {
        mkdirSync(join(diffDir, String(width)), { recursive: true });
        await writePng(d.diff, join(diffDir, String(width), `${name}.png`));
        writeFileSync(
          join(diffDir, String(width), `${name}.now.png`),
          readFileSync(join(made, `${name}.png`)),
        );
      }
    }
  }
  console.log(`compared: ${same} same, ${bad} differ`);
  return bad;
}

export function hasBaselines(): boolean {
  return WIDTHS.some(({ width }) => listed(join(BASELINES, String(width)), KEPT).length > 0);
}

async function main(): Promise<number> {
  const [cmd, ...rest] = process.argv.slice(2);
  const opt = (name: string) => {
    const i = rest.indexOf(name);
    return i >= 0 ? (rest[i + 1] ?? null) : null;
  };
  if (cmd === "make" && rest[0]) {
    const only = opt("--only");
    return (await make(rest[0], only ? new RegExp(only) : null)) ? 1 : 0;
  }
  if (cmd === "keep" && rest[0]) {
    await keep(rest[0]);
    return 0;
  }
  if (cmd === "compare" && rest[0]) return (await compare(rest[0], opt("--diff"))) ? 1 : 0;
  if (cmd === "check") {
    if (!hasBaselines()) {
      // No baselines yet: the first ones come from the CI artifact (design/screen-book/sitting-1/README.md).
      console.log("pictures: no baselines committed yet, nothing to compare. SKIPPED.");
      return 0;
    }
    const dir = opt("--out") ?? join(tmpdir(), "screen-book-pictures");
    rmSync(dir, { recursive: true, force: true });
    const failed = await make(dir);
    const bad = await compare(dir, opt("--diff"));
    return failed || bad ? 1 : 0;
  }
  console.error(
    "usage: pnpm pictures make <dir> [--only <re>] | keep <dir> | compare <dir> [--diff <dir>] | check [--out <dir>] [--diff <dir>]",
  );
  return 2;
}

if (process.argv[1]?.endsWith("screen-book.ts")) process.exitCode = await main();
