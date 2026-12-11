// Geçmiş (plan 4, task G.2): the log at the HQ and in a Brain, its head, its states, a job that folds its steps.

import type { HistoryEntry } from "@hq/contracts";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as sample from "../test/fixtures.js";
import { headingIs, OWN, open, signedIn } from "../test/open.js";

const entry = (over: Partial<HistoryEntry>): HistoryEntry => ({
  id: "00000000-0000-0000-0000-0000000000e1",
  job: false,
  steps: 1,
  at: "2026-11-27T13:00:00.000Z",
  kind: "setting",
  act: "section",
  person: { id: "00000000-0000-0000-0000-000000000091", name: "Örnek Kurucu" },
  worker: null,
  target: "B",
  result: "ok",
  cost_usd: null,
  source: "brain_section",
  source_id: null,
  detail: {},
  brain: { slug: "ornek-sirket", name: "Örnek Şirket" },
  ...over,
});

const JOB = "00000000-0000-0000-0000-0000000000f1";
const job = entry({
  id: JOB,
  job: true,
  steps: 2,
  kind: "step",
  act: "read",
  person: null,
  worker: "reader",
  target: null,
  cost_usd: 0.42,
  source: "run_step",
  at: "2026-11-27T13:30:00.000Z",
});
const house = entry({
  id: "00000000-0000-0000-0000-0000000000e2",
  kind: "night",
  act: "copy",
  person: null,
  worker: null,
  target: null,
  brain: null,
  source: "brain",
  at: "2026-11-26T09:00:00.000Z",
});
const page = (entries: HistoryEntry[], total = entries.length) => ({
  entries,
  total,
  page: 1,
  per_page: 50,
  people: [{ id: "00000000-0000-0000-0000-000000000091", name: "Örnek Kurucu" }],
  workers: ["reader"],
});
const lines = () => Array.from(document.querySelectorAll("[data-history-line] [data-row]"));
const count = () => document.querySelector("[data-count]")?.textContent;

