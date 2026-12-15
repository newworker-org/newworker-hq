// F11.8 on Bugün (the server's reads of 14 Dec 2026, PRs 450 to 452): Taslağı aç and Düzelt go to their page, a
// question names its step in its team, a draft Brain's four figures, and the road of a cap card. fetch answers with
// invented replies (Örnek names), parsed through the contract's own shapes.

import { jobReply, queueLine, queueReply, roundLiveReply } from "@hq/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { open, type Replies, signedIn } from "../test/open.js";
import { roundRoad, teamRoad } from "../today/capRoadOf.js";
import { areaOf, draftFigures } from "../today/words.js";
import { HOLD, resetHolds } from "../waiting/hold.js";

const guid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const LOJ = { slug: "ornek-lojistik", name: "Örnek Lojistik" };
const now = Date.now();
const ago = (minutes: number) =>
  new Date(now - minutes * 60_000).toISOString().replace(/\.\d+Z$/, "Z");
const QUEUE = "GET /api/queue?state=open&limit=50";

const line = (n: number, rest: object = {}) =>
  queueLine.parse({
    id: guid(1000 + n),
    kind: "approve",
    title: `Örnek iş ${n}`,
    state: "open",
    created_at: ago(n),
    brain: LOJ,
    points_at: { type: "record", id: guid(5000 + n) },
    ...rest,
  });
const queue = (items: unknown[], more: Replies = {}): Replies => ({
  ...signedIn,
  [QUEUE]: [200, queueReply.parse({ items, next: null, next_id: null, total: items.length })],
  ...more,
});
const win = () => document.querySelector('[data-win-id="karar"]') as HTMLElement | null;

const live = (rest: { step?: string | null; open?: string[]; pass?: number } = {}) =>
  roundLiveReply.parse({
    round: {
      task_id: guid(7001),
      depth: "standard",
      state: "person",
      started_at: ago(60),
      step: rest.step ?? null,
      pass: rest.pass ?? 3,
      passes: 3,
      waits: null,
      now: null,
      counts: { sites: 14, pages: 212, facts: 11, links: 4 },
      cost_usd: 12,
      cap_usd: 12,
    },
    sites: [],
    events: [],
    cursor: "0.0",
    reset: false,
    open_questions: (rest.open ?? []).map((text, i) => ({
      key: `T${i + 1}`,
      area: "T",
      area_name: "Teslim",
      text,
    })),
  });

const STEP = (worker: string, n: number, rest: object = {}) => ({
  id: guid(8000 + n),
  parent_id: null,
  worker,
  kind: "summary",
  state: "done",
  wait_reason: null,
  stop_reason: null,
  started_at: ago(30),
  ended_at: ago(20),
  last: null,
  cost_usd: 0.1,
  ...rest,
});
const job = (steps: object[]) =>
  jobReply.parse({
    job: {
      id: guid(7002),
      worker: "debriefer",
      kind: "summary",
      brain: LOJ,
      started_by: null,
      state: "person",
      wait: null,
      at: null,
      stop_reason: null,
      ended_by: null,
      started_at: ago(30),
      ended_at: null,
      cost_usd: 1,
      steps,
      more: false,
      notes: [],
    },
  }).job;
const TEAM = {
  key: "toplanti",
  steps: [
    { id: "a", worker: "debriefer", name: "Özetçi" },
    { id: "b", worker: "critic", name: null },
    { id: "c", worker: "deck", name: "Sunumcu" },
  ].map((s) => ({
    ...s,
    planned: true,
    service: null,
    next: null,
    loop: null,
    branch: null,
    gate: null,
    line: null,
  })),
};

beforeEach(() => {
  HOLD.ms = 60;
  resetHolds();
});
afterEach(() => {
  HOLD.ms = 10_000;
  resetHolds();
});

