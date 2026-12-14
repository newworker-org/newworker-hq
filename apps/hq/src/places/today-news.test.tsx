// Contract list 7 on Bugün and the band (WL7.1): "Dünden beri", "Önerilen", a clash card's two sides, a cap card's
// dollars, and today's spend at the strip's right. fetch answers with invented replies (Örnek names), each parsed
// through the contract's own shapes. A person who may not see money sees none of it.

import {
  monthReply,
  queueLine,
  queueReply,
  sinceYesterdayReply,
  suggestionsReply,
} from "@hq/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import * as sample from "../test/fixtures.js";
import { headingIs, open, type Replies, signedIn } from "../test/open.js";
import { capDollars } from "../waiting/DecideForm.js";
import { costLine, newsSentence, newsTime } from "./TodayNews.js";

const guid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const LOJ = { slug: "ornek-lojistik", name: "Örnek Lojistik" };
const now = Date.now();
const ago = (minutes: number) =>
  new Date(now - minutes * 60_000).toISOString().replace(/\.\d+Z$/, "Z");
const QUEUE = "GET /api/queue?state=open&limit=50";
const SINCE = "GET /api/live/since-yesterday";
const SUGGEST = "GET /api/suggestions";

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
const queue = (items: unknown[]) =>
  [200, queueReply.parse({ items, next: null, next_id: null })] as const;

const since = sinceYesterdayReply.parse({
  from: ago(60 * 30),
  brains: [
    {
      brain: { id: guid(1), ...LOJ },
      lines: 12,
      kinds: { step: 10, decision: 2 },
      newest: [
        {
          at: ago(5),
          kind: "decision",
          act: "approve",
          person: { id: guid(9), name: "Örnek Kurucu" },
          worker: null,
          target: "Örnek Lojistik teslim süresi",
          result: "ok",
        },
      ],
    },
    {
      brain: null,
      lines: 1,
      kinds: { night: 1 },
      newest: [
        {
          at: ago(10),
          kind: "night",
          act: "care",
          person: null,
          worker: "bakim",
          target: null,
          result: "ok",
        },
      ],
    },
  ],
});

const suggestions = suggestionsReply.parse({
  lines: [
    {
      kind: "round",
      brain: { id: guid(2), slug: "ornek-sigorta", name: "Örnek Sigorta" },
      title: "Araştırma turu (standart)",
      depth: "standard",
      open_questions: 7,
      fields: null,
      files: null,
      cost_usd: 12,
      cost_kind: "at_most",
    },
    {
      kind: "reread",
      brain: { id: guid(1), ...LOJ },
      title: "14 dosyayı yeniden oku",
      depth: null,
      open_questions: 0,
      fields: null,
      files: 14,
      cost_usd: 0.9,
      cost_kind: "about",
    },
  ],
});

const replies = (more: Replies = {}): Replies => ({
  ...signedIn,
  "GET /api/month": [200, monthReply.parse({ ...sample.month, today_usd: 3.2 })],
  [QUEUE]: queue([]),
  [SINCE]: [200, since],
  [SUGGEST]: [200, suggestions],
  ...more,
});

