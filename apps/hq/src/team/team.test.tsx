// A team's window (F1.k, sitting 1 B5): the road and the job in hand, what it draws for each state of the bench, the
// reads it makes, Yaptıkları, and the two ways to open it. fetch answers with invented replies (Örnek names).

import { brainTeamsReply, teamJobsReply, teamOutputsReply } from "@hq/contracts";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { TEAM_STATES, TeamStage } from "../bench/team.js";
import * as sample from "../test/fixtures.js";
import { open, type Replies, signedIn } from "../test/open.js";
import { windows } from "../ui/parts/Window.js";
import { cardOf, isOpen, outputTarget, roadOf, stateOf, stepAt } from "./derive.js";
import { openTeam, stateWord, TEAM_TABS } from "./TeamWindow.js";

const guid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const NOW = Date.now();
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
const step = (worker: string, gate = false) => ({
  id: worker,
  worker,
  planned: false,
  service: null,
  next: null,
  loop: null,
  branch: null,
  gate: gate ? { item: "approve", label: "Onay" } : null,
});
const TEAM = {
  key: "teklif",
  mark: "TE",
  name: "Örnek teklif ekibi",
  starts: [],
  open_jobs: 1,
  line: "Gelen talebe teklif taslağı yazar.",
  steps: [step("reader"), step("checker"), step("reporter", true)],
};
const ARASTIRMA = {
  key: "arastirma",
  mark: "AR",
  name: "Araştırma",
  starts: ["research"],
  open_jobs: 0,
  line: "Bir şirketi açık kaynaklardan araştırır.",
  steps: [step("research-plan")],
};
const BEYIN = { key: "beyin", mark: "BE", name: "Beyin ekibi", starts: ["upload"], open_jobs: 0 };
const job = (n: number, rest: object = {}) => ({
  id: guid(n),
  worker: "reader",
  kind: "research",
  brain: { slug: "ornek-sirket", name: "Örnek Şirket" },
  started_by: null,
  state: "running",
  wait: null,
  at: { step_id: guid(90), worker: "checker", state: "running", since: ago(5), done: 3, total: 14 },
  stop_reason: null,
  ended_by: null,
  started_at: ago(12),
  ended_at: null,
  cost_usd: 0.77,
  ...rest,
});
const jobs = (list: object[]) =>
  teamJobsReply.parse({ jobs: list, next: null, next_id: null }) as never;
const output = (n: number, fate: string, rest: object = {}) => ({
  job_id: guid(n),
  result: { kind: "report", id: guid(500 + n), code: `R-000${n}`, title: "Teklif taslağı" },
  for: { kind: "company", name: "Örnek Market" },
  fate,
  decided_at: fate === "waiting" ? null : ago(60),
  by: null,
  ended_at: ago(70),
  cost_usd: 0.64,
  ...rest,
});
const OUTS = teamOutputsReply.parse({
  outputs: [output(6, "waiting"), output(5, "approved"), output(4, "rejected")],
  counts: { jobs: 12, approved: 9, corrected: 0, rejected: 1, waiting: 1 },
  next: null,
  next_id: null,
});
const EMPTY = teamOutputsReply.parse({
  outputs: [],
  counts: { jobs: 0, approved: 0, corrected: 0, rejected: 0, waiting: 0 },
  next: null,
  next_id: null,
});
const B = "GET /api/brains/ornek-sirket/teams";
const replies = (more: Replies = {}): Replies => ({
  ...signedIn,
  [B]: [200, brainTeamsReply.parse({ teams: [ARASTIRMA, TEAM, BEYIN] })],
  [`${B}/teklif/jobs`]: [200, jobs([job(1)])],
  [`${B}/teklif/outputs`]: [200, OUTS],
  [`${B}/beyin/jobs`]: [200, jobs([])],
  [`${B}/beyin/outputs`]: [200, EMPTY],
  ...more,
});
const win = (key: string) => document.querySelector(`[data-win-id="team-ornek-sirket-${key}"]`);

beforeEach(() => {
  cleanup();
  windows.reset();
});

