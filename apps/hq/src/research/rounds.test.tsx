// The rounds in the start window, "Bir tur daha", and the live mark on Araştır.

import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeQueryClient } from "../api/queries.js";
import * as sample from "../test/fixtures.js";
import { answerWith, later, open, type Replies, signedIn } from "../test/open.js";
import { StartWindow } from "./StartWindow.js";

const BRAIN = "ornek-danismanlik";
const ROUNDS = `GET /api/brains/${BRAIN}/research`;
const RESEARCH = `POST /api/brains/${BRAIN}/research`;
const here = { slug: BRAIN, name: "Örnek Danışmanlık" };
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

type State = "queued" | "running" | "waiting" | "person" | "done" | "failed" | "stopped";
const round = (n: number, state: State = "done", more: object = {}) => ({
  task_id: id(n),
  depth: "standard",
  state,
  started_at: "2026-12-03T10:00:00Z",
  questions_asked: 14,
  questions_answered: 9,
  pages_read: 1234,
  new_claims: 31,
  gaps_left: 5,
  make_deck: false,
  cost_usd: 7.5,
  ...more,
});
const list = (rounds: object[]): Replies => ({ [ROUNDS]: [200, { rounds }] });

function window_(replies: Replies, queries = makeQueryClient()) {
  const server = answerWith({ ...signedIn, ...replies });
  const started = vi.fn();
  render(
    <QueryClientProvider client={queries}>
      <StartWindow open brain={here} onClose={() => {}} onStarted={started} />
    </QueryClientProvider>,
  );
  return { ...server, queries, started, user: userEvent.setup() };
}

