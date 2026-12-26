// The deep pages of a team, a case and a run, from sample answers: what is shown first, what a press opens, what a
// page says when there is nothing, and what a person without the right does not get.

import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setApiRoot } from "../api/client.js";
import { makeQueryClient } from "../api/queries.js";
import { csvOf } from "./report/csv.js";
import { makeWorkRouter, WorkApp } from "./WorkApp.js";

const TEAM = "arastirma";
const team = { key: TEAM, name: "Araştırma", product: "newfleet" };
const face = { no: 1, name: "Örnek Kahve", logo: null, sector: "Kahve" };

const frame = (decide: boolean) => ({
  workspace: { name: "Örnek Ajans", logo: null, timeZone: "Europe/Istanbul" },
  person: { id: "p", name: "Örnek Derya", email: "derya@example.org", role: "viewer", title: null },
  can: { start: decide, decide, configure: false, manage: false },
  sides: { hub: false, panel: false },
  teams: [{ ...team, running: 0, waits: 0 }],
  products: [],
  waits: 0,
  setup: { done: true, step: 1, of: 1 },
});

const oneCase = {
  ...face,
  team,
  address: null,
  otherNames: [],
  openedAt: "2026-12-20T10:00:00+03:00",
  openedBy: "Örnek Derya",
  lookedAt: null,
  stage: { key: "karar", name: "Karar", kind: "waiting" },
  waits: null,
  outcome: "passed",
  verdict: "Aranmalı.",
  reasons: [],
  against: null,
  unknown: null,
  advice: null,
  score: null,
  gates: [],
  evidence: null,
  runs: [],
  hasReport: true,
};

const score = {
  line: 65,
  value: 70,
  possible: 76,
  parts: [
    {
      key: "ihtiyac",
      name: "İhtiyaç",
      points: 70,
      possible: 76,
      of: 100,
      signals: [
        {
          key: "olay",
          ask: "Taze bir olay var mı?",
          points: 8,
          possible: 14,
          of: 16,
          answer: "half",
          because: "Olay rakipte.",
          heldBack: "Kaynak açılmadı.",
          claims: [],
          levels: [
            { key: "full", points: 16, when: "Markada değişiklik var" },
            { key: "half", points: 8, when: "Değişiklik rakipte" },
          ],
        },
      ],
    },
  ],
  rules: [],
  moves: [
    { text: "Küçük değişiklik", points: -2, crosses: false },
    { text: "Büyük değişiklik", points: -8, crosses: true },
  ],
};

const run = {
  id: "r1",
  no: 7,
  team: TEAM,
  about: face,
  goal: "Tam dosya",
  state: "running",
  stage: { name: "Araştırma", n: 1, of: 2 },
  startedAt: "2026-12-23T10:00:00+03:00",
  endedAt: null,
  ms: 60000,
  costUsd: 1,
  limitUsd: 6,
  by: "Örnek Derya",
  line: null,
  teamName: "Araştırma",
  version: 2,
  changes: [],
  stages: [
    {
      key: "kapsama",
      name: "Kapsama",
      kind: "gate",
      state: "done",
      agents: [],
      line: "Yerlere bakıldı",
      ms: null,
      calls: 0,
      searches: 0,
      pages: 0,
      costUsd: 0,
      checks: [{ text: "Gerekli yerlere bakıldı", value: "20 / 20", ok: true }],
    },
  ],
  waits: null,
  totals: { searches: 0, pages: 0, shut: 0, claims: 0, held: 0, dropped: 0 },
  can: { stop: true, goOn: false },
};

const report = {
  about: face,
  team,
  title: "Örnek Kahve: Araştırma",
  at: "2026-12-23T10:00:00+03:00",
  version: 1,
  runNo: 7,
  outcome: "passed",
  verdict: "Aranmalı.",
  summary: [{ text: "Büyüyor.", claims: [] }],
  score: null,
  parts: [],
  claims: [],
  method: {
    questions: 3,
    answered: 2,
    pagesRead: 4,
    pagesShut: 1,
    claims: 0,
    held: 0,
    costUsd: 1,
    ms: 1000,
  },
};

