// The review page of one drop. fetch answers with invented replies (Örnek names), each parsed through the
// contract's own shapes before it is sent.

import {
  batchRead,
  claimSheet,
  clashGroupReply,
  DOC_KINDS,
  decideReply,
  filesReply,
  queueLine,
  queueReply,
  recordSheet,
} from "@hq/contracts";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as sample from "../test/fixtures.js";
import { later, open, type Replies, type Reply, signedIn } from "../test/open.js";
import { HOLD, resetHolds } from "../waiting/hold.js";
import { FAST_MS, GIVE_UP_MS, readEvery, SETTLED_FOR_MS, SLOW_MS } from "./Review.js";
import { waitingTiming } from "./Waiting.js";
import { DOC_KIND_WORD, SORTER_TITLES } from "./words.js";

const guid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SLUG = "ornek-danismanlik";
const BATCH = guid(7000);
const MADE = "2026-12-06T09:00:00Z";
const at = (min: number) =>
  new Date(Date.parse(MADE) + min * 60_000).toISOString().replace(/\.\d+Z$/, "Z");
const BRAIN = { slug: SLUG, name: "Örnek Danışmanlık" };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

const BATCH_CALL = `GET /api/brains/${SLUG}/batches/${BATCH}`;
const CLASH = `GET /api/queue?state=open&brain=${SLUG}&kind=clash&limit=50`;
const APPROVE = `GET /api/queue?state=open&brain=${SLUG}&kind=approve&limit=50`;
const SCORE = `GET /api/queue?state=open&brain=${SLUG}&kind=score&limit=50`;
const G = guid(900);

const BIG = {
  files: 5000,
  pages: 21000,
  bytes: 4_000_000_000,
  facts: 10000,
  "facts:live": 9000,
  "facts:proposed": 1000,
  "file:read": 4900,
  "file:skipped": 60,
  "file:failed": 10,
  "file:needs_ocr": 30,
  "change:new_fact": 8000,
  "change:updated": 120,
  "change:confirms": 800,
  "change:clash": 300,
  "change:low_confidence": 700,
  "upload:seen": 40,
  "upload:refused:never_load": 2,
  "area:I": 6000,
  "area:B": 3000,
  pii: 3,
  spot: 10,
  "spot:right": 4,
  "spot:wrong": 1,
};

const sentence = (text: string, claims: string[] = [guid(8001)]) => ({ text, claims });
const body = (changed: ReturnType<typeof sentence>[] = []) => ({
  lead: sentence("Örnek Danışmanlık'ın depoları ve fiyat listeleri Beyne girdi.", [
    guid(8001),
    guid(8002),
    guid(8003),
  ]),
  notable: [
    sentence("Üç depo kirası 2026 sonunda yenilenecek.", [guid(8004)]),
    sentence("İki fiyat listesi birbiriyle çelişiyor.", [guid(8005)]),
  ],
  people: [],
  changed,
  gaps: [],
  next: [],
});
const summary = (frozen: boolean, changed: ReturnType<typeof sentence>[] = []) => ({
  id: guid(6000),
  scope: "batch",
  scope_key: BATCH,
  edition: 3,
  room: false,
  frozen,
  written_at: "2026-12-06T11:32:00Z",
  written_by: "reporter",
  body: body(changed),
});
const read = (
  counts: Record<string, number>,
  over: { settled?: boolean; summary?: unknown } = {},
) =>
  batchRead.parse({
    batch: {
      id: BATCH,
      hint: null,
      files: counts.files ?? 0,
      bytes: null,
      pages: null,
      made_at: MADE,
    },
    settled: over.settled ?? false,
    counts,
    summary: over.summary === undefined ? null : over.summary,
  });

const line = (n: number, rest: Record<string, unknown> = {}) =>
  queueLine.parse({
    id: guid(1000 + n),
    kind: "approve",
    title: SORTER_TITLES.low_confidence,
    state: "open",
    created_at: at(n),
    brain: BRAIN,
    points_at: { type: "claim", id: guid(5000 + n) },
    ...rest,
  });
const page = (items: unknown[], next: string | null = null) =>
  queueReply.parse({ items, next, next_id: null });
const claim = (id: string, bodyText = "Örnek bilgi metni.") =>
  claimSheet.parse({
    claim: {
      id,
      kind: "fact",
      short: "Örnek kısa",
      body: bodyText,
      state: "live",
      trust: "draft",
      section_code: "I",
      true_from: null,
      true_to: null,
      quote: null,
      passage: { id: guid(4000), page: 3, body: "x", context: null },
      source: { id: guid(9100), title: "Örnek Fiyat Listesi A", kind: "file" },
      check_verdict: null,
      marks: 0,
    },
  });
const groupReply = (openCount: number, items: unknown[] = []) =>
  clashGroupReply.parse({
    group: {
      id: G,
      records: [
        { id: guid(801), title: "Örnek Fiyat Listesi A" },
        { id: guid(802), title: "Örnek Fiyat Listesi B" },
      ],
      state: "open",
      decision: null,
      open: openCount,
      created_at: MADE,
    },
    items,
  });

