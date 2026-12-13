// İşler (SPEC A5): tabs with counts, Benim | Hepsi, kind chips, rows of 48, pages of fifty, empty.

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { IslerView } from "./Isler.js";
import type { JobLine } from "./jobs.js";

const NOW = Date.parse("2026-12-13T12:00:00Z");
const hex = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const job = (n: number, over: Partial<JobLine> = {}): JobLine =>
  ({
    id: hex(n),
    worker: "okuyucu",
    kind: "upload",
    brain: { slug: "ornek-lojistik", name: "Örnek Lojistik" },
    started_by: { id: "me", name: "Örnek Kişi" },
    state: "running",
    wait: null,
    at: {
      step_id: hex(900 + n),
      worker: "okuyucu",
      state: "running",
      since: new Date(NOW).toISOString(),
      done: 1,
      total: 2,
    },
    stop_reason: null,
    ended_by: null,
    started_at: new Date(NOW - n * 60_000).toISOString(),
    ended_at: null,
    cost_usd: 0.62,
    ...over,
  }) as JobLine;

const view = (jobs: JobLine[], onOpen = vi.fn()) =>
  render(
    <IslerView
      jobs={jobs}
      me="me"
      now={NOW}
      showBrain
      nameOf={(j) => `Yükleme ${j.id.slice(-2)}`}
      onOpen={onOpen}
    />,
  );

describe("İşler", () => {
  it("has the three tabs with counts and a Brain's colour line under each name", () => {
    view([
      job(1),
      job(2, { state: "person" }),
      job(3, { state: "done", at: null, ended_at: new Date(NOW).toISOString() }),
    ]);
    expect(screen.getByRole("tab", { name: /Süren/ }).textContent).toContain("1");
    expect(screen.getByRole("tab", { name: /Sizi bekleyen/ }).textContent).toContain("1");
    expect(screen.getByRole("tab", { name: /Biten/ }).textContent).toContain("1");
    expect(screen.getByText("Örnek Lojistik")).toBeTruthy();
  });

  it("Hepsi adds what others and the agents started; a press on a row opens that job", async () => {
    const onOpen = vi.fn();
    const user = userEvent.setup();
    view([job(1), job(2, { started_by: null })], onOpen);
    const rows = () => document.querySelectorAll("[data-row] button");
    expect(rows()).toHaveLength(1);
    await user.click(screen.getAllByRole("button", { name: "Hepsi" })[0] as HTMLElement);
    expect(screen.getByRole("tab", { name: /Süren/ }).textContent).toContain("2");
    expect(rows()).toHaveLength(2);
    await user.click(rows()[0] as HTMLElement);
    expect(onOpen).toHaveBeenCalled();
  });

  it("pages over fifty rows, and says 1–50 / 120", async () => {
    const user = userEvent.setup();
    view(Array.from({ length: 120 }, (_, i) => job(i + 1)));
    const range = () => document.querySelector("[data-range]")?.textContent;
    expect(range()).toBe("1–50 / 120");
    await user.click(screen.getByRole("button", { name: "Sonraki" }));
    expect(range()).toBe("51–100 / 120");
  });

  it("empty: Henüz iş yok", () => {
    view([]);
    expect(screen.getByText("Henüz iş yok")).toBeTruthy();
    expect(
      within(document.querySelector("[data-range]") as HTMLElement).queryByText("1–"),
    ).toBeNull();
  });
});
