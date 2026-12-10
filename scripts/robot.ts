// pnpm robot  -  the robot (task 3.2). It opens every real page of the HQ at two widths, saves a
// picture of each, and fails with a plain list when something is wrong:
//   - a page shows an error state, throws an uncaught error, or the API answers 5xx
//   - the top bar's content does not span the bar (its left, middle and right zones)
//   - anything is drawn under the strip at the bottom of the frame
//   - the worker loop wrote no beat in the last ten minutes, in working hours
//
// It only READS. Every request that is not GET or HEAD is stopped before it leaves the browser,
// and it never clicks anything. It never touches a Brain's rows except through the HQ's own
// read-only API, as the person the service token stands for.
//
// Settings, all from the environment (.env.example):
//   HQ_ROBOT_BASE_URL              default https://hq.newworker.site (staging, or http://localhost:8787)
//   HQ_ROBOT_ACCESS_CLIENT_ID      the Cloudflare Access service token's id
//   HQ_ROBOT_ACCESS_CLIENT_SECRET  and its secret. Both or none. None is for a laptop with DEV_SIGN_IN_EMAIL.
//   HQ_ROBOT_OUT                   where the pictures go, default robot-out/
// The two token values go as the headers CF-Access-Client-Id and CF-Access-Client-Secret, and
// only to the HQ's own address, never to another host. Nothing prints them.

import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { type APIRequestContext, type BrowserContext, chromium, type Page } from "playwright";
import {
  type Box,
  barProblems,
  beatCheck,
  type Check,
  type Drawn,
  errorSigns,
  fillRoute,
  isPage,
  type PageResult,
  type ParamName,
  paramsOf,
  pictureName,
  report,
  routePatterns,
  underStrip,
  WIDTHS,
  type Zone,
} from "./lib/robot.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

class RobotError extends Error {
  override name = "RobotError";
}

/** The page's own measuring, run inside the browser. Plain text, so no build step rewrites it. */
const MEASURE = `(() => {
  const content = (el) => {
    const tag = el.tagName.toLowerCase();
    if (["svg", "img", "canvas", "input", "select", "textarea", "video"].includes(tag)) return true;
    for (const n of el.childNodes) if (n.nodeType === 3 && n.textContent.trim() !== "") return true;
    return false;
  };
  // The box a person can see: clipped by every ancestor that hides what overflows, and nothing
  // when the element or an ancestor is not drawn at all.
  const seen = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    let x1 = r.left, y1 = r.top, x2 = r.right, y2 = r.bottom;
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) === 0) return null;
      if (e !== el && (s.overflowX !== "visible" || s.overflowY !== "visible")) {
        const p = e.getBoundingClientRect();
        if (s.overflowX !== "visible") { x1 = Math.max(x1, p.left); x2 = Math.min(x2, p.right); }
        if (s.overflowY !== "visible") { y1 = Math.max(y1, p.top); y2 = Math.min(y2, p.bottom); }
      }
    }
    if (x2 - x1 <= 0 || y2 - y1 <= 0) return null;
    return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
  };
  const label = (el) => el.tagName.toLowerCase() + (typeof el.className === "string" && el.className.trim() ? "." + el.className.trim().split(/\\s+/)[0] : "");
  const boxesIn = (top) => [top, ...top.querySelectorAll("*")].filter(content).map(seen).filter(Boolean);
  const zone = (name) => document.querySelector('[data-robot-zone="' + name + '"]');
  const out = { bar: null, zones: null, strip: null, drawn: [], alerts: [], text: "" };

  const barEl = document.querySelector("header");
  const zl = zone("left"), zm = zone("middle"), zr = zone("right");
  if (barEl) out.bar = barEl.getBoundingClientRect().toJSON();
  out.zones = { left: zl ? boxesIn(zl) : [], middle: zm ? boxesIn(zm) : [], right: zr ? boxesIn(zr) : [], found: [!!zl, !!zm, !!zr] };

  const stripEl = zone("strip");
  if (stripEl) {
    out.strip = stripEl.getBoundingClientRect().toJSON();
    for (const el of document.body.querySelectorAll("*")) {
      if (stripEl.contains(el) || el.contains(stripEl) || !content(el)) continue;
      if (["script", "style", "noscript"].includes(el.tagName.toLowerCase())) continue;
      const box = seen(el);
      if (box) out.drawn.push({ label: label(el), box });
    }
  }

  for (const el of document.querySelectorAll('[role="alert"]')) if (seen(el)) out.alerts.push((el.textContent || "").trim());
  out.text = document.body.innerText || "";
  return out;
})()`;