// A runner is on the Brain: the feed's newest step is from now, never a wait note. Each ask gets a fresh one.
const workingNow = (): Reply => () =>
  json(200, {
    steps: [{ ...sample.step(1, { brain_slug: SLUG }), at: new Date().toISOString() }],
    cursor: "0",
    reset: false,
  });
// Nothing runs and nobody wrote a note: the feed answers with no step at all.
const quiet: Replies = {
  "GET /api/live": [200, { steps: [], cursor: "0", reset: false }],
  "GET /api/live?after=0": [200, { steps: [], cursor: "0", reset: false }],
};
// The loop wrote one note: a task waits and why. It is not work, so nothing runs.
const noted = (reason: string, brain: string = SLUG): Replies => {
  const reply: Reply = () =>
    json(200, {
      steps: [
        {
          ...sample.step(2, {
            brain_slug: brain,
            kind: "note",
            verb: "skipped",
            state: "skipped",
            target: null,
            error: "waiting: no model key",
          }),
          reason,
          at: new Date().toISOString(),
        },
      ],
      cursor: "0",
      reset: false,
    });
  return { "GET /api/live": reply, "GET /api/live?after=0": reply };
};
const withApi = (replies: Replies = {}): Replies => ({
  ...signedIn,
  "GET /api/live": workingNow(),
  "GET /api/live?after=0": workingNow(),
  ...replies,
});
const address = `/brains/${SLUG}/uploads/${BATCH}`;
const claimCall = (id: string) => `GET /api/brains/${SLUG}/claims/${id}`;
// The bar's own count of open items (a queue read with no kind) is not the review's.
const ours = (calls: { call: string }[]) =>
  calls
    // GET /api/queues is the bottom strip's (W2.1), on every page; so is its count of open clashes (S3.1d).
    .filter((c) => /\/batches\/|\/queue(?!s)|clash-groups/.test(c.call))
    .filter((c) => !/kind=clash&limit=1$/.test(c.call))
    .filter((c) => !/\/queue\?state=open(&brain=[^&]*)?$/.test(c.call))
    .map((c) => c.call);

const bigQueue = () => {
  const clashes = Array.from({ length: 50 }, (_, i) =>
    line(100 + i, { kind: "clash", title: SORTER_TITLES.clash, group_id: G }),
  );
  const singles = Array.from({ length: 3 }, (_, i) =>
    line(200 + i, { kind: "clash", title: SORTER_TITLES.clash }),
  );
  const approves = Array.from({ length: 30 }, (_, i) =>
    line(300 + i, {
      title: [SORTER_TITLES.area_money, SORTER_TITLES.area_people, SORTER_TITLES.low_confidence][
        i % 3
      ],
    }),
  );
  return { clashes, singles, approves };
};

