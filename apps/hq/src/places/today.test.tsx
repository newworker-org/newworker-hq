// Bugün at the HQ: what waits, grouped by reason (onay, soru, sınır), at most four cards of each, then
// "N daha" to the whole list. fetch answers
// with invented replies (Örnek names), each parsed through the contract's own shapes.

import {
  claimSheet,
  clashGroupReply,
  decideReply,
  queueLine,
  queueReply,
  recordSheet,
} from "@hq/contracts";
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
const base = "GET /api/brains/ornek-lojistik";
const FILE = { id: guid(802), title: "Örnek Duyuru 6" };
const claim = (n: number) =>
  claimSheet.parse({
    claim: {
      id: guid(5000 + n),
      kind: "fact",
      short: `Örnek bilgi ${n}`,
      body: `Örnek yeni söz ${n}.`,
      state: "proposed",
      trust: "draft",
      section_code: "B",
      true_from: "2026-03-05",
      true_to: null,
      quote: null,
      passage: null,
      source: { ...FILE, kind: "file" },
      check_verdict: null,
      marks: 0,
    },
  });
const record = (r: { id: string; title: string }) =>
  recordSheet.parse({
    record: {
      ...r,
      kind: "file",
      state: "read",
      url: null,
      path: null,
      doc_date: null,
      claims: [],
      pages: [],
    },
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

  it("a clash card has only Karşılaştır; the window shows both sides, opens a source, and Esc closes it", async () => {
    const clash = line(1, {
      kind: "clash",
      title: "Örnek çelişki 1",
      points_at: { type: "claim", id: guid(5001) },
    });
    const { user } = open(
      "/today",
      queue([clash], undefined, {
        [`${base}/claims/${guid(5001)}`]: [200, claim(1)],
        [`${base}/records/${FILE.id}`]: [200, record(FILE)],
      }),
    );
    await waitFor(() => expect(card(1)).not.toBeNull());
    const one = within(card(1) as HTMLElement);
    expect(one.getByText("Çelişki")).toBeTruthy();
    expect(one.getAllByRole("button").map((b) => b.textContent)).toEqual(["Karşılaştır"]);
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(one.getByRole("button", { name: "Karşılaştır" }));
    const dialog = await screen.findByRole("dialog", { name: "Çelişki" });
    expect(await within(dialog).findByText("Örnek yeni söz 1.")).toBeTruthy();
    // The decisions live in the window.
    expect(within(dialog).getByRole("button", { name: /Yenisi geçsin/ })).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Kaynağı aç" }));
    expect(await screen.findByRole("dialog", { name: FILE.title })).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(one.getByRole("button", { name: "Karşılaştır" }));
    await screen.findByRole("dialog", { name: "Çelişki" });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("a clash group is one card that says how many, and leads to the group in the whole list", async () => {
    const G = guid(900);
    const three = [1, 2, 3].map((n) =>
      line(n, {
        kind: "clash",
        title: `Örnek çelişki ${n}`,
        group_id: G,
        points_at: { type: "claim", id: guid(5000 + n) },
      }),
    );
    open(
      "/today",
      queue([...three, line(4)], 4, {
        [`${base}/clash-groups/${G}`]: [
          200,
          clashGroupReply.parse({
            group: {
              id: G,
              records: [FILE, { id: guid(803), title: "Örnek Açıklama 2" }],
              state: "open",
              decision: null,
              open: 3,
              created_at: at(0),
            },
            items: [],
          }),
        ],
      }),
    );
    await waitFor(() => expect(cards().length).toBe(2));
    const group = within(document.querySelector("[data-group-card]") as HTMLElement);
    expect(await group.findByText("3 çelişki")).toBeTruthy();
    expect(group.queryByRole("button", { name: "Yenisi geçsin" })).toBeNull();
    expect(group.getByRole("link", { name: "Karşılaştır" }).getAttribute("href")).toBe(
      `/today?hepsi=1&is=${G}`,
    );
    // The group and the line are all there is: nothing more to open.
    expect(screen.queryByText(/daha$/)).toBeNull();
  });

  it("a card's sentence opens what it points at; with no target it is plain text", async () => {
    const fact = line(1, { points_at: { type: "claim", id: guid(5001) } });
    const none = line(2, { kind: "score", points_at: null });
    const { user } = open(
      "/today",
      queue([fact, none], undefined, { [`${base}/claims/${guid(5001)}`]: [200, claim(1)] }),
    );
    await waitFor(() => expect(cards().length).toBe(2));
    expect(within(card(2) as HTMLElement).queryByRole("link", { name: "Örnek iş 2" })).toBeNull();
    await user.click(within(card(1) as HTMLElement).getByRole("link", { name: "Örnek iş 1" }));
    expect(await screen.findByText("Örnek yeni söz 1.")).toBeTruthy();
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
    // The focus goes to the next card's first control.
    await waitFor(() => expect(card(2)?.contains(document.activeElement)).toBe(true));
    expect(document.activeElement?.textContent).toBe("Örnek iş 2");
    expect(calls.filter((c) => c.call === decide).length).toBe(1);
  });

  const question = (n: number) =>
    line(n, {
      kind: "question",
      title: `Örnek soru ${n}`,
      points_at: null,
      question: {
        question: "Hangi yılın rakamları alınsın?",
        choices: [
          { key: "y2025", label: "2025" },
          { key: "y2024", label: "2024" },
        ],
        pick: "y2025",
        why: "Örnek rapor en çok 2025'i anıyor.",
        chosen: null,
      },
    });
  const spend = (n: number, waiting = 2) =>
    line(n, {
      kind: "spend",
      title: `Örnek sınır ${n}`,
      points_at: null,
      cap: { cap: "job", raisable: true, waiting },
    });

  it("a clash has its own group, Çelişki, first: a clash is not an approval", async () => {
    open("/today", queue([line(1), line(5, { kind: "clash" })]));
    await waitFor(() => expect(cards().length).toBe(2));
    const sections = Array.from(document.querySelectorAll("[data-reason]"));
    expect(sections.map((s) => s.querySelector("h2")?.textContent)).toEqual(["Çelişki", "Onay"]);
    expect(
      Array.from(document.querySelectorAll('[data-reason="clash"] [data-card]')).map((c) =>
        c.getAttribute("data-card"),
      ),
    ).toEqual([guid(1005)]);
  });

  it.each([
    ["no fact", { points_at: null }],
    ["no Brain", { brain: null, points_at: { type: "claim", id: guid(5005) } }],
  ])(
    "a clash with %s to compare is never decided blind here: it says so and opens in the list",
    async (_, rest) => {
      open("/today", queue([line(5, { kind: "clash", ...rest })]));
      await waitFor(() => expect(cards().length).toBe(1));
      const card = within(cards()[0] as HTMLElement);
      expect(card.getByText("Karşılaştırılacak bilgi yok.")).toBeTruthy();
      expect(card.getByRole("link", { name: "Listede aç" }).getAttribute("href")).toBe(
        `/today?hepsi=1&is=${guid(1005)}`,
      );
      expect(card.queryByRole("button", { name: "Eskisi kalsın" })).toBeNull();
      expect(card.queryByRole("button", { name: "Karşılaştır" })).toBeNull();
    },
  );

  it("groups what waits by reason: Onay, Soru, Sınır, each oldest first", async () => {
    open("/today", queue([line(1), question(2), spend(3), line(4)]));
    await waitFor(() => expect(cards().length).toBe(4));
    const sections = Array.from(document.querySelectorAll("[data-reason]"));
    expect(sections.map((s) => s.querySelector("h2")?.textContent)).toEqual([
      "Onay",
      "Soru",
      "Sınır",
    ]);
    const inside = (reason: string) =>
      Array.from(document.querySelectorAll(`[data-reason="${reason}"] [data-card]`)).map((c) =>
        c.getAttribute("data-card"),
      );
    // Oldest first: line 4 is older than line 1.
    expect(inside("approve")).toEqual([guid(1004), guid(1001)]);
    expect(inside("question")).toEqual([guid(1002)]);
    expect(inside("cap")).toEqual([guid(1003)]);
  });

  it("a reason with nothing waiting draws no heading", async () => {
    open("/today", queue([line(1), line(2)]));
    await waitFor(() => expect(cards().length).toBe(2));
    expect(
      Array.from(document.querySelectorAll("[data-reason]")).map((s) =>
        s.getAttribute("data-reason"),
      ),
    ).toEqual(["approve"]);
  });

  it("a question is decided in place: one button per choice, and the pick is sent", async () => {
    HOLD.ms = 0;
    const decide = `POST /api/queue/${guid(1002)}/decide`;
    const { user, calls } = open(
      "/today",
      queue([question(2)], undefined, {
        [decide]: [200, decideReply.parse({ item: { ...question(2), state: "done" } })],
      }),
    );
    await waitFor(() => expect(card(2)).not.toBeNull());
    const here = within(card(2) as HTMLElement);
    expect(here.getByText("Hangi yılın rakamları alınsın?")).toBeTruthy();
    await user.click(here.getByRole("button", { name: "2024" }));
    await waitFor(() => expect(calls.some((c) => c.call === decide)).toBe(true));
    expect(calls.find((c) => c.call === decide)?.body).toEqual({
      decision: "choose",
      choice: "y2024",
    });
  });

  it("a cap is raised in place with the new number, or the job ended with İşi bitir, asked once", async () => {
    HOLD.ms = 0;
    const decide = `POST /api/queue/${guid(1003)}/decide`;
    const end = `POST /api/queue/${guid(1005)}/decide`;
    const { user, calls } = open(
      "/today",
      queue([spend(3), spend(5)], undefined, {
        [decide]: [200, decideReply.parse({ item: { ...spend(3), state: "done" } })],
        [end]: [200, decideReply.parse({ item: { ...spend(5), state: "dismissed" } })],
      }),
    );
    await waitFor(() => expect(card(3)).not.toBeNull());
    const here = within(card(3) as HTMLElement);
    await user.click(here.getByRole("button", { name: "Sınırı yükselt" }));
    await user.type(here.getByLabelText("Yeni sınır ($)"), "7,5");
    await user.click(here.getByRole("button", { name: "Gönder" }));
    await waitFor(() => expect(calls.some((c) => c.call === decide)).toBe(true));
    expect(calls.find((c) => c.call === decide)?.body).toEqual({
      decision: "approve",
      cap_usd: 7.5,
    });
    await user.click(within(card(5) as HTMLElement).getByRole("button", { name: "İşi bitir" }));
    expect(calls.some((c) => c.call === end)).toBe(false);
    const kept = await screen.findByText("Şimdiye kadar yapılan saklanır.");
    const dialog = kept.closest("[data-part='dialog']") as HTMLElement;
    await user.click(within(dialog).getByRole("button", { name: "İşi bitir" }));
    await waitFor(() => expect(calls.some((c) => c.call === end)).toBe(true));
    expect(calls.find((c) => c.call === end)?.body).toEqual({ decision: "dismiss" });
  });
});

describe("Bugün's notices", () => {
  it("names a drop whose files could not be read, and opens its job", async () => {
    const { work } = await import("../test/fixtures-work.js");
    const made = work(Date.now());
    open("/today", queue([], 0, { "GET /api/jobs": [200, { jobs: made.jobs }] }));
    const notices = await screen.findByRole("list", { name: "Uyarılar" });
    const link = within(notices).getByRole("link");
    expect(link.textContent).toContain("Örnek Lojistik · 2 dosya okunamıyor");
    const stuck = made.jobs.find((j) => (j.upload?.problems ?? 0) > 0);
    expect(link.getAttribute("href")).toBe(`/jobs/${stuck?.id}`);
  });

  it("says nothing while every drop reads", async () => {
    open("/today", queue([], 0, { "GET /api/jobs": [200, { jobs: [] }] }));
    await headingIs("Bugün");
    await new Promise((done) => setTimeout(done, 200));
    expect(screen.queryByRole("list", { name: "Uyarılar" })).toBeNull();
  });
});

describe("Bugün's danger cards (S4.1b)", () => {
  const danger = (n: number, askedBy: { id: string; name: string }) =>
    line(n, {
      kind: "danger",
      title: "Tehlikeli adım onay bekliyor",
      points_at: null,
      danger: { request_id: guid(7000 + n), action: "flush", asked_by: askedBy },
    });

  it("asks another founder to confirm in Tehlike bölgesi, with the needs mark", async () => {
    open("/today", queue([danger(1, { id: guid(9), name: "Örnek Ortak" })], 1));
    await waitFor(() => expect(card(1)).not.toBeNull());
    const here = within(card(1) as HTMLElement);
    expect(here.getByText("Örnek Ortak, Boşalt istedi. Onayınızı bekliyor.")).toBeTruthy();
    const link = here.getByRole("link", { name: "Tehlike bölgesini aç" });
    expect(link.getAttribute("href")).toBe("/brains/ornek-lojistik/settings#tehlike");
    expect(card(1)?.querySelector(".bg-yellow")).not.toBeNull();
    expect(here.queryByRole("button", { name: "Onayla" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Tehlike" })).toBeTruthy();
  });

  it("tells the asker it waits for another founder, quietly", async () => {
    const { me } = await import("../test/fixtures.js");
    open("/today", queue([danger(2, { id: me.person.id, name: "Örnek Kişi" })], 1));
    await waitFor(() => expect(card(2)).not.toBeNull());
    const here = within(card(2) as HTMLElement);
    expect(here.getByText("Boşalt isteğiniz ikinci bir kurucunun onayını bekliyor.")).toBeTruthy();
    expect(card(2)?.querySelector(".bg-yellow")).toBeNull();
    expect(card(2)?.querySelector('[data-mark="other"]')).not.toBeNull();
  });

  it("says a Brain's wait ended and takes only Gördüm", async () => {
    HOLD.ms = 0;
    const decide = `POST /api/queue/${guid(1003)}/decide`;
    const { calls, user } = open(
      "/today",
      queue(
        [
          line(3, {
            kind: "danger_day",
            title: "Silme bekleyişi bitti",
            points_at: null,
            danger_day: "2026-12-25",
          }),
        ],
        1,
        {
          [decide]: [
            200,
            decideReply.parse({
              item: { ...line(3, { kind: "danger_day", points_at: null }), state: "dismissed" },
            }),
          ],
        },
      ),
    );
    await waitFor(() => expect(card(3)).not.toBeNull());
    const here = within(card(3) as HTMLElement);
    expect(
      here.getByText("Örnek Lojistik için bekleme bitti. Silme adımı artık çalıştırılabilir."),
    ).toBeTruthy();
    await user.click(here.getByRole("button", { name: "Gördüm" }));
    await waitFor(() => expect(calls.some((c) => c.call === decide)).toBe(true));
    expect(calls.find((c) => c.call === decide)?.body).toEqual({ decision: "dismiss" });
  });
});
