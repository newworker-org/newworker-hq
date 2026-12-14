// The decision window of Bugün (F10.b, sitting 2 part C2): "Sırayla karar ver" walks what waits, one at a time, in
// the order of the steps; answers are held 10 s with Geri al, Sonraya bırak leaves one for later, the keys 1 to 3,
// S, ← → and Z work, a "no" that needs a reason asks it first, and the walk ends on "Bugünlük bu kadar.".
// fetch answers with invented replies (Örnek names), parsed through the contract's own shapes.

import { decideReply, queueLine, queueReply } from "@hq/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { open, type Replies, signedIn } from "../test/open.js";
import { HOLD, resetHolds } from "../waiting/hold.js";

const guid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const LOJ = { slug: "ornek-lojistik", name: "Örnek Lojistik" };
const at = (n: number) =>
  new Date(Date.UTC(2026, 11, 6, 12, 0, 0) - n * 60_000).toISOString().replace(/\.\d+Z$/, "Z");
const FIRST = "GET /api/queue?state=open&limit=50";

const line = (n: number, rest: object = {}) =>
  queueLine.parse({
    id: guid(1000 + n),
    kind: "approve",
    title: `Örnek iş ${n}`,
    state: "open",
    created_at: at(n),
    brain: LOJ,
    points_at: { type: "record", id: guid(5000 + n) },
    ...rest,
  });
const score = (n: number) => line(n, { kind: "score", title: `Örnek bilgi ${n}`, points_at: null });
const spend = (n: number) =>
  line(n, {
    kind: "spend",
    title: "A model call by researcher was not made: the round's cap",
    points_at: null,
    cap: { cap: "round", raisable: true, waiting: 2, cap_usd: 12, spent_usd: 9.4 },
  });
const question = (n: number) =>
  line(n, {
    kind: "question",
    title: `Örnek soru ${n}`,
    points_at: null,
    question: {
      question: "Sunum hangi gün?",
      choices: [
        { key: "a", label: "22 Aralık" },
        { key: "b", label: "18 Aralık" },
      ],
      pick: "b",
      why: "Son toplantı notu böyle diyor.",
      chosen: null,
    },
  });
const queue = (items: unknown[], more: Replies = {}): Replies => ({
  ...signedIn,
  [FIRST]: [200, queueReply.parse({ items, next: null, next_id: null, total: items.length })],
  ...more,
});
const decided = (l: ReturnType<typeof line>) =>
  [200, decideReply.parse({ item: { ...l, state: "done" } })] as const;
const DECIDE = (n: number) => `POST /api/queue/${guid(1000 + n)}/decide`;
const win = () => document.querySelector('[data-win-id="karar"]') as HTMLElement | null;
const shown = () => win()?.querySelector("[data-decide]")?.getAttribute("data-decide");

beforeEach(() => {
  HOLD.ms = 10_000;
  resetHolds();
});
afterEach(() => {
  HOLD.ms = 10_000;
  resetHolds();
});

