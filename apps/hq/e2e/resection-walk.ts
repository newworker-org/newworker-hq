// Pictures of Alan önizleme (task S3.3): the draft with its price, the waiting, 0, 12 and 4,000 moves, a refusal
// over the cap, and the applied line, at 1536 × 864 and 2570 × 1300. Each picture is the preview's own part, not the
// whole page. Every /api call is answered here from made-up "Örnek" data; it reads no real data and checks nothing.
//
//   pnpm --filter @hq/app exec tsx e2e/resection-walk.ts --shots <dir>

import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { type BrainCard, brainSectionsReply } from "@hq/contracts";
import { chromium, type Page } from "playwright-core";
import { createServer } from "vite";
import * as sample from "../src/test/fixtures.js";
import {
  appliedSet,
  DRAFT_ID,
  draftSet,
  FOUR_THOUSAND,
  readySet,
  runningSet,
  TWELVE,
  WITH_GROUP,
} from "../src/test/resection-fixtures.js";
import { findChromium } from "./bench-chromium.js";

const here = import.meta.dirname;
const SLUG = "ornek-danismanlik";
const customer = {
  ...(sample.brains[2] as BrainCard),
  state: "customer",
  phase: "P4",
} as BrainCard;
const KIND = [
  ["I", "Kimlik", "data-2", false],
  ["B", "Pazar", "data-3", false],
  ["D", "Operasyon", "data-1", false],
  ["N", "Ağ", "data-5", false],
  ["P", "İnsanlar", "data-4", false],
  ["Y", "Para ve kurallar", "data-6", false],
  ["H", "Sorunlar", "grey-4", true],
  ["F", "Uygunluk", "grey-5", true],
] as const;
const sections = brainSectionsReply.parse({
  sections_version: 1,
  sections: KIND.map(([code, name, color, us_only], i) => ({
    code,
    pos: i + 1,
    us_only,
    name,
    color,
    definition: `Örnek tanım ${code}: bu alana ne girer, iki satırda.`,
    default: { name, color, definition: `Örnek tanım ${code}.` },
    own: { name: false, color: false, definition: false },
  })),
});

type Mode =
  | "draft"
  | "running"
  | "ready0"
  | "ready12"
  | "ready4000"
  | "overcap"
  | "applied"
  | "ours";
let mode: Mode = "draft";
// One Brain a picture: its size is the same in the draft, the run and the result.
const sizeOf = (m: Mode) => (m === "ready4000" ? "big" : m === "overcap" ? "mid" : "small");
const shown = () =>
  mode === "draft"
    ? draftSet()
    : mode === "overcap"
      ? draftSet("mid")
      : mode === "running"
        ? runningSet()
        : mode === "ready0"
          ? readySet([])
          : mode === "ready12"
            ? readySet(TWELVE)
            : mode === "ours"
              ? readySet(WITH_GROUP)
              : mode === "applied"
                ? readySet(TWELVE, "small", { state: "applied" })
                : readySet(FOUR_THOUSAND, sizeOf(mode));

