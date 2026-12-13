// The left strip (SPEC A4): 72 slim, 264 widened by its foot control, starters with their words,
// the card a resting pointer opens, and Sabit with its "+" list.

import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { headingIs, OWN, open, signedIn } from "../test/open.js";
import type { JobLine } from "./jobs.js";
import { CARD_LEAVE_MS, CARD_REST_MS } from "./StripView.js";
import { islerRows, tileWords, whenWord } from "./stripWords.js";

const rail = () => document.querySelector("[data-rail]") as HTMLElement;
const inRail = () => within(rail());
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("the left strip", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.useRealTimers());

  it("is slim (72) at rest, and the starters always show their word", async () => {
    open(OWN, signedIn);
    await headingIs("Örnek Şirket");
    expect(rail().dataset.rail).toBe("slim");
    expect(rail().className).toContain("w-[72px]");
    const starters = rail().querySelector("[data-starters]") as HTMLElement;
    expect(starters.textContent).toContain("Sor");
    expect(starters.textContent).toContain("Ekle");
    expect(starters.textContent).toContain("İş ver");
  });

  it("widens only by its foot control, to 264, is kept in this browser, and tells the frame", async () => {
    const { user } = open(OWN, signedIn);
    await headingIs("Örnek Şirket");
    // A pointer resting on it opens nothing.
    fireEvent.pointerEnter(rail());
    expect(rail().dataset.rail).toBe("slim");
    await user.click(inRail().getByRole("button", { name: "Genişlet" }));
    expect(rail().dataset.rail).toBe("wide");
    expect(rail().className).toContain("w-[264px]");
    expect(localStorage.getItem("hq.rail")).toBe("pin");
    expect(document.querySelector("[data-rail-pinned]")).toBeTruthy();
    // Wide, the starters show their keys.
    expect(rail().querySelector("[data-starters]")?.textContent).toContain(",");
    await user.click(inRail().getByRole("button", { name: "Daralt" }));
    expect(rail().dataset.rail).toBe("slim");
    expect(document.querySelector("[data-rail-pinned]")).toBeNull();
  });

  it("is wide again on the next visit", async () => {
    localStorage.setItem("hq.rail", "pin");
    open(OWN, signedIn);
    await headingIs("Örnek Şirket");
    expect(rail().dataset.rail).toBe("wide");
  });

  it("Sabit: the plus list ticks and unticks, the pin stands as a square, its card removes it", async () => {
    const { user } = open(OWN, signedIn);
    await headingIs("Örnek Şirket");
    await user.click(inRail().getByRole("button", { name: "Sabitle" }));
    const item = await screen.findByRole("menuitemcheckbox", { name: /Örnek Şirket/ });
    await user.click(item);
    const pins = JSON.parse(localStorage.getItem("hq.pins") ?? "[]");
    expect(pins).toHaveLength(1);
    expect(pins[0].kind).toBe("brain");
    expect(within(screen.getByRole("list", { name: "Sabit" })).getAllByRole("button")).toHaveLength(
      1,
    );
    // The list stays open; a second press unticks.
    await user.click(screen.getByRole("menuitemcheckbox", { checked: true }));
    expect(JSON.parse(localStorage.getItem("hq.pins") ?? "[]")).toHaveLength(0);
  });

  it("a pointer that rests 300 ms on a pin opens its card with Aç and Kaldır; passing opens nothing", async () => {
    localStorage.setItem(
      "hq.pins",
      JSON.stringify([
        { kind: "brain", id: "ornek-sirket", name: "Örnek Şirket", to: "/brains/ornek-sirket" },
      ]),
    );
    open(OWN, signedIn);
    await headingIs("Örnek Şirket");
    vi.useFakeTimers({ shouldAdvanceTime: false });
    const pin = inRail().getAllByRole("button", { name: "Örnek Şirket" })[0] as HTMLElement;
    fireEvent.pointerEnter(pin);
    await wait(CARD_REST_MS - 50);
    fireEvent.pointerLeave(pin);
    await wait(CARD_LEAVE_MS + 50);
    expect(document.querySelector("[data-strip-card]")).toBeNull();
    fireEvent.pointerEnter(pin);
    await wait(CARD_REST_MS + 20);
    const card = document.querySelector("[data-strip-card]") as HTMLElement;
    expect(card).toBeTruthy();
    expect(within(card).getByRole("button", { name: "Aç" })).toBeTruthy();
    fireEvent.click(within(card).getByRole("button", { name: "Kaldır" }));
    expect(JSON.parse(localStorage.getItem("hq.pins") ?? "[]")).toHaveLength(0);
  });
});

