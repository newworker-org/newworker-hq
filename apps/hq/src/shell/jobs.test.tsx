// My jobs and the starters on the left strip (work area W1.3): never more than five tiles, then "+N";
// a stuck job's minutes in the risk colour; Ekle and İş ver everywhere (at the HQ level they ask which Brain).

import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import * as sample from "../test/fixtures.js";
import { headingIs, OWN, open, signedIn } from "../test/open.js";
import { tileLine } from "./FrameRail.js";
import {
  type JobLine,
  jobTiles,
  MAX_TILES,
  queuedLine,
  STUCK_MINUTES,
  tileName,
  waitedLine,
} from "./jobs.js";

const ME = sample.me.person.id;
const NOW = Date.parse("2026-12-10T12:00:00Z");
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const hex = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;

const at = (n: number, since: string) => ({
  step_id: hex(500 + n),
  worker: "okuyucu",
  state: "running" as const,
  since,
  done: 1,
  total: 3,
});

function job(n: number, over: Partial<JobLine> = {}): JobLine {
  return {
    id: hex(100 + n),
    worker: "okuyucu",
    kind: "research",
    brain: { slug: "ornek-tekstil", name: `Örnek İş ${n}` },
    started_by: { id: ME, name: "Örnek Kişi" },
    state: "running",
    wait: null,
    at: {
      step_id: hex(500 + n),
      worker: "okuyucu",
      state: "running",
      since: ago(1),
      done: 1,
      total: 3,
    },
    stop_reason: null,
    ended_by: null,
    started_at: ago(n),
    ended_at: null,
    cost_usd: 0,
    ...over,
  } as JobLine;
}

describe("the tiles (jobs.ts)", () => {
  it("0, 5 and 30 jobs never give more than five tiles; the rest are +N", () => {
    expect(jobTiles([], NOW, new Set(), ME)).toEqual({ tiles: [], more: 0 });
    const five = jobTiles(
      Array.from({ length: 5 }, (_, i) => job(i)),
      NOW,
      new Set(),
      ME,
    );
    expect([five.tiles.length, five.more]).toEqual([5, 0]);
    const thirty = jobTiles(
      Array.from({ length: 30 }, (_, i) => job(i)),
      NOW,
      new Set(),
      ME,
    );
    expect([thirty.tiles.length, thirty.more]).toEqual([MAX_TILES, 25]);
  });

  it("orders stuck, waiting for me, running, finished; leaves others' work and old finished jobs out", () => {
    const jobs = [
      job(1, { state: "done", at: null, ended_at: ago(5) }),
      job(2),
      job(3, { state: "person" }),
      job(4, { at: at(4, ago(STUCK_MINUTES + 2)) }),
      job(5, { started_by: { id: hex(9), name: "Örnek Başka" } }),
      job(6, { started_by: null }),
      job(7, { state: "done", at: null, ended_at: ago(25 * 60) }),
    ];
    const { tiles } = jobTiles(jobs, NOW, new Set(), ME);
    expect(tiles.map((t) => [t.job.brain?.name, t.state])).toEqual([
      ["Örnek İş 4", "stuck"],
      ["Örnek İş 3", "person"],
      ["Örnek İş 2", "running"],
      ["Örnek İş 1", "done"],
    ]);
    expect(tiles[0]?.minutes).toBe(STUCK_MINUTES + 2);
    // Opened, a finished tile leaves.
    expect(jobTiles(jobs, NOW, new Set([hex(101)]), ME).tiles).toHaveLength(3);
  });
});