describe("Bugün, contract list 7", () => {
  it("Dünden beri: one row per Brain with its newest sentence and how many more; its card opens its Geçmiş", async () => {
    const { user, router } = open("/today", replies());
    const list = await screen.findByRole("list", { name: "Dünden beri" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain("Örnek Lojistik");
    expect(rows[0]?.textContent).toContain("Karar verildi: Örnek Lojistik teslim süresi");
    expect(rows[0]?.textContent).toContain("+11");
    // The house's own lines stand as HQ.
    expect(rows[1]?.textContent).toContain("HQ");
    await user.click(within(rows[0] as HTMLElement).getAllByRole("button")[0] as HTMLElement);
    const card = document.querySelector("[data-news-card]") as HTMLElement;
    await user.click(within(card).getByRole("button", { name: "Geçmişi aç" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/brains/ornek-lojistik/live"));
  });

  it("Önerilen: each card its Brain, cost and one button; nothing is asked to start by the page", async () => {
    const { calls, user } = open("/today", replies());
    const list = await screen.findByRole("list", { name: "Önerilen" });
    const round = within(list).getByText("Araştırma turu (standart)").closest("li") as HTMLElement;
    expect(within(round).getByText("en çok 12 $")).toBeTruthy();
    const reread = within(list).getByText("14 dosyayı yeniden oku").closest("li") as HTMLElement;
    expect(within(reread).getByText("yaklaşık 0,90 $")).toBeTruthy();
    expect(within(reread).getByRole("button", { name: "Beyni aç" })).toBeTruthy();
    // The press opens the İş ver window; it posts nothing.
    await user.click(within(round).getByRole("button", { name: "Başlat" }));
    await screen.findByRole("dialog");
    expect(calls.some((c) => c.call.startsWith("POST"))).toBe(false);
  });

  it("a clash card offers Karşılaştır, Yenisi geçsin and Eskisi kalsın; İkisi de doğru waits for the window", async () => {
    const clash = line(3, {
      kind: "clash",
      points_at: { type: "claim", id: guid(5003) },
      sides: [
        {
          body: "Teslim süresi 72 saat.",
          source: "Örnek Ek protokol 1",
          at: "2026-12-10T09:00:00Z",
        },
        { body: "Teslim süresi 48 saat.", source: null, at: "2026-11-02T09:00:00Z" },
      ],
    });
    open("/today", replies({ [QUEUE]: queue([clash]) }));
    const card = await waitFor(() => {
      const el = document.querySelector(`[data-card="${guid(1003)}"]`);
      if (!el) throw new Error("no card yet");
      return el as HTMLElement;
    });
    expect(within(card).getByRole("button", { name: "Karşılaştır" })).toBeTruthy();
    expect(within(card).getByRole("button", { name: "Yenisi geçsin" })).toBeTruthy();
    expect(within(card).getByRole("button", { name: "Eskisi kalsın" })).toBeTruthy();
    expect(within(card).queryByRole("button", { name: "İkisi de doğru" })).toBeNull();
  });

  it("a cap card says the spend against the cap in dollars", async () => {
    const spend = line(4, {
      kind: "spend",
      points_at: null,
      cap: { cap: "job", raisable: true, waiting: 1, cap_usd: 12, spent_usd: 9.4 },
    });
    open("/today", replies({ [QUEUE]: queue([spend]) }));
    expect(await screen.findByText("9,40 / 12 $")).toBeTruthy();
    expect(screen.getByText("Harcanan")).toBeTruthy();
  });

  it("the strip says what today cost, at the HQ", async () => {
    open("/today", replies());
    await waitFor(() =>
      expect(document.querySelector("[data-today-spend]")?.textContent).toBe("Bugün 3,20 $"),
    );
  });

  it("a person who may not see money sees no dollars: no spend, no cap dollars, no Önerilen", async () => {
    const spend = line(4, {
      kind: "spend",
      points_at: null,
      cap: { cap: "job", raisable: true, waiting: 1, cap_usd: null, spent_usd: null },
    });
    const { count } = open(
      "/today",
      replies({
        "GET /api/me": [200, { ...sample.me, person: { ...sample.me.person, role: "guest" } }],
        "GET /api/month": [200, monthReply.parse({ ...sample.month, today_usd: null })],
        [QUEUE]: queue([spend]),
        [SUGGEST]: [403, { error: "not_allowed" }],
      }),
    );
    await headingIs("Bugün");
    await screen.findByRole("list", { name: "Dünden beri" });
    await new Promise((done) => setTimeout(done, 200));
    expect(document.querySelector("[data-today-spend]")).toBeNull();
    // A role that may not see money may not raise a cap either: it can only end the work.
    expect(await screen.findByRole("button", { name: "Bitir" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "3 $ ekle" })).toBeNull();
    expect(screen.queryByRole("list", { name: "Önerilen" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/\d \$/);
    // Neither money read is asked for a role it does not serve.
    expect(count(SUGGEST)).toBe(0);
    expect(count("GET /api/month")).toBe(0);
  });

  it("Başlat opens the window at the depth suggested", async () => {
    const deep = suggestionsReply.parse({
      lines: [{ ...suggestions.lines[0], title: "Araştırma turu (derin)", depth: "deep" }],
    });
    const { user } = open("/today", replies({ [SUGGEST]: [200, deep] }));
    const list = await screen.findByRole("list", { name: "Önerilen" });
    await user.click(within(list).getByRole("button", { name: "Başlat" }));
    const window = await screen.findByRole("dialog");
    await waitFor(() =>
      expect(
        (within(window).getByRole("radio", { name: /Derin/ }) as HTMLInputElement).checked,
      ).toBe(true),
    );
  });
});

describe("the words of list 7", () => {
  it("a section's line never shows its bare letter", () => {
    const line = {
      at: "2026-12-10T20:34:00Z",
      kind: "setting",
      act: "section_edit",
      person: null,
      worker: null,
      target: "D",
      result: "ok",
    } as const;
    expect(newsSentence(line)).toBe("Bir alan değişti");
    expect(newsSentence({ ...line, act: "section_reset" })).toBe("Bir alan türün ayarına döndü");
    // With the section's name from the read.
    expect(newsSentence({ ...line, target_name: "Depo ve sevkiyat" })).toBe(
      "Depo ve sevkiyat alanı değişti",
    );
    expect(newsSentence({ ...line, act: "section_reset", target_name: "Satış" })).toBe(
      "Satış alanı türün ayarına döndü",
    );
    // A rule's line is kind setting too, and is not a section's.
    expect(newsSentence({ ...line, act: "rule_set", target: "Örnek kural" })).toBe(
      "Bir kural değişti",
    );
    expect(newsSentence({ ...line, act: "rule_reset" })).toBe("Bir kural geri alındı");
  });

  it("cost: 'en çok' for a cap, 'yaklaşık' for a guess, nothing when unknown", () => {
    const base = suggestions.lines[0] as (typeof suggestions.lines)[number];
    expect(costLine(base)).toBe("en çok 12 $");
    expect(costLine({ ...base, cost_usd: 0.9, cost_kind: "about" })).toBe("yaklaşık 0,90 $");
    expect(costLine({ ...base, cost_usd: null, cost_kind: null })).toBeNull();
  });

  it("cap dollars: both, the cap alone, or nothing", () => {
    const cap = { raisable: true, waiting: 1 };
    expect(capDollars({ ...cap, cap_usd: 12, spent_usd: 9.4 })).toBe(
      "12 $ sınır · 9,40 $ harcandı",
    );
    expect(capDollars({ ...cap, cap_usd: 12, spent_usd: null })).toBe("12 $ sınır");
    expect(capDollars({ ...cap, cap_usd: null, spent_usd: null })).toBeNull();
    expect(capDollars(cap)).toBeNull();
  });

  it("time: 'dün hh:mm' in the first day after the read's start, else hh:mm", () => {
    const from = "2026-12-09T21:00:00Z"; // 10.12.2026 00:00 Istanbul
    const yesterday = "2026-12-10T15:40:00Z";
    const today = "2026-12-11T06:05:00Z";
    expect(newsTime(yesterday, from)).toMatch(/^dün \d\d:\d\d$/);
    expect(newsTime(today, from)).toMatch(/^\d\d:\d\d$/);
  });
});