describe("the road and the job in hand", () => {
  const team = { key: "teklif", steps: TEAM.steps } as never;
  const j = job(1) as never;
  it("ticks what is done, lights the step at work, numbers the rest, and ends at the gate", () => {
    const road = roadOf(team, j, NOW);
    expect(road.nodes.map((n) => [n.name, n.state])).toEqual([
      ["Okuyucu", "done"],
      ["Denetçi", "on"],
      ["Raporcu", "todo"],
    ]);
    expect(road.nodes[1]?.sub).toBe("Çalışıyor · 3/14");
    expect(road.gate).toBe(true);
    expect(roadOf(team, job(1, { state: "person" }) as never, NOW).nodes[1]?.state).toBe("wait");
    expect(roadOf(team, null, NOW).nodes.every((n) => n.state === "todo")).toBe(true);
  });
  it("gives the Beyin ekibi its four steps and no gate", () => {
    const road = roadOf({ key: "beyin", steps: [] } as never, null, NOW);
    expect(road.nodes.map((n) => n.name)).toEqual(["Geldi", "Okundu", "Ayrıldı", "Anlaşıldı"]);
    expect(road.gate).toBe(false);
    expect(stepAt({ key: "beyin" }, job(1, { at: { worker: "sorter" } }) as never)).toBe(2);
  });
  it("draws the card from the job: its step of the road, its cost, and nothing for a role with no money", () => {
    const dollars = (n: number) => `${n} $`;
    const card = cardOf(team, j, "ornek-sirket", dollars);
    expect(card.step).toBe("2/3 adım");
    expect(card.who).toBe("Örnek Şirket için");
    expect(card.cost).toBe("0.77 $");
    expect(
      cardOf(team, job(1, { cost_usd: null }) as never, "ornek-sirket", dollars).cost,
    ).toBeNull();
    expect(cardOf(team, job(1, { at: null }) as never, "ornek-sirket", dollars).step).toBeNull();
  });
  it("says Çalışıyor, Sizi bekliyor, Hazır or Duraklatıldı, a pause winning", () => {
    const one = (state: string) => [job(1, { state })] as never;
    expect(stateOf({ paused: null }, one("running"))).toBe("Çalışıyor");
    expect(stateOf({ paused: null }, one("person"))).toBe("Sizi bekliyor");
    expect(stateOf({ paused: null }, one("done"))).toBe("Hazır");
    const paused = { reason: "x", by: { id: guid(1), name: "Örnek" }, at: ago(1) };
    expect(stateOf({ paused }, one("running"))).toBe("Duraklatıldı");
    expect(isOpen(job(1, { state: "done" }) as never)).toBe(false);
  });
  it("opens an output where the app opens what a job made", () => {
    const o = (kind: "batch" | "report" | "output" | null) => ({
      job_id: guid(1),
      result: kind ? { kind, id: guid(2) } : null,
    });
    expect(outputTarget("ornek-sirket", o("report")).to).toBe("/brains/$slug/reports");
    expect(outputTarget("ornek-sirket", o("batch")).to).toBe("/brains/$slug/uploads/$batch");
    expect(outputTarget("ornek-sirket", o("output")).to).toBe("/jobs/$id");
    expect(outputTarget("ornek-sirket", o(null)).to).toBe("/jobs/$id");
  });
});

describe("the bench states", () => {
  const stage = (state: (typeof TEAM_STATES)[number]) => {
    render(<TeamStage state={state} wide={false} />);
    return screen.getByRole("dialog", { hidden: true }).parentElement as HTMLElement;
  };
  it.each(TEAM_STATES)("draws %s", (state) => {
    render(<TeamStage state={state} wide={false} />);
    expect(document.querySelector(`[data-win-stage="${state}"]`)).toBeTruthy();
  });
  it("at work: the road with its one lit step, the card with its cost, İşi aç", () => {
    render(<TeamStage state="work" wide={false} />);
    expect(screen.getByText("Örnek teklif ekibi")).toBeTruthy();
    expect(document.querySelector('[data-node="on"]')).toBeTruthy();
    expect(document.querySelector('[data-node="gate"]')?.textContent).toContain(
      "siz onaylamadan dışarı çıkmaz",
    );
    expect(screen.getByRole("button", { name: "İşi aç" })).toBeTruthy();
    expect(screen.getByText("0,77 $")).toBeTruthy();
    expect(screen.getByText("Çalışıyor")).toBeTruthy();
  });
  it("waiting: the question under the card", () => {
    render(<TeamStage state="waiting" wide={false} />);
    expect(screen.getByText("Kararınızı bekliyor")).toBeTruthy();
    expect(document.querySelector("[data-decision]")).toBeTruthy();
    expect(document.querySelector('[data-node="wait"]')).toBeTruthy();
  });
  it("idle: Şu an iş yok., what it can start, its last three", () => {
    render(<TeamStage state="idle" wide={false} />);
    expect(screen.getAllByText("Şu an iş yok.").length).toBeGreaterThan(0);
    expect(document.querySelector("[data-last]")?.querySelectorAll("[data-output]")).toHaveLength(
      3,
    );
    expect(screen.getByText("Hepsi · 5")).toBeTruthy();
  });
  it("paused: Duraklatıldı in grey, no card to start from, and no road lit", () => {
    render(<TeamStage state="paused" wide={false} />);
    expect(screen.getAllByText("Duraklatıldı").length).toBeGreaterThan(0);
    expect(document.querySelector('[data-node="on"]')).toBeNull();
    expect(document.querySelector("[data-last]")).toBeNull();
  });
  it("Beyin ekibi: Geldi to Anlaşıldı and no gate", () => {
    render(<TeamStage state="beyin" wide={false} />);
    expect(screen.getByText("Anlaşıldı")).toBeTruthy();
    expect(document.querySelector('[data-node="gate"]')).toBeNull();
    expect(screen.getByRole("button", { name: /Dosya ekle/ })).toBeTruthy();
  });
  it("Yaptıkları: three head figures and rows of 48; with none, one sentence", () => {
    const { unmount } = render(<TeamStage state="made" wide={false} />);
    const figs = document.querySelector("[data-figs]") as HTMLElement;
    expect(figs.textContent).toContain("12iş");
    expect(figs.textContent).toContain("9onaylandı");
    expect(figs.textContent).toContain("1reddedildi");
    expect(figs.textContent).not.toContain("düzeltildi");
    expect(document.querySelectorAll("[data-output]")).toHaveLength(5);
    unmount();
    render(<TeamStage state="made-empty" wide={false} />);
    expect(screen.getByText("Bu ekip henüz bir iş bitirmedi.")).toBeTruthy();
  });
  it("two windows: a team and another, each with its own tabs, no Mesaj", () => {
    render(<TeamStage state="two" wide={false} />);
    expect(document.querySelectorAll("[data-win-id]").length).toBe(2);
    expect(screen.queryByRole("tab", { name: "Mesaj" })).toBeNull();
    expect(TEAM_TABS.map((t) => t.label)).toEqual(["Şimdi", "Yaptıkları"]);
  });
});

