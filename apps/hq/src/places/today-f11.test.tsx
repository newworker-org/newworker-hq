// F11 on Bugün (the server's reads of 14 Dec 2026, PRs 445 and 446): the team or area after the Brain, the two kinds of
// approval and their answers, the month's dollars on an allowance card, Dünden beri's share links, and İkisi de doğru's
// day. fetch answers with invented replies (Örnek names), parsed through the contract's own shapes.

import { decideReply, queueLine, queueReply, sinceYesterdayReply } from "@hq/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { open, type Replies, signedIn } from "../test/open.js";
import { isoDay } from "../today/Decide.js";
import { newsLines, shareSentence } from "../today/Side.js";
import { HOLD, resetHolds } from "../waiting/hold.js";

const guid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const LOJ = { slug: "ornek-lojistik", name: "Örnek Lojistik" };
const now = Date.now();
const ago = (minutes: number) =>
  new Date(now - minutes * 60_000).toISOString().replace(/\.\d+Z$/, "Z");
const QUEUE = "GET /api/queue?state=open&limit=50";
const SINCE = "GET /api/live/since-yesterday";
const DECIDE = (n: number) => `POST /api/queue/${guid(1000 + n)}/decide`;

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
const card = (n: number) =>
  document.querySelector(`[data-card="${guid(1000 + n)}"]`) as HTMLElement | null;
const win = () => document.querySelector('[data-win-id="karar"]') as HTMLElement | null;

beforeEach(() => {
  HOLD.ms = 60;
  resetHolds();
});
afterEach(() => {
  HOLD.ms = 10_000;
  resetHolds();
});

