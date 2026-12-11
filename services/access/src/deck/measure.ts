// Node only: the one Chromium launcher of the service (P.3: the report's PDF prints through it too). It prints the
// deck in a headless Chromium (Playwright) and measures every slot's box.
// A slot is any element marked data-slot="<name>". It overflows when its content is taller or
// wider than its box (scrollHeight, scrollWidth), which is what a reader would see as text
// running over or being cut. Fixed words are marked data-fixed and measured the same way: a kit
// whose own words overflow is broken, not the slot.

import type { Browser } from "playwright-core";
import { PAGE_H, PAGE_W } from "./css.js";

export type Issue = {
  page: number;
  slot: string;
  kind: "too-wide" | "too-tall" | "outside-page";
  /** The box the text has, in page pixels. */
  box: { width: number; height: number };
  /** What the text needs. */
  needs: { width: number; height: number };
  chars: number;
  text: string;
};

export type Measure = { ok: boolean; slots: number; issues: Issue[]; fixedIssues: Issue[] };

/** Runs in the page. Plain JS so it can be sent to the browser as text. */
const MEASURE = `(() => {
  const out = { slots: 0, issues: [], fixedIssues: [] };
  for (const el of document.querySelectorAll("[data-slot],[data-fixed]")) {
    const slot = el.getAttribute("data-slot");
    const page = Number(el.closest("[data-page]")?.getAttribute("data-page") ?? 0);
    const pageRect = el.closest("[data-page]").getBoundingClientRect();
    if (slot) out.slots += 1;
    const w = el.clientWidth, h = el.clientHeight;
    const sw = el.scrollWidth, sh = el.scrollHeight;
    const r = el.getBoundingClientRect();
    const range = document.createRange(); range.selectNodeContents(el);
    const rr = range.getBoundingClientRect();
    const kinds = [];
    if (sw > w + 1) kinds.push("too-wide");
    if (sh > h + 1) kinds.push("too-tall");
    if (rr.width > 0 && (rr.right > pageRect.right + 0.5 || rr.left < pageRect.left - 0.5 || rr.bottom > pageRect.bottom + 0.5)) kinds.push("outside-page");
    for (const kind of kinds) {
      const text = (el.textContent ?? "").trim();
      (slot ? out.issues : out.fixedIssues).push({
        page, slot: slot ?? "fixed:" + text.slice(0, 30), kind,
        box: { width: Math.round(w), height: Math.round(h) },
        needs: { width: Math.round(Math.max(sw, rr.width)), height: Math.round(Math.max(sh, rr.height)) },
        chars: text.length, text,
      });
    }
  }
  return out;
})()`;

/**
 * The one launcher: a headless Chromium for the length of `use`, closed after it however it ends. HQ_CHROMIUM names
 * the browser where it is not at Playwright's own path (the worker loop's image: /usr/bin/chromium).
 */
export async function withChromium<T>(use: (browser: Browser) => Promise<T>): Promise<T> {
  const executablePath = process.env.HQ_CHROMIUM || undefined;
  // Loaded on first use: the worker loop starts, and runs every other job, without it.
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch(
    executablePath
      ? // The image's Chromium: no sandbox (see infra/work/Dockerfile), and /dev/shm is small in a container.
        { executablePath, args: ["--no-sandbox", "--disable-dev-shm-usage"] }
      : {},
  );
  try {
    return await use(browser);
  } finally {
    await browser.close();
  }
}

/**
 * The PDF of a page that sets its own @page size (the report's: A4), with `footer` at the foot of every page. Past
 * `limitMs` the browser is closed, so a print that hangs leaves no Chromium behind, and the print fails.
 */
export async function printPdf(
  html: string,
  footer?: string,
  limitMs?: number,
): Promise<Uint8Array> {
  return withChromium(async (browser) => {
    const timer =
      limitMs === undefined
        ? undefined
        : setTimeout(() => void browser.close().catch(() => {}), limitMs);
    try {
      // Chromium fills the footer's page numbers with its own script, so scripts stay on in the browser. The report's
      // page itself runs none and asks for nothing: its own policy (report-page.ts) allows no script and no address.
      const page = await browser.newPage();
      await page.setContent(html, {
        waitUntil: "load",
        ...(limitMs === undefined ? {} : { timeout: limitMs }),
      });
      await page.evaluate("document.fonts.ready");
      return new Uint8Array(
        await page.pdf({
          preferCSSPageSize: true,
          printBackground: true,
          ...(footer === undefined
            ? {}
            : {
                displayHeaderFooter: true,
                headerTemplate: "<span></span>",
                footerTemplate: footer,
              }),
        }),
      );
    } finally {
      clearTimeout(timer);
    }
  });
}

export async function measureHtml(html: string): Promise<Measure> {
  return withChromium(async (browser) => {
    const page = await browser.newPage({ viewport: { width: PAGE_W, height: PAGE_H } });
    await page.setContent(html, { waitUntil: "load" });
    await page.evaluate("document.fonts.ready");
    const r = (await page.evaluate(MEASURE)) as Omit<Measure, "ok">;
    return { ...r, ok: r.issues.length === 0 && r.fixedIssues.length === 0 };
  });
}

export type Preview = { pdf: Uint8Array; pngs: Uint8Array[] };

/** The PDF as Chromium prints it, and one PNG of each page at 1280 x 720. */
export async function printHtml(html: string): Promise<Preview> {
  return withChromium(async (browser) => {
    const page = await browser.newPage({ viewport: { width: PAGE_W, height: PAGE_H } });
    await page.setContent(html, { waitUntil: "load" });
    await page.evaluate("document.fonts.ready");
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
    const pngs: Uint8Array[] = [];
    const pages = await page.locator(".page").all();
    for (const p of pages) pngs.push(await p.screenshot({ type: "png" }));
    return { pdf, pngs };
  });
}
