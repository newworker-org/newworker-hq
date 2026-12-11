// Pictures of Geçmiş (task G.2): empty, one line, 1,284 lines (with a job opened), and an error, at
// 1536 × 864 and 2570 × 1300. Every /api call is answered here from made-up "Örnek" lines; it reads no
// real data and checks nothing.
//
//   pnpm --filter @hq/app exec tsx e2e/history-walk.ts --shots <dir>

import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import type { HistoryEntry } from "@hq/contracts";
import { chromium, type Page } from "playwright-core";
import { createServer } from "vite";
import * as sample from "../src/test/fixtures.js";
import { findChromium } from "./bench-chromium.js";

const here = import.meta.dirname;
const NOW = Date.now();
const id = (n: number) => `00000000-0000-0000-0000-${n.toString(16).padStart(12, "0")}`;
const kisi = { id: sample.me.person.id, name: "Örnek Kurucu" };
const brains = [
  { slug: "ornek-sirket", name: "Örnek Şirket" },
  { slug: "ornek-lojistik", name: "Örnek Lojistik" },
  { slug: "ornek-gida", name: "Örnek Gıda" },
];

function line(n: number): HistoryEntry {
  const at = new Date(NOW - n * 11 * 60_000).toISOString();
  const brain = n % 9 === 4 ? null : (brains[n % 3] as (typeof brains)[number]);
  const base = {
    id: id(n + 1),
    job: false,
    steps: 1,
    at,
    person: null,
    worker: null,
    target: null,
    result: "ok" as const,
    cost_usd: null,
    source_id: null,
    detail: {},
    brain,
  };
  switch (n % 8) {
    case 0:
      return {
        ...base,
        job: true,
        steps: 2 + (n % 5),
        kind: "step",
        act: "read",
        worker: "reader",
        target: `Örnek sözleşme ${n}.pdf`,
        cost_usd: (2 + (n % 5)) * 0.02,
        source: "run_step",
        detail: { claims: (2 + (n % 5)) * 2 },
      };
    case 1:
      return {
        ...base,
        kind: "decision",
        act: "approve",
        person: kisi,
        // T8-5c: "Aynı" on an "Aynı mı?" card, a merge that Geri al takes back.
        target: "Bu iki şirket aynı şirket mi?",
        source: "queue_item",
        source_id: id(7200 + n),
        detail: { item_kind: "match", state: "done" },
      };
    case 2:
      return {
        ...base,
        kind: "fact",
        act: "confirm",
        person: kisi,
        target: `${(base.brain ?? brains[0])?.name}: depo sayısı 4`,
        source: "claim_act",
        source_id: id(7000 + n),
        detail: { claim_id: id(8000 + n) },
      };
    case 3:
      return {
        ...base,
        kind: "change",
        act: "fix",
        person: kisi,
        source: "change_set",
        source_id: id(7500 + n),
        detail: { lines: 3 },
      };
    case 4:
      return {
        ...base,
        kind: "switch",
        act: "pause",
        person: kisi,
        source: "brain",
        brain: base.brain ?? (brains[0] as (typeof brains)[number]),
      };
    case 5:
      return {
        ...base,
        kind: "step",
        act: "sorted",
        worker: "sorter",
        target: `Örnek fatura ${n}.xlsx`,
        result: n % 16 === 5 ? "failed" : "ok",
        cost_usd: 0.01,
        source: "run_step",
        job: true,
        steps: 1,
      };
    case 6:
      return {
        ...base,
        kind: "setting",
        act: "section",
        person: kisi,
        target: "B",
        source: "brain_section",
        detail: {
          code: "B",
          before: { name: "Satış", color: null, definition: "Satılan her şey." },
          after: {
            name: "Satış ve teklif",
            color: "data-2",
            definition: "Satılan ve teklif edilen her şey.",
          },
        },
      };
    default:
      return {
        ...base,
        kind: "undo",
        act: "confirm",
        person: kisi,
        target: `${(base.brain ?? brains[0])?.name}: şube sayısı 12`,
        source: "claim_act_undo",
      };
  }
}