/** The list as another tab changes it: each read answers what `now` holds at that moment. */
const changing = (first: object[]) => {
  const at = { now: first };
  const reply = () => new Response(JSON.stringify({ rounds: at.now }), { status: 200 });
  return { at, replies: { [ROUNDS]: reply } as Replies };
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Son turlar", () => {
  it("says so when there is no round, and the window is as before", async () => {
    window_(list([]));
    expect(await screen.findByText("Bu Beyinde henüz tur yok.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Başlat" })).toBeTruthy();
    expect(screen.queryByText("Bir tur daha", { exact: false })).toBeNull();
  });

  it("draws one round in two rows, with Sunum, and no money", async () => {
    window_(list([round(1, "done", { make_deck: true })]));
    const rounds = await screen.findByRole("region", { name: "Son turlar" });
    expect(within(rounds).getByText(/Standart/)).toBeTruthy();
    expect(within(rounds).getByText("Bitti")).toBeTruthy();
    expect(within(rounds).getByText("Sunum")).toBeTruthy();
    expect(
      within(rounds).getByText("9/14 soru · 1.234 sayfa · 31 yeni bilgi · 5 açık soru"),
    ).toBeTruthy();
    expect(rounds.textContent).not.toContain("$");
  });

  it("shows three, then all twenty on Tümü, and says the last twenty are shown", async () => {
    const twenty = Array.from({ length: 20 }, (_, i) => round(i + 1));
    const { user } = window_(list(twenty));
    const rounds = await screen.findByRole("region", { name: "Son turlar" });
    expect(within(rounds).getAllByRole("listitem")).toHaveLength(3);
    expect(within(rounds).queryByText("Son 20 tur gösterilir.")).toBeNull();
    await user.click(within(rounds).getByRole("button", { name: "Tümü (20)" }));
    expect(within(rounds).getAllByRole("listitem")).toHaveLength(20);
    expect(within(rounds).getByText("Son 20 tur gösterilir.")).toBeTruthy();
    // The twenty scroll inside their own bounded height, so the form stays where it was.
    const scroller = within(rounds).getByRole("list");
    expect(scroller.className).toMatch(/max-h-\[13rem\]/);
    expect(scroller.className).toMatch(/overflow-y-auto/);
    expect(scroller.tabIndex).toBe(0);
  });

  it("has a word for each state, and the live mark only while one works", async () => {
    const states: [State, string][] = [
      ["queued", "Sırada"],
      ["running", "Çalışıyor"],
      ["waiting", "Bekliyor"],
      ["done", "Bitti"],
      ["failed", "Sorun çıktı"],
      ["stopped", "Durduruldu"],
    ];
    for (const [state, word] of states) {
      window_(list([round(1, state)]));
      const rounds = await screen.findByRole("region", { name: "Son turlar" });
      expect(within(rounds).getByText(word)).toBeTruthy();
      // A round waiting its turn or for a person never blinks: nothing pretends to work.
      expect(rounds.querySelectorAll(".live-blink").length).toBe(state === "running" ? 1 : 0);
      cleanup();
    }
  });

  it("a queued round says since when it waits, never a row of zeros", async () => {
    const since = new Date(Date.now() - 3 * 3_600_000).toISOString();
    window_(
      list([round(1, "queued", { started_at: since, questions_answered: 0, pages_read: 0 })]),
    );
    const rounds = await screen.findByRole("region", { name: "Son turlar" });
    expect(await within(rounds).findByText("3 sa bekliyor")).toBeTruthy();
    expect(rounds.textContent).not.toContain("sayfa");
  });

  it("a round that stopped moving says Takıldı with Tekrar dene and its cost, and does not blink", async () => {
    const stillSince = new Date(Date.now() - 40 * 60_000).toISOString();
    const job = {
      id: id(1),
      worker: "research-plan",
      kind: "research",
      brain: here,
      started_by: { id: sample.me.person.id, name: "Örnek Kişi" },
      state: "running",
      wait: null,
      at: {
        step_id: id(9),
        worker: "fetcher",
        state: "running",
        since: stillSince,
        done: 1,
        total: 3,
      },
      stop_reason: null,
      ended_by: null,
      started_at: stillSince,
      ended_at: null,
      cost_usd: 0,
    };
    const { user, count } = window_({
      ...list([round(1, "running")]),
      "GET /api/jobs": [200, { jobs: [job] }],
      [`POST /api/jobs/${id(1)}/retry`]: [200, { job: { id: id(1), put_back: 1 } }],
    });
    const rounds = await screen.findByRole("region", { name: "Son turlar" });
    // One state for one round: Takıldı in the head, in the risk colour, and the time under it.
    const head = await within(rounds).findByText("Takıldı");
    expect(head.className).toContain("text-risk");
    expect(within(rounds).queryByText("Çalışıyor")).toBeNull();
    expect(within(rounds).getByText("40 dk")).toBeTruthy();
    expect(screen.getByText("Bir tur takıldı. O bitmeden yenisi başlamaz.")).toBeTruthy();
    expect(
      within(rounds).getByText(
        "Tekrar denerseniz adım baştan çalışır. Yarıda kalan kısmın ücreti geri gelmez.",
      ),
    ).toBeTruthy();
    expect(rounds.querySelectorAll(".live-blink").length).toBe(0);
    await user.click(within(rounds).getByRole("button", { name: "Tekrar dene" }));
    expect(await within(rounds).findByText("Sıraya kondu")).toBeTruthy();
    expect(count(`POST /api/jobs/${id(1)}/retry`)).toBe(1);
  });
});