describe("the decision window", () => {
  it("Sırayla karar ver opens on the most urgent step first, with the count, the track and the Brain", async () => {
    const { user } = open("/today", queue([score(1), spend(2), question(3)]));
    await user.click(await screen.findByRole("button", { name: "Sırayla karar ver · 3" }));
    await waitFor(() => expect(win()).not.toBeNull());
    const w = win() as HTMLElement;
    // İş durdu first, the older first inside it: the question (3 minutes old) before the cap (2).
    expect(shown()).toBe(guid(1003));
    expect(within(w).getByText("1 / 3")).toBeTruthy();
    expect(w.querySelectorAll("[data-track]").length).toBe(3);
    expect(within(w).getByText("İş durdu")).toBeTruthy();
    expect(w.textContent).toMatch(/Örnek Lojistik/);
    expect(w.textContent).not.toMatch(/model call/);
  });

  it("an answer by key is held with Geri al in the foot, and the next one comes in; the call goes when the hold ends", async () => {
    HOLD.ms = 60;
    const { user, calls } = open(
      "/today",
      queue([spend(1), score(2)], { [DECIDE(1)]: decided(spend(1)) }),
    );
    await user.click(await screen.findByRole("button", { name: "Sırayla karar ver · 2" }));
    await waitFor(() => expect(shown()).toBe(guid(1001)));
    // 1: the first answer of a cap, "Bitir, raporu yaz".
    await user.keyboard("1");
    await waitFor(() => expect(shown()).toBe(guid(1002)));
    expect(within(win() as HTMLElement).getByText("Karar: Bitir, raporu yaz")).toBeTruthy();
    await waitFor(() => expect(calls.some((c) => c.call === DECIDE(1))).toBe(true));
    expect(calls.find((c) => c.call === DECIDE(1))?.body).toEqual({ decision: "dismiss" });
  });

  it("Geri al takes the answer back, sends nothing and brings that one back", async () => {
    const { user, calls } = open("/today", queue([spend(1), score(2)]));
    await user.click(await screen.findByRole("button", { name: "Sırayla karar ver · 2" }));
    await waitFor(() => expect(shown()).toBe(guid(1001)));
    await user.click(
      within(win() as HTMLElement).getByRole("button", { name: "Bitir, raporu yaz" }),
    );
    await waitFor(() => expect(shown()).toBe(guid(1002)));
    await user.click(within(win() as HTMLElement).getByRole("button", { name: "Geri al" }));
    await waitFor(() => expect(shown()).toBe(guid(1001)));
    expect(calls.some((c) => c.call === DECIDE(1))).toBe(false);
  });

  it("Sonraya bırak changes nothing; the end counts what was decided and what was left, and can go back to it", async () => {
    const { user, calls } = open("/today", queue([score(1), score(2)]));
    await user.click(await screen.findByRole("button", { name: "Sırayla karar ver · 2" }));
    await waitFor(() => expect(shown()).toBe(guid(1002)));
    await user.keyboard("s");
    await waitFor(() => expect(shown()).toBe(guid(1001)));
    await user.keyboard("1");
    await waitFor(() => expect(win()?.querySelector("[data-end]")).not.toBeNull());
    const end = win()?.querySelector("[data-end]") as HTMLElement;
    expect(end.textContent).toMatch(/Bugünlük bu kadar\./);
    expect(end.textContent).toMatch(/1Karar verildi/);
    expect(end.textContent).toMatch(/1Sonraya kaldı/);
    expect(calls.some((c) => c.call === DECIDE(2))).toBe(false);
    await user.click(
      within(win() as HTMLElement).getByRole("button", { name: "Kalanlara dön · 1" }),
    );
    await waitFor(() => expect(shown()).toBe(guid(1002)));
  });

  it("Yanlış asks Neden? first; a reason decides with it", async () => {
    HOLD.ms = 0;
    const { user, calls } = open("/today", queue([score(1)], { [DECIDE(1)]: decided(score(1)) }));
    await user.click(await screen.findByRole("button", { name: "Sırayla karar ver · 1" }));
    await waitFor(() => expect(shown()).toBe(guid(1001)));
    await user.click(within(win() as HTMLElement).getByRole("button", { name: "Yanlış" }));
    expect(within(win() as HTMLElement).getByText("Neden?")).toBeTruthy();
    expect(calls.some((c) => c.call === DECIDE(1))).toBe(false);
    await user.click(win()?.querySelector('[data-reason="outdated"]') as HTMLElement);
    await waitFor(() => expect(calls.some((c) => c.call === DECIDE(1))).toBe(true));
    expect(calls.find((c) => c.call === DECIDE(1))?.body).toEqual({
      decision: "wrong",
      reason: "outdated",
    });
  });

  it("a question's choices are rows; NE OLUR names the agent's pick and its reason", async () => {
    HOLD.ms = 0;
    const { user, calls } = open(
      "/today",
      queue([question(1)], { [DECIDE(1)]: decided(question(1)) }),
    );
    await user.click(await screen.findByRole("button", { name: "Sırayla karar ver · 1" }));
    await waitFor(() => expect(shown()).toBe(guid(1001)));
    const w = win() as HTMLElement;
    expect(w.querySelector('[data-happens="choose:b"]')?.textContent).toMatch(
      /Son toplantı notu böyle diyor\./,
    );
    await user.click(w.querySelector('[data-choice="choose:a"]') as HTMLElement);
    await waitFor(() => expect(calls.some((c) => c.call === DECIDE(1))).toBe(true));
    expect(calls.find((c) => c.call === DECIDE(1))?.body).toEqual({
      decision: "choose",
      choice: "a",
    });
  });

  it("a press on a card's sentence opens the window on that card, ← → walk", async () => {
    const { user } = open("/today", queue([score(1), score(2)]));
    const c = await waitFor(() => {
      const el = document.querySelector(`[data-card="${guid(1001)}"]`);
      if (!el) throw new Error("no card");
      return el as HTMLElement;
    });
    await user.click(within(c).getByRole("button", { name: /Örnek bilgi 1/ }));
    await waitFor(() => expect(shown()).toBe(guid(1001)));
    expect(within(win() as HTMLElement).getByText("2 / 2")).toBeTruthy();
    await user.keyboard("{ArrowLeft}");
    await waitFor(() => expect(shown()).toBe(guid(1002)));
  });
});