type Measured = {
  bar: Box | null;
  zones: Record<Zone, Box[]> & { found: boolean[] };
  strip: Box | null;
  drawn: Drawn[];
  alerts: string[];
  text: string;
};

function settings() {
  const base = (process.env.HQ_ROBOT_BASE_URL?.trim() || "https://hq.newworker.site").replace(
    /\/+$/,
    "",
  );
  const id = process.env.HQ_ROBOT_ACCESS_CLIENT_ID?.trim() ?? "";
  const secret = process.env.HQ_ROBOT_ACCESS_CLIENT_SECRET?.trim() ?? "";
  if (Boolean(id) !== Boolean(secret)) {
    throw new RobotError(
      "Set both HQ_ROBOT_ACCESS_CLIENT_ID and HQ_ROBOT_ACCESS_CLIENT_SECRET, or neither.",
    );
  }
  const out = resolve(root, process.env.HQ_ROBOT_OUT?.trim() || "robot-out");
  const headers: Record<string, string> =
    id && secret ? { "CF-Access-Client-Id": id, "CF-Access-Client-Secret": secret } : {};
  return { base, origin: new URL(base).origin, headers, out };
}

/** A read of the HQ's API, as JSON, or null with the reason added to `problems`. */
async function read(
  request: APIRequestContext,
  base: string,
  headers: Record<string, string>,
  path: string,
  problems: string[],
): Promise<unknown> {
  // maxRedirects 0: the token headers never follow a redirect to another site.
  const response = await request.get(`${base}${path}`, {
    headers,
    failOnStatusCode: false,
    maxRedirects: 0,
  });
  if (!response.ok()) {
    const to = response.headers().location;
    problems.push(
      response.status() >= 300 && response.status() < 400 && to
        ? `GET ${path} sent away to ${hostOf(to, base)}`
        : `GET ${path} answered ${response.status()}`,
    );
    return null;
  }
  try {
    return await response.json();
  } catch {
    problems.push(`GET ${path} did not answer JSON`);
    return null;
  }
}

/** The host a redirect points to, and only the host: the rest of an address may hold data. */
function hostOf(location: string, base: string): string {
  try {
    return new URL(location, base).host;
  } catch {
    return "an address that is not valid";
  }
}

const asRecord = (v: unknown): Record<string, unknown> =>
  typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};
const asList = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map(asRecord) : []);
const text = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);

/** The ids the pages with a parameter need, read from the API's own read-only answers. */
async function readIds(
  request: APIRequestContext,
  base: string,
  headers: Record<string, string>,
  problems: string[],
): Promise<Partial<Record<ParamName, string>>> {
  const ids: Partial<Record<ParamName, string>> = {};
  const me = asRecord(await read(request, base, headers, "/api/me", problems));
  const slug = text(asRecord(me.own_brain).slug);
  if (!slug) return ids;
  ids.slug = slug;
  const map = asRecord(
    await read(request, base, headers, `/api/brains/${encodeURIComponent(slug)}/map`, problems),
  );
  const thing = asList(map.things)[0];
  if (thing) {
    ids.id = text(thing.id);
  }
  // A group's key is the one the groups call sends (api.md, "Groups"), not a thing's kind.
  const groups = asRecord(
    await read(request, base, headers, `/api/brains/${encodeURIComponent(slug)}/groups`, problems),
  );
  ids.key = text(asList(groups.groups)[0]?.key);
  const batches = asRecord(
    await read(request, base, headers, `/api/brains/${encodeURIComponent(slug)}/batches`, problems),
  );
  ids.batch = text(asList(batches.batches)[0]?.id);
  return ids;
}

async function openPage(
  context: BrowserContext,
  url: string,
  file: string,
  size: { width: number; height: number },
  origin: string,
  drainSentAway: () => string[],
): Promise<string[]> {
  const failures: string[] = [];
  const page: Page = await context.newPage();
  await page.setViewportSize(size);
  page.on("pageerror", (error) =>
    failures.push(`uncaught page error: ${error.message.slice(0, 160)}`),
  );
  page.on("response", (response) => {
    const u = new URL(response.url());
    if (u.origin === origin && u.pathname.startsWith("/api/") && response.status() >= 500) {
      failures.push(`${response.request().method()} ${u.pathname} answered ${response.status()}`);
    }
  });
  try {
    await page.goto(url, { waitUntil: "load", timeout: 30_000 });
    const frame = await page
      .waitForSelector("header", { timeout: 15_000 })
      .then(() => true)
      .catch(() => false);
    // Pages say "Yükleniyor" after 400 ms and the strip asks every second: give both time.
    await page.waitForTimeout(2500);
    await page.screenshot({ path: file });
    if (!frame) {
      failures.push(
        "no frame: the page shows the sign-in screen or nothing (is the sign-in working?)",
      );
      return failures;
    }
    const m = (await page.evaluate(MEASURE)) as Measured;
    failures.push(...errorSigns(m.text, m.alerts));
    if (m.bar === null || m.zones.found.includes(false)) {
      failures.push("the top bar or one of its zones (data-robot-zone) was not found");
    } else {
      failures.push(...barProblems(m.bar, m.zones));
    }
    if (m.strip === null) {
      failures.push("the strip at the bottom (data-robot-zone=strip) was not found");
    } else {
      for (const d of underStrip(m.strip, m.drawn).slice(0, 8)) {
        failures.push(
          `${d.label} is drawn under the strip (${Math.round(d.box.height)} px tall, at y ${Math.round(d.box.y)})`,
        );
      }
    }
    failures.push(...drainSentAway().map((host) => `the page was sent away to ${host}`));
  } catch (cause) {
    failures.push(`could not open the page: ${String(cause).split("\n")[0]}`);
  } finally {
    await page.close();
  }
  return failures;
}