describe("the review of a big drop that still runs", () => {
  // A2 holds a decision for HOLD.ms before it is sent. These tests are about the review, so the hold
  // is zero here; the last test of the block keeps the real hold and asserts it.
  beforeEach(() => {
    HOLD.ms = 0;
  });
  afterEach(() => {
    HOLD.ms = 10_000;
    resetHolds();
  });

  it("draws the counts first, at most ten decisions and ten updates, and reads little before a group", async () => {
    const { clashes, singles, approves } = bigQueue();
    const changed = Array.from({ length: 10 }, (_, i) =>
      sentence(`Örnek güncelleme ${i + 1}`, [guid(8100 + i)]),
    );
    const { calls } = open(
      address,
      withApi({
        [BATCH_CALL]: [200, read(BIG, { summary: summary(false, changed) })],
        [CLASH]: [200, page([...clashes, ...singles], at(1))],
        [APPROVE]: [200, page(approves)],
        [`GET /api/brains/${SLUG}/clash-groups/${G}`]: [200, groupReply(300, clashes.slice(0, 10))],
      }),
    );
    expect(await screen.findByText("Şimdiye kadar")).toBeTruthy();
    expect(await screen.findByText("Son özet 14:32")).toBeTruthy();
    // the eleven counts
    const kinds = await screen.findByRole("list", { name: "Değişiklik türleri" });
    const num = (k: string) => kinds.querySelector(`[data-kind="${k}"] span`)?.textContent;
    expect(num("change:new_fact")).toBe("8.000");
    expect(num("unread")).toBe("102");
    expect(num("change:closes_gap")).toBe("0");
    expect(within(kinds).getAllByRole("listitem")).toHaveLength(11);
    expect(screen.getByText("5.000 dosya, 21.000 sayfa, 10.000 bilgi")).toBeTruthy();
    expect(
      screen.getByText("3 bölümde kişisel veri bulundu; yalnızca 3. düzey ve üstü görür."),
    ).toBeTruthy();
    expect(screen.getByText("9.000 bilgi onay beklemeden Beyne girdi.")).toBeTruthy();
    // the sentences, then the lists
    expect(screen.getByText(/depoları ve fiyat listeleri Beyne girdi/)).toBeTruthy();
    await waitFor(() =>
      expect(document.querySelectorAll("[data-item],[data-group]").length).toBeGreaterThan(0),
    );
    expect(document.querySelectorAll("[data-item],[data-group]").length).toBeLessThanOrEqual(10);
    expect(document.querySelectorAll("[data-change]").length).toBe(10);
    expect(screen.getByText("Toplam 120 güncelleme.")).toBeTruthy();
    // the group is one decision of 300
    const head = await screen.findByRole("button", {
      name: /Çelişki: Örnek Fiyat Listesi A ve Örnek Fiyat Listesi B/,
    });
    expect(head.textContent).toContain("300 iş");
    // the page asked the batch and the two lists before any group
    const mine = ours(calls);
    expect(mine.slice(0, 3).sort()).toEqual([APPROVE, BATCH_CALL, CLASH].sort());
    expect(mine.findIndex((c) => c.includes("clash-groups"))).toBeGreaterThanOrEqual(3);
    // the rest of the waiting facts of this drop is said as its own count, with a plain link to Bekleyen
    expect(await screen.findByText(/Bu yüklemeden .* bilgi daha onay bekliyor\./)).toBeTruthy();
    const more = await screen.findByRole("link", { name: "Bekleyen'de aç" });
    expect(more.getAttribute("href")).toBe("/brains/ornek-danismanlik/today");
    expect(screen.getByText(/Seni bekleyen: \d+\+?/)).toBeTruthy();
  });

  it("opens a decision in place and decides a group once, then reads the batch again", async () => {
    const { clashes } = bigQueue();
    let decided = false;
    const { user, calls } = open(
      address,
      withApi({
        [BATCH_CALL]: [200, read(BIG, { summary: summary(false) })],
        [CLASH]: [200, page(clashes)],
        [APPROVE]: [200, page([])],
        [`GET /api/brains/${SLUG}/clash-groups/${G}`]: () =>
          json(
            200,
            decided
              ? {
                  ...groupReply(0),
                  group: { ...groupReply(0).group, state: "decided", decision: "take_new" },
                }
              : groupReply(300, clashes.slice(0, 10)),
          ),
        [`POST /api/brains/${SLUG}/clash-groups/${G}/decide`]: () => {
          decided = true;
          return json(200, {
            group: { ...groupReply(0).group, state: "decided", decision: "take_new" },
            closed: 300,
          });
        },
      }),
    );
    const head = await screen.findByRole("button", { name: /Çelişki: Örnek Fiyat Listesi A/ });
    await user.click(head);
    // A pinned group has its own height in the list: its panel is in the flow, not over the next row.
    const panel = document.getElementById(head.getAttribute("aria-controls") ?? "") as HTMLElement;
    expect(panel).toBeTruthy();
    expect(panel.className).not.toContain("absolute");
    const before = calls.filter((c) => c.call === BATCH_CALL).length;
    await user.click(await screen.findByRole("button", { name: "Yenisi geçsin" }));
    await waitFor(() =>
      expect(calls.some((c) => c.call.includes("clash-groups") && c.call.startsWith("POST"))).toBe(
        true,
      ),
    );
    await waitFor(() =>
      expect(calls.filter((c) => c.call === BATCH_CALL).length).toBeGreaterThan(before),
    );
    await waitFor(() => expect(document.querySelectorAll("[data-group]").length).toBe(0));
    expect(await screen.findByText("Seni bekleyen bir şey yok.")).toBeTruthy();
  });

  it("decides a single fact in place through B8B's form", async () => {
    const one = line(1);
    const { user, calls } = open(
      address,
      withApi({
        [BATCH_CALL]: [200, read({ ...BIG, "facts:proposed": 1 }, { summary: summary(false) })],
        [CLASH]: [200, page([])],
        [APPROVE]: [200, page([one])],
        [claimCall(guid(5001))]: [200, claim(guid(5001))],
        [`POST /api/queue/${one.id}/decide`]: [
          200,
          decideReply.parse({ item: { ...one, state: "done" } }),
        ],
      }),
    );
    const head = await screen.findByRole("button", {
      name: new RegExp(SORTER_TITLES.low_confidence),
    });
    await user.click(head);
    // A pinned single item has its own height in the list too: its panel is in the flow.
    const panel = document.getElementById(head.getAttribute("aria-controls") ?? "") as HTMLElement;
    expect(panel).toBeTruthy();
    expect(panel.className).not.toContain("absolute");
    await user.click(await screen.findByRole("button", { name: "Onayla" }));
    await waitFor(() =>
      expect(calls.some((c) => c.call === `POST /api/queue/${one.id}/decide`)).toBe(true),
    );
    expect(await screen.findByText("Seni bekleyen bir şey yok.")).toBeTruthy();
  });

  it("with the real hold, a decision made in place waits and can be taken back: nothing is sent yet", async () => {
    HOLD.ms = 10_000;
    const one = line(1);
    const { user, calls } = open(
      address,
      withApi({
        [BATCH_CALL]: [200, read({ ...BIG, "facts:proposed": 1 }, { summary: summary(false) })],
        [CLASH]: [200, page([])],
        [APPROVE]: [200, page([one])],
        [claimCall(guid(5001))]: [200, claim(guid(5001))],
        [`POST /api/queue/${one.id}/decide`]: [
          200,
          decideReply.parse({ item: { ...one, state: "done" } }),
        ],
      }),
    );
    await user.click(
      await screen.findByRole("button", { name: new RegExp(SORTER_TITLES.low_confidence) }),
    );
    await user.click(await screen.findByRole("button", { name: "Onayla" }));
    expect(await screen.findByRole("button", { name: /Geri al/ })).toBeTruthy();
    expect(calls.some((c) => c.call === `POST /api/queue/${one.id}/decide`)).toBe(false);
  });
});