type View = "empty" | "one" | "many" | "error";
let view: View = "many";
/** T8-5c: once Geri al on the merge was pressed, the log carries its undo line and the merge reads refused. */
let mergeUndone = false;

function reply(url: URL): { status: number; body: unknown } {
  const p = url.pathname;
  const ok = (body: unknown) => ({ status: 200, body });
  if (p === "/api/me") return ok(sample.me);
  if (p === "/api/month") return ok(sample.month);
  if (p === "/api/brains") return ok({ brains: sample.brains });
  if (p === "/api/brains/ornek-sirket")
    return ok({
      ...sample.brain,
      brain: { ...sample.brain.brain, slug: "ornek-sirket", name: "Örnek Şirket" },
    });
  if (p.startsWith("/api/live")) return ok({ steps: [], cursor: "1", reset: false });
  // G.3: an opened fact asks its acts (this one may be taken back); an opened fix asks its set and its facts.
  const acts = p.match(/^\/api\/brains\/[^/]+\/claims\/([^/]+)\/acts$/);
  if (acts) {
    const n = Number.parseInt((acts[1] ?? "").slice(-12), 16) - 8000;
    return ok({
      acts: [
        {
          id: id(7000 + n),
          act: "confirm",
          reason: null,
          true_to: null,
          from_thing: null,
          to_thing: null,
          by: null,
          at: new Date(NOW - 3_600_000).toISOString(),
          undone: null,
          undoable: true,
        },
      ],
    });
  }
  const claim = p.match(/^\/api\/brains\/[^/]+\/claims\/([^/]+)$/);
  if (claim) {
    const n = Number.parseInt((claim[1] ?? "").slice(-1), 16);
    const short = [
      "Örnek Şirket'in depo sayısı 4",
      "Örnek Şirket'in şube sayısı 12",
      "Örnek Şirket 1998'de kuruldu",
    ][n % 3];
    return ok({
      claim: {
        id: claim[1],
        kind: "fact",
        short,
        body: short,
        state: "live",
        trust: "draft",
        section_code: "M",
        true_from: null,
        true_to: null,
        quote: null,
        passage: null,
        source: null,
        check_verdict: null,
        marks: 0,
      },
    });
  }
  if (/^\/api\/brains\/[^/]+\/merges\/[^/]+\/undo$/.test(p)) {
    mergeUndone = true;
    return ok({ undone: true, match_id: id(0xe3) });
  }
  if (/^\/api\/brains\/[^/]+\/merges\/[^/]+$/.test(p))
    return ok({
      match_id: id(0xe3),
      state: mergeUndone ? "refused" : "merged",
      a: { id: id(0xe5), name: "Örnek Lojistik A.Ş.", source: "Örnek sözleşme 3.pdf" },
      b: { id: id(0xe6), name: "Örnek Lojistik", source: "Örnek fatura 8.xlsx" },
      undoable: !mergeUndone,
    });
  const set = p.match(/^\/api\/brains\/[^/]+\/changes\/([^/]+)$/);
  if (set) {
    return ok({
      set: {
        id: set[1],
        kind: "fix",
        state: "applied",
        record_id: null,
        new_record_id: null,
        lines: 3,
        made_at: new Date(NOW - 7_200_000).toISOString(),
        decided_at: new Date(NOW - 7_000_000).toISOString(),
        applied_at: new Date(NOW - 6_900_000).toISOString(),
        undo_until: new Date(NOW + 29 * 86_400_000).toISOString(),
        undone_at: null,
        note: null,
      },
      by_action: { retire: 0, replace: 3 },
      examples: [1, 2, 3].map((i) => ({
        n: i,
        claim_id: id(0xb0 + i),
        action: "replace",
        new_claim_id: null,
        before_state: "live",
        state: "applied",
      })),
    });
  }
  if (/\/history\/jobs\//.test(p)) {
    // The job of line 0: its steps add up to its head (2 steps, 4 facts, 0,04 $).
    const head = line(0);
    const steps = ["read", "wrote"].slice(0, head.steps).map((act, i) => ({
      ...head,
      id: id(9000 + i),
      job: false,
      steps: 1,
      act,
      at: new Date(NOW - (head.steps - i) * 40_000).toISOString(),
      cost_usd: 0.02,
      detail: { claims: 2 },
    }));
    return ok({ steps });
  }
  if (/\/history$/.test(p)) {
    if (view === "error") return { status: 500, body: { error: "internal" } };
    const page = Number(url.searchParams.get("page") ?? 1);
    const total = view === "empty" ? 0 : view === "one" ? 1 : 1284;
    const from = (page - 1) * 50;
    const kinds = url.searchParams.get("kinds")?.split(",");
    const all = Array.from({ length: Math.max(0, Math.min(50 * 8, total - from)) }, (_, i) =>
      line(from + i),
    );
    // In a Brain, only its own lines, and its own count (about a third of the HQ's).
    const inBrain = p.match(/^\/api\/brains\/([^/]+)\/history$/)?.[1];
    // T8-5c: Geri al on the merge writes its own line, newest of all.
    const undoLine: HistoryEntry = {
      ...line(9), // the first merge in Örnek Şirket's log, the one the walk opens
      id: id(0xe7),
      at: new Date().toISOString(),
      kind: "undo",
      act: "merge",
    };
    const entries = (view === "one" ? [line(6)] : mergeUndone ? [undoLine, ...all] : all)
      .filter((e) => !kinds || kinds.includes(e.kind))
      .filter((e) => !inBrain || e.brain?.slug === inBrain)
      .slice(0, 50);
    const share = (kinds ? kinds.length / 8 : 1) * (inBrain ? 1 / 3 : 1);
    return ok({
      entries,
      total: view === "one" ? 1 : Math.round(total * share),
      page,
      per_page: 50,
      people: total ? [kisi] : [],
      workers: total ? ["reader", "sorter"] : [],
    });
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
    server: { port: 5197 },
  });
  await server.listen();
  const base = (server.resolvedUrls?.local[0] ?? "http://localhost:5197/").replace(/\/$/, "");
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
        page.screenshot({ path: join(shots, `g2-${name}-${width}.png`) });
      const go = async (v: View, path = "/live") => {
        view = v;
        await page.goto(`${base}${path}`);
        await wait(page, 2500);
      };
      await go("empty");
      await shot("01-empty");
      await go("one");
      await shot("02-one-line");
      await page.locator("[data-history-line] [data-row]").first().click();
      await wait(page, 700);
      await shot("03-one-line-opened");
      await go("many");
      await shot("04-1284-lines");
      await page.locator("[data-history-line] [data-row]").first().click();
      await wait(page, 900);
      await shot("05-job-opened");
      // G.3: an act on a fact and a fix, opened: who, when, and Geri al.
      await go("many", "/brains/ornek-sirket/live");
      await page.getByText("Bilgi onaylandı").first().click();
      await wait(page, 700);
      await shot("10-fact-opened");
      await go("many", "/brains/ornek-sirket/live");
      await page.getByText("Düzeltme uygulandı").first().click();
      await wait(page, 700);
      await shot("11-fix-opened");
      // T8-5c: a merge made with "Aynı", opened, then Geri al pressed.
      await go("many", "/brains/ornek-sirket/live");
      await page
        .getByText("Aynı sayıldı, birleştirildi: Bu iki şirket aynı şirket mi?")
        .first()
        .click();
      await wait(page, 700);
      await shot("12-merge-opened");
      await page.getByRole("button", { name: "Geri al" }).first().click();
      await wait(page, 1500);
      await shot("13-merge-undone");
      mergeUndone = false;
      await go("many", "/live?sayfa=2");
      await shot("06-page-2");
      await go("many", "/live?ne=setting,decision&ara=Örnek");
      await shot("07-filtered");
      await go("many", "/brains/ornek-sirket/live");
      await shot("08-in-a-brain");
      await go("error");
      await shot("09-error");
      await page.close();
    }
  } finally {
    await browser.close();
    await server.close();
  }
  console.log(`pictures in ${shots}`);
}

await run();