async function main(): Promise<number> {
  const { base, origin, headers, out } = settings();
  mkdirSync(out, { recursive: true });
  const source = readFileSync(join(root, "apps/hq/src/router.tsx"), "utf8");
  const patterns = routePatterns(source).filter(isPage);

  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ baseURL: base });
    // esbuild may wrap functions with a helper called __name: give the page one.
    await context.addInitScript("window.__name = (f) => f;");
    // The token goes only to the HQ's own address, and a redirect is never followed with it: the
    // answer is fetched here with no redirects, the headers are added only on this origin, and
    // the browser follows any redirect itself, without them. A redirect of a page to another
    // address is a failure, named by its host only. Anything that would write is stopped here.
    const stopped: string[] = [];
    let sentAway: string[] = [];
    await context.route("**/*", async (route) => {
      const req = route.request();
      if (new URL(req.url()).origin !== origin) return route.continue();
      if (req.method() !== "GET" && req.method() !== "HEAD") {
        stopped.push(`${req.method()} ${new URL(req.url()).pathname}`);
        return route.abort();
      }
      const response = await route.fetch({
        headers: { ...req.headers(), ...headers },
        maxRedirects: 0,
      });
      const to = response.headers().location;
      if (
        req.resourceType() === "document" &&
        response.status() >= 300 &&
        response.status() < 400
      ) {
        sentAway.push(to ? hostOf(to, base) : "an unknown address");
      }
      return route.fulfill({ response });
    });

    const results: PageResult[] = [];
    const idProblems: string[] = [];
    const ids = await readIds(context.request, base, headers, idProblems);
    if (idProblems.length > 0) {
      results.push({ name: "reading the ids the pages need", failures: idProblems });
    }

    for (const pattern of patterns) {
      const path = fillRoute(pattern, ids);
      for (const size of WIDTHS) {
        const name = `${pattern} at ${size.width}`;
        if (path === null) {
          const need = paramsOf(pattern).filter((p) => !ids[p as ParamName]);
          results.push({
            name,
            failures: [],
            note: `skipped: no id could be read for ${need.join(", ")}`,
          });
          continue;
        }
        const file = join(out, pictureName(pattern, size.width));
        const failures = await openPage(context, `${base}${path}`, file, size, origin, () => {
          const hosts = sentAway;
          sentAway = [];
          return hosts;
        });
        results.push({ name, failures });
      }
    }
    if (stopped.length > 0) {
      results.push({
        name: "read-only rule",
        failures: [...new Set(stopped)].map((s) => `the page tried ${s}, which was stopped`),
      });
    }

    const beat = await beatOf(context.request, base, headers);
    const { text: lines, failed } = report(results, beat);
    console.log(lines);
    console.log(`\nPictures: ${out}`);
    return failed ? 1 : 0;
  } finally {
    await browser.close();
  }
}

/** The newest step of the worker loop, read through GET /api/live, judged by the beat rule. */
async function beatOf(
  request: APIRequestContext,
  base: string,
  headers: Record<string, string>,
): Promise<Check> {
  const problems: string[] = [];
  const live = asRecord(await read(request, base, headers, "/api/live", problems));
  const first = problems[0];
  if (first) return { status: "failed", message: `could not read the beat: ${first}` };
  const times = asList(live.steps)
    .map((s) => Date.parse(String(s.at)))
    .filter((t) => Number.isFinite(t));
  return beatCheck(new Date(), times.length > 0 ? new Date(Math.max(...times)) : null);
}

main().then(
  (code) => process.exit(code),
  (cause: unknown) => {
    console.error(cause instanceof Error ? cause.message : String(cause));
    process.exit(2);
  },
);