describe("the strip", () => {
  const rail = () => within(document.querySelector("[data-rail]") as HTMLElement);

  it("draws at most five job tiles from 30 jobs, then +25, and a stuck job's sign with the risk mark", async () => {
    const stuck = new Date(Date.now() - 14 * 60_000).toISOString();
    const fresh = new Date().toISOString();
    const jobs = Array.from({ length: 30 }, (_, i) =>
      job(i, { started_at: fresh, at: at(i, fresh) }),
    );
    jobs[0] = job(0, { at: at(0, stuck) });
    open(OWN, { ...signedIn, "GET /api/jobs": [200, { jobs }] });
    await headingIs("Örnek Şirket");
    const list = within(await screen.findByRole("list", { name: "İşlerim" }));
    expect(list.getAllByRole("link")).toHaveLength(6);
    expect(list.getByRole("link", { name: "25 iş daha" })).toBeTruthy();
    const first = list.getByRole("link", { name: "Araştırma · Örnek İş 0: Takıldı · 14 dk" });
    // The tile keeps the job's sign and gets the risk mark; the minutes are in its words.
    expect(first.querySelector("svg")).toBeTruthy();
    expect(first.querySelector("[data-risk]")?.className).toContain("bg-risk");
    expect(first.querySelector(".text-risk")?.textContent).toBe("Takıldı · 14 dk");
    // A flow window folds into the tile that names its job.
    expect(first.closest("li")?.getAttribute("data-job-id")).toBe(jobs[0]?.id);
    // A tile opens its job's page.
    expect(first.getAttribute("href")).toBe(`/jobs/${jobs[0]?.id}`);
  });

  it("with no jobs draws no job list", async () => {
    open(OWN, { ...signedIn, "GET /api/jobs": [200, { jobs: [] }] });
    await headingIs("Örnek Şirket");
    expect(screen.queryByRole("list", { name: "İşlerim" })).toBeNull();
  });

  it("at the HQ level Ekle and İş ver are there too: a press asks which Brain, a pick goes in and opens Ekle", async () => {
    const { user } = open("/live");
    await headingIs("Geçmiş");
    expect(rail().getByRole("button", { name: "Sor" })).toBeTruthy();
    expect(await rail().findByRole("button", { name: "İş ver" })).toBeTruthy();
    await user.click(rail().getByRole("button", { name: "Beyne ekle" }));
    const menu = await screen.findByRole("menu");
    expect(within(menu).getByText("Hangi Beyne eklensin?")).toBeTruthy();
    // The archived Brain is not offered.
    expect(within(menu).queryByRole("menuitem", { name: "Örnek Arşiv" })).toBeNull();
    await user.click(within(menu).getByRole("menuitem", { name: "Örnek Şirket" }));
    // The Brain's page opens with its Ekle window over it, aimed at that Brain.
    const ekle = await screen.findByRole("region", { name: "Ekle" });
    expect(ekle.textContent).toContain("Örnek Şirket");
    // Its foot holds İleri, closed until files are picked.
    expect(within(ekle).getByRole("button", { name: /İleri/ }).hasAttribute("disabled")).toBe(true);
  });

  it("at the HQ level İş ver offers only company Brains, the ones whose page can take it", async () => {
    const { user } = open("/live");
    await headingIs("Geçmiş");
    await user.click(await rail().findByRole("button", { name: "İş ver" }));
    const menu = await screen.findByRole("menu");
    expect(within(menu).getByText("Hangi Beyinde iş verilsin?")).toBeTruthy();
    expect(within(menu).getByRole("menuitem", { name: "Örnek Enerji" })).toBeTruthy();
    expect(within(menu).queryByRole("menuitem", { name: "Örnek Şirket" })).toBeNull();
    expect(within(menu).queryByRole("menuitem", { name: "Örnek Sektör" })).toBeNull();
  });

  it("inside a Brain, Ekle on the strip opens the page's own Ekle panel", async () => {
    const { user } = open(OWN);
    await headingIs("Örnek Şirket");
    await user.click(rail().getByRole("button", { name: "Beyne ekle" }));
    expect(await screen.findByRole("region", { name: "Ekle" })).toBeTruthy();
  });

  it("the widen control is an icon; its word shows on hover", async () => {
    open("/live");
    await headingIs("Geçmiş");
    const widen = rail().getByRole("button", { name: "Genişlet" });
    expect(widen.getAttribute("title")).toBe("Genişlet");
    expect(widen.textContent).toBe("");
  });
});

describe("a waiting job is never silent (his ruling, 11 Dec 12:22 AM)", () => {
  it("a queued job says it waits and since when, never a bare count", () => {
    expect(queuedLine(ago(3 * 60), NOW)).toBe("Sırada · 3 sa bekliyor");
    expect(queuedLine(ago(7), NOW)).toBe("Sırada · 7 dk bekliyor");
    expect(queuedLine(new Date(NOW).toISOString(), NOW)).toBe("Sırada · yeni girdi");
  });

  it("the left strip's tile of a queued job says the same", () => {
    const queued = job(1, { state: "queued", at: at(1, ago(90)) });
    expect(tileLine({ job: queued, state: "running", minutes: 90 }, NOW)).toBe(
      "Sırada · 1 sa bekliyor",
    );
  });
});

describe("a tile's name (the design thread's word on PR 296)", () => {
  it("inside the job's own Brain names what differs, not the Brain; elsewhere the Brain stays", () => {
    const one = job(1);
    expect(tileName(one, "ornek-tekstil", "Derin")).toBe("Araştırma · Derin");
    expect(tileName(one, "ornek-tekstil")).toBe("Araştırma");
    expect(tileName(one, null, "Derin")).toBe("Araştırma · Örnek İş 1");
    expect(tileName(one, "ornek-baska", "Derin")).toBe("Araştırma · Örnek İş 1");
  });

  it("a queued round's line leaves out the word its head already says", () => {
    const now = Date.parse("2026-12-11T12:00:00Z");
    expect(waitedLine("2026-12-11T09:00:00Z", now)).toBe("3 sa bekliyor");
    expect(waitedLine("2026-12-11T12:00:00Z", now)).toBe("yeni girdi");
  });
});