function reply(url: URL, method: string): { status: number; body: unknown } {
  const p = url.pathname;
  const ok = (body: unknown, status = 200) => ({ status, body });
  const base = `/api/brains/${SLUG}`;
  if (p === "/api/me") return ok(sample.me);
  if (p === "/api/month") return ok(sample.month);
  if (p === "/api/brains") return ok({ brains: sample.brains });
  if (p === base) return ok({ ...sample.brain, brain: customer });
  if (p === `${base}/sections`) return ok(sections);
  if (p === `${base}/package`)
    return ok({ package: null, storage_bytes: 50_000_000_000, month: "2026-12-01", lifts: [] });
  if (p === `${base}/storage`)
    return ok({ used_bytes: 0, allowance_bytes: 50_000_000_000, level: "ok" });
  if (p.startsWith("/api/live")) return ok({ steps: [], cursor: "1", reset: false });
  if (p === `${base}/resections` && method === "POST") return ok({ resection: draftSet() }, 201);
  if (p === `${base}/resections/${DRAFT_ID}/preview`)
    return mode === "overcap"
      ? ok({ error: "over_cap", cap_usd: 2, resection: draftSet("mid") }, 409)
      : ok({ resection: runningSet() }, 202);
  if (p === `${base}/resections/${DRAFT_ID}/apply`) return ok({ resection: appliedSet() });
  if (p === `${base}/resections/${DRAFT_ID}`) return ok({ resection: shown() });
  return { status: 404, body: { error: "not_found" } };
}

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
          const { status, body } = reply(new URL(route.request().url()), route.request().method());
          await route.fulfill({
            status,
            contentType: "application/json",
            body: JSON.stringify(body),
          });
        },
      );
      page.on("pageerror", (e) => console.log(`page error: ${e.message}`));
      const wait = (ms: number) => page.waitForTimeout(ms);
      const panel = (p: Page) => p.getByRole("region", { name: "Alan önizleme" });
      const shot = async (name: string) => {
        // The part itself: the page is made tall for a moment, so the part is not cut by the window's edge.
        await page.setViewportSize({ width, height: 3400 });
        await wait(300);
        await panel(page).screenshot({ path: join(shots, `s33-${name}-${width}.png`) });
        await page.setViewportSize({ width, height });
      };
      // Open Ayarlar, write a new definition for D, make the draft.
      const draft = async (m: Mode) => {
        mode = m;
        await page.goto(`${base}/brains/${SLUG}/settings`);
        await page.getByRole("button", { name: /^D\s*Operasyon/ }).click();
        const def = page.getByRole("textbox", { name: "Tanım" });
        await def.fill("Örnek yeni tanım: yalnız teslimat ve depo işleri.");
        await page.getByRole("button", { name: "Kaydet", exact: true }).click();
        await panel(page).waitFor();
        await wait(700);
      };
      const preview = async (m: Mode) => {
        mode = m;
        await page.getByRole("button", { name: "Önizle", exact: true }).click();
        await wait(300);
      };
      // The whole screen: where the preview sits in Alanlar, and the page behind it.
      const full = async (name: string) => {
        await panel(page).evaluate((el) => {
          el.scrollIntoView({ block: "start" });
          let up = el.parentElement;
          while (up && up.scrollHeight <= up.clientHeight) up = up.parentElement;
          up?.scrollBy(0, -160);
        });
        await wait(300);
        await page.screenshot({ path: join(shots, `s33-${name}-${width}.png`) });
      };
      const open = async () => {
        await panel(page)
          .getByRole("button", { name: /^D\s*Operasyon/ })
          .click();
        await wait(500);
      };

      await draft("draft");
      await shot("01-draft-price");
      await full("01-draft-price-full-screen");
      // The waiting: the run is going; the screen asks again every 3 s.
      await preview("running");
      await wait(500);
      await shot("02-waiting");
      for (const [m, name] of [
        ["ready0", "03-0-moves"],
        ["ready12", "04-12-moves"],
        ["ready4000", "05-4000-moves"],
      ] as const) {
        await draft("draft");
        await preview("running");
        mode = m;
        await wait(3600);
        if (m !== "ready0") await open();
        await shot(name);
        if (m === "ready12") await full("04-12-moves-full-screen");
      }
      // Over the cap: the new price, and nothing started.
      await draft("overcap");
      await page.getByRole("button", { name: "Önizle", exact: true }).click();
      await wait(900);
      await shot("06-error-over-cap");
      // Moves out of H or F: their own group, unticked.
      await draft("draft");
      await preview("running");
      mode = "ours";
      await wait(3600);
      await shot("08-out-of-ours-unticked");
      // The same set with the box ticked: the table's counts grow by the group's four.
      await panel(page).getByRole("checkbox").click();
      await wait(400);
      await shot("09-out-of-ours-ticked");
      // Uygula: one line in Geçmiş, Geri al.
      await draft("draft");
      await preview("running");
      mode = "ready12";
      await wait(3600);
      mode = "applied";
      await page.getByRole("button", { name: "Uygula" }).click();
      await wait(900);
      await shot("07-applied");
      await page.close();
    }
  } finally {
    await browser.close();
    await server.close();
  }
  console.log(`pictures in ${shots}`);
}

await run();
