// Pictures of Alt gruplar in Ayarlar, Alanlar (task S6.1): the Pazar section unfolded with 0, 12 and 300 subgroups,
// "Aynı mı?" asked about one name with two legal forms, the candidates under the line, the line raised to 3, and the
// result of each act (Aynı, its Geçmiş line, Alt grup yap, a rename), at 1536 × 864
// and 2570 × 1300. Every /api call is answered here from made-up "Örnek" replies (src/test/fixtures-subgroups.ts); it
// reads no real data and checks nothing.
//
//   pnpm --filter @hq/app exec tsx e2e/subgroups-walk.ts --shots <dir>

import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import type { BrainCard, HistoryEntry } from "@hq/contracts";
import { chromium, type Page } from "playwright-core";
import { createServer } from "vite";
import type { SubgroupItem } from "../src/api/subgroups.js";
import * as sample from "../src/test/fixtures.js";
import {
  countsSample,
  pazarThings,
  readOf,
  sectionSample,
} from "../src/test/fixtures-subgroups.js";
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

/** Pazar's things now (a merge or "Alt grup yap" changes them), the line in force, and the Geçmiş lines. */
let things: SubgroupItem[] = pazarThings(12);
let count = 12;
let line = { value: 2, house: 2, own: false };
let undoOf: SubgroupItem[] | null = null;
let history: HistoryEntry[] = [];
const MATCH = "00000000-0000-4000-8000-000000009001";
const us = { id: "00000000-0000-0000-0000-000000000091", name: "Örnek Kurucu" };

function wrote(act: string, target: string, detail: Record<string, unknown>, sourceId: string) {
  history = [
    {
      id: `00000000-0000-0000-0000-0000000000${(0xe0 + history.length).toString(16)}`,
      job: false,
      steps: 1,
      at: new Date().toISOString(),
      kind: "setting",
      act,
      person: us,
      worker: null,
      target,
      result: "ok",
      cost_usd: null,
      source: "brain_section",
      source_id: sourceId,
      detail,
      brain: { slug: SLUG, name: (sample.brains[2] as BrainCard).name },
    },
    ...history,
  ];
}

