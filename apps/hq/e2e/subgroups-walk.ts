// Pictures of Alt gruplar in Ayarlar, Alanlar (task S6.1): the Pazar section unfolded with 0, 12 and 300 subgroups,
// one subgroup opened with "Aynı mı?" asked, the candidates under the line, and the line raised to 3, at 1536 × 864
// and 2570 × 1300. Every /api call is answered here from made-up "Örnek" replies (src/test/fixtures-subgroups.ts); it
// reads no real data and checks nothing.
//
//   pnpm --filter @hq/app exec tsx e2e/subgroups-walk.ts --shots <dir>

import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium, type Page } from "playwright-core";
import { createServer } from "vite";
import * as sample from "../src/test/fixtures.js";
import { countsSample, sectionSample } from "../src/test/fixtures-subgroups.js";
import { findChromium } from "./bench-chromium.js";

const here = import.meta.dirname;
const SLUG = "ornek-danismanlik";
const KIND: [string, string, string, boolean][] = [
  ["I", "Kimlik", "data-2", false],
  ["B", "Pazar", "data-3", false],
  ["D", "Operasyon", "data-1", false],
  ["N", "Ağ", "data-5", false],
  ["P", "İnsanlar", "data-4", false],
  ["Y", "Para ve kurallar", "data-6", false],
  ["H", "Sorunlar", "grey-4", true],
  ["F", "Uygunluk", "grey-5", true],
];
const sections = {
  sections_version: 1,
  sections: KIND.map(([code, name, color, us_only], i) => ({
    code,
    pos: i + 1,
    us_only,
    name,
    color,
    definition: `Örnek tanım: ${name} alanına giren her şey.`,
    default: { name, color, definition: `Örnek tanım: ${name} alanına giren her şey.` },
    own: { name: false, color: false, definition: false },
  })),
};

/** How many subgroups Pazar holds now, and the line in force. */
let count = 12;
let line = { value: 2, house: 2, own: false };

function reply(url: URL): { status: number; body: unknown } {
  const p = url.pathname;
  const ok = (body: unknown) => ({ status: 200, body });
  if (p === "/api/me") return ok(sample.me);
  if (p === "/api/month") return ok(sample.month);
  if (p === "/api/brains") return ok({ brains: sample.brains });
  if (p === `/api/brains/${SLUG}`) return ok(sample.brain);
  if (p.startsWith("/api/live")) return ok({ steps: [], cursor: "1", reset: false });
  if (p === `/api/brains/${SLUG}/sections`) return ok(sections);
  if (p === `/api/brains/${SLUG}/package`)
    return ok({ package: null, storage_bytes: 50_000_000_000, month: "2026-12-01", lifts: [] });
  if (p === `/api/brains/${SLUG}/storage`)
    return ok({ used_bytes: 3_200_000_000, allowance_bytes: 50_000_000_000, level: "ok" });
  if (p === `/api/brains/${SLUG}/subgroups` || p === `/api/brains/${SLUG}/subgroups/line`)
    return ok(countsSample(count, line));
  const one = p.match(/^\/api\/brains\/[^/]+\/subgroups\/([A-Z])$/);
  if (one) {
    const code = one[1] ?? "B";
    return ok(code === "B" ? sectionSample("B", count) : sectionSample(code, 3, 5));
  }
  return { status: 404, body: { error: "not_found" } };
}

const wait = (page: Page, ms: number) => page.waitForTimeout(ms);

async function run() {
  const at = process.argv.indexOf("--shots");
  const shots = resolve(at > 0 ? (process.argv[at + 1] ?? "shots") : "shots");
  mkdirSync(shots, { recursive: true });
  const server = await createServer({
    root: resolve(here, ".."),
    logLevel: "error",
    server: { port: 5198 },
  });
  await server.listen();
  const base = (server.resolvedUrls?.local[0] ?? "http://localhost:5198/").replace(/\/$/, "");
  const browser = await chromium.launch({
    executablePath: findChromium() ?? undefined,
    headless: true,
    args: ["--no-sandbox", "--lang=tr-TR"],
  });
  try {
    for (const [width, height] of [
      [1536, 864],
      [2570, 1300],
    ] as const) {
      const page = await browser.newPage({
        viewport: { width, height },
        deviceScaleFactor: 1,
        locale: "tr-TR",
      });
      await page.addInitScript("globalThis.__name = (f) => f;");
      await page.route(
        (u) => u.pathname.startsWith("/api/"),
        async (route) => {
          const { status, body } = reply(new URL(route.request().url()));
          await route.fulfill({
            status,
            contentType: "application/json",
            body: JSON.stringify(body),
          });
        },
      );
      page.on("pageerror", (e) => console.log(`page error: ${e.message}`));
      const shot = (name: string) =>
        page.screenshot({ path: join(shots, `s61-${name}-${width}.png`) });
      /** Ayarlar with Pazar unfolded, scrolled so its Alt gruplar block heads the page. */
      const go = async (n: number) => {
        count = n;
        line = { value: 2, house: 2, own: false };
        await page.goto(`${base}/brains/${SLUG}/settings`);
        await wait(page, 1800);
        await page.getByRole("button", { name: /Pazar/ }).first().click();
        await wait(page, 900);
        // The line at the top, then Pazar's row, its fields and its Alt gruplar block.
        await page.locator("[data-subgroups=B] h3").evaluate((h) => h.scrollIntoView());
        await wait(page, 300);
      };
      await go(0);
      await shot("01-0-subgroups");
      await go(12);
      await shot("02-12-subgroups");
      await go(300);
      await shot("03-300-subgroups");
      // 12: one subgroup opened, "Aynı mı?" asked about two legal forms.
      await go(12);
      await page.locator("[data-subgroups=B] [data-row]").nth(2).click();
      await wait(page, 500);
      await page.getByRole("button", { name: "Aynı mı?" }).click();
      await wait(page, 400);
      await page.getByText(/^Örnek Liman 2 A\.Ş\. ·/).click();
      await wait(page, 500);
      await page.locator("[data-same]").scrollIntoViewIfNeeded();
      await shot("04-12-same-asked");
      // The candidates under the line, unfolded.
      await go(12);
      await page.getByRole("button", { name: /40 aday/ }).click();
      await wait(page, 600);
      await shot("05-12-candidates");
      // The line raised to 3: fewer subgroups at once, "Değişti" and "Geri al: 2".
      await go(12);
      count = 3;
      line = { value: 3, house: 2, own: true };
      await page.locator("[data-subgroup-line]").scrollIntoViewIfNeeded();
      await page.getByRole("button", { name: /2 bilgi ya da bağ/ }).click();
      await wait(page, 300);
      await page.getByText("3 bilgi ya da bağ", { exact: true }).click();
      await wait(page, 1200);
      await page.locator("[data-subgroup-line]").evaluate((h) => h.scrollIntoView());
      await shot("06-line-3");
      await page.close();
    }
  } finally {
    await browser.close();
    await server.close();
  }
  console.log(`pictures in ${shots}`);
}

await run();
