import { taskTrace } from "@hq/contracts";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cpuMs } from "../test/cpu.js";
import { englishIn } from "../test/english.js";
import { headingIs, open, signedIn } from "../test/open.js";
import type { TraceStep } from "./group.js";
import { TraceView } from "./TracePage.js";
import { REASON_WORD } from "./words.js";

const ID = "0b6f1c2e-3a4d-4e5f-8a9b-0c1d2e3f4a5b";
const OTHER = "9c1d2e3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f";
const AT = Date.UTC(2026, 11, 8, 11, 2, 0);

let n = 0;
const step = (station: string, more: Partial<TraceStep> = {}): TraceStep => {
  n += 1;
  return {
    n,
    station,
    verb: "read",
    state: "ok",
    target: null,
    ms: 1200,
    claims: 0,
    cost_usd: 0.004,
    at: new Date(AT + n * 5000).toISOString(),
    ...more,
  };
};

/** A finished round of "Örnek Zeytin A.Ş.", parsed through the contract's shape. */
function round(more: Record<string, unknown> = {}, steps?: TraceStep[]) {
  n = 0;
  return taskTrace.parse({
    task: {
      id: ID,
      worker: "research-plan",
      kind: "research",
      state: "done",
      handover: null,
      brain: { slug: "ornek-zeytin", name: "Örnek Zeytin A.Ş." },
      grade: { total: 0.72, passed: true, scores: [] },
      steps: steps ?? [
        step("plan", { verb: "wrote", target: "question" }),
        step("fetch", { verb: "fetched", target: "https://ornek-zeytin.example/hakkinda" }),
        step("fetch", { verb: "fetched", state: "blocked", reason: "robots", ms: null }),
        step("read", { target: `record ${OTHER}`, claims: 4 }),
        step("check", { verb: "checked", state: "failed", reason: "timeout" }),
        step("check", { verb: "checked" }),
        step("check", { verb: "checked", state: "skipped" }),
        step("report", { verb: "wrote", cost_usd: 0.6 }),
      ],
      ...more,
    },
  });
}

const show = (body: unknown, status = 200) =>
  open(`/tasks/${ID}`, { ...signedIn, [`GET /api/tasks/${ID}`]: [status, body] });

const blocks = () =>
  screen.getAllByRole("button", { pressed: undefined }).filter((b) => b.closest("fieldset"));
const chosen = () => blocks().find((b) => b.getAttribute("aria-pressed") === "true");
const rows = () => [...document.querySelectorAll("[data-trace-step]")].map((r) => r.textContent);

afterEach(() => vi.useRealTimers());

