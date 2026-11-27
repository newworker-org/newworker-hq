// Takes real screenshots of the built HQ, at the desk and on the phone.
// It serves apps/hq/dist itself and answers /api from the invented replies the tests use.
// Not part of the build. Playwright comes from the machine, not from package.json.
//
//   pnpm --filter @hq/app build && node apps/hq/scripts/shots.ts <folder for the pictures>

import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { extname, join } from "node:path";
import * as sample from "../src/test/fixtures.ts";

const out = process.argv[2];
if (!out) throw new Error("Say where the pictures go: node apps/hq/scripts/shots.ts <folder>");
const dist = join(import.meta.dirname, "..", "dist");
const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
};

// A name long enough to show that nothing is cut on the phone.
const long = {
  ...sample.created,
  id: sample.created.id.replace(/.$/, "9"),
  slug: "ornek-uzun",
  name: "Örnek Uluslararası Danışmanlık Mühendislik ve Taahhüt Anonim Şirketi",
  state: "prospect" as const,
};

/** Who /api/me says is there: a person, or one of the refusals, or nothing at all. */
let door: "open" | "not_signed_in" | "not_on_the_list" | "dead" = "open";
/** New Brain works once. After that the name is taken. */
let made = false;

function api(method: string, path: string): [number, unknown?] {
  if (door === "dead") return [502, "Bad gateway"];
  if (door !== "open") return [door === "not_signed_in" ? 401 : 403, { error: door }];
  const call = `${method} ${path}`;
  if (call === "GET /api/me") return [200, sample.me];
  if (call === "GET /api/brains") {
    return [200, { brains: [...sample.brains, long, ...(made ? [sample.created] : [])] }];
  }
  if (call === "GET /api/brains/ornek-danismanlik") return [200, sample.brain];
  if (call === "GET /api/brains/ornek-uzun") return [200, { ...sample.brain, brain: long }];
  if (call === "GET /api/brains/ornek-sigorta" && made) {
    return [200, { ...sample.brain, brain: sample.created }];
  }
  if (call === "POST /api/brains") {
    if (made) return [409, { error: "slug_taken" }];
    made = true;
    return [201, { brain: sample.created }];
  }
  if (call === "POST /api/sign-out") return [200, { next: null }];
  if (call === "GET /api/month") return [200, sample.month];
  // Live asks again every second with its cursor: the same steps come back, and are shown once.
  if (call === "GET /api/live") return [200, { steps: sample.steps, cursor: "3" }];
  return [404, { error: "not_found" }];
}

const server = createServer(async (req, res) => {
  const path = new URL(req.url ?? "/", "http://localhost").pathname;
  if (path.startsWith("/api/")) {
    const [status, body] = api(req.method ?? "GET", path);
    res.writeHead(status, { "content-type": "application/json" });
    res.end(body === undefined ? undefined : JSON.stringify(body));
    return;
  }
  const file = extname(path) ? join(dist, path) : join(dist, "index.html");
  try {
    const bytes = await readFile(file);
    res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" });
    res.end(bytes);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
const address = server.address();
const base = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;

const { chromium } = createRequire(import.meta.url)("playwright");
const browser = await chromium.launch();
const problems: string[] = [];

for (const [size, width, height] of [
  ["desk", 1440, 900],
  ["phone", 360, 740],
] as const) {
  made = false;
  const page = await browser.newPage({ viewport: { width, height } });
  page.on("request", (request: { url(): string }) => {
    if (!request.url().startsWith(base)) problems.push(`${size}: asked ${request.url()}`);
  });
  page.on("pageerror", (error: Error) => problems.push(`${size}: ${error.message}`));
  const expect = async (what: string, wanted: string, read: () => unknown) => {
    const got = await page.evaluate(read);
    if (got !== wanted) problems.push(`${size}/${what}: wanted "${wanted}", got "${got}"`);
  };

  const shot = async (name: string) => {
    await page.evaluate(() => document.fonts.ready);
    const wide = await page.evaluate(() =>
      [document.documentElement, document.querySelector("main")].some(
        (box) => box !== null && box.scrollWidth > box.clientWidth,
      ),
    );
    if (wide) problems.push(`${size}/${name}: scrolls sideways`);
    await page.screenshot({ path: join(out, `${size}-${name}.png`) });
  };
  const go = async (path: string, name: string, state: typeof door = "open") => {
    door = state;
    await page.goto(base + path, { waitUntil: "networkidle" });
    await shot(name);
  };
  const fillNewBrain = async () => {
    await page.getByRole("button", { name: "NEW BRAIN" }).click();
    await page.getByRole("textbox", { name: "NAME" }).fill(sample.created.name);
  };

  await go("/", "home");
  await go("/brains", "brains");
  await expect("brains", "Brains · HQ", () => document.title);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await shot("focus");
  await page.getByRole("button", { name: sample.me.person.name }).click();
  await shot("menu");
  const covered = await page.evaluate(() => {
    const box = (el: Element | null | undefined) => el?.getBoundingClientRect();
    const menu = box(document.querySelector('[role="menu"]'));
    const action = box(
      Array.from(document.querySelectorAll("button")).find((b) => b.textContent === "NEW BRAIN"),
    );
    return !menu || !action || (menu.bottom > action.top && menu.right > action.left);
  });
  if (covered) problems.push(`${size}/menu: the menu covers NEW BRAIN`);
  await page.keyboard.press("Escape");

  // New Brain works once, and the new Brain opens with the focus on its name.
  await fillNewBrain();
  await shot("new-brain");
  await page.getByRole("button", { name: "Create" }).click();
  await page.waitForURL("**/brains/ornek-sigorta");
  await page.getByRole("heading", { level: 1, name: sample.created.name }).waitFor();
  await expect("created", sample.created.name, () => document.activeElement?.textContent);
  await expect("created", `${sample.created.name} · HQ`, () => document.title);
  await shot("created");
  // The second time the name is taken.
  await page.getByRole("link", { name: "BRAINS" }).click();
  await expect("back to brains", "Brains", () => document.activeElement?.textContent);
  await fillNewBrain();
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByRole("alert").waitFor();
  await shot("new-brain-taken");

  await go("/brains/ornek-danismanlik", "brain");
  await go("/brains/ornek-danismanlik/report", "brain-report");
  await go("/brains/ornek-uzun", "brain-long-name");
  await go("/brains/ornek-yok", "not-found");
  for (const place of ["live", "agents", "queue", "rules"]) await go(`/${place}`, place);
  await go("/", "sign-in", "not_signed_in");
  await go("/", "not-on-the-list", "not_on_the_list");
  await go("/", "no-answer", "dead");
  await page.close();
}

await browser.close();
server.close();
console.log(
  problems.length
    ? problems.join("\n")
    : "No problems: nothing scrolls sideways, no request left the page's own address, the menu covers nothing.",
);
process.exitCode = problems.length ? 1 : 0;
