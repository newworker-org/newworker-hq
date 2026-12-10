// The bench's browser test (design/README.md 11.6). It opens /bench on a local Vite server with a
// founder signed in (the page's /api calls are answered here from src/test/fixtures.ts: the bench
// reads no real data), presses every cell marked pressable, and fails when the pressed look is not
// there by the next animation frame, or no answer (the result or the loading state) within 100 ms.
//
//   pnpm --filter @hq/app e2e                 the test
//   pnpm --filter @hq/app e2e --shots <dir>   also one picture per part, at 2570 × 1300 and 1536 × 864
//
// Chromium: $HQ_E2E_CHROMIUM, else /opt/pw-browsers/chromium. With neither, it says so and stops
// with code 3 (scripts/check.sh prints that it was skipped, and why).

import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { type Browser, chromium, type Page } from "playwright-core";
import { createServer } from "vite";
import * as sample from "../src/test/fixtures.js";

const here = import.meta.dirname;
const NO_CHROMIUM = 3;

export function findChromium(): string | null {
  const candidates = [process.env.HQ_E2E_CHROMIUM, "/opt/pw-browsers/chromium"];
  return candidates.find((path): path is string => !!path && existsSync(path)) ?? null;
}

/** What the page's /api calls get: a founder, and nothing else to read. */
function reply(path: string): { status: number; body: unknown } {
  if (path === "/api/me") return { status: 200, body: sample.me };
  if (path === "/api/month") return { status: 200, body: sample.month };
  if (path === "/api/brains") return { status: 200, body: { brains: sample.brains } };
  if (path.startsWith("/api/live"))
    return { status: 200, body: { steps: [], cursor: "0", reset: false } };
  return { status: 404, body: { error: { code: "not_found", message: "Bench: no such sample." } } };
}

async function openBench(browser: Browser, base: string, width: number, height: number) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  // tsx names the functions it compiles with a helper the page does not have.
  await page.addInitScript("globalThis.__name = (f) => f;");
  // Only the API: a module such as /src/api/queries.ts also has "api" in its address.
  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    async (route) => {
      const { status, body } = reply(new URL(route.request().url()).pathname);
      await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    },
  );
  await page.goto(`${base}/bench`);
  await page.getByRole("heading", { level: 1, name: "Parçalar" }).waitFor({ timeout: 30_000 });
  return page;
}

async function choose(page: Page, name: string) {
  await page
    .getByRole("region", { name: "Parçalar" })
    .getByRole("button", { name, exact: true })
    .click();
  await page.waitForTimeout(50);
}

type Press = { id: string; pressed: boolean; answerMs: number | null; why?: string };

/** One press, measured inside the page, so the browser's own frames are the clock. */
function pressCell(page: Page, id: string): Promise<Press> {
  return page.evaluate(async (cellId) => {
    const cell = document.querySelector(`[data-bench="${cellId}"]`);
    // The cell may name its control; else a tab not yet chosen (pressing the chosen one has
    // nothing to answer), else the first control.
    const at = cell?.getAttribute("data-press-at");
    const target =
      (at ? cell?.querySelector<HTMLElement>(at) : null) ??
      cell?.querySelector<HTMLElement>("[role=tab]:not([aria-selected=true])") ??
      cell?.querySelector<HTMLElement>("button, [role=switch], article[data-part]");
    if (!target) return { id: cellId, pressed: false, answerMs: null, why: "nothing to press" };
    target.scrollIntoView({ block: "center", inline: "center" });
    await new Promise((done) => requestAnimationFrame(() => done(null)));
    const box = target.getBoundingClientRect();
    const x = box.left + Math.min(box.width / 2, 12);
    const y = box.top + box.height / 2;
    const hit = (document.elementFromPoint(x, y) as HTMLElement | null) ?? target;
    const look = () => {
      const s = getComputedStyle(target);
      return `${s.backgroundColor}|${s.color}|${s.borderTopColor}`;
    };
    const before = look();
    // What a part says when it answers on its own element: open, busy, chosen, its state.
    const SAYS = [
      "aria-expanded",
      "data-popup-open",
      "data-st",
      "aria-busy",
      "aria-checked",
      "aria-selected",
    ];
    const says = () => SAYS.map((name) => target.getAttribute(name)).join("|");
    const said = says();
    // The answer is timed from the release (the click), and only what changes after it counts;
    // a part that answered on pointer-down on its own element (a menu opens) counts as 0.
    let armed = false;
    let answeredAt: number | null = null;
    const watch = new MutationObserver((changes) => {
      if (!armed || answeredAt !== null) return;
      if (changes.some((c) => !(c.type === "attributes" && c.attributeName === "data-pressed")))
        answeredAt = performance.now();
    });
    watch.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    const opts = {
      bubbles: true,
      cancelable: true,
      composed: true,
      clientX: x,
      clientY: y,
      button: 0,
    };
    hit.dispatchEvent(
      new PointerEvent("pointerdown", {
        ...opts,
        pointerId: 1,
        isPrimary: true,
        pointerType: "mouse",
        buttons: 1,
      }),
    );
    hit.dispatchEvent(new MouseEvent("mousedown", { ...opts, buttons: 1 }));
    await new Promise((done) => requestAnimationFrame(() => done(null)));
    const first = look();
    // Held a moment: the pressed look must already be whole in that first frame, not easing in.
    await new Promise((done) => setTimeout(done, 250));
    const held = look();
    const pressed = first !== before && first === held;
    const early = says() !== said;
    const release = performance.now();
    armed = true;
    hit.dispatchEvent(
      new PointerEvent("pointerup", {
        ...opts,
        pointerId: 1,
        isPrimary: true,
        pointerType: "mouse",
      }),
    );
    hit.dispatchEvent(new MouseEvent("mouseup", opts));
    hit.dispatchEvent(new MouseEvent("click", opts));
    await new Promise((done) => setTimeout(done, 100));
    watch.disconnect();
    const answered = early ? 0 : answeredAt === null ? null : answeredAt - release;
    const why =
      first === before
        ? `look stayed ${before}; the press landed on <${hit.tagName.toLowerCase()}> "${(hit.textContent ?? "").slice(0, 30)}"`
        : first !== held
          ? `look still moving: ${first} then ${held}`
          : undefined;
    return { id: cellId, pressed, answerMs: answered, why };
  }, id);
}