describe("Bir tur daha", () => {
  it("starts from the newest round's depth and Sunum, with the main button renamed", async () => {
    const { user, calls } = window_({
      ...list([round(2, "done", { depth: "deep", make_deck: true }), round(1)]),
      [RESEARCH]: [202, { task_id: id(3) }],
    });
    expect(await screen.findByText("Bir tur daha · Örnek Danışmanlık")).toBeTruthy();
    expect(
      screen.getByText("Yeni tur açık sorulardan başlar; okunmuş sayfalar yeniden okunmaz."),
    ).toBeTruthy();
    expect(screen.getByRole("radio", { name: /Derin/ })).toHaveProperty("checked", true);
    expect(
      screen.getByRole("button", { name: "Sunum da hazırlansın" }).getAttribute("aria-pressed"),
    ).toBe("true");
    await user.click(screen.getByRole("button", { name: "Bir tur daha" }));
    await waitFor(() =>
      expect(calls.filter((c) => c.call === RESEARCH).map((c) => c.body)).toEqual([
        { depth: "deep", make_deck: true, only: sample.planKeys("deep") },
      ]),
    );
  });

  it("takes the first depth that fits when the newest round's does not", async () => {
    // 20 $ left this month: room for Standart (12 $), none for Derin (40 $).
    window_({
      ...list([round(1, "done", { depth: "deep" })]),
      "GET /api/month": [200, { ...sample.month, spent_usd: 130, cap_usd: 150 }],
    });
    expect(await screen.findByText("Bir tur daha · Örnek Danışmanlık")).toBeTruthy();
    const deep = screen.getByRole("radio", { name: /Derin/ });
    await waitFor(() =>
      expect(screen.getByRole("radio", { name: /Standart/ })).toHaveProperty("checked", true),
    );
    expect(deep).toHaveProperty("disabled", true);
    expect(deep.closest("label")?.textContent).toContain("Bu ay yer yok");
  });

  it("sends no note, no rows and not the card's own address", async () => {
    const queries = makeQueryClient();
    queries.setQueryData(["brains", BRAIN, "card"], {
      phase: null,
      card: {
        title: "Örnek",
        tags: [],
        groups: [
          {
            key: "who",
            fields: [{ label: "Web sitesi", value: "https://ornek.com.tr", state: "found" }],
          },
        ],
        voice: null,
        for_us: [],
      },
    });
    const { user, calls } = window_(
      { ...list([round(1)]), [RESEARCH]: [202, { task_id: id(2) }] },
      queries,
    );
    expect(await screen.findByDisplayValue("https://ornek.com.tr")).toBeTruthy();
    expect(screen.getByLabelText(/Talimat/)).toHaveProperty("value", "");
    await user.click(await screen.findByRole("button", { name: "Bir tur daha" }));
    await waitFor(() =>
      expect(calls.filter((c) => c.call === RESEARCH).map((c) => c.body)).toEqual([
        { depth: "standard", only: sample.planKeys("standard") },
      ]),
    );
  });

  it("seeds from the list read now, not a stale cached one", async () => {
    const queries = makeQueryClient();
    queries.setQueryData(["brains", BRAIN, "research"], {
      rounds: [round(1, "done", { depth: "deep" })],
    });
    window_(
      list([round(2, "done", { depth: "light" }), round(1, "done", { depth: "deep" })]),
      queries,
    );
    await waitFor(() =>
      expect(screen.getByRole("radio", { name: /Hafif/ })).toHaveProperty("checked", true),
    );
    expect(screen.getByRole("radio", { name: /Derin/ })).toHaveProperty("checked", false);
  });

  it("never overwrites a depth the person picked before the list came", async () => {
    const slow = later();
    const { user } = window_({ [ROUNDS]: slow.reply });
    await user.click(await screen.findByRole("radio", { name: /Hafif/ }));
    await act(async () => slow.answer(200, { rounds: [round(1, "done", { depth: "deep" })] }));
    expect(await screen.findByText("Bir tur daha · Örnek Danışmanlık")).toBeTruthy();
    expect(screen.getByRole("radio", { name: /Hafif/ })).toHaveProperty("checked", true);
  });

  it("a round waiting for a person is still open: says so, no second start, no plan that cannot run (R2 window)", async () => {
    window_(list([round(1, "person")]));
    expect(await screen.findByText("Bu Beyinde bir tur sizi bekliyor.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Başlat|Bir tur daha/ })).toBeNull();
    // No silent zeros: no plan column and no "0 soru · en çok 0,00 $".
    expect(document.querySelector("[data-plan]")).toBeNull();
    expect(document.querySelector("[data-sum]")?.textContent).not.toMatch(/soru|en çok/);
  });

  it("has no main button and no fields while a round is open", async () => {
    window_(list([round(1, "running")]));
    expect(
      await screen.findByText("Bir tur sürüyor. Bitince yenisini başlatabilirsiniz."),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Başlat|Bir tur daha/ })).toBeNull();
    expect(screen.queryByLabelText(/Talimat/)).toBeNull();
  });
});