describe("Bugün's lines (F11.3)", () => {
  it("names the team whose job asked after the Brain, else the fact's area", async () => {
    open(
      "/today",
      queue([
        line(1, {
          points_at: { type: "task", id: guid(7001) },
          team: { key: "arastirma", name: "Araştırma" },
        }),
        line(2, {
          kind: "clash",
          points_at: { type: "claim", id: guid(7002) },
          area: { code: "T", name: "Teslim" },
        }),
      ]),
    );
    await screen.findByText("· Araştırma");
    expect(screen.getByText("· Teslim")).toBeTruthy();
  });

  it("a team's output: Onayla and Düzelt on the card, Reddet only in the window", async () => {
    const { user } = open(
      "/today",
      queue([line(1, { points_at: { type: "task", id: guid(7001) }, approval: "team_output" })]),
    );
    await screen.findByRole("button", { name: "Onayla" });
    expect(screen.getByRole("button", { name: "Düzelt" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reddet" })).toBeNull();
    // Düzelt decides nothing: it opens the window, where Reddet stands.
    await user.click(screen.getByRole("button", { name: "Düzelt" }));
    await waitFor(() => expect(win()).not.toBeNull());
    expect(within(win() as HTMLElement).getByRole("button", { name: "Reddet" })).toBeTruthy();
  });

  it("a draft Brain's approval: Onayla and Taslağı aç", async () => {
    open(
      "/today",
      queue([line(1, { points_at: { type: "report", id: guid(7001) }, approval: "draft_brain" })]),
    );
    await screen.findByRole("button", { name: "Taslağı aç" });
    expect(screen.getByRole("button", { name: "Onayla" })).toBeTruthy();
  });

  it("an allowance card says the month's spend against the allowance in dollars", async () => {
    open(
      "/today",
      queue([
        line(1, {
          kind: "allowance",
          points_at: null,
          allowance: { level: 100, month: "2026-12-01", spent_usd: 9.8, allowance_usd: 12 },
        }),
      ]),
    );
    await waitFor(() => expect(card(1)).not.toBeNull());
    expect(card(1)?.textContent).toMatch(/9,80 \/ 12(,00)? \$/u);
  });
});

describe("İkisi de doğru asks its day (F11.2)", () => {
  const clash = line(1, {
    kind: "clash",
    title: "Örnek teslim süresi",
    points_at: { type: "claim", id: guid(7001) },
    sides: [
      { body: "5 gün", source: null, at: "2026-12-03T09:00:00Z" },
      { body: "7 gün", source: null, at: "2026-11-03T09:00:00Z" },
    ],
  });
  it("asks Yenisi hangi tarihten beri doğru?, preset, and sends the day as true_from", async () => {
    const { user, calls } = open(
      "/today",
      queue([clash], {
        [DECIDE(1)]: [200, decideReply.parse({ item: { ...clash, state: "done" } })],
      }),
    );
    await user.click(await screen.findByRole("button", { name: "Sırayla karar ver · 1" }));
    await waitFor(() => expect(win()).not.toBeNull());
    await user.click(within(win() as HTMLElement).getByRole("button", { name: "İkisi de doğru" }));
    const day = (await screen.findByLabelText(
      "Yenisi hangi tarihten beri doğru?",
    )) as HTMLInputElement;
    expect(day.value).toBe("3.12.2026");
    expect(calls.some((c) => c.call === DECIDE(1))).toBe(false);
    await user.click(within(win() as HTMLElement).getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(calls.some((c) => c.call === DECIDE(1))).toBe(true));
    expect(calls.find((c) => c.call === DECIDE(1))?.body).toEqual({
      decision: "both_true",
      true_from: "2026-12-03",
    });
  });
});

describe("a day as a person writes it", () => {
  it("3.12.2026 is 2026-12-03; a day that is no day is null", () => {
    expect(isoDay("3.12.2026")).toBe("2026-12-03");
    expect(isoDay(" 03/12/2026 ")).toBe("2026-12-03");
    expect(isoDay("31.2.2026")).toBeNull();
    expect(isoDay("2026-12-03")).toBeNull();
  });
});

describe("Dünden beri's share links (F11.3)", () => {
  const read = sinceYesterdayReply.parse({
    from: ago(60 * 30),
    brains: [
      {
        brain: { id: guid(1), slug: "ornek-market", name: "Örnek Market" },
        lines: 0,
        kinds: {},
        newest: [],
        share: { opens: 2, questions: 1, last_at: ago(3) },
      },
    ],
  });
  it("words the links in one sentence, never a question's words", () => {
    expect(shareSentence({ opens: 2, questions: 1, last_at: ago(1) })).toBe(
      "Paylaşım 2 kez açıldı, 1 soru soruldu.",
    );
    expect(shareSentence({ opens: 0, questions: 3, last_at: ago(1) })).toBe(
      "Paylaşım 3 soru soruldu.",
    );
    const b = read.brains[0];
    if (!b) throw new Error("fixture");
    expect(newsLines(b).map((l) => l.sentence)).toEqual(["Paylaşım 2 kez açıldı, 1 soru soruldu."]);
  });

  it("a Brain with only link news is listed, and its card offers Paylaşımı aç", async () => {
    const { user } = open("/today", queue([], { [SINCE]: [200, read] }));
    const list = await screen.findByRole("list", { name: "Dünden beri" });
    expect(list.textContent).toContain("Örnek Market");
    expect(list.textContent).toContain("Paylaşım 2 kez açıldı, 1 soru soruldu.");
    await user.click(within(list).getAllByRole("button")[0] as HTMLElement);
    expect(await screen.findByRole("button", { name: "Paylaşımı aç" })).toBeTruthy();
  });
});

describe("Dünden beri's read files (E4)", () => {
  const read = sinceYesterdayReply.parse({
    from: ago(60 * 30),
    brains: [
      {
        brain: { id: guid(1), slug: "ornek-market", name: "Örnek Market" },
        lines: 0,
        kinds: {},
        newest: [],
        files: [{ record_id: guid(7), title: "Örnek protokol 2.pdf", live: 5, at: ago(3) }],
      },
    ],
  });
  it("words a file read with no question as one line", () => {
    const b = read.brains[0];
    if (!b) throw new Error("fixture");
    expect(newsLines(b).map((l) => l.sentence)).toEqual([
      "Örnek protokol 2.pdf okundu · 5 bilgi canlı",
    ]);
  });
  it("lists a Brain with only a read file, the name as plain text", async () => {
    const { user } = open("/today", queue([], { [SINCE]: [200, read] }));
    const list = await screen.findByRole("list", { name: "Dünden beri" });
    expect(list.textContent).toContain("Örnek Market");
    expect(list.textContent).toContain("Örnek protokol 2.pdf okundu · 5 bilgi canlı");
    expect(within(list).queryAllByRole("link")).toHaveLength(0);
    await user.click(within(list).getAllByRole("button")[0] as HTMLElement);
  });
});