describe("Geçmiş", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 27, 15, 0, 0) });
  });

  it("at the HQ: every Brain and the house, newest first by day, with the Brain and the cost", async () => {
    open("/live", {
      ...signedIn,
      "GET /api/history?": [200, page([job, entry({}), house], 3)],
    });
    await headingIs("Geçmiş");
    await waitFor(() => expect(lines()).toHaveLength(3));
    expect(count()).toBe("1 - 3 / 3");
    expect(screen.getByRole("heading", { level: 2, name: "Bugün" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Dün" })).toBeTruthy();
    const first = lines()[0]?.textContent ?? "";
    expect(first).toContain("2 adım");
    expect(first).toContain("Örnek Şirket");
    expect(first).toContain("0,42 $");
    expect(lines()[1]?.textContent).toContain("B alanı değişti");
    expect(lines()[2]?.textContent).toContain("HQ");
  });

  it("money shows only to the roles that may see it", async () => {
    open("/live", {
      ...signedIn,
      "GET /api/me": [200, { ...sample.me, person: { ...sample.me.person, role: "guest" } }],
      "GET /api/history?": [200, page([{ ...job, cost_usd: null }])],
    });
    await waitFor(() => expect(lines()).toHaveLength(1));
    expect(document.body.textContent).not.toMatch(/\$/);
  });

  it("a job opens its steps in place, and Esc folds it", async () => {
    const { count: asked } = open("/live", {
      ...signedIn,
      "GET /api/history?": [200, page([job])],
      [`GET /api/brains/ornek-sirket/history/jobs/${JOB}`]: [
        200,
        {
          steps: [
            entry({
              id: "00000000-0000-0000-0000-0000000000a1",
              kind: "step",
              act: "read",
              worker: "reader",
              person: null,
              target: null,
            }),
            entry({
              id: "00000000-0000-0000-0000-0000000000a2",
              kind: "step",
              act: "wrote",
              worker: "reader",
              person: null,
              target: null,
            }),
          ],
        },
      ],
    });
    await waitFor(() => expect(lines()).toHaveLength(1));
    const row = lines()[0] as HTMLElement;
    fireEvent.click(row);
    await waitFor(() => expect(asked(`GET /api/brains/ornek-sirket/history/jobs/${JOB}`)).toBe(1));
    const opened = row.parentElement as HTMLElement;
    await waitFor(() => expect(within(opened).getAllByRole("listitem")).toHaveLength(2));
    fireEvent.keyDown(row, { key: "Escape" });
    await waitFor(() => expect(within(opened).queryAllByRole("listitem")).toHaveLength(0));
  });

  it("keeps the view in the address: a kind chip asks for that kind and goes with ×", async () => {
    const { count: asked, router } = open("/live?ne=setting", {
      ...signedIn,
      "GET /api/history?kinds=setting": [200, page([entry({})])],
      "GET /api/history?": [200, page([job, entry({})])],
    });
    await waitFor(() => expect(lines()).toHaveLength(1));
    expect(asked("GET /api/history?kinds=setting")).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByRole("button", { name: "Ayar süzgecini kaldır" }));
    await waitFor(() => expect(lines()).toHaveLength(2));
    expect(router.state.location.search).toEqual({});
  });

  it("pages: the count says where, and the next page is in the address", async () => {
    const { router } = open("/live", {
      ...signedIn,
      "GET /api/history?": [200, page([entry({})], 120)],
      "GET /api/history?page=2": [200, { ...page([entry({ target: "C" })], 120), page: 2 }],
    });
    await waitFor(() => expect(count()).toBe("1 - 50 / 120"));
    fireEvent.click(screen.getByRole("button", { name: "Sonraki sayfa" }));
    await waitFor(() => expect(count()).toBe("51 - 100 / 120"));
    expect(router.state.location.search).toEqual({ sayfa: 2 });
  });

  it("empty: one sentence; with filters, one action that takes them away", async () => {
    open("/live?ara=yok", {
      ...signedIn,
      "GET /api/history?q=yok": [200, page([])],
      "GET /api/history?": [200, page([])],
    });
    expect(await screen.findByText("Bu süzgeçlere uyan satır yok.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Süzgeçleri kaldır" }));
    expect(
      await screen.findByText(
        "Henüz bir şey olmadı. Bir iş ya da bir karar olunca satırı burada görünür.",
      ),
    ).toBeTruthy();
  });

  it("an error: one line in place of the rows, with Yeniden dene", async () => {
    open("/live", { ...signedIn, "GET /api/history?": [500, { error: "server_error" }] });
    expect(await screen.findByRole("button", { name: "Yeniden dene" })).toBeTruthy();
  });

  it("in a Brain: its own log, under its Geçmiş tab, with no Brain column", async () => {
    const { count: asked } = open(`${OWN}/live`, {
      ...signedIn,
      "GET /api/brains/ornek-sirket/history?": [200, page([entry({})])],
    });
    await waitFor(() => expect(lines()).toHaveLength(1));
    expect(asked("GET /api/brains/ornek-sirket/history?")).toBeGreaterThanOrEqual(1);
    expect(lines()[0]?.textContent).not.toContain("Örnek Şirket");
  });

  describe("opening a line", () => {
    const SLUG = "ornek-sirket";
    const SET = "00000000-0000-0000-0000-0000000000c1";
    const ACT = "00000000-0000-0000-0000-0000000000d1";
    const CLAIM = "00000000-0000-0000-0000-0000000000d2";
    const change = entry({
      id: "00000000-0000-0000-0000-0000000000c2",
      kind: "change",
      act: "fix",
      target: null,
      source: "change_set",
      source_id: SET,
      detail: { lines: 12 },
    });
    const fact = entry({
      id: "00000000-0000-0000-0000-0000000000d3",
      kind: "fact",
      act: "confirm",
      target: "Örnek bilgi",
      source: "claim_act",
      source_id: ACT,
      detail: { claim_id: CLAIM },
    });
    const HISTORY = `GET /api/brains/${SLUG}/history?`;
    const opened = async (e: HTMLElement | undefined) => {
      fireEvent.click(e as HTMLElement);
      return screen.findByText("Ne zaman");
    };
    const undoChange = `POST /api/brains/${SLUG}/changes/${SET}/undo`;
    const undoFact = `POST /api/brains/${SLUG}/claims/${CLAIM}/acts/${ACT}/undo`;

    it("Geri al on a change line undoes the set once and asks the history again", async () => {
      const { count: asked } = open(`${OWN}/live`, {
        ...signedIn,
        [HISTORY]: [200, page([change])],
        [undoChange]: [202, { task_id: "00000000-0000-0000-0000-0000000000c9" }],
      });
      await waitFor(() => expect(lines()).toHaveLength(1));
      await opened(lines()[0] as HTMLElement);
      expect(screen.getByText("Dokunulan bilgi")).toBeTruthy();
      const before = asked(HISTORY);
      fireEvent.click(screen.getByRole("button", { name: "Geri al" }));
      await waitFor(() => expect(asked(undoChange)).toBe(1));
      await waitFor(() => expect(asked(HISTORY)).toBeGreaterThan(before));
    });

    it("Geri al on a fact line takes back that act", async () => {
      const { count: asked } = open(`${OWN}/live`, {
        ...signedIn,
        [HISTORY]: [200, page([fact])],
        [undoFact]: [200, { act: {} }],
      });
      await waitFor(() => expect(lines()).toHaveLength(1));
      await opened(lines()[0] as HTMLElement);
      fireEvent.click(screen.getByRole("button", { name: "Geri al" }));
      await waitFor(() => expect(asked(undoFact)).toBe(1));
    });

    it("no Geri al for a step, a house line, a guest, or an act shown as taken back", async () => {
      const undoLine = entry({
        id: "00000000-0000-0000-0000-0000000000c3",
        kind: "undo",
        act: "fix",
        source: "change_set",
        source_id: SET,
      });
      open("/live", {
        ...signedIn,
        "GET /api/history?": [200, page([job, house, undoLine, change])],
      });
      await waitFor(() => expect(lines()).toHaveLength(4));
      for (const l of lines()) fireEvent.click(l);
      await waitFor(() => expect(screen.getAllByText("Ne zaman").length).toBeGreaterThan(1));
      expect(screen.queryByRole("button", { name: "Geri al" })).toBeNull();
    });

    it("no Geri al for a guest", async () => {
      open(`${OWN}/live`, {
        ...signedIn,
        "GET /api/me": [200, { ...sample.me, person: { ...sample.me.person, role: "guest" } }],
        [HISTORY]: [200, page([change])],
      });
      await waitFor(() => expect(lines()).toHaveLength(1));
      await opened(lines()[0] as HTMLElement);
      expect(screen.queryByRole("button", { name: "Geri al" })).toBeNull();
    });

    it("a setting line shows Önce and Sonra", async () => {
      const setting = entry({
        detail: {
          before: { name: null, color: null, definition: null },
          after: { name: "Örnek ad", color: "data-3", definition: "Örnek tanım" },
        },
      });
      open(`${OWN}/live`, { ...signedIn, [HISTORY]: [200, page([setting])] });
      await waitFor(() => expect(lines()).toHaveLength(1));
      await opened(lines()[0] as HTMLElement);
      // One head row, then a row for each field that changed; a colour is its square and a word.
      expect(screen.getAllByText("Önce").length).toBe(1);
      expect(screen.getByText("Örnek ad")).toBeTruthy();
      expect(screen.getByText("Renk 3")).toBeTruthy();
      expect(screen.getByText("Türün rengi")).toBeTruthy();
      expect(screen.getByText("Örnek tanım")).toBeTruthy();
    });

    it("a refusal shows its line", async () => {
      open(`${OWN}/live`, {
        ...signedIn,
        [HISTORY]: [200, page([change])],
        [undoChange]: [409, { error: "already_decided" }],
      });
      await waitFor(() => expect(lines()).toHaveLength(1));
      await opened(lines()[0] as HTMLElement);
      fireEvent.click(screen.getByRole("button", { name: "Geri al" }));
      expect(await screen.findByText("Bu zaten geri alınmış.")).toBeTruthy();
    });

    it("cost shows only when the reply carries it", async () => {
      open(`${OWN}/live`, {
        ...signedIn,
        [HISTORY]: [200, page([entry({ cost_usd: 0.42 })])],
      });
      await waitFor(() => expect(lines()).toHaveLength(1));
      await opened(lines()[0] as HTMLElement);
      expect(screen.getByText("Bize maliyeti")).toBeTruthy();
    });
  });
});