describe("the head's state word", () => {
  it("carries the blink square only before Çalışıyor", () => {
    expect(stateWord("Hazır")).toBe("Hazır");
    expect(stateWord("Sizi bekliyor")).toBe("Sizi bekliyor");
    expect(stateWord("Duraklatıldı")).toBe("Duraklatıldı");
    const { container } = render(<>{stateWord("Çalışıyor")}</>);
    expect(container.querySelectorAll(".live-blink")).toHaveLength(1);
    expect(container.textContent).toBe("Çalışıyor");
  });
});

describe("in the app", () => {
  it("openTeam opens the window with the team's name, its state word, the Brain chip and the road", async () => {
    open("/brains/ornek-sirket/teams/arastirma", replies({ ...arastirma() }));
    await screen.findByRole("heading", { level: 1 });
    act(() => openTeam("ornek-sirket", "teklif"));
    await waitFor(() => expect(win("teklif")).toBeTruthy());
    const w = within(win("teklif") as HTMLElement);
    await w.findByText("Okuyucu");
    expect(w.getByText("Örnek teklif ekibi")).toBeTruthy();
    expect(w.getByText("Çalışıyor")).toBeTruthy();
    // The state word of the head has the 6 px blink before it (the utility stands still with less motion).
    const sub = (win("teklif") as HTMLElement).querySelector("[data-win-head] .live-blink");
    expect(sub?.className).toContain("size-1.5");
    expect(w.getByText("Gelen talebe teklif taslağı yazar.")).toBeTruthy();
    expect(w.getByRole("button", { name: "İşi aç" })).toBeTruthy();
    expect(w.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Şimdi", "Yaptıkları"]);
  });

  it("Yaptıkları reads the outputs: the counts of 30 days, then a row each, the fate in words", async () => {
    const { user } = open("/brains/ornek-sirket/teams/arastirma", replies({ ...arastirma() }));
    await screen.findByRole("heading", { level: 1 });
    act(() => openTeam("ornek-sirket", "teklif"));
    await waitFor(() => expect(win("teklif")).toBeTruthy());
    const w = within(win("teklif") as HTMLElement);
    await user.click(await w.findByRole("tab", { name: "Yaptıkları" }));
    await w.findByText("R-0005");
    expect(w.getByText("Bekliyor")).toBeTruthy();
    expect(w.getByText("Onaylandı")).toBeTruthy();
    expect(w.getByText("Reddedildi")).toBeTruthy();
    expect((document.querySelector("[data-figs]") as HTMLElement).textContent).toContain("12iş");
  });

  it("a team that finished nothing says so", async () => {
    const { user } = open("/brains/ornek-sirket/teams/arastirma", replies({ ...arastirma() }));
    await screen.findByRole("heading", { level: 1 });
    act(() => openTeam("ornek-sirket", "beyin"));
    await waitFor(() => expect(win("beyin")).toBeTruthy());
    const w = within(win("beyin") as HTMLElement);
    await w.findByText("Anlaşıldı");
    await user.click(w.getByRole("tab", { name: "Yaptıkları" }));
    await w.findByText("Bu ekip henüz bir iş bitirmedi.");
  });

  it("asked twice it is one window", async () => {
    open("/brains/ornek-sirket/teams/arastirma", replies({ ...arastirma() }));
    await screen.findByRole("heading", { level: 1 });
    act(() => openTeam("ornek-sirket", "teklif"));
    act(() => openTeam("ornek-sirket", "teklif"));
    await waitFor(() => expect(win("teklif")).toBeTruthy());
    expect(document.querySelectorAll('[data-win-id="team-ornek-sirket-teklif"]')).toHaveLength(1);
  });
});

/** Araştırma's own page is where these tests stand: its reads are answered too. */
function arastirma(): Replies {
  return {
    [`${B}/arastirma/jobs`]: [200, jobs([])],
    [`${B}/arastirma/outputs`]: [200, EMPTY],
    "GET /api/brains/ornek-sirket": [200, { ...sample.brain, brain: sample.own }],
  };
}