let sent: string[] = [];
function open(path: string, replies: Record<string, unknown>, decide = true) {
  setApiRoot("/api/c");
  sent = [];
  const answers: Record<string, unknown> = { frame: frame(decide), ...replies };
  vi.stubGlobal("fetch", async (address: string, init?: RequestInit) => {
    const key = address.replace("/api/c/work/", "").split("?")[0] as string;
    if (init?.method === "POST") sent.push(key);
    const body = answers[init?.method === "POST" ? key.replace(/\/(stop|go-on)$/, "") : key];
    return new Response(JSON.stringify(body ?? { error: "not_found" }), {
      status: body ? 200 : 404,
      headers: { "content-type": "application/json" },
    });
  });
  const router = makeWorkRouter(createMemoryHistory({ initialEntries: [`/c/alan${path}`] }));
  render(<WorkApp router={router} queries={makeQueryClient()} />);
  return userEvent.setup();
}
const CASE = `teams/${TEAM}/cases/1`;

beforeEach(() => setApiRoot("/api/c"));

describe("a company's page", () => {
  it("shows what would change the result first, the line-crossing move on top, and why on a press", async () => {
    const user = open(`/ekipler/${TEAM}/dosyalar/1/puan`, {
      [CASE]: oneCase,
      [`${CASE}/claims`]: { parts: [], claims: [] },
      [`${CASE}/score`]: score,
    });
    const moves = within(await screen.findByRole("region", { name: "Sonucu ne değiştirir" }));
    expect(moves.getAllByRole("listitem")[0]?.textContent).toContain("62 puan, sınırın altı");
    expect(screen.queryByText("Kaynak açılmadı.", { exact: false })).toBeNull();
    await user.click(screen.getByRole("button", { name: /Taze bir olay var mı/ }));
    expect(screen.getByText(/Kaynak açılmadı\. \(6 puan\)/)).toBeTruthy();
    expect(screen.getByText("(bu dosya)", { exact: false })).toBeTruthy();
  });

  it("says in one sentence that there is no finding yet", async () => {
    open(`/ekipler/${TEAM}/dosyalar/1/bulgular`, {
      [CASE]: oneCase,
      [`${CASE}/claims`]: { parts: [], claims: [] },
    });
    expect(await screen.findByText("Bu dosyada henüz bir bulgu yok.")).toBeTruthy();
  });

  it("has a report with the answer first and the limits said", async () => {
    open(`/ekipler/${TEAM}/dosyalar/1/rapor`, {
      [`${CASE}/report`]: report,
      [`${CASE}/claims`]: { parts: [], claims: [] },
    });
    expect(await screen.findByRole("heading", { level: 1 })).toHaveProperty(
      "textContent",
      "Örnek Kahve: Araştırma",
    );
    expect(screen.getByRole("button", { name: "Yazdır" })).toBeTruthy();
    expect(screen.getByText("Açılamayan ya da izin vermeyen sayfa")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Öneri" })).toBeNull();
  });

  it("proposes after the summary, keeps the ideas that fell with the reason, and says nothing where nobody advised", async () => {
    const advice = {
      service: "Mağaza etkinliği",
      contact: { name: "Örnek Kişi", title: "Pazarlama müdürü", claims: [] },
      opening: "Yeni mağazalarınızı gördük.",
      ideas: [
        {
          text: "Açılış haftası için bir tadım turu",
          service: null,
          because: "Üç mağaza aynı ay açılıyor.",
          couldBreak: "Bütçe bağlanmış olabilir.",
          claims: [],
        },
      ],
      refused: [{ text: "Yılbaşı kutusu", service: null, why: "Geçen yıl yapılmış.", claims: [] }],
    };
    const part = {
      ...{ key: "buyume", name: "Büyüme", lead: "Üç mağaza açılıyor.", lines: [], table: null },
      means: "Açılışlar bizim işimiz.",
    };
    open(`/ekipler/${TEAM}/dosyalar/1/rapor`, {
      [`${CASE}/report`]: { ...report, advice, parts: [part] },
      [`${CASE}/claims`]: { parts: [], claims: [] },
    });
    const said = within(await screen.findByRole("region", { name: "Öneri" }));
    for (const words of ["Mağaza etkinliği", /Örnek Kişi, Pazarlama müdürü/, /Yeni mağazalarınızı/])
      expect(said.getByText(words)).toBeTruthy();
    expect(said.getByText("Açılış haftası için bir tadım turu")).toBeTruthy();
    expect(said.getByText(/Bütçe bağlanmış olabilir/)).toBeTruthy();
    expect(said.getByText(/Geçen yıl yapılmış/)).toBeTruthy();
    expect(screen.getByText("Açılışlar bizim işimiz.")).toBeTruthy();
    expect(
      screen
        .getAllByRole("region")
        .map((r) => r.getAttribute("aria-label"))
        .slice(0, 2),
    ).toEqual(["Özet", "Öneri"]);
  });

  it("does not let a word from a web page become a formula in a spreadsheet", () => {
    const csv = csvOf([
      {
        no: 1,
        text: "=1+1",
        part: { key: "a", name: "A" },
        question: null,
        mark: "guess",
        check: "unchecked",
        because: null,
        quote: null,
        source: null,
        certainty: null,
        event: null,
        carries: [],
        against: [],
      },
    ]);
    expect(csv).toContain(`"'=1+1"`);
  });
});

describe("a run", () => {
  const replies = { [`teams/${TEAM}/runs/r1`]: run };

  it("asks before it stops, and then sends the order", async () => {
    const user = open(`/ekipler/${TEAM}/calismalar/r1`, replies);
    await user.click(await screen.findByRole("button", { name: "Durdur" }));
    expect(sent).toEqual([]);
    const sure = within(screen.getByRole("region", { name: "Durdur" }));
    await user.click(sure.getByRole("button", { name: "Durdur" }));
    expect(sent).toEqual([`teams/${TEAM}/runs/r1/stop`]);
  });

  it("opens a gate's checks, and offers no stop to a viewer", async () => {
    const user = open(`/ekipler/${TEAM}/calismalar/r1`, replies, false);
    await user.click(await screen.findByRole("button", { name: "Kapı: Kapsama, Geçti" }));
    expect(screen.getByText("Gerekli yerlere bakıldı")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Durdur" })).toBeNull();
  });
});

describe("performance", () => {
  const performance = {
    period: { from: "2026-11-26", to: "2026-12-25", name: "Son 30 gün" },
    figures: [
      {
        key: "files",
        name: "Biten dosya",
        value: "12",
        before: "8",
        better: "up",
        how: "Raporu yazılan dosyalar.",
      },
    ],
    gates: [],
    cost: { byStage: [], byWeek: [] },
    agreement: { decided: 0, same: 0, rows: [] },
    sources: [],
    tests: [
      {
        key: "brand",
        name: "Doğru marka",
        asks: "Şirket doğru mu?",
        value: null,
        target: "%100",
        ok: null,
        on: null,
      },
    ],
  };

  it("says how a figure is counted on a press, and that a test has not been run", async () => {
    const team_ = {
      team: {
        ...team,
        about: "Araştırır.",
        words: { case: "Marka", cases: "Markalar" },
        version: { n: 1, publishedAt: "2026-12-01T10:00:00+03:00", by: "Örnek Derya" },
      },
      stages: [],
      waits: [],
      runs: [],
      month: { files: 0, filesPlanned: null, costUsd: 0, limitUsd: null },
    };
    const user = open(`/ekipler/${TEAM}/performans`, {
      [`teams/${TEAM}`]: team_,
      [`teams/${TEAM}/performance`]: performance,
    });
    expect(await screen.findByText("Henüz ölçülmedi")).toBeTruthy();
    expect(screen.queryByText("Raporu yazılan dosyalar.")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Biten dosya: nasıl sayılır" }));
    expect(screen.getByText("Raporu yazılan dosyalar.")).toBeTruthy();
    expect(screen.getByText("Bu dönemde bir karar verilmedi.")).toBeTruthy();
  });
});