async function run() {
  const shotsAt = process.argv.indexOf("--shots");
  const shots = shotsAt > 0 ? resolve(process.argv[shotsAt + 1] ?? "shots") : null;
  const executablePath = findChromium();
  if (!executablePath) {
    console.log("e2e: skipped, no Chromium (set HQ_E2E_CHROMIUM to a Chromium or Chrome binary)");
    process.exit(NO_CHROMIUM);
  }
  const server = await createServer({
    root: resolve(here, ".."),
    logLevel: "error",
    server: { port: 5199, strictPort: false },
  });
  await server.listen();
  const base = (server.resolvedUrls?.local[0] ?? "http://localhost:5199/").replace(/\/$/, "");
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ["--no-sandbox", "--headless"],
  });
  const failures: string[] = [];
  let count = 0;
  try {
    const page = await openBench(browser, base, 1536, 864);
    const names = await page
      .getByRole("region", { name: "Parçalar" })
      .getByRole("button")
      .allTextContents();
    const parts = names.map((n) => n.trim()).filter((n) => n !== "");
    for (const name of parts) {
      await choose(page, name);
      const ids = await page.$$eval("[data-pressable]", (cells) =>
        cells.map((c) => c.getAttribute("data-bench") as string),
      );
      for (const id of ids) {
        const result = await pressCell(page, id);
        count++;
        if (!result.pressed)
          failures.push(`${id}: no pressed look in the next frame (${result.why})`);
        if (result.answerMs === null) failures.push(`${id}: no answer within 100 ms`);
        else if (result.answerMs > 100)
          failures.push(`${id}: answered in ${Math.round(result.answerMs)} ms`);
        await page.keyboard.press("Escape");
        // Closing takes 180: let what closed finish before the next press.
        await page.waitForTimeout(250);
        await page.mouse.move(0, 0);
      }
    }
    await page.close();
    console.log(`e2e: pressed ${count} cells on ${parts.length} parts`);

    if (shots) {
      mkdirSync(shots, { recursive: true });
      for (const [width, height] of [
        [2570, 1300],
        [1536, 864],
      ] as const) {
        const shotPage = await openBench(browser, base, width, height);
        for (const name of parts) {
          await choose(shotPage, name);
          const id = await shotPage.locator("[data-bench-part]").getAttribute("data-bench-part");
          await shotPage.waitForTimeout(400);
          await shotPage.screenshot({ path: join(shots, `${width}x${height}-${id}.png`) });
        }
        await shotPage.close();
      }
      console.log(`e2e: pictures in ${shots}`);
    }
  } finally {
    await browser.close();
    await server.close();
  }
  if (failures.length > 0) {
    console.error(`e2e: ${failures.length} failed\n${failures.join("\n")}`);
    process.exit(1);
  }
  console.log(
    "e2e: every press showed its pressed look in the next frame and an answer within 100 ms",
  );
}

await run();