describe("the road of a cap card", () => {
  it("a research round: Ara, Oku, Yaz, Denetle with counts, its step lit, Tur 3 / 3 and the open questions", () => {
    const r = roundRoad(live({ step: "read", open: ["Depo sayısı kaç?", "Filoda kaç araç var?"] }));
    expect(r.steps.map((s) => s.name)).toEqual(["Ara", "Oku", "Yaz", "Denetle"]);
    expect(r.steps.map((s) => s.count)).toEqual(["14 site", "212 sayfa", "11 bilgi", null]);
    expect(r.at).toBe(1);
    expect(r.pass).toBe("Tur 3 / 3");
    expect(r.open).toEqual(["Depo sayısı kaç?", "Filoda kaç araç var?"]);
  });

  it("Denetle counts what it let stand and threw out; nothing before it judged, or from an older server", () => {
    const at = (counts: Record<string, number>) => {
      const l = live();
      return roundRoad({ ...l, round: { ...l.round, counts: { ...l.round.counts, ...counts } } })
        .steps[3]?.count;
    };
    expect(at({ passed: 1200, thrown: 0 })).toBe("1.200 geçti");
    expect(at({ passed: 9, thrown: 3 })).toBe("9 geçti · 3 atıldı");
    expect(at({ passed: 0, thrown: 0 })).toBeNull();
    expect(at({})).toBeNull();
  });

  it("a round that waits on its cap runs no step: the last step that left something is lit", () => {
    expect(roundRoad(live()).at).toBe(2);
    expect(roundRoad(live({ pass: 0 })).pass).toBeNull();
  });

  it("a team's job: the team's steps by name, the counts its steps wrote, the step that waits on the cap lit", () => {
    const r = teamRoad(
      TEAM,
      job([
        STEP("debriefer", 1, { last: { verb: "wrote", at: ago(21), count: 7, unit: "bilgi" } }),
        STEP("critic", 2, { state: "waiting", wait_reason: "cap", ended_at: null }),
      ]),
    );
    expect(r?.steps.map((s) => s.name)).toEqual(["Özetçi", "Eleştirmen", "Sunumcu"]);
    expect(r?.steps.map((s) => s.count)).toEqual(["7 bilgi", null, null]);
    expect(r?.at).toBe(1);
    expect(r?.pass).toBeNull();
  });

  it("the window draws the round's road under the bar", async () => {
    const { user } = open(
      "/today",
      queue(
        [
          line(1, {
            kind: "spend",
            points_at: { type: "task", id: guid(7003) },
            cap: {
              cap: "round",
              raisable: true,
              waiting: 2,
              cap_usd: 12,
              spent_usd: 12,
              job: { id: guid(7001), worker: "research-plan", kind: "research" },
            },
          }),
        ],
        {
          [`GET /api/brains/ornek-lojistik/research/${guid(7001)}/live?open=1`]: [
            200,
            live({ step: "write", open: ["Depo sayısı kaç?"] }),
          ],
        },
      ),
    );
    await user.click(await screen.findByRole("button", { name: "Sırayla karar ver · 1" }));
    await waitFor(() => expect(win()?.querySelector("[data-road]")).toBeTruthy());
    const w = win() as HTMLElement;
    const lit = w.querySelector('[aria-current="step"]');
    expect(lit?.textContent).toContain("Yaz");
    expect(lit?.textContent).toContain("Tur 3 / 3");
    expect(within(w).getByText("Açık kalan 1 soru")).toBeTruthy();
    expect(within(w).getByText("Depo sayısı kaç?")).toBeTruthy();
  });
});

describe("question and draft values (F11.6, PR 451)", () => {
  it("a question names its team and its step: Toplantı ekibi · adım 3 / 5", () => {
    const l = line(1, {
      kind: "question",
      team: { key: "toplanti", name: "Toplantı ekibi" },
      step: { n: 3, m: 5 },
    });
    expect(areaOf(l)).toBe("Toplantı ekibi · adım 3 / 5");
  });

  it("a draft Brain's four figures, its report number as R-0003", () => {
    const l = line(1, {
      points_at: { type: "report", id: guid(7001) },
      approval: "draft_brain",
      draft: { facts: 125, topics: 20, unknowns: 35, number: 3 },
    });
    expect(draftFigures(l)).toEqual([
      { value: "125", label: "Bilgi" },
      { value: "20", label: "Konu" },
      { value: "35", label: "Bilinmeyen" },
      { value: "R-0003", label: "Rapor" },
    ]);
    const older = line(2, {
      points_at: { type: "report", id: guid(7002) },
      approval: "draft_brain",
      draft: { facts: 1, topics: 1, unknowns: 0, number: null },
    });
    expect(draftFigures(older).map((f) => f.label)).toEqual(["Bilgi", "Konu", "Bilinmeyen"]);
  });
});

describe("Taslağı aç and Düzelt go to their page", () => {
  it("Taslağı aç opens the draft's own report page and decides nothing", async () => {
    const { router, user, calls } = open(
      "/today",
      queue([line(1, { points_at: { type: "report", id: guid(7001) }, approval: "draft_brain" })]),
    );
    await user.click(await screen.findByRole("button", { name: "Taslağı aç" }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/brains/ornek-lojistik/reports/${guid(7001)}`),
    );
    expect(calls.some((c) => c.call.includes("/decide"))).toBe(false);
  });

  it("Düzelt opens the team that made the output", async () => {
    const { router, user } = open(
      "/today",
      queue([
        line(1, {
          points_at: { type: "task", id: guid(7001) },
          approval: "team_output",
          team: { key: "toplanti", name: "Toplantı ekibi" },
        }),
      ]),
    );
    await user.click(await screen.findByRole("button", { name: "Düzelt" }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/brains/ornek-lojistik/teams/toplanti"),
    );
  });
});
