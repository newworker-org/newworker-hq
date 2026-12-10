// Bugün at the HQ: at most four cards of what waits, then "N daha" to the whole list. fetch answers
// with invented replies (Örnek names), each parsed through the contract's own shapes.

import { claimSheet, decideReply, queueLine, queueReply } from "@hq/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { headingIs, open, type Replies, signedIn } from "../test/open.js";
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
const queue = (items: unknown[], total?: number, more: Replies = {}): Replies => ({
  ...signedIn,
  [FIRST]: [
    200,
    queueReply.parse({
      items,
      next: null,
      next_id: null,
      ...(total === undefined ? {} : { total }),
    }),
  ],
  ...more,
});
const cards = () => Array.from(document.querySelectorAll("[data-card]"));
const card = (n: number) =>
  document.querySelector(`[data-card="${guid(1000 + n)}"]`) as HTMLElement | null;

beforeEach(() => {
  HOLD.ms = 10_000;
  sessionStorage.clear();
});
afterEach(() => {
  HOLD.ms = 10_000;
  resetHolds();
  sessionStorage.clear();
});

describe("Bugün at the HQ", () => {
  it("with nothing waiting says so in one calm line, and draws no cards", async () => {
    open("/today", queue([]));
    await headingIs("Bugün");
    expect(await screen.findByText("Sizi bekleyen iş yok.")).toBeTruthy();
    expect(cards()).toEqual([]);
    expect(screen.queryByText(/daha$/)).toBeNull();
  });

  it("with four shows four cards: kind, Brain, sentence and its own buttons; no 'daha'", async () => {
    open("/today", queue([1, 2, 3, 4].map((n) => line(n))));
    await waitFor(() => expect(cards().length).toBe(4));
    expect(screen.getByText("4 iş sizi bekliyor.")).toBeTruthy();
    const first = within(card(1) as HTMLElement);
    expect(first.getByText("Onay")).toBeTruthy();
    expect(first.getByText("Örnek Lojistik")).toBeTruthy();
    expect(first.getByText("Örnek iş 1")).toBeTruthy();
    expect(first.getByRole("button", { name: "Onayla" })).toBeTruthy();
    expect(first.getByRole("button", { name: "Reddet" })).toBeTruthy();
    expect(first.queryByRole("button", { name: "Karşılaştır" })).toBeNull();
    expect(screen.queryByText(/daha$/)).toBeNull();
    // Bugün lists things to decide, never Brains.
    expect(document.querySelector('[data-part="card.brain"]')).toBeNull();
  });

  it("with nine shows four cards and '5 daha', which opens the whole list", async () => {
    const nine = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => line(n));
    const { user, router } = open("/today", queue(nine, 9));
    await waitFor(() => expect(cards().length).toBe(4));
    expect(card(5)).toBeNull();
    const more = screen.getByRole("link", { name: "5 daha" });
    await user.click(more);
    await waitFor(() => expect(router.state.location.search).toEqual({ hepsi: 1 }));
    await headingIs("9 iş sizi bekliyor.");
    expect(document.querySelectorAll("[data-item]").length).toBe(9);
    expect(screen.getByRole("button", { name: "Tümü" })).toBeTruthy();
  });

  it("without the service's total counts what it read", async () => {
    open("/today", queue([1, 2, 3, 4, 5, 6].map((n) => line(n))));
    await waitFor(() => expect(cards().length).toBe(4));
    expect(screen.getByRole("link", { name: "2 daha" })).toBeTruthy();
  });

  it("a clash card's Karşılaştır opens the two sides in the middle of the screen", async () => {
    const clash = line(1, {
      kind: "clash",
      title: "Örnek çelişki 1",
      points_at: { type: "claim", id: guid(5001) },
    });
    const { user } = open(
      "/today",
      queue([clash], undefined, {
        [`GET /api/brains/ornek-lojistik/claims/${guid(5001)}`]: [
          200,
          claimSheet.parse({
            claim: {
              id: guid(5001),
              kind: "fact",
              short: "Örnek bilgi 1",
              body: "Örnek yeni söz 1.",
              state: "proposed",
              trust: "draft",
              section_code: "B",
              true_from: "2026-03-05",
              true_to: null,
              quote: null,
              passage: null,
              source: null,
              check_verdict: null,
              marks: 0,
            },
          }),
        ],
      }),
    );
    await waitFor(() => expect(card(1)).not.toBeNull());
    const one = within(card(1) as HTMLElement);
    expect(one.getByText("Çelişki")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(one.getByRole("button", { name: "Karşılaştır" }));
    const dialog = await screen.findByRole("dialog", { name: "Örnek çelişki 1" });
    expect(within(dialog).getByRole("region", { name: "Yeni" })).toBeTruthy();
    expect(await within(dialog).findByText("Örnek yeni söz 1.")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Kapat" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("deciding a card holds it with Geri al; Geri al gives the buttons back and sends nothing", async () => {
    const decide = `POST /api/queue/${guid(1001)}/decide`;
    const { user, calls } = open(
      "/today",
      queue([line(1), line(2)], undefined, {
        [decide]: [200, decideReply.parse({ item: { ...line(1), state: "done" } })],
      }),
    );
    await waitFor(() => expect(card(1)).not.toBeNull());
    await user.click(within(card(1) as HTMLElement).getByRole("button", { name: "Onayla" }));
    const undo = await within(card(1) as HTMLElement).findByRole("button", { name: "Geri al" });
    expect(card(1)?.querySelector("form")?.closest(".hidden")).not.toBeNull();
    await user.click(undo);
    await waitFor(() =>
      expect(within(card(1) as HTMLElement).queryByRole("button", { name: "Geri al" })).toBeNull(),
    );
    expect(card(1)?.querySelector("form")?.closest(".hidden")).toBeNull();
    expect(calls.some((c) => c.call === decide)).toBe(false);
  });

  it("a decision that is sent takes the card away; the next one stays", async () => {
    HOLD.ms = 0;
    const decide = `POST /api/queue/${guid(1001)}/decide`;
    const { user, calls } = open(
      "/today",
      queue([line(1), line(2)], undefined, {
        [decide]: [200, decideReply.parse({ item: { ...line(1), state: "done" } })],
      }),
    );
    await waitFor(() => expect(card(1)).not.toBeNull());
    await user.click(within(card(1) as HTMLElement).getByRole("button", { name: "Onayla" }));
    await waitFor(() => expect(card(1)).toBeNull());
    expect(card(2)).not.toBeNull();
    expect(calls.filter((c) => c.call === decide).length).toBe(1);
  });
});