describe("the task trace page", () => {
  it("heads with the worker and the Brain, the state, the day, how long and the grade", async () => {
    show(round());
    await headingIs("Araştırma planı · Örnek Zeytin A.Ş.");
    expect(document.title).toBe("İş adımları · HQ");
    expect(screen.getByText(/^Bitti · 8 Ara \d\d:\d\d · 35 sn$/)).toBeTruthy();
    expect(screen.getByText("Değerlendirme: %72 · geçti")).toBeTruthy();
    expect(document.querySelector(".live-blink")).toBeNull();
  });

  it.each([
    ["queued", null, "Sırada"],
    ["waiting", null, "Bekliyor"],
    ["failed", null, "Olmadı"],
    ["stopped", "brain archived", "Durdu · Beyin arşivlendi"],
    ["stopped", "worker says: out of money", "Durdu"],
  ])("a %s task says so", async (state, handover, word) => {
    show(round({ state, handover, brain: null, grade: null }));
    await headingIs("Araştırma planı");
    const line = document.querySelector("[data-trace-state]")?.textContent ?? "";
    expect(line.split(" · 8 Ara")[0]).toBe(word);
    expect(document.body.textContent).not.toContain("worker says");
    expect(document.body.textContent).not.toContain("Değerlendirme:");
    expect(document.querySelector(".live-blink")).toBeNull();
  });

  it("a running task carries the blinking yellow square", async () => {
    show(round({ state: "running" }));
    await headingIs("Araştırma planı · Örnek Zeytin A.Ş.");
    expect(document.querySelector("[data-trace-state] .live-blink.bg-yellow")).toBeTruthy();
  });

  it("a failed grade says it did not pass", async () => {
    show(round({ grade: { total: 0.4, passed: false, scores: [] } }));
    expect(await screen.findByText("Değerlendirme: %40 · geçmedi")).toBeTruthy();
  });

  it("shows the stations in the order they worked, the first with a stop chosen at rest", async () => {
    show(round());
    await headingIs("Araştırma planı · Örnek Zeytin A.Ş.");
    expect(blocks().map((b) => b.querySelector("span")?.textContent)).toEqual([
      "Plan",
      "İndirme",
      "Okuma",
      "Denetim",
      "Rapor",
    ]);
    expect(chosen()?.textContent).toBe("İndirme2 adım1,2 sn1 sorun");
    expect(blocks()[2]?.textContent).toBe("Okuma1 adım1,2 sn4 bilgi");
    expect(screen.getByRole("heading", { level: 2, name: "İndirme" })).toBeTruthy();
  });

  it("a press and the arrows choose a station; Sorunlar shows the stops with their reasons", async () => {
    const { user } = show(round());
    await headingIs("Araştırma planı · Örnek Zeytin A.Ş.");
    await user.click(blocks()[3] as HTMLElement);
    expect(chosen()?.textContent).toMatch(/^Denetim3 adım/);
    expect(rows()).toHaveLength(3);
    await user.click(screen.getByRole("button", { name: "Sorunlar (2)" }));
    expect(rows()).toHaveLength(2);
    expect(rows()[0]).toContain(REASON_WORD.timeout);
    expect(rows()[1]).toContain("atlandı");
    (blocks()[3] as HTMLElement).focus();
    await user.keyboard("{ArrowRight}");
    expect(chosen()?.textContent).toMatch(/^Rapor/);
    expect(document.activeElement).toBe(chosen());
    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(chosen()?.textContent).toMatch(/^Okuma/);
    expect(screen.queryByRole("button", { name: /^Sorunlar/ })).toBeNull();
  });

  it("a blocked fetch shows its reason in red", async () => {
    show(round());
    await headingIs("Araştırma planı · Örnek Zeytin A.Ş.");
    const blocked = [...document.querySelectorAll("[data-trace-step]")][1] as HTMLElement;
    expect(within(blocked).getByText("site izin vermedi").className).toContain("text-risk");
  });

  it("never shows a raw id, an English engine name or the task's own id", async () => {
    const { user } = show(round());
    await headingIs("Araştırma planı · Örnek Zeytin A.Ş.");
    for (const block of blocks()) {
      await user.click(block);
      const text = document.body.textContent ?? "";
      expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/i);
      expect(englishIn(text)).toEqual([]);
    }
    await user.click(blocks()[0] as HTMLElement);
    expect(rows()[0]).toContain("yazıldı · soru");
    await user.click(blocks()[2] as HTMLElement);
    expect(rows()[0]).toMatch(/okundu1,2 sn$/);
  });

  it("money is folded at load and opens to the total and each station's sum", async () => {
    const { user } = show(round());
    await headingIs("Araştırma planı · Örnek Zeytin A.Ş.");
    const fold = screen.getByRole("button", { name: "Harcama" });
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    expect(document.body.textContent).not.toContain("$");
    await user.click(fold);
    const sums = [...document.querySelectorAll("dl dt, dl dd")].map((e) => e.textContent);
    expect(sums).toEqual([
      "Toplam",
      "$0.63",
      "Plan",
      "<$0.01",
      "İndirme",
      "<$0.01",
      "Okuma",
      "<$0.01",
      "Denetim",
      "$0.01",
      "Rapor",
      "$0.60",
    ]);
  });

  it("a role that may not see money gets no Harcama and no $", async () => {
    const trace = round();
    for (const s of trace.task.steps) s.cost_usd = null;
    show(trace);
    await headingIs("Araştırma planı · Örnek Zeytin A.Ş.");
    expect(screen.queryByRole("button", { name: "Harcama" })).toBeNull();
    expect(document.body.textContent).not.toContain("$");
  });

  it("a task with no steps says so", async () => {
    show(round({}, []));
    expect(await screen.findByText("Bu iş henüz bir adım atmadı.")).toBeTruthy();
  });

  it("404 says the task was not found", async () => {
    show({ error: "not_found" }, 404);
    expect(await screen.findByText("Bu iş bulunamadı.")).toBeTruthy();
  });

  it("an address that is no id is the not-found place, and asks nothing", async () => {
    const { count } = open("/tasks/123", signedIn);
    await headingIs("Sayfa bulunamadı");
    expect(count("GET /api/tasks/123")).toBe(0);
  });

  it("asks again every 3 s while the task runs, and stops once it is done", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(AT + 60 * 60_000);
    const { count, replies } = open(`/tasks/${ID}`, {
      ...signedIn,
      [`GET /api/tasks/${ID}`]: [200, round({ state: "running" })],
    });
    await headingIs("Araştırma planı · Örnek Zeytin A.Ş.");
    const call = `GET /api/tasks/${ID}`;
    expect(count(call)).toBe(1);
    await act(() => vi.advanceTimersByTimeAsync(3_100));
    await waitFor(() => expect(count(call)).toBe(2));
    replies[call] = [200, round({ state: "done" })];
    await act(() => vi.advanceTimersByTimeAsync(3_100));
    await waitFor(() => expect(count(call)).toBe(3));
    await waitFor(() =>
      expect(document.querySelector("[data-trace-state]")?.textContent).toMatch(/^Bitti/),
    );
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(count(call)).toBe(3);
  });

  it("at scale: 2,000 steps over 9 stations draw 50 rows, page on, and say the trace was cut", async () => {
    const names = ["plan", "fetch", "read", "check", "match", "close", "report", "grade", "parse"];
    n = 0;
    const steps = Array.from({ length: 2000 }, (_, i) =>
      step(names[i < 1900 ? 1 : i % 9] as string, { state: i % 7 === 0 ? "failed" : "ok" }),
    );
    const trace = round({}, steps);
    let best = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 3; i += 1) {
      const start = cpuMs();
      const drawn = render(<TraceView task={trace.task} />);
      best = Math.min(best, cpuMs(start.usage).ms);
      if (i < 2) drawn.unmount();
    }
    console.log(`first draw of 2,000 steps: ${best.toFixed(1)} ms of script time`);
    expect(best).toBeLessThan(200);
    expect(rows()).toHaveLength(50);
    expect(screen.getByText("İlk 2.000 adım gösteriliyor.")).toBeTruthy();
    expect(screen.getByText(/^1–50 \/ 1\.\d{3}$/)).toBeTruthy();
    const user = userEvent.setup();
    for (let i = 0; i < 40; i += 1) {
      const next = screen.getByRole("button", { name: "Sonraki" }) as HTMLButtonElement;
      if (next.disabled) break;
      await user.click(next);
    }
    expect(rows().length).toBeGreaterThan(0);
    expect((screen.getByRole("button", { name: "Sonraki" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });
});