describe("the states of the head", () => {
  it("says Bitti with the date once the last edition is frozen, and Şimdiye kadar while it runs", async () => {
    open(
      address,
      withApi({
        [BATCH_CALL]: [200, read(BIG, { settled: true, summary: summary(true) })],
        [CLASH]: [200, page([])],
        [APPROVE]: [200, page([])],
      }),
    );
    expect(await screen.findByText("Bitti")).toBeTruthy();
    expect(screen.queryByText("Şimdiye kadar")).toBeNull();
    expect(screen.getByText("6 Ara 2026")).toBeTruthy();
  });

  it("a drop at rest with no frozen edition never shows Şimdiye kadar or the live mark", async () => {
    open(
      address,
      withApi({
        ...quiet,
        [BATCH_CALL]: [200, read(BIG, { settled: true, summary: summary(false) })],
        [CLASH]: [200, page([])],
        [APPROVE]: [200, page([])],
      }),
    );
    expect(await screen.findByText("Son özet 14:32")).toBeTruthy();
    expect(screen.queryByText("Şimdiye kadar")).toBeNull();
    expect(screen.queryByText("Bitti")).toBeNull();
    expect(document.querySelector(".live-blink")).toBeNull();
  });

  it("a drop not settled with nobody on it waits: a still mark, the reason, no blink", async () => {
    open(
      address,
      withApi({
        ...noted("model_down"),
        [BATCH_CALL]: [200, read({ files: 12, facts: 0 })],
        [CLASH]: [200, page([])],
        [APPROVE]: [200, page([])],
      }),
    );
    expect(await screen.findByText("Özet bekliyor: model bekleniyor.")).toBeTruthy();
    expect(screen.queryByText("Şimdiye kadar")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("Sırada: model bekleniyor.");
    expect(document.querySelector(".live-blink")).toBeNull();
    expect(screen.queryByText("İlk dosyalar okunuyor.")).toBeNull();
  });

  it("the model being down is named on this Brain though the loop wrote its note on another", async () => {
    open(
      address,
      withApi({
        ...noted("model_down", "ornek-baska-beyin"),
        [BATCH_CALL]: [200, read({ files: 12, facts: 0 })],
        [CLASH]: [200, page([])],
        [APPROVE]: [200, page([])],
      }),
    );
    expect(await screen.findByText("Özet bekliyor: model bekleniyor.")).toBeTruthy();
    expect(document.querySelector(".live-blink")).toBeNull();
  });

  it("another Brain having no room is not this Brain's reason", async () => {
    open(
      address,
      withApi({
        ...noted("no_room", "ornek-baska-beyin"),
        [BATCH_CALL]: [200, read({ files: 12, facts: 0 })],
        [CLASH]: [200, page([])],
        [APPROVE]: [200, page([])],
      }),
    );
    expect(await screen.findByText("Özet bekliyor.")).toBeTruthy();
  });

  it("a drop not settled and a quiet feed waits with no reason: Sırada.", async () => {
    open(
      address,
      withApi({
        ...quiet,
        [BATCH_CALL]: [200, read({ files: 12, facts: 0 })],
        [CLASH]: [200, page([])],
        [APPROVE]: [200, page([])],
      }),
    );
    expect(await screen.findByText("Özet bekliyor.")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("Sırada.");
    expect(document.querySelector(".live-blink")).toBeNull();
  });

  it("a feed that cannot be reached at the first ask is unknown: no blink, and it says so", async () => {
    const {
      "GET /api/live": _a,
      "GET /api/live?after=0": _b,
      ...rest
    } = withApi({
      [BATCH_CALL]: [200, read({ files: 12, facts: 0 })],
      [CLASH]: [200, page([])],
      [APPROVE]: [200, page([])],
    });
    open(address, rest);
    expect(await screen.findByText("Özet bekliyor: Bağlantı yok, yeniden deniyor.")).toBeTruthy();
    expect(screen.queryByText("Şimdiye kadar")).toBeNull();
    expect(document.querySelector(".live-blink")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("Bağlantı yok, yeniden deniyor.");
  });

  it("a settled drop with bilgi and no summary says no sentence could be written", async () => {
    open(
      address,
      withApi({
        ...quiet,
        [BATCH_CALL]: [200, read({ files: 3, facts: 5 }, { settled: true })],
        [CLASH]: [200, page([])],
        [APPROVE]: [200, page([])],
      }),
    );
    expect(await screen.findByText("Bu yükleme için özet yazılamadı.")).toBeTruthy();
  });

  it("the duplicates are counted under Tekrar and the files tab counts what was sent", async () => {
    open(
      address,
      withApi({
        [BATCH_CALL]: [200, read({ files: 34, "upload:sent": 50, "upload:seen": 16, facts: 0 })],
        [CLASH]: [200, page([])],
        [APPROVE]: [200, page([])],
      }),
    );
    expect(await screen.findByRole("tab", { name: "Dosyalar (50)" })).toBeTruthy();
    const kinds = await screen.findByRole("list", { name: "Değişiklik türleri" });
    expect(kinds.querySelector('[data-kind="upload:seen"]')?.textContent).toContain("16");
  });

  it("the first minute: no summary yet, the counts and one line", async () => {
    open(
      address,
      withApi({
        [BATCH_CALL]: [200, read({ files: 12, facts: 0 })],
        [CLASH]: [200, page([])],
        [APPROVE]: [200, page([])],
      }),
    );
    expect(await screen.findByText("İlk dosyalar okunuyor.")).toBeTruthy();
    expect(screen.getByText("Şimdiye kadar")).toBeTruthy();
    expect(await screen.findByRole("list", { name: "Değişiklik türleri" })).toBeTruthy();
  });

  it("a drop that ended with no bilgi says so and offers the files", async () => {
    open(
      address,
      withApi({
        [BATCH_CALL]: [200, read({ files: 3, "file:skipped": 3 }, { settled: true })],
        [CLASH]: [200, page([])],
        [APPROVE]: [200, page([])],
      }),
    );
    expect(await screen.findByText(/Bu yüklemeden bilgi çıkmadı\./)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Dosyalar (3)" })).toBeTruthy();
  });

  it("a summary hidden by the level: the counts stay and there is no sentence", async () => {
    open(
      address,
      withApi({
        [BATCH_CALL]: [200, read(BIG, { settled: true, summary: null })],
        [CLASH]: [200, page([])],
        [APPROVE]: [200, page([])],
      }),
    );
    expect(await screen.findByRole("list", { name: "Değişiklik türleri" })).toBeTruthy();
    expect(screen.queryByText("İlk dosyalar okunuyor.")).toBeNull();
    expect(screen.queryByText(/Bu yüklemeden bilgi çıkmadı/)).toBeNull();
    expect(screen.queryByRole("region", { name: "Ne anladı" })).toBeNull();
  });

  it("says in words that the drop is not there, and when the read fails", async () => {
    open(address, withApi({ [BATCH_CALL]: [404, { error: "not_found" }] }));
    expect(await screen.findByText("Bu yükleme bulunamadı.")).toBeTruthy();
  });

  it("an empty waiting list says so", async () => {
    open(
      address,
      withApi({
        [BATCH_CALL]: [200, read(BIG, { settled: true, summary: summary(true) })],
        [CLASH]: [200, page([])],
        [APPROVE]: [200, page([])],
      }),
    );
    expect(await screen.findByText("Seni bekleyen bir şey yok.")).toBeTruthy();
  });
});

describe("when the page reads the drop again", () => {
  const at = (settled: boolean, frozen: boolean) => ({ settled, summary: { frozen } });
  it("every 3 s while it runs; at rest 3 s, then 30 s, then never; a frozen edition ends it", () => {
    expect(readEvery(at(false, false), null)).toBe(FAST_MS);
    expect(readEvery(at(true, false), 0)).toBe(FAST_MS);
    expect(readEvery(at(true, false), SETTLED_FOR_MS)).toBe(SLOW_MS);
    expect(readEvery(at(true, false), GIVE_UP_MS - 1)).toBe(SLOW_MS);
    expect(readEvery(at(true, false), GIVE_UP_MS)).toBe(false);
    expect(readEvery(at(true, true), 0)).toBe(false);
    expect(readEvery({ settled: true, summary: null }, GIVE_UP_MS)).toBe(false);
  });
});

describe("Seni bekleyen while the drop runs", () => {
  afterEach(() => {
    waitingTiming.readMs = 30_000;
  });
  const lists = (calls: { call: string }[]) => calls.filter((c) => c.call === CLASH).length;

  it("reads the two lists again when the counts of waiting facts change, and not at rest", async () => {
    waitingTiming.readMs = 0;
    let reads = 0;
    const { calls } = open(
      address,
      withApi({
        [BATCH_CALL]: () => {
          reads += 1;
          return json(
            200,
            read({ ...BIG, "facts:proposed": reads === 1 ? 5 : 9 }, { summary: summary(false) }),
          );
        },
        [CLASH]: [200, page([])],
        [APPROVE]: [200, page([])],
      }),
    );
    await screen.findByText("Şimdiye kadar");
    expect(lists(calls)).toBe(1);
    await waitFor(() => expect(lists(calls)).toBeGreaterThanOrEqual(2), { timeout: 6000 });
  }, 10_000);

  it("at rest the lists are read once", async () => {
    waitingTiming.readMs = 0;
    const { calls } = open(
      address,
      withApi({
        [BATCH_CALL]: [200, read(BIG, { settled: true, summary: summary(true) })],
        [CLASH]: [200, page([])],
        [APPROVE]: [200, page([])],
      }),
    );
    await screen.findByText("Bitti");
    await new Promise((r) => setTimeout(r, 3600));
    expect(lists(calls)).toBe(1);
  }, 10_000);

  it("names this drop's own count and links to Bekleyen with no filter", async () => {
    const { clashes, singles } = bigQueue();
    open(
      address,
      withApi({
        [BATCH_CALL]: [200, read(BIG, { settled: true, summary: summary(true) })],
        [CLASH]: [200, page([...clashes, ...singles], at(1))],
        [APPROVE]: [200, page([])],
        [`GET /api/brains/${SLUG}/clash-groups/${G}`]: [200, groupReply(300, clashes.slice(0, 10))],
      }),
    );
    expect(await screen.findByText(/Bu yüklemeden .* bilgi daha onay bekliyor\./)).toBeTruthy();
    const link = screen.getByRole("link", { name: "Bekleyen'de aç" });
    expect(link.getAttribute("href")).toBe(`/brains/${SLUG}/today`);
  });
});

describe("the sentences behind Devamı", () => {
  const proto = HTMLElement.prototype;
  const saved = ["clientHeight", "scrollHeight", "offsetTop"].map(
    (k) => [k, Object.getOwnPropertyDescriptor(proto, k)] as const,
  );
  afterEach(() => {
    for (const [k, d] of saved) {
      if (d) Object.defineProperty(proto, k, d);
      else delete (proto as unknown as Record<string, unknown>)[k];
    }
  });

  it("are out of the tab order and hidden from screen readers until Devamı is pressed", async () => {
    Object.defineProperty(proto, "clientHeight", {
      configurable: true,
      get(this: HTMLElement) {
        return this.tagName === "P" && this.className.includes("line-clamp") ? 60 : 0;
      },
    });
    Object.defineProperty(proto, "scrollHeight", {
      configurable: true,
      get(this: HTMLElement) {
        return this.tagName === "P" && this.className.includes("line-clamp") ? 200 : 0;
      },
    });
    Object.defineProperty(proto, "offsetTop", {
      configurable: true,
      get(this: HTMLElement) {
        const i = this.dataset?.sentence;
        return i === undefined ? 0 : Number(i) * 40;
      },
    });
    const { user } = open(
      address,
      withApi({
        [BATCH_CALL]: [200, read(BIG, { settled: true, summary: summary(true) })],
        [CLASH]: [200, page([])],
        [APPROVE]: [200, page([])],
      }),
    );
    await screen.findByRole("button", { name: /depoları ve fiyat listeleri/ });
    // the third sentence starts below the third line
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /İki fiyat listesi/ })).toBeNull(),
    );
    const hidden = screen.getByText("İki fiyat listesi birbiriyle çelişiyor.");
    expect(hidden.getAttribute("tabindex")).toBe("-1");
    expect(hidden.closest("[aria-hidden='true']")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Devamı" }));
    const shown = await screen.findByRole("button", { name: /İki fiyat listesi/ });
    expect(shown.getAttribute("tabindex")).toBeNull();
  });
});

describe("the words of a document kind", () => {
  it("every kind of the contract has Turkish words, and no more", () => {
    expect(Object.keys(DOC_KIND_WORD).sort()).toEqual([...DOC_KINDS].sort());
    for (const w of Object.values(DOC_KIND_WORD)) expect(w).not.toMatch(/_/);
  });
});

describe("the polling", () => {
  const count = (calls: { call: string }[]) => calls.filter((c) => c.call === BATCH_CALL).length;
  const quiet = { [CLASH]: [200, page([])], [APPROVE]: [200, page([])] } as Replies;

  it("reads again every 3 s while the drop runs", async () => {
    const { calls } = open(
      address,
      withApi({ ...quiet, [BATCH_CALL]: [200, read(BIG, { summary: summary(false) })] }),
    );
    await screen.findByText("Şimdiye kadar");
    expect(count(calls)).toBe(1);
    await waitFor(() => expect(count(calls)).toBeGreaterThanOrEqual(2), { timeout: 5000 });
  }, 10_000);

  it("never reads again once the last edition is frozen", async () => {
    const { calls } = open(
      address,
      withApi({
        ...quiet,
        [BATCH_CALL]: [200, read(BIG, { settled: true, summary: summary(true) })],
      }),
    );
    await screen.findByText("Bitti");
    await new Promise((r) => setTimeout(r, 3600));
    expect(count(calls)).toBe(1);
  }, 10_000);

  it("never starts a second read while one is out", async () => {
    const slow = later();
    const { calls } = open(address, withApi({ ...quiet, [BATCH_CALL]: slow.reply }));
    await waitFor(() => expect(count(calls)).toBe(1));
    await new Promise((r) => setTimeout(r, 3600));
    expect(count(calls)).toBe(1);
    slow.answer(200, read(BIG, { settled: true, summary: summary(true) }));
    expect(await screen.findByText("Bitti")).toBeTruthy();
  }, 10_000);
});

describe("the updates", () => {
  const quiet = { [CLASH]: [200, page([])], [APPROVE]: [200, page([])] } as Replies;
  const NEW = guid(8200);
  const OLD = guid(8201);

  it("a line with one id draws one fact; with two ids Önce and Sonra; point opens, click pins, Esc lets go", async () => {
    const changed = [
      sentence("Örnek fiyat 120 liradan 135 liraya çıktı", [NEW, OLD]),
      sentence("Örnek kira yenilendi", [guid(8202)]),
    ];
    const { user } = open(
      address,
      withApi({
        ...quiet,
        [BATCH_CALL]: [200, read(BIG, { settled: true, summary: summary(true, changed) })],
        [claimCall(NEW)]: [200, claim(NEW, "Örnek: fiyat 135 lira.")],
        [claimCall(OLD)]: [200, claim(OLD, "Örnek: fiyat 120 lira.")],
        [claimCall(guid(8202))]: [200, claim(guid(8202), "Örnek: kira bir yıl uzadı.")],
      }),
    );
    const first = await screen.findByRole("button", {
      name: "Örnek fiyat 120 liradan 135 liraya çıktı",
    });
    // at rest nothing is open
    expect(screen.queryByText("Önce")).toBeNull();
    await user.hover(first);
    expect(await screen.findByText("Önce", {}, { timeout: 2000 })).toBeTruthy();
    expect(screen.getByText("Sonra")).toBeTruthy();
    expect(await screen.findByText("Örnek: fiyat 120 lira.")).toBeTruthy();
    expect(await screen.findByText("Örnek: fiyat 135 lira.")).toBeTruthy();
    // a click pins it: moving away does not close it
    await user.click(first);
    await user.unhover(first);
    expect(screen.getByText("Önce")).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByText("Önce")).toBeNull());
    // one id: one fact, no Önce
    await user.click(screen.getByRole("button", { name: "Örnek kira yenilendi" }));
    expect(await screen.findByText("Örnek: kira bir yıl uzadı.")).toBeTruthy();
    expect(screen.queryByText("Önce")).toBeNull();
  });

  it("Tab reaches every line", async () => {
    const changed = [sentence("Örnek bir"), sentence("Örnek iki")];
    const { user } = open(
      address,
      withApi({
        ...quiet,
        [BATCH_CALL]: [200, read(BIG, { settled: true, summary: summary(true, changed) })],
      }),
    );
    const one = await screen.findByRole("button", { name: "Örnek bir" });
    one.focus();
    await user.tab();
    expect(document.activeElement?.textContent).toBe("Örnek iki");
  });

  it("a long line wraps to two lines, never cut to one", async () => {
    const text = `Örnek şirketin kira sözleşmesi ${"bir yıl daha uzatıldı ve ".repeat(8)}yenilendi.`;
    open(
      address,
      withApi({
        ...quiet,
        [BATCH_CALL]: [200, read(BIG, { settled: true, summary: summary(true, [sentence(text)]) })],
      }),
    );
    const row = await screen.findByRole("button", { name: text });
    const line = row.querySelector("span");
    expect(line?.textContent).toBe(text);
    expect(line?.className).toContain("line-clamp-2");
    expect(line?.className).not.toContain("truncate");
  });

  it("draws no section when the summary holds no updates", async () => {
    open(
      address,
      withApi({
        ...quiet,
        [BATCH_CALL]: [200, read(BIG, { settled: true, summary: summary(true, []) })],
      }),
    );
    await screen.findByText("Bitti");
    expect(screen.queryByText("Önemli değişiklikler")).toBeNull();
  });

  it("a sentence with one fact opens it in the side panel, with several it lists them", async () => {
    const { user, calls } = open(
      address,
      withApi({
        ...quiet,
        [BATCH_CALL]: [200, read(BIG, { settled: true, summary: summary(true) })],
        [claimCall(guid(8001))]: [200, claim(guid(8001), "Örnek birinci bilgi.")],
        [claimCall(guid(8002))]: [200, claim(guid(8002), "Örnek ikinci bilgi.")],
        [claimCall(guid(8003))]: [200, claim(guid(8003), "Örnek üçüncü bilgi.")],
        [claimCall(guid(8004))]: [200, claim(guid(8004), "Örnek dördüncü bilgi.")],
      }),
    );
    await user.click(await screen.findByRole("button", { name: /depoları ve fiyat listeleri/ }));
    expect(await screen.findByText("Bu cümlenin dayandığı bilgiler")).toBeTruthy();
    expect(calls.filter((c) => c.call.includes("/claims/")).length).toBe(3);
    await user.click(screen.getByRole("button", { name: /Üç depo kirası/ }));
    await waitFor(() => expect(calls.some((c) => c.call === claimCall(guid(8004)))).toBe(true));
  });
});