const NOW = Date.parse("2026-12-10T12:00:00Z");
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const hex = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
function job(n: number, over: Partial<JobLine> = {}): JobLine {
  return {
    id: hex(n),
    worker: "reader",
    kind: "upload",
    brain: { slug: "ornek-lojistik", name: "Örnek Lojistik" },
    started_by: { id: "me", name: "Örnek Kişi" },
    state: "running",
    wait: null,
    at: {
      step_id: hex(900 + n),
      worker: "reader",
      state: "running",
      since: ago(1),
      done: 5,
      total: 40,
    },
    stop_reason: null,
    ended_by: null,
    started_at: ago(10),
    ended_at: null,
    cost_usd: 0,
    ...over,
  } as JobLine;
}

describe("what a tile says (stripWords.ts)", () => {
  it("running: its count; stuck: minutes in risk; waiting: karar in yellow; finished: what it made", () => {
    const run = tileWords({ job: job(1), state: "running", minutes: 1 });
    expect(run).toMatchObject({ slim: "5/40", tone: "" });
    expect(run.line).toBe("Okuyucu");
    expect(tileWords({ job: job(2), state: "stuck", minutes: 20 })).toMatchObject({
      slim: "20 dk",
      tone: "r",
    });
    const wait = tileWords({
      job: job(3, {
        state: "person",
        wait: {
          step_id: hex(1),
          reason: "cap",
          since: ago(2),
          until: ago(0),
          item_id: null,
        } as never,
      }),
      state: "person",
      minutes: null,
    });
    expect(wait).toMatchObject({ slim: "karar", tone: "y" });
    expect(wait.line).toContain("kararınızı bekliyor");
    const done = tileWords({
      job: job(4, {
        state: "done",
        at: null,
        ended_at: ago(5),
        upload: {
          files: 110,
          at_rest: 96,
          needs_you: 3,
          problems: 14,
          facts_added: 96,
          facts_waiting: 3,
        },
      }),
      state: "done",
      minutes: null,
    });
    expect(done.slim).toBe("96 bilgi");
    expect(done.line).toBe("96 bilgi · 3 sizi bekliyor · 14 okunamadı");
  });

  it("says no number the read does not give: no facts_added, no 'bilgi'", () => {
    const done = tileWords({
      job: job(5, {
        state: "done",
        at: null,
        ended_at: ago(5),
        upload: { files: 4, at_rest: 4, needs_you: 0, problems: 0 },
      }),
      state: "done",
      minutes: null,
    });
    expect(done.slim).toBe("bitti");
    expect(done.line).toBe("Bitti");
  });

  it("when: today the hour, yesterday 'dün', then how long ago", () => {
    expect(whenWord(ago(0), NOW)).toMatch(/^\d\d:\d\d$/);
    expect(whenWord(new Date(NOW - 26 * 3_600_000).toISOString(), NOW)).toMatch(/^dün /);
    expect(whenWord(new Date(NOW - 5 * 86_400_000).toISOString(), NOW)).toBe("5 gün önce");
  });
});

describe("İşler's rows (stripWords.ts)", () => {
  const jobs = [
    job(1),
    job(2, { state: "person", started_by: null, kind: "research" }),
    job(3, { state: "done", at: null, ended_at: ago(2) }),
    job(4, { started_by: { id: "other", name: "Örnek Başka" } }),
  ];
  it("Benim leaves out others' work and an agent's own work that does not wait; Hepsi has all", () => {
    expect(islerRows(jobs, { all: false, tab: "sur", kind: "all" }, "me", NOW).counts).toEqual({
      sur: 1,
      bek: 1,
      bit: 1,
    });
    expect(islerRows(jobs, { all: true, tab: "sur", kind: "all" }, "me", NOW).counts).toEqual({
      sur: 2,
      bek: 1,
      bit: 1,
    });
  });
  it("a chip narrows the rows and the counts", () => {
    const r = islerRows(jobs, { all: true, tab: "bek", kind: "upload" }, "me", NOW);
    expect(r.rows).toHaveLength(0);
    expect(r.counts).toEqual({ sur: 2, bek: 0, bit: 1 });
    expect(islerRows(jobs, { all: true, tab: "bek", kind: "team" }, "me", NOW).rows).toHaveLength(
      1,
    );
  });
});