describe("a round started elsewhere", () => {
  it("reads the rounds fresh before the send: one opened in another tab stops it, the note kept", async () => {
    // This tab drew the list with no round; another tab starts one before this press.
    const { at, replies } = changing([]);
    const { user, calls, count, queries, started } = window_({
      ...replies,
      [RESEARCH]: [202, { task_id: id(9) }],
    });
    expect(await screen.findByText("Bu Beyinde henüz tur yok.")).toBeTruthy();
    await user.type(screen.getByLabelText(/Talimat/), "Örnek talimat");
    at.now = [round(9, "running")];
    await user.click(screen.getByRole("button", { name: "Başlat" }));
    expect(await screen.findByText("Bir tur zaten sürüyor.")).toBeTruthy();
    expect(screen.queryByText(/Araştırma başladı/)).toBeNull();
    expect(started).not.toHaveBeenCalled();
    expect(count(RESEARCH)).toBe(0);
    expect(screen.getByRole("dialog")).toBeTruthy();
    // The read just before the press was a fresh one, not the list the window drew from.
    expect(calls.filter((c) => c.call === ROUNDS).length).toBeGreaterThanOrEqual(2);
    // When that round ends, the form comes back with the note as it was typed.
    at.now = [round(9, "done")];
    await act(() => queries.invalidateQueries({ queryKey: ["brains", BRAIN, "research"] }));
    const note = await screen.findByLabelText(/Talimat/);
    expect(note).toHaveProperty("value", "Örnek talimat");
    expect(screen.queryByText("Bir tur zaten sürüyor.")).toBeNull();
  });

  it("says so when the 202 names a round the fresh read listed, never that one began", async () => {
    const { user, started } = window_({
      ...list([round(4, "done")]),
      [RESEARCH]: [202, { task_id: id(4) }],
    });
    await user.click(await screen.findByRole("button", { name: "Bir tur daha" }));
    expect(await screen.findByText("Bir tur zaten sürüyor.")).toBeTruthy();
    expect(started).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});

describe("Araştır", () => {
  const company = (rounds: object[]): Replies => ({ ...signedIn, ...list(rounds) });

  it("carries the live mark with a running round, and none with a done one", async () => {
    const running = open(`/brains/${BRAIN}`, company([round(1, "running")]));
    const button = await screen.findByRole("button", { name: "Araştır" });
    await waitFor(() => expect(button.querySelector(".live-blink")).not.toBeNull());
    cleanup();
    void running;
    open(`/brains/${BRAIN}`, company([round(1, "done")]));
    const second = await screen.findByRole("button", { name: "Araştır" });
    await waitFor(() => expect(second.querySelector(".live-blink")).toBeNull());
  });

  it("asks every 10 s while open, and never again once the newest round is done", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let now: object[] = [round(1, "running")];
    const { count } = open(`/brains/${BRAIN}`, {
      ...signedIn,
      [ROUNDS]: () => new Response(JSON.stringify({ rounds: now }), { status: 200 }),
    });
    await screen.findByRole("button", { name: "Araştır" });
    await waitFor(() => expect(count(ROUNDS)).toBe(1));
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    await waitFor(() => expect(count(ROUNDS)).toBe(2));
    now = [round(1, "done")];
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    await waitFor(() => expect(count(ROUNDS)).toBe(3));
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(count(ROUNDS)).toBe(3);
  });

  it("stops asking when a read fails, even with an open round in hand", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let fail = false;
    const { count } = open(`/brains/${BRAIN}`, {
      ...signedIn,
      [ROUNDS]: () =>
        fail
          ? new Response(JSON.stringify({ error: "other" }), { status: 500 })
          : new Response(JSON.stringify({ rounds: [round(1, "running")] }), { status: 200 }),
    });
    await screen.findByRole("button", { name: "Araştır" });
    await waitFor(() => expect(count(ROUNDS)).toBe(1));
    fail = true;
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    await waitFor(() => expect(count(ROUNDS)).toBe(2));
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(count(ROUNDS)).toBe(2);
  });
});
