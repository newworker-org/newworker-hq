// The live look: a robot opens a few pages of the live HQ, as a read-only person, and keeps a
// picture of each. Run by .github/workflows/live-look.yml (docs/deploy.md, "The robot").
//
//   HQ_URL                    default https://hq.newworker.site
//   CF_ACCESS_CLIENT_ID       the Cloudflare Access service token (both, or it stops)
//   CF_ACCESS_CLIENT_SECRET
//   LOOK_PATHS                comma list of pages, default /today,/brains
//   LOOK_BRAINS               "all" (also opens /brains/<slug> of every Brain) or "none"; default all
//   OUT                       the folder for the pictures (01.png, 02.png, ...) and report.json
//
// This repository is public and so are its logs. So the screen gets COUNTS only: never a slug, a
// Brain's name or any text of a page. The pictures are numbered, and report.json (which does hold
// paths) is sealed before it leaves the machine (scripts/live-look-seal.sh).
//
// It only reads: any request to the HQ that is not a GET or a HEAD is stopped. The two Access
// headers go to the HQ's own origin and nowhere else; a redirect to another origin is a failure.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import {
  brainSlugs,
  leavesTheHq,
  originOf,
  parsePaths,
  pictureName,
  planRequest,
  withAccessHeaders,
  withoutAccessHeaders,
} from "./lib/live-look.js";

type PageReport = {
  path: string;
  status: number | null;
  consoleErrors: string[];
  failedApi: { method: string; path: string; status: number }[];
  leftTheHq: boolean;
};

const hqUrl = (process.env.HQ_URL?.trim() || "https://hq.newworker.site").replace(/\/+$/, "");
const clientId = process.env.CF_ACCESS_CLIENT_ID?.trim() ?? "";
const clientSecret = process.env.CF_ACCESS_CLIENT_SECRET?.trim() ?? "";
const out = process.env.OUT?.trim() || "live-look-out";
const brainsMode = (process.env.LOOK_BRAINS?.trim() || "all").toLowerCase();

function stop(message: string): never {
  console.error(message);
  process.exit(2);
}

const hq = originOf(hqUrl);
if (!hq) stop("HQ_URL is not an address.");
const localHost = /^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(hq);
if (!hq.startsWith("https://") && !localHost) {
  stop("HQ_URL must start with https:// (the token never goes over plain http).");
}
if (!clientId || !clientSecret)
  stop("CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET must be set.");
if (brainsMode !== "all" && brainsMode !== "none") stop('LOOK_BRAINS is "all" or "none".');
let paths: string[];
try {
  paths = parsePaths(process.env.LOOK_PATHS?.trim() || "/today,/brains");
} catch (cause) {
  stop(cause instanceof Error ? cause.message : "LOOK_PATHS is not a list of paths.");
}
const hqOrigin: string = hq;

mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
try {
  const context = await browser.newContext({
    viewport: { width: 1536, height: 864 },
    deviceScaleFactor: 1,
    // A service worker's requests would pass by the route below, and so by its rules.
    serviceWorkers: "block",
  });
  let current: PageReport | null = null;

  await context.route("**/*", async (route) => {
    const request = route.request();
    const plan = planRequest(
      hqOrigin,
      request.url(),
      request.method(),
      request.isNavigationRequest() && request.frame().parentFrame() === null,
    );
    if (plan === "abort") {
      if (current && originOf(request.url()) !== hqOrigin) current.leftTheHq = true;
      return route.abort();
    }
    const headers = request.headers();
    if (plan === "with-headers") {
      // Fetched here with no redirect followed, and handed to the page as it came: route.continue would send the
      // token's headers on every hop of a redirect too, also to another origin. The browser follows a 3xx itself,
      // so each new hop comes through this route again and is judged by its own address.
      try {
        const response = await route.fetch({
          headers: withAccessHeaders(headers, clientId, clientSecret),
          maxRedirects: 0,
        });
        return await route.fulfill({ response });
      } catch {
        // Nothing of the error is printed: Playwright's call log can hold the request's headers.
        return route.abort().catch(() => undefined);
      }
    }
    // Not the HQ: it never sees the token.
    return route.continue({ headers: withoutAccessHeaders(headers) });
  });

  // The Brain list is read with the same rules (headers only to the HQ, no redirect followed).
  let slugs: string[] = [];
  if (brainsMode === "all") {
    try {
      const reply = await context.request.get(`${hqOrigin}/api/brains`, {
        headers: { "CF-Access-Client-Id": clientId, "CF-Access-Client-Secret": clientSecret },
        maxRedirects: 0,
        failOnStatusCode: false,
      });
      slugs = reply.status() === 200 ? brainSlugs(await reply.json().catch(() => null)) : [];
    } catch {
      // Nothing of the error is printed: Playwright's call log can hold the request's headers.
      console.log("The Brain list could not be read.");
    }
  }

  const targets = [...paths, ...slugs.map((slug) => `/brains/${slug}`)];
  const reports: PageReport[] = [];
  const page = await context.newPage();
  page.on("console", (message) => {
    if (message.type() === "error" && current)
      current.consoleErrors.push(message.text().slice(0, 300));
  });
  page.on("pageerror", (error) => {
    current?.consoleErrors.push(String(error.message).slice(0, 300));
  });
  page.on("response", (response) => {
    if (!current) return;
    const request = response.request();
    const url = new URL(request.url());
    if (leavesTheHq(hqOrigin, request.url(), response.status(), response.headers().location)) {
      current.leftTheHq = true;
    }
    if (url.origin === hqOrigin && url.pathname.startsWith("/api/") && response.status() >= 400) {
      current.failedApi.push({
        method: request.method(),
        path: url.pathname,
        status: response.status(),
      });
    }
  });
  page.on("requestfailed", (request) => {
    if (!current) return;
    const url = new URL(request.url());
    if (url.origin === hqOrigin && url.pathname.startsWith("/api/")) {
      current.failedApi.push({ method: request.method(), path: url.pathname, status: 0 });
    }
  });

  for (const [index, path] of targets.entries()) {
    const report: PageReport = {
      path,
      status: null,
      consoleErrors: [],
      failedApi: [],
      leftTheHq: false,
    };
    current = report;
    try {
      const response = await page.goto(`${hqOrigin}${path}`, { waitUntil: "load", timeout: 45000 });
      report.status = response?.status() ?? null;
      // A page that keeps a stream open never goes idle: after 15 s it is looked at as it is.
      await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(3000);
      if (originOf(page.url()) !== hqOrigin) report.leftTheHq = true;
      await page.screenshot({ path: join(out, pictureName(index)) });
    } catch {
      // The reason may hold the address: it goes nowhere. The count is what counts.
      report.consoleErrors.push("the page could not be opened or pictured");
    }
    current = null;
    reports.push(report);
  }

  writeFileSync(join(out, "report.json"), JSON.stringify({ pages: reports }, null, 2));

  // Counts only.
  console.log(`pages opened: ${reports.length}`);
  let failures = 0;
  reports.forEach((r, i) => {
    const n =
      r.consoleErrors.length +
      r.failedApi.length +
      (r.leftTheHq ? 1 : 0) +
      (r.status === null || r.status >= 400 ? 1 : 0);
    failures += n;
    console.log(
      `page ${String(i + 1).padStart(2, "0")}: status ${r.status ?? "none"}, console errors ${r.consoleErrors.length}, failed api ${r.failedApi.length}, left the HQ ${r.leftTheHq ? "yes" : "no"}`,
    );
  });
  process.exitCode = failures > 0 ? 1 : 0;
  if (reports.some((r) => r.leftTheHq)) process.exitCode = 3;
} finally {
  await browser.close();
}