function reply(
  method: string,
  url: URL,
  body: Record<string, unknown>,
): { status: number; body: unknown } {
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
  if (p === `/api/brains/${SLUG}/history`)
    return ok({
      entries: history,
      total: history.length,
      page: 1,
      per_page: 50,
      people: history.length ? [us] : [],
      workers: [],
    });
  if (p === `/api/brains/${SLUG}/subgroups/line`) {
    line =
      method === "PUT"
        ? { value: Number(body.value), house: 2, own: true }
        : { value: 2, house: 2, own: false };
    return ok(countsSample(count, line, things));
  }
  if (p === `/api/brains/${SLUG}/subgroups/merge`) {
    const a = things.find((t) => t.id === body.a) as SubgroupItem;
    const b = things.find((t) => t.id === body.b) as SubgroupItem;
    const [kept, merged] = a.at < b.at ? [a, b] : [b, a];
    undoOf = things;
    // One row: the kept one counts the facts and links of both.
    things = things
      .filter((t) => t.id !== merged.id)
      .map((t) =>
        t.id === kept.id
          ? {
              ...t,
              facts: t.facts + merged.facts,
              links: t.links + merged.links,
              signs: t.signs + merged.signs,
            }
          : t,
      );
    wrote(
      "subgroup_merge",
      `${merged.name} → ${kept.name}`,
      { section_code: "B", match_id: MATCH, kept: kept.id, merged: merged.id },
      MATCH,
    );
    return ok({ match_id: MATCH, kept: kept.id, merged: merged.id });
  }
  if (p === `/api/brains/${SLUG}/subgroups/merges/${MATCH}/undo`) {
    if (undoOf) things = undoOf;
    undoOf = null;
    return ok({ undone: true, match_id: MATCH });
  }
  const act = p.match(/^\/api\/brains\/[^/]+\/subgroups\/things\/([^/]+)\/(name|make)$/);
  if (act) {
    const [, thing, what] = act;
    if (what === "make") things = things.map((t) => (t.id === thing ? { ...t, by_hand: true } : t));
    else things = things.map((t) => (t.id === thing ? { ...t, name: String(body.name) } : t));
    return ok(what === "make" ? { id: thing } : { id: thing, name: body.name });
  }
  if (p === `/api/brains/${SLUG}/subgroups`) return ok(countsSample(count, line, things));
  const one = p.match(/^\/api\/brains\/[^/]+\/subgroups\/([A-Z])$/);
  if (one) {
    const code = one[1] ?? "B";
    return ok(
      code === "B" ? readOf("B", things, line.value) : sectionSample(code, 0, 0, line.value),
    );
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
          const req = route.request();
          const sent = req.postData() ? (req.postDataJSON() as Record<string, unknown>) : {};
          const { status, body } = reply(req.method(), new URL(req.url()), sent);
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
      /** Ayarlar with Pazar unfolded, framed like the line picture: the line at the top, then Pazar's row. */
      const go = async (n: number) => {
        count = n;
        things = pazarThings(n);
        line = { value: 2, house: 2, own: false };
        history = [];
        undoOf = null;
        await page.goto(`${base}/brains/${SLUG}/settings`);
        await wait(page, 1800);
        await page.getByRole("button", { name: /Pazar/ }).first().click();
        await wait(page, 900);
        await frame();
      };
      const frame = async () => {
        await page.locator("[data-subgroup-line]").evaluate((h) => h.scrollIntoView());
        // The pointer off the rows, so no row shows a hover.
        await page.mouse.move(width - 40, 400);
        await wait(page, 300);
      };
      /** Opens a subgroup's row by its name. */
      const openRow = async (name: string) => {
        await page.locator("[data-subgroups=B] [data-row]", { hasText: name }).first().click();
        await wait(page, 500);
      };
      /** "Aynı mı?" asked from Örnek Liman Ltd. about Örnek Liman A.Ş.: one name, two legal forms. */
      const askSame = async () => {
        await openRow("Örnek Liman Ltd.");
        await page.getByRole("button", { name: "Aynı mı?" }).click();
        await wait(page, 400);
        await page.getByText(/^Örnek Liman A\.Ş\. ·/).click();
        await wait(page, 500);
      };
      await go(0);
      await shot("01-0-subgroups");
      await go(12);
      await shot("02-12-subgroups");
      await go(300);
      await shot("03-300-subgroups");
      await go(12);
      await askSame();
      await frame();
      await shot("04-12-same-asked");
      // The candidates under the line, unfolded.
      await go(12);
      await page.getByRole("button", { name: /40 aday/ }).click();
      await wait(page, 600);
      // The "40 aday" row near the top, its first candidates with "Alt grup yap" under it.
      await page.getByRole("button", { name: /40 aday/ }).evaluate((h) => h.scrollIntoView());
      await page.mouse.move(width - 40, 400);
      await wait(page, 300);
      await shot("05-12-candidates");
      // The line raised to 3: the nine subgroups with 2 signs go under it (12 → 3, 40 → 49 aday).
      await go(12);
      await page.getByRole("button", { name: /2 bilgi ya da bağ/ }).click();
      await wait(page, 300);
      await page.getByText("3 bilgi ya da bağ", { exact: true }).click();
      await wait(page, 1200);
      await frame();
      await shot("06-line-3");
      // After "Aynı": one row with both counts, and Geri al in sight.
      await go(12);
      await askSame();
      await page.getByRole("button", { name: "Aynı", exact: true }).click();
      await wait(page, 1200);
      await frame();
      await shot("07-12-after-same");
      // The same merge's one line in Geçmiş, opened, with its Geri al.
      await page.goto(`${base}/brains/${SLUG}/live`);
      await wait(page, 2500);
      await page.locator("[data-history-line] [data-row]").first().click();
      await wait(page, 700);
      await shot("08-history-line");
      // After "Alt grup yap" on the first candidate: 13 alt grup · 39 aday.
      await go(12);
      await page.getByRole("button", { name: /40 aday/ }).click();
      await wait(page, 600);
      await page.getByRole("button", { name: "Alt grup yap" }).first().click();
      await wait(page, 1200);
      // The block's head, the line saying what was made, and the 13 rows with the new one "· elle".
      await page.locator("[data-subgroups=B] h3").evaluate((h) => h.scrollIntoView());
      await page.mouse.move(width - 40, 400);
      await wait(page, 300);
      await shot("09-12-after-make");
      // After a rename and Kaydet.
      await go(12);
      await openRow("Örnek Kervan");
      const name = page.locator("[data-subgroups=B]").getByRole("textbox", { name: "Ad" });
      await name.fill("Örnek Kervan Lojistik");
      await page.locator("[data-subgroups=B]").getByRole("button", { name: "Kaydet" }).click();
      await wait(page, 1200);
      await frame();
      await shot("10-12-after-rename");
      await page.close();
    }
  } finally {
    await browser.close();
    await server.close();
  }
  console.log(`pictures in ${shots}`);
}

await run();