describe("the spot check", () => {
  it("is one folded line; opened it reads once and shows at most ten", async () => {
    const spots = Array.from({ length: 14 }, (_, i) =>
      line(400 + i, {
        kind: "score",
        title: "Kontrol örneği",
        points_at: { type: "claim", id: guid(5400 + i) },
      }),
    );
    const { user, calls } = open(
      address,
      withApi({
        [BATCH_CALL]: [200, read(BIG, { settled: true, summary: summary(true) })],
        [CLASH]: [200, page([])],
        [APPROVE]: [200, page([])],
        [SCORE]: [200, page(spots)],
      }),
    );
    const folded = await screen.findByRole("button", {
      name: "Kontrol örneği: 10 bilgi, 5 tanesine bakıldı, 4 doğru, 1 yanlış",
    });
    expect(calls.some((c) => c.call === SCORE)).toBe(false);
    await user.click(folded);
    const list = await screen.findByRole("list", { name: "Kontrol örnekleri" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(10);
    expect(calls.filter((c) => c.call === SCORE)).toHaveLength(1);
  });
});

describe("Dosyalar", () => {
  const fileLine = (n: number, rest: Record<string, unknown> = {}) => ({
    id: guid(20000 + n),
    name: `Örnek dosya ${n}.pdf`,
    state: "read",
    doc_kind: "offer",
    claims: n % 7,
    needs_you: false,
    ...rest,
  });
  const FILES = `GET /api/brains/${SLUG}/files?batch=${BATCH}&limit=50`;
  const asFiles = (from: number, n: number, next?: string) =>
    filesReply.parse({
      files: Array.from({ length: n }, (_, i) => fileLine(from + i)),
      ...(next ? { next } : {}),
    });

  it("loads 1,000 files in 20 pages of 50, each once, with the cursor sent back", async () => {
    const replies: Replies = {};
    for (let p = 0; p < 20; p++) {
      const call = p === 0 ? FILES : `${FILES}&after=c${p}`;
      replies[call] = [200, asFiles(p * 50, 50, p < 19 ? `c${p + 1}` : undefined)];
    }
    const { user, calls } = open(
      `${address}?sekme=dosyalar`,
      withApi({
        ...replies,
        [BATCH_CALL]: [
          200,
          read({ ...BIG, files: 1000 }, { settled: true, summary: summary(true) }),
        ],
      }),
    );
    expect(await screen.findByRole("tab", { name: "Dosyalar (1.000)" })).toBeTruthy();
    const list = await screen.findByRole("list", { name: "Dosyalar" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(50);
    for (let p = 1; p < 20; p++) {
      await user.click(await screen.findByRole("button", { name: "Daha fazla" }));
      await waitFor(() => expect(within(list).getAllByRole("listitem")).toHaveLength((p + 1) * 50));
    }
    expect(screen.queryByRole("button", { name: "Daha fazla" })).toBeNull();
    const names = within(list)
      .getAllByRole("listitem")
      .map((li) => li.getAttribute("data-file"));
    expect(new Set(names).size).toBe(1000);
    expect(calls.filter((c) => c.call.includes("/files?")).length).toBe(20);
  }, 60_000);

  it("a filter is in the call, and a line opens the source sheet", async () => {
    const REC = guid(20003);
    const { user, calls } = open(
      `${address}?sekme=dosyalar`,
      withApi({
        [FILES]: [200, asFiles(0, 5)],
        [`${FILES}&filter=problems`]: [
          200,
          filesReply.parse({
            files: [fileLine(3, { state: "failed", reason: "damaged", claims: 0 })],
          }),
        ],
        [BATCH_CALL]: [200, read({ ...BIG, files: 5 }, { settled: true, summary: summary(true) })],
        [`GET /api/brains/${SLUG}/records/${REC}`]: [
          200,
          recordSheet.parse({
            record: {
              id: REC,
              title: "Örnek dosya 3.pdf",
              kind: "file",
              state: "read",
              url: null,
              path: null,
              doc_date: null,
              claims: [],
              pages: [],
            },
          }),
        ],
      }),
    );
    await screen.findByRole("list", { name: "Dosyalar" });
    await user.click(screen.getByRole("button", { name: "Sorunlu" }));
    expect(await screen.findByText("Dosya bozuk, okunamadı.")).toBeTruthy();
    expect(calls.some((c) => c.call === `${FILES}&filter=problems`)).toBe(true);
    await user.click(screen.getByRole("button", { name: /Örnek dosya 3\.pdf/ }));
    await waitFor(() => expect(calls.some((c) => c.call.endsWith(`/records/${REC}`))).toBe(true));
  });

  it("draws nothing at the end of a line when no rowEnd is given", async () => {
    open(
      `${address}?sekme=dosyalar`,
      withApi({
        [FILES]: [200, asFiles(0, 2)],
        [BATCH_CALL]: [200, read({ files: 2 }, { settled: true, summary: summary(true) })],
      }),
    );
    const list = await screen.findByRole("list", { name: "Dosyalar" });
    for (const li of within(list).getAllByRole("listitem"))
      expect(li.querySelectorAll("button")).toHaveLength(1);
  });
});

describe("the phone tabs", () => {
  it("the tab is in the address and Özet is the page", async () => {
    const { user, router } = open(
      address,
      withApi({
        [BATCH_CALL]: [200, read(BIG, { settled: true, summary: summary(true) })],
        [CLASH]: [200, page([])],
        [APPROVE]: [200, page([])],
        [`GET /api/brains/${SLUG}/files?batch=${BATCH}&limit=50`]: [
          200,
          filesReply.parse({ files: [] }),
        ],
      }),
    );
    await user.click(await screen.findByRole("tab", { name: "Dosyalar (5.000)" }));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ sekme: "dosyalar" }));
    fireEvent.click(screen.getByRole("tab", { name: "Özet" }));
    await waitFor(() => expect(router.state.location.search).toEqual({}));
  });
});
