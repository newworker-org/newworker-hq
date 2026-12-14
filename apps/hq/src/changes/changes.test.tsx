// The change screens (B10D). fetch answers with invented replies (Örnek names), each parsed through the
// contract's own shape first. jsdom has no IntersectionObserver: a stand-in says which rows are in view.

import {
  brainReply,
  changeLinesReply,
  changeRead,
  changeSetView,
  changesReply,
  claimSheet,
  decideReply,
  queueLine,
  recordSheet,
} from "@hq/contracts";
import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterContextProvider } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ReactElement, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeQueryClient } from "../api/queries.js";
import { makeRouter } from "../router.js";
import { FactSheet } from "../sheets/FactSheet.js";
import { SourceSheet } from "../sheets/SourceSheet.js";
import { PanelProvider } from "../shell/panel.js";
import { brain } from "../test/fixtures.js";
import { answerWith, hang, type Replies, signedIn } from "../test/open.js";
import { uploads } from "../upload/queue.js";
import { HOLD, resetHolds } from "../waiting/hold.js";
import { Item } from "../waiting/Item.js";
import type { QueueLine } from "../waiting/types.js";
import { ChangeCard } from "./ChangeCard.js";
import { ChangeLines } from "./ChangeLines.js";
import { ChangesList, FILE_PAGES } from "./ChangesList.js";
import { FileActions } from "./FileActions.js";
import { TellForm, WAIT } from "./TellForm.js";
import { canUndo, failedWord, stateWord, W } from "./words.js";

const SLUG = "ornek-danismanlik";
const base = `/api/brains/${SLUG}`;
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SET = uuid(300);
const NOW = Date.UTC(2026, 11, 6, 12, 0, 0);
const day = (n: number) => new Date(NOW + n * 86_400_000).toISOString().replace(/\.\d+Z$/, "Z");
const made = day(-1);

type SetRest = Partial<ReturnType<typeof changeSetView.parse>>;
const set = (rest: SetRest = {}) =>
  changeSetView.parse({
    id: SET,
    kind: "fix",
    state: "proposed",
    record_id: null,
    new_record_id: null,
    lines: 812,
    made_at: made,
    decided_at: null,
    applied_at: null,
    undo_until: null,
    undone_at: null,
    note: null,
    ...rest,
  });
const line = (n: number, action: "retire" | "replace" = "replace") => ({
  n,
  claim_id: uuid(10_000 + n),
  action,
  new_claim_id: action === "replace" ? uuid(20_000 + n) : null,
  before_state: "live",
  state: "waiting",
});
const read = (s: ReturnType<typeof set>, examples = 10, by = { retire: 0, replace: s.lines }) =>
  changeRead.parse({
    set: s,
    by_action: by,
    examples: Array.from({ length: examples }, (_, i) => line(i + 1)),
  });

const claim = (id: string) =>
  claimSheet.parse({
    claim: {
      id,
      kind: "fact",
      short: "Örnek bilgi",
      body: `Örnek söz ${id.slice(-5)}`,
      state: "live",
      trust: "draft",
      section_code: "M",
      true_from: null,
      true_to: null,
      quote: null,
      passage: null,
      source: null,
      check_verdict: null,
      marks: 0,
    },
  });
/** One reply for any fact the card asks for. */
const claimReplies = (): Replies => {
  const out: Replies = {};
  for (let n = 1; n <= 2000; n++) {
    out[`GET ${base}/claims/${uuid(10_000 + n)}`] = [200, claim(uuid(10_000 + n))];
    out[`GET ${base}/claims/${uuid(20_000 + n)}`] = [200, claim(uuid(20_000 + n))];
  }
  return out;
};
const ownBrain = brainReply.parse(brain);
const withBrain = (replies: Replies = {}): Replies => ({
  ...signedIn,
  [`GET ${base}`]: [200, ownBrain],
  ...replies,
});

// A stand-in that tells which elements are in view: those the test lets in.
const view = vi.hoisted(() => ({ allow: (_el: Element): boolean => true }));
beforeEach(() => {
  HOLD.ms = 0;
  uploads.reset();
  sessionStorage.clear();
  view.allow = () => true;
  class Watch {
    constructor(private cb: (e: { isIntersecting: boolean; target: Element }[]) => void) {}
    observe(el: Element) {
      this.cb([{ isIntersecting: view.allow(el), target: el }]);
    }
    disconnect() {}
    unobserve() {}
  }
  vi.stubGlobal("IntersectionObserver", Watch);
});
afterEach(() => {
  HOLD.ms = 10_000;
  resetHolds();
  sessionStorage.clear();
});

const factReads = (calls: { call: string }[]) =>
  calls.filter((c) => c.call.startsWith(`GET ${base}/claims/`)).length;

/** Draws a part inside what it needs (the query cache and the side panel), with fetch answered from the table. */
function show(ui: ReactElement, replies: Replies) {
  const server = answerWith(withBrain(replies));
  const queries = makeQueryClient();
  render(
    <QueryClientProvider client={queries}>
      <PanelProvider>{ui}</PanelProvider>
    </QueryClientProvider>,
  );
  return { ...server, queries, user: userEvent.setup() };
}

describe("the words of each state", () => {
  const cases: [string, SetRest, string, boolean][] = [
    ["Hazırlanıyor", { state: "proposed", lines: 0 }, "Hazırlanıyor", true],
    ["Onay bekliyor", { state: "proposed" }, "Onay bekliyor", true],
    ["Uygulanıyor", { state: "applying" }, "Uygulanıyor", true],
    [
      "Uygulandı",
      { state: "applied", applied_at: day(-1), undo_until: day(29) },
      "Uygulandı. 30 gün içinde geri alınabilir; son gün 4 Oca 2027.",
      false,
    ],
    ["Geri alınıyor", { state: "undoing" }, "Geri alınıyor", true],
    ["Geri alındı", { state: "undone" }, "Geri alındı", false],
    ["Reddedildi", { state: "dismissed" }, "Reddedildi", false],
    ["no_match", { state: "failed", note: "no_match" }, "Buna uyan bilgi bulunamadı.", false],
    [
      "too_many",
      { state: "failed", note: "too_many" },
      "Bu istek 2.000'den fazla bilgiye dokunuyor. Bir alan seçip daraltın.",
      false,
    ],
    [
      "unclear",
      { state: "failed", note: "unclear" },
      "Ne değişeceği anlaşılmadı. Yanlışı ve doğrusunu yazın.",
      false,
    ],
    ["cap", { state: "failed", note: "cap" }, "Aylık sınır doldu; öneri hazırlanamadı.", false],
    ["error", { state: "failed", note: "error" }, "Öneri hazırlanamadı.", false],
    ["not_read", { state: "failed", note: "not_read" }, "Öneri hazırlanamadı.", false],
    ["an unknown code", { state: "failed", note: "x" }, "Öneri hazırlanamadı.", false],
  ];
  it.each(cases)("%s", (_name, rest, words, live) => {
    const s = set(rest);
    const shown = stateWord(s, NOW);
    expect(shown.word).toBe(words);
    expect(shown.live).toBe(live);
  });

  it("Geri al stands only on an applied set before its last day", () => {
    const applied = { state: "applied" as const, applied_at: day(-1) };
    expect(canUndo(set({ ...applied, undo_until: day(29) }), NOW)).toBe(true);
    expect(canUndo(set({ ...applied, undo_until: day(-1) }), NOW)).toBe(false);
    expect(canUndo(set({ state: "undone", undo_until: day(29) }), NOW)).toBe(false);
    expect(canUndo(set({ state: "applying" }), NOW)).toBe(false);
  });
});

describe("the card", () => {
  const getSet = `GET ${base}/changes/${SET}`;

  it("a set of 2,000 lines shows counts and ten examples, and reads at most 20 facts", async () => {
    const s = set({ lines: 2000, state: "proposed" });
    const { calls } = show(<ChangeCard slug={SLUG} id={SET} />, {
      [getSet]: [200, read(s, 10, { replace: 1500, retire: 500 })],
      ...claimReplies(),
    });
    expect(await screen.findByText("1.500 bilgi değişecek")).toBeTruthy();
    expect(screen.getByText("500 bilgi kaldırılacak")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Onay bekliyor");
    const examples = within(screen.getByRole("list", { name: "Örnekler" }));
    await waitFor(() => expect(examples.getAllByText(/^Örnek söz/)).toHaveLength(20));
    expect(examples.getAllByRole("listitem")).toHaveLength(10);
    expect(screen.getAllByText("Önce")).toHaveLength(10);
    expect(screen.getAllByText("Sonra")).toHaveLength(10);
    expect(screen.getByRole("button", { name: "Tümünü göster (2.000)" })).toBeTruthy();
    expect(factReads(calls)).toBeLessThanOrEqual(20);
  });

  it("names the file of a file set from its note, and a retire example has nothing after it", async () => {
    const s = set({
      kind: "remove_file",
      state: "applying",
      lines: 3,
      note: "Örnek fiyat listesi.pdf",
    });
    show(<ChangeCard slug={SLUG} id={SET} />, {
      [getSet]: [
        200,
        changeRead.parse({
          set: s,
          by_action: { retire: 3, replace: 0 },
          examples: [line(1, "retire")],
        }),
      ],
      ...claimReplies(),
    });
    expect(await screen.findByRole("heading", { name: "Kaldırılan dosya" })).toBeTruthy();
    expect(screen.getByText("Örnek fiyat listesi.pdf")).toBeTruthy();
    expect(screen.getByText("Uygulanıyor")).toBeTruthy();
    expect(screen.getByText("Yerine bir şey yok.")).toBeTruthy();
  });

  it("the full list is virtual: 2,000 lines draw a few rows, read only what stood in view, 200 a page by next", async () => {
    const at = (after: number) => `GET ${base}/changes/${SET}/lines?after=${after}&limit=200`;
    const page = (from: number) =>
      changeLinesReply.parse({
        lines: Array.from({ length: 200 }, (_, i) => line(from + i)),
        next: from + 199 >= 2000 ? null : from + 199,
      });
    const replies: Replies = { ...claimReplies() };
    for (let k = 0; k < 10; k++) replies[at(k === 0 ? 0 : k * 200)] = [200, page(k * 200 + 1)];
    const { calls } = show(<ChangeLines slug={SLUG} id={SET} />, replies);
    const rows = () => document.querySelectorAll("li[data-line]");
    await waitFor(() => expect(rows().length).toBeGreaterThan(0));
    // Only the window and a little around it are drawn, not 200 rows.
    expect(rows().length).toBeLessThan(40);
    // The first rows are read once the window has stood still: 7 rows, two facts each.
    await waitFor(() => expect(factReads(calls)).toBe(14));
    expect(calls.filter((c) => c.call.includes("/lines?")).length).toBe(1);
    // Daha fazla reads the next page by its cursor, nine times, to hold all 2,000.
    for (let k = 1; k < 10; k++) {
      fireEvent.click(screen.getByRole("button", { name: "Daha fazla" }));
      await waitFor(() =>
        expect(calls.filter((c) => c.call.includes("/lines?")).length).toBe(k + 1),
      );
    }
    await waitFor(() => expect(screen.queryByRole("button", { name: "Daha fazla" })).toBeNull());
    expect(factReads(calls)).toBe(14);
    // A fast scroll: three places within one breath. Only where it stops is read.
    const list = screen.getByRole("list", { name: "Değişen bilgiler" });
    const scrollTo = (px: number) => {
      Object.defineProperty(list, "scrollTop", { value: px, configurable: true });
      fireEvent.scroll(list);
    };
    scrollTo(64 * 400);
    scrollTo(64 * 900);
    scrollTo(64 * 1500);
    await waitFor(() => expect(factReads(calls)).toBe(28));
    await new Promise((r) => setTimeout(r, 400));
    expect(factReads(calls)).toBe(28);
    expect(document.querySelector('li[data-line="1501"]')).not.toBeNull();
    expect(document.querySelector('li[data-line="401"]')).toBeNull();
    expect(rows().length).toBeLessThan(40);
    expect(calls.some((c) => c.call.endsWith(uuid(10_000 + 401)))).toBe(false);
  }, 20_000);

  it("the full list can be reached by keyboard, tells the set's true total, and a row shows its whole fact", async () => {
    const replies: Replies = {
      [`GET ${base}/changes/${SET}/lines?after=0&limit=200`]: [
        200,
        changeLinesReply.parse({ lines: [line(1), line(2), line(3)], next: null }),
      ],
      ...claimReplies(),
    };
    const { user } = show(<ChangeLines slug={SLUG} id={SET} total={2000} />, replies);
    const list = await screen.findByRole("list", { name: "Değişen bilgiler" });
    expect(list.getAttribute("tabindex")).toBe("0");
    await waitFor(() => expect(document.querySelectorAll("li[data-line]").length).toBe(3));
    expect(document.querySelector("li[data-line]")?.getAttribute("aria-setsize")).toBe("2000");
    expect(screen.queryByRole("group", { name: "Seçilen satırın tamamı" })).toBeNull();
    const row = document.querySelector('li[data-line="2"] button') as HTMLElement;
    row.focus();
    await user.keyboard("{Enter}");
    const whole = await screen.findByRole("group", { name: "Seçilen satırın tamamı" });
    await waitFor(() => expect(whole.textContent?.length ?? 0).toBeGreaterThan(5));
    expect(row.getAttribute("aria-pressed")).toBe("true");
  });

  it("Geri al is on an applied set, sends the undo once and shows the refusal of a late one", async () => {
    const s = set({ state: "applied", applied_at: day(-1), undo_until: day(29), lines: 3 });
    let tries = 0;
    const { count } = show(<ChangeCard slug={SLUG} id={SET} />, {
      [getSet]: [200, read(s, 1)],
      [`POST ${base}/changes/${SET}/undo`]: () => {
        tries++;
        return new Response(JSON.stringify({ error: "too_late" }), { status: 409 });
      },
      ...claimReplies(),
    });
    const undo = await screen.findByRole("button", { name: "Geri al" });
    // Two presses in one breath.
    fireEvent.click(undo);
    fireEvent.click(undo);
    expect(await screen.findByText("Geri alma süresi doldu.")).toBeTruthy();
    expect(tries).toBe(1);
    expect(count(`POST ${base}/changes/${SET}/undo`)).toBe(1);
  });

  it("has no Geri al after its last day, and none on an undone set", async () => {
    const late = set({ state: "applied", applied_at: day(-40), undo_until: day(-10), lines: 3 });
    show(<ChangeCard slug={SLUG} id={SET} />, {
      [getSet]: [200, read(late, 1)],
      ...claimReplies(),
    });
    await screen.findByText("Uygulandı.");
    expect(screen.queryByRole("button", { name: "Geri al" })).toBeNull();
  });
  it("has no Geri al on an undone set", async () => {
    const undone = set({ state: "undone", applied_at: day(-5), undo_until: day(25), lines: 3 });
    show(<ChangeCard slug={SLUG} id={SET} />, {
      [getSet]: [200, read(undone, 1)],
      ...claimReplies(),
    });
    await screen.findByText("Geri alındı");
    expect(screen.queryByRole("button", { name: "Geri al" })).toBeNull();
  });
});

describe("Değişiklikler", () => {
  it("lists the sets newest first at rest, with Geri al while the days last", async () => {
    const a = set({
      id: uuid(301),
      kind: "remove_file",
      state: "applied",
      note: "Örnek eski liste.pdf",
      applied_at: day(-1),
      undo_until: day(29),
      lines: 4,
    });
    const b = set({ id: uuid(302), kind: "fix", state: "undone", lines: 9 });
    const { calls } = show(<ChangesList slug={SLUG} />, {
      [`GET ${base}/changes?limit=50`]: [200, changesReply.parse({ sets: [a, b] })],
      [`GET ${base}/changes/${uuid(301)}`]: [
        200,
        changeRead.parse({ set: a, by_action: { retire: 4, replace: 0 }, examples: [] }),
      ],
      [`GET ${base}/changes/${uuid(302)}`]: [
        200,
        changeRead.parse({ set: b, by_action: { retire: 0, replace: 9 }, examples: [line(1)] }),
      ],
    });
    const list = within(await screen.findByRole("list", { name: "Değişiklikler" }));
    expect(list.getAllByRole("article")).toHaveLength(2);
    expect(await list.findByText("Örnek eski liste.pdf")).toBeTruthy();
    expect(list.getAllByRole("button", { name: "Geri al" })).toHaveLength(1);
    expect(await list.findByText("4 bilgi kaldırıldı")).toBeTruthy();
    // At rest: no examples are read.
    expect(factReads(calls)).toBe(0);
  });

  it("opened from a file: only that file's changes, and a fix is titled with its time", async () => {
    const FILE_ID = uuid(777);
    const mine = set({
      id: uuid(311),
      kind: "remove_file",
      state: "applied",
      record_id: FILE_ID,
      note: "Örnek Fatura 1.pdf",
      lines: 2,
    });
    const newer = set({
      id: uuid(312),
      kind: "replace_file",
      state: "proposed",
      record_id: uuid(778),
      new_record_id: FILE_ID,
      lines: 1,
    });
    const other = set({
      id: uuid(313),
      kind: "remove_file",
      state: "applied",
      record_id: uuid(779),
      note: "Örnek başka.pdf",
      lines: 3,
    });
    const fix = set({ id: uuid(314), kind: "fix", state: "undone", lines: 5 });
    const reads = Object.fromEntries(
      [mine, newer, other, fix].map((x) => [
        `GET ${base}/changes/${x.id}`,
        [200, changeRead.parse({ set: x, by_action: { retire: 0, replace: 0 }, examples: [] })],
      ]),
    );
    show(<ChangesList slug={SLUG} recordId={FILE_ID} />, {
      [`GET ${base}/changes?limit=50`]: [
        200,
        changesReply.parse({ sets: [other, mine, fix, newer] }),
      ],
      ...reads,
    });
    const list = within(await screen.findByRole("list", { name: "Değişiklikler" }));
    expect(list.getAllByRole("article")).toHaveLength(2);
    expect(list.queryByText("Örnek başka.pdf")).toBeNull();
    expect(screen.getByText("Bu dosyanın değişiklikleri")).toBeTruthy();
  });

  it("opened from a file whose changes are older than a page: the older pages are read by themselves, a few at most", async () => {
    const FILE_ID = uuid(780);
    const page = (from: number) =>
      changesReply.parse({
        sets: Array.from({ length: 50 }, (_, i) =>
          set({ id: uuid(2000 + from + i), kind: "remove_file", record_id: uuid(781) }),
        ),
      });
    const mine = set({ id: uuid(316), kind: "remove_file", state: "applied", record_id: FILE_ID });
    const older = `GET ${base}/changes?${new URLSearchParams({ before: made, limit: "50" })}`;
    let n = 0;
    const { calls } = show(<ChangesList slug={SLUG} recordId={FILE_ID} />, {
      [`GET ${base}/changes?limit=50`]: [200, page(0)],
      [older]: () => {
        n++;
        return new Response(
          JSON.stringify(n < 2 ? page(50 * n) : changesReply.parse({ sets: [mine] })),
        );
      },
      [`GET ${base}/changes/${mine.id}`]: [
        200,
        changeRead.parse({ set: mine, by_action: { retire: 0, replace: 0 }, examples: [] }),
      ],
    });
    const list = within(await screen.findByRole("list", { name: "Değişiklikler" }));
    expect(list.getAllByRole("article")).toHaveLength(1);
    expect(calls.filter((c) => c.call === older)).toHaveLength(2);
  });

  it("opened from a file with none of its changes in the first pages: says so after a few pages", async () => {
    const page = changesReply.parse({
      sets: Array.from({ length: 50 }, (_, i) =>
        set({ id: uuid(3000 + i), kind: "remove_file", record_id: uuid(782) }),
      ),
    });
    const older = `GET ${base}/changes?${new URLSearchParams({ before: made, limit: "50" })}`;
    const { calls } = show(<ChangesList slug={SLUG} recordId={uuid(783)} />, {
      [`GET ${base}/changes?limit=50`]: [200, page],
      [older]: () => new Response(JSON.stringify(page)),
    });
    expect(await screen.findByText(W.noneForFile)).toBeTruthy();
    expect(calls.filter((c) => c.call.includes("/changes?"))).toHaveLength(FILE_PAGES);
  });

  it("a fix card is titled Düzeltme önerisi with its day and time", async () => {
    const fix = set({ id: uuid(315), kind: "fix", state: "undone", lines: 5 });
    show(<ChangeCard slug={SLUG} id={fix.id} />, {
      [`GET ${base}/changes/${fix.id}`]: [200, read(fix, 0)],
    });
    expect(
      (
        await screen.findByRole("article", {
          name: /^Düzeltme önerisi · \d{1,2} \p{L}{3} \d{2}:\d{2}$/u,
        })
      ).tagName,
    ).toBe("ARTICLE");
  });

  it("says so when there is nothing yet", async () => {
    show(<ChangesList slug={SLUG} />, { [`GET ${base}/changes?limit=50`]: [200, { sets: [] }] });
    expect(await screen.findByText("Bu Beyinde henüz bir değişiklik yok.")).toBeTruthy();
  });
});

/** One Item where a list puts it: pinned by a press, its notice said under it, inside the router's context. */
function OneLine({ item }: { item: QueueLine }) {
  const [pinned, setPinned] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  return (
    <>
      {notice !== null && <p role="status">{notice}</p>}
      <ul>
        {!gone && (
          <Item
            line={item}
            open={pinned === item.id}
            dim={false}
            pinned={pinned === item.id}
            leaving={false}
            onPoint={() => {}}
            onPin={setPinned}
            onGone={(_id, said) => {
              setNotice(said ?? null);
              setGone(true);
            }}
          />
        )}
      </ul>
    </>
  );
}

describe("a line that points at a set", () => {
  const ITEM = uuid(1001);
  const item = queueLine.parse({
    id: ITEM,
    kind: "approve",
    title: "Düzeltme önerisi",
    state: "open",
    created_at: made,
    brain: { slug: SLUG, name: "Örnek Danışmanlık" },
    points_at: { type: "change_set", id: SET },
  });
  const decide = `POST /api/queue/${ITEM}/decide`;

  it("shows the set's card in place of the old line and sends Onayla once, then the sentence of a 409", async () => {
    let sends = 0;
    // The line stands where the lists put it: one Item, pinned by a press, inside the router's context.
    const router = makeRouter(createMemoryHistory({ initialEntries: ["/rules"] }));
    const { user } = show(
      <RouterContextProvider router={router}>
        <OneLine item={item} />
      </RouterContextProvider>,
      withBrain({
        [`GET ${base}/changes/${SET}`]: [
          200,
          read(set({ lines: 812 }), 10, { replace: 812, retire: 0 }),
        ],
        [decide]: () => {
          sends++;
          return new Response(JSON.stringify({ error: "already_decided" }), { status: 409 });
        },
        ...claimReplies(),
      }),
    );
    await user.click(await screen.findByRole("button", { name: /Düzeltme önerisi/ }));
    expect(await screen.findByText("812 bilgi değişecek")).toBeTruthy();
    expect(screen.queryByText("Bu değişiklik daha sonra onaylanabilecek.")).toBeNull();
    const onayla = screen.getByRole("button", { name: "Onayla" });
    await user.dblClick(onayla);
    expect(await screen.findByText("Bu iş zaten karara bağlandı.")).toBeTruthy();
    expect(sends).toBe(1);
    void decideReply;
  });
});

describe("Düzeltici'ye anlat", () => {
  const changes = `GET ${base}/changes?limit=50`;
  const post = `POST ${base}/changes`;

  it("sends the words and the area, shows Düzeltici çalışıyor, then the card of its own set", async () => {
    const old = set({ id: uuid(299), state: "applied", applied_at: day(-5), undo_until: day(25) });
    const mine = set({ id: uuid(305), state: "proposed", lines: 0 });
    let n = 0;
    let reads = 0;
    const done = set({ id: uuid(305), state: "proposed", lines: 3 });
    const { calls, user } = show(<TellForm slug={SLUG} area="F" />, {
      [changes]: () => {
        n++;
        // The first read is the list before the call; the second already holds its own set.
        const sets = n === 1 ? [old] : [mine, old];
        return new Response(JSON.stringify(changesReply.parse({ sets })), { status: 200 });
      },
      [post]: [202, { task_id: uuid(900) }],
      [`GET ${base}/tasks/${uuid(900)}/steps?after=0`]: [200, { state: "running", steps: [] }],
      [`GET ${base}/changes/${uuid(305)}`]: () => {
        reads++;
        return new Response(JSON.stringify(read(reads < 2 ? mine : done, reads < 2 ? 0 : 1)), {
          status: 200,
        });
      },
      ...claimReplies(),
    });
    await user.type(
      screen.getByLabelText(/Ne yanlış, doğrusu ne\?/),
      "Örnek Kimya'nın yenileme günü 30 Mart, 31 Mart değil.",
    );
    await screen.findByRole("option", { name: "Uyum" });
    expect((screen.getByLabelText("Alan") as HTMLSelectElement).value).toBe("F");
    await user.click(screen.getByRole("button", { name: "Öneri iste" }));
    expect(await screen.findByText("Düzeltici çalışıyor.")).toBeTruthy();
    expect(calls.find((c) => c.call === post)?.body).toEqual({
      instruction: "Örnek Kimya'nın yenileme günü 30 Mart, 31 Mart değil.",
      area: "F",
    });
    // Its own set is read every 2 seconds until it leaves Hazırlanıyor; the list is read only twice.
    expect(await screen.findByText("Onay bekliyor", {}, { timeout: 7000 })).toBeTruthy();
    expect(calls.filter((c) => c.call === changes)).toHaveLength(2);
  }, 15_000);

  it("keeps its own set: a second, newer fix set of another person never takes the form over", async () => {
    const mine = set({ id: uuid(305), state: "proposed", lines: 0 });
    const theirs = set({ id: uuid(310), state: "proposed", lines: 5 });
    const done = set({ id: uuid(305), state: "proposed", lines: 3 });
    let n = 0;
    const { calls, user } = show(<TellForm slug={SLUG} />, {
      [changes]: () => {
        n++;
        const sets = n === 1 ? [] : n === 2 ? [mine] : [theirs, mine];
        return new Response(JSON.stringify(changesReply.parse({ sets })), { status: 200 });
      },
      [post]: [202, { task_id: uuid(900) }],
      [`GET ${base}/tasks/${uuid(900)}/steps?after=0`]: [200, { state: "running", steps: [] }],
      [`GET ${base}/changes/${uuid(305)}`]: [200, read(done, 1)],
      [`GET ${base}/changes/${uuid(310)}`]: [200, read(theirs, 1)],
      ...claimReplies(),
    });
    await user.type(screen.getByLabelText(/Ne yanlış/), "Örnek bir yanlış");
    await user.click(screen.getByRole("button", { name: "Öneri iste" }));
    expect(await screen.findByText("Onay bekliyor", {}, { timeout: 5000 })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 2300));
    expect(calls.filter((c) => c.call === changes)).toHaveLength(2);
    expect(calls.some((c) => c.call.endsWith(uuid(310)))).toBe(false);
  }, 15_000);

  it("with the panel shut for the first poll and two new sets after, it takes the OLDEST of them as its own", async () => {
    const mine = set({ id: uuid(305), state: "proposed", lines: 0 });
    const theirs = set({ id: uuid(310), state: "proposed", lines: 5 });
    const done = set({ id: uuid(305), state: "proposed", lines: 3 });
    let n = 0;
    const { calls, user } = show(
      <div id="shut">
        <TellForm slug={SLUG} />
      </div>,
      {
        [changes]: () => {
          n++;
          return new Response(
            JSON.stringify(changesReply.parse({ sets: n === 1 ? [] : [theirs, mine] })),
            { status: 200 },
          );
        },
        [post]: [202, { task_id: uuid(900) }],
        [`GET ${base}/tasks/${uuid(900)}/steps?after=0`]: [200, { state: "running", steps: [] }],
        [`GET ${base}/changes/${uuid(305)}`]: [200, read(done, 1)],
        [`GET ${base}/changes/${uuid(310)}`]: [200, read(theirs, 1)],
        ...claimReplies(),
      },
    );
    await user.type(screen.getByLabelText(/Ne yanlış/), "Örnek bir yanlış");
    document.getElementById("shut")?.setAttribute("inert", "");
    await user.click(screen.getByRole("button", { name: "Öneri iste" }));
    await new Promise((r) => setTimeout(r, 100));
    document.getElementById("shut")?.removeAttribute("inert");
    expect(await screen.findByText("Onay bekliyor", {}, { timeout: 6000 })).toBeTruthy();
    expect(calls.some((c) => c.call.endsWith(uuid(310)))).toBe(false);
    expect(calls.some((c) => c.call.endsWith(uuid(305)))).toBe(true);
  }, 15_000);

  it("counts the characters of the 4,000 and keeps what was typed through each refusal", async () => {
    const text = "Örnek yanlış bilgi.";
    const refusals: [number, unknown, string][] = [
      [
        400,
        { error: "bad_request" },
        "İstek kabul edilmedi. Metni kontrol edin; yazdığınız duruyor.",
      ],
      [409, { error: "brain_archived" }, "Bu Beyin arşivde."],
      [
        409,
        { error: "too_many_fixes" },
        "Şu an çok düzeltme var. Biri bitince ya da yarın yeniden deneyin; yazdığınız duruyor.",
      ],
    ];
    for (const [status, body, words] of refusals) {
      const { user, unmount } = (() => {
        const t = show(<TellForm slug={SLUG} />, {
          [changes]: [200, { sets: [] }],
          [post]: [status, body],
        });
        return { user: t.user, unmount: () => document.body.replaceChildren() };
      })();
      const field = screen.getByLabelText(/Ne yanlış, doğrusu ne\?/) as HTMLTextAreaElement;
      await user.type(field, text);
      expect(screen.getByText("19 / 4.000")).toBeTruthy();
      await user.click(screen.getByRole("button", { name: "Öneri iste" }));
      expect((await screen.findByRole("alert")).textContent).toBe(words);
      expect(field.value).toBe(text);
      // The button works again.
      expect(screen.getByRole("button", { name: "Öneri iste" })).toBeTruthy();
      unmount();
    }
  });

  it("after a lost reply it reads the list once and follows a set that was written, never sending twice", async () => {
    const mine = set({ id: uuid(308), state: "proposed", lines: 0 });
    const done = set({ id: uuid(308), state: "proposed", lines: 2 });
    let n = 0;
    const { user, calls } = show(<TellForm slug={SLUG} />, {
      [changes]: () => {
        n++;
        return new Response(JSON.stringify(changesReply.parse({ sets: n === 1 ? [] : [mine] })));
      },
      // The reply never came back.
      [post]: () => {
        throw new TypeError("network");
      },
      [`GET ${base}/changes/${uuid(308)}`]: [200, read(done, 1)],
      ...claimReplies(),
    });
    await user.type(screen.getByLabelText(/Ne yanlış/), "Örnek bir yanlış");
    await user.click(screen.getByRole("button", { name: "Öneri iste" }));
    expect(await screen.findByText("Onay bekliyor", {}, { timeout: 5000 })).toBeTruthy();
    expect(calls.filter((c) => c.call === post)).toHaveLength(1);
  }, 15_000);

  it("after a lost reply with nothing written it says so and the person may send again", async () => {
    const { user, calls } = show(<TellForm slug={SLUG} />, {
      [changes]: [200, { sets: [] }],
      [post]: () => {
        throw new TypeError("network");
      },
    });
    await user.type(screen.getByLabelText(/Ne yanlış/), "Örnek bir yanlış");
    await user.click(screen.getByRole("button", { name: "Öneri iste" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Öneri istenemedi/);
    expect(calls.filter((c) => c.call === changes)).toHaveLength(2);
    expect(calls.filter((c) => c.call === post)).toHaveLength(1);
  });

  it("sends nothing for an empty field", async () => {
    const { user, calls } = show(<TellForm slug={SLUG} />, { [changes]: [200, { sets: [] }] });
    await user.click(screen.getByRole("button", { name: "Öneri iste" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Önce ne yanlış olduğunu yazın.");
    expect(calls.filter((c) => c.call.startsWith("POST"))).toHaveLength(0);
  });

  it("refuses a typed text that starts with a fact's marker, in the panel and on a fact's sheet alike", async () => {
    for (const claimId of [undefined, uuid(56)]) {
      const { user, calls } = show(<TellForm slug={SLUG} claimId={claimId} />, {
        [changes]: [200, { sets: [] }],
      });
      await user.click(screen.getByLabelText(/Ne yanlış/));
      await user.paste(`[bilgi:${uuid(57)}]\nÖrnek bir yanlış`);
      await user.click(screen.getByRole("button", { name: "Öneri iste" }));
      expect((await screen.findByRole("alert")).textContent).toMatch(/\[bilgi: ile başlayamaz/);
      expect(calls.filter((c) => c.call.startsWith("POST"))).toHaveLength(0);
      cleanup();
    }
  });

  it("never reads the task's steps (that route answers 404): a set that failed ends the wait with its own sentence", async () => {
    const mine = set({ id: uuid(307), state: "proposed", lines: 0 });
    const failed = set({ id: uuid(307), state: "failed", lines: 0, note: "error" });
    let n = 0;
    let reads = 0;
    const { user, calls } = show(<TellForm slug={SLUG} />, {
      [changes]: () => {
        n++;
        return new Response(JSON.stringify(changesReply.parse({ sets: n === 1 ? [] : [mine] })));
      },
      [post]: [202, { task_id: uuid(902) }],
      [`GET ${base}/changes/${uuid(307)}`]: () => {
        reads++;
        return new Response(JSON.stringify(read(reads > 1 ? failed : mine, 0)));
      },
    });
    await user.type(screen.getByLabelText(/Ne yanlış/), "Örnek bir yanlış");
    await user.click(screen.getByRole("button", { name: "Öneri iste" }));
    expect(await screen.findByText("Öneri hazırlanamadı.", {}, { timeout: 6000 })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Yeni bir istek yaz" })).toBeTruthy();
    expect(calls.filter((c) => c.call.includes("/steps"))).toHaveLength(0);
  }, 15_000);

  it("from a fact: the instruction starts with the fact's id, the typed words follow, and a failed set says so in words about that fact", async () => {
    const mine = set({ id: uuid(308), state: "proposed", lines: 0 });
    const failed = set({ id: uuid(308), state: "failed", lines: 0, note: "no_match" });
    let n = 0;
    const { user, calls } = show(<TellForm slug={SLUG} claimId={uuid(55)} />, {
      [changes]: () => {
        n++;
        return new Response(JSON.stringify(changesReply.parse({ sets: n === 1 ? [] : [mine] })));
      },
      [post]: [202, { task_id: uuid(904) }],
      [`GET ${base}/changes/${uuid(308)}`]: [200, read(failed, 0)],
    });
    await user.type(screen.getByLabelText(/Ne yanlış/), "Örnek bir yanlış");
    await user.click(screen.getByRole("button", { name: "Öneri iste" }));
    expect(
      await screen.findByText(/Bu bilgiyi değiştirecek bir şey çıkmadı/, {}, { timeout: 6000 }),
    ).toBeTruthy();
    const sent = calls.find((c) => c.call === post);
    expect(sent?.body).toMatchObject({ instruction: `[bilgi:${uuid(55)}]\nÖrnek bir yanlış` });
  }, 15_000);

  it("from a fact that is out of reach: the set's own code says so, also when the card is opened later", async () => {
    const mine = set({ id: uuid(309), state: "proposed", lines: 0 });
    const failed = set({ id: uuid(309), state: "failed", lines: 0, note: "out_of_reach" });
    let n = 0;
    const { user } = show(<TellForm slug={SLUG} claimId={uuid(58)} />, {
      [changes]: () => {
        n++;
        return new Response(JSON.stringify(changesReply.parse({ sets: n === 1 ? [] : [mine] })));
      },
      [post]: [202, { task_id: uuid(905) }],
      [`GET ${base}/changes/${uuid(309)}`]: [200, read(failed, 0)],
    });
    await user.type(screen.getByLabelText(/Ne yanlış/), "Örnek bir yanlış");
    await user.click(screen.getByRole("button", { name: "Öneri iste" }));
    expect(
      await screen.findByText("Bu bilgiye artık ulaşılamıyor.", {}, { timeout: 6000 }),
    ).toBeTruthy();
    expect(failedWord("out_of_reach")).toBe("Bu bilgiye artık ulaşılamıyor.");
  }, 15_000);

  it("stops at the time limit with a plain sentence and a way to look again", async () => {
    WAIT.giveUp = 300;
    try {
      let n = 0;
      const { user, calls } = show(<TellForm slug={SLUG} />, {
        [changes]: () => {
          n++;
          return new Response(JSON.stringify(changesReply.parse({ sets: [] })));
        },
        [post]: [202, { task_id: uuid(903) }],
      });
      await user.type(screen.getByLabelText(/Ne yanlış/), "Örnek bir yanlış");
      await user.click(screen.getByRole("button", { name: "Öneri iste" }));
      expect(await screen.findByText(/Öneri henüz gelmedi/, {}, { timeout: 5000 })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Yeniden bak" })).toBeTruthy();
      const reads = n;
      await new Promise((r) => setTimeout(r, 2300));
      expect(n).toBe(reads);
      expect(calls.filter((c) => c.call === post)).toHaveLength(1);
    } finally {
      WAIT.giveUp = 20 * 60 * 1000;
    }
  }, 15_000);

  it("a failed set shows the sentence of its code, and the typed text can be written again", async () => {
    const old = set({ id: uuid(299), state: "dismissed" });
    const failed = set({ id: uuid(306), state: "failed", lines: 0, note: "too_many" });
    let n = 0;
    const { user } = show(<TellForm slug={SLUG} />, {
      [changes]: () => {
        n++;
        return new Response(
          JSON.stringify(changesReply.parse({ sets: n === 1 ? [old] : [failed, old] })),
        );
      },
      [post]: [202, { task_id: uuid(901) }],
      [`GET ${base}/changes/${uuid(306)}`]: [
        200,
        changeRead.parse({ set: failed, by_action: { retire: 0, replace: 0 }, examples: [] }),
      ],
    });
    await user.type(screen.getByLabelText(/Ne yanlış/), "Örnek her şey yanlış");
    await user.click(screen.getByRole("button", { name: "Öneri iste" }));
    expect(
      await screen.findByText(
        "Bu istek 2.000'den fazla bilgiye dokunuyor. Bir alan seçip daraltın.",
        {},
        { timeout: 5000 },
      ),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Yeni bir istek yaz" }));
    expect((screen.getByLabelText(/Ne yanlış/) as HTMLTextAreaElement).value).toBe(
      "Örnek her şey yanlış",
    );
  }, 10_000);

  it("Esc in the field keeps the typed text; Esc from Vazgeç lets go of the form", async () => {
    const onCancel = vi.fn();
    const { user } = show(<TellForm slug={SLUG} onCancel={onCancel} />, {});
    const field = screen.getByLabelText(/Ne yanlış/) as HTMLTextAreaElement;
    await user.type(field, "Örnek yazı");
    await user.keyboard("{Escape}");
    expect(onCancel).not.toHaveBeenCalled();
    expect(field.value).toBe("Örnek yazı");
    screen.getByRole("button", { name: "Vazgeç" }).focus();
    await user.keyboard("{Escape}");
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("after Öneri iste the focus is on the waiting line, not lost", async () => {
    const { user } = show(<TellForm slug={SLUG} />, {
      [changes]: [200, { sets: [] }],
      [post]: [202, { task_id: uuid(904) }],
    });
    await user.type(screen.getByLabelText(/Ne yanlış/), "Örnek bir yanlış");
    await user.click(screen.getByRole("button", { name: "Öneri iste" }));
    const section = await screen.findByRole("region", { name: "Düzeltici'ye anlat" });
    await waitFor(() => expect(document.activeElement).toBe(section));
  });
});

describe("the file actions", () => {
  const FILE = uuid(400);
  const target = <FileActions slug={SLUG} recordId={FILE} title="Örnek fiyat listesi.pdf" />;
  const menu = async (user: ReturnType<typeof userEvent.setup>) =>
    user.click(screen.getByRole("button", { name: "Dosya işlemleri" }));

  it("keeps the three verbs and Değişiklikler under the dots, reached by the keyboard, and Esc lets go", async () => {
    const { user } = show(target, {});
    expect(screen.queryByRole("button", { name: "Kaldır" })).toBeNull();
    await menu(user);
    const names = within(screen.getByRole("list", { name: "Dosya işlemleri" }))
      .getAllByRole("button")
      .map((b) => b.textContent);
    expect(names).toEqual(["Yeniden ayır", "Yeni sürüm", "Kaldır", "Değişiklikler"]);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("list", { name: "Dosya işlemleri" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Dosya işlemleri" }));
  });

  it("Kaldır asks first, then removes once and offers the change", async () => {
    const remove = `POST ${base}/files/${FILE}/remove`;
    const { user, count } = show(target, {
      [remove]: [202, { change_set_id: SET, task_id: uuid(901) }],
    });
    await menu(user);
    await user.click(screen.getByRole("button", { name: "Kaldır" }));
    expect(
      screen.getByText(
        "Bu dosya ve bilgileri Beyinden kaldırılır. 30 gün içinde geri alabilirsiniz.",
      ),
    ).toBeTruthy();
    expect(count(remove)).toBe(0);
    // Vazgeç sends nothing.
    await user.click(screen.getByRole("button", { name: "Vazgeç" }));
    expect(count(remove)).toBe(0);
    await menu(user);
    await user.click(screen.getByRole("button", { name: "Kaldır" }));
    const group = screen.getByRole("group", { name: "Kaldır" });
    await user.dblClick(within(group).getByRole("button", { name: "Kaldır" }));
    expect(
      await screen.findByText("Dosya kaldırıldı. 30 gün içinde geri alabilirsiniz."),
    ).toBeTruthy();
    expect(count(remove)).toBe(1);
    expect(screen.getByRole("button", { name: "Değişikliği aç" })).toBeTruthy();
    // The pressed button is gone: the focus is on the answer, not lost.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("status")));
  });

  it("Kaldır on a file that is busy shows its sentence", async () => {
    const { user } = show(target, {
      [`POST ${base}/files/${FILE}/remove`]: [409, { error: "already_decided" }],
    });
    await menu(user);
    await user.click(screen.getByRole("button", { name: "Kaldır" }));
    await user.click(
      within(screen.getByRole("group", { name: "Kaldır" })).getByRole("button", { name: "Kaldır" }),
    );
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Bu dosya için bir değişiklik sürüyor ya da dosya zaten kaldırılmış.",
    );
  });

  it("Yeniden ayır sends the area code as the hint", async () => {
    const resort = `POST ${base}/files/${FILE}/resort`;
    const { user, calls } = show(target, { [resort]: [202, { task_id: uuid(902) }] });
    await menu(user);
    await user.click(screen.getByRole("button", { name: "Yeniden ayır" }));
    await user.click(screen.getByRole("button", { name: "Taşı" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Bir alan seçin.");
    await user.selectOptions(screen.getByLabelText("Alan"), "F");
    await user.click(screen.getByRole("button", { name: "Taşı" }));
    expect(
      await screen.findByText("Taşıma başladı. Bitince Değişiklikler'de görünür."),
    ).toBeTruthy();
    expect(calls.find((c) => c.call === resort)?.body).toEqual({ hint: "F" });
  });

  const choose = async (user: ReturnType<typeof userEvent.setup>, file: File) => {
    await menu(user);
    await user.click(screen.getByRole("button", { name: "Yeni sürüm" }));
    fireEvent.change(screen.getByLabelText("Yeni dosya"), { target: { files: [file] } });
  };

  it("Yeni sürüm refuses a file over 2 GB before any call", async () => {
    const { user, calls } = show(target, {});
    const big = new File(["x"], "Örnek büyük.pdf");
    Object.defineProperty(big, "size", { value: 2 * 1024 * 1024 * 1024 + 1 });
    await choose(user, big);
    expect((await screen.findByRole("alert")).textContent).toBe(
      "2 GB'den büyük dosya gönderilemez.",
    );
    await user.click(screen.getByRole("button", { name: "Gönder" }));
    expect(calls.filter((c) => c.call.startsWith("POST"))).toHaveLength(0);
  });

  it("Yeni sürüm sends a file over 50 MB in parts with `replaces`, then finishes", async () => {
    const NEW = uuid(410);
    const UP = uuid(411);
    const view = (state: string, done: number[]) => ({
      upload: {
        id: UP,
        batch_id: uuid(412),
        name: "Örnek büyük.pdf",
        bytes: 60 * 1024 * 1024,
        state,
        reason: null,
        part_bytes: 32 * 1024 * 1024,
        parts: 2,
        done,
        record_id: null,
      },
    });
    const { user, calls } = show(target, {
      [`POST ${base}/uploads`]: [201, view("sending", [])],
      [`PUT ${base}/uploads/${UP}/parts/1`]: [200, { n: 1, bytes: 1 }],
      [`PUT ${base}/uploads/${UP}/parts/2`]: [200, { n: 2, bytes: 1 }],
      [`POST ${base}/uploads/${UP}/finish`]: [201, { id: NEW, state: "received" }],
      [`GET ${base}/changes?limit=50`]: [
        200,
        changesReply.parse({
          sets: [set({ kind: "replace_file", record_id: FILE, new_record_id: NEW, lines: 0 })],
        }),
      ],
    });
    const big = new File(["Örnek"], "Örnek büyük.pdf");
    Object.defineProperty(big, "size", { value: 60 * 1024 * 1024 });
    await choose(user, big);
    await user.click(screen.getByRole("button", { name: /^Gönder/ }));
    expect(
      await screen.findByText("Yeni sürüm okunuyor; bitince öneri Bekleyen'e düşer."),
    ).toBeTruthy();
    const started = calls.find((c) => c.call === `POST ${base}/uploads`);
    expect(((started?.body ?? {}) as { replaces?: string }).replaces).toBe(FILE);
    expect(calls.filter((c) => c.call.startsWith("PUT")).length).toBe(2);
    expect(calls.filter((c) => c.call === `POST ${base}/files`)).toHaveLength(0);
  });

  it("Vazgeç on a send in parts aborts the upload, and no set is written", async () => {
    const UP = uuid(431);
    const { user, calls } = show(target, {
      [`POST ${base}/uploads`]: [
        201,
        {
          upload: {
            id: UP,
            batch_id: uuid(432),
            name: "Örnek büyük.pdf",
            bytes: 60 * 1024 * 1024,
            state: "sending",
            reason: null,
            part_bytes: 32 * 1024 * 1024,
            parts: 2,
            done: [],
            record_id: null,
          },
        },
      ],
      [`PUT ${base}/uploads/${UP}/parts/1`]: hang,
      [`PUT ${base}/uploads/${UP}/parts/2`]: hang,
      [`POST ${base}/uploads/${UP}/abort`]: [200, { upload: { id: UP, state: "aborted" } }],
    });
    const big = new File(["Örnek"], "Örnek büyük.pdf");
    Object.defineProperty(big, "size", { value: 60 * 1024 * 1024 });
    await choose(user, big);
    await user.click(screen.getByRole("button", { name: /^Gönder/ }));
    await waitFor(() => expect(calls.some((c) => c.call.startsWith("PUT"))).toBe(true));
    await user.click(screen.getByRole("button", { name: "Vazgeç" }));
    await waitFor(() =>
      expect(calls.filter((c) => c.call === `POST ${base}/uploads/${UP}/abort`)).toHaveLength(1),
    );
    expect(calls.filter((c) => c.call.endsWith("/finish"))).toHaveLength(0);
    expect(screen.queryByText("Yeni sürüm okunuyor; bitince öneri Bekleyen'e düşer.")).toBeNull();
  });

  it("after a lost reply it looks for the set before saying anything, and a retry that finds the file says it is being read", async () => {
    const lost = `POST ${base}/files`;
    const mine = set({ kind: "replace_file", record_id: FILE, new_record_id: uuid(420), lines: 0 });
    mine.made_at = new Date().toISOString().replace(/\.\d+Z$/, "Z");
    const lostReply = show(target, {
      [lost]: () => {
        throw new TypeError("network");
      },
      [`GET ${base}/changes?limit=50`]: [200, changesReply.parse({ sets: [mine] })],
    });
    await choose(lostReply.user, new File(["Örnek"], "Örnek yeni.pdf"));
    await lostReply.user.click(screen.getByRole("button", { name: "Gönder" }));
    expect(
      await screen.findByText("Yeni sürüm okunuyor; bitince öneri Bekleyen'e düşer."),
    ).toBeTruthy();
    document.body.replaceChildren();
    const seen = show(target, {
      [lost]: [200, { skipped: "seen", record_id: uuid(420) }],
      [`GET ${base}/changes?limit=50`]: [200, changesReply.parse({ sets: [mine] })],
    });
    await choose(seen.user, new File(["Örnek"], "Örnek yeni.pdf"));
    await seen.user.click(screen.getByRole("button", { name: "Gönder" }));
    expect(
      await screen.findByText("Yeni sürüm okunuyor; bitince öneri Bekleyen'e düşer."),
    ).toBeTruthy();
  });

  it("Yeni sürüm sends the file with `replaces` and says it is being read", async () => {
    const NEW = uuid(401);
    const sets = `GET ${base}/changes?limit=50`;
    const { user, calls } = show(target, {
      [`POST ${base}/files`]: [201, { id: NEW, state: "received" }],
      [sets]: [
        200,
        changesReply.parse({
          sets: [
            set({
              kind: "replace_file",
              record_id: FILE,
              new_record_id: NEW,
              note: "Örnek fiyat listesi.pdf",
              lines: 0,
            }),
          ],
        }),
      ],
    });
    await choose(user, new File(["Örnek"], "Örnek yeni.pdf"));
    await user.click(screen.getByRole("button", { name: "Gönder" }));
    expect(
      await screen.findByText("Yeni sürüm okunuyor; bitince öneri Bekleyen'e düşer."),
    ).toBeTruthy();
    const form = calls.find((c) => c.call === `POST ${base}/files`)?.body as FormData;
    expect(form.get("replaces")).toBe(FILE);
  });

  it("says in plain words when the new file was kept as an ordinary file (no set names it)", async () => {
    const { user } = show(target, {
      [`POST ${base}/files`]: [201, { id: uuid(402), state: "received" }],
      [`GET ${base}/changes?limit=50`]: [200, { sets: [] }],
    });
    await choose(user, new File(["Örnek"], "Örnek yeni.pdf"));
    await user.click(screen.getByRole("button", { name: "Gönder" }));
    expect(await screen.findByText(/ayrı bir dosya olarak duruyor/)).toBeTruthy();
  });

  it("says so when the file is one the Brain already has, and when the old file cannot be replaced", async () => {
    const one = show(target, { [`POST ${base}/files`]: [200, { skipped: "seen" }] });
    await choose(one.user, new File(["Örnek"], "Örnek yeni.pdf"));
    await one.user.click(screen.getByRole("button", { name: "Gönder" }));
    expect(
      await screen.findByText("Bu dosya Beyinde zaten var; yeni sürüm olarak eklenmedi."),
    ).toBeTruthy();
    document.body.replaceChildren();
    const two = show(target, { [`POST ${base}/files`]: [400, { error: "bad_request" }] });
    await choose(two.user, new File(["Örnek"], "Örnek yeni.pdf"));
    await two.user.click(screen.getByRole("button", { name: "Gönder" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /şu an yeni sürümle değiştirilemez/,
    );
  });
});

describe("the sheets", () => {
  const FACT = uuid(9001);
  const RECORD = uuid(9101);
  it("a fact still waiting offers only Düzeltici'ye anlat, sends its id, and says on the card that it is waiting", async () => {
    const waiting = claimSheet.parse({ claim: { ...claim(FACT).claim, state: "proposed" } });
    const mine = set({ id: uuid(316), state: "proposed", lines: 0 });
    let n = 0;
    const { user, calls } = show(<FactSheet slug={SLUG} id={FACT} />, {
      [`GET ${base}/claims/${FACT}`]: [200, waiting],
      [`GET ${base}/changes?limit=50`]: () => {
        n++;
        return new Response(JSON.stringify(changesReply.parse({ sets: n === 1 ? [] : [mine] })));
      },
      [`POST ${base}/changes`]: [202, { task_id: uuid(905) }],
      [`GET ${base}/changes/${uuid(316)}`]: [200, read(mine, 0)],
    });
    await user.click(await screen.findByRole("button", { name: "Düzeltici'ye anlat" }));
    expect(screen.queryByRole("button", { name: "Düzelt" })).toBeNull();
    await user.type(screen.getByLabelText(/Ne yanlış/), "Örnek bir yanlış");
    await user.click(screen.getByRole("button", { name: "Öneri iste" }));
    expect(
      await screen.findByText(
        /henüz onay bekliyor\. Düzeltmeyi onaylarsanız yerine yenisi geçer\./,
      ),
    ).toBeTruthy();
    expect(calls.find((c) => c.call === `POST ${base}/changes`)?.body).toMatchObject({
      instruction: `[bilgi:${FACT}]\nÖrnek bir yanlış`,
    });
  });

  it("a fact sheet offers Düzeltici'ye anlat beside Düzelt, opens the form with the fact's area, and Esc lets go", async () => {
    const own = claimSheet.parse({
      claim: { ...claim(FACT).claim, section_code: "F" },
    });
    const { user } = show(<FactSheet slug={SLUG} id={FACT} />, {
      [`GET ${base}/claims/${FACT}`]: [200, own],
    });
    expect(await screen.findByRole("button", { name: "Düzelt" })).toBeTruthy();
    // It lives in Daha: the foot holds four at most.
    await user.click(screen.getByRole("button", { name: "Daha" }));
    await user.click(await screen.findByRole("menuitem", { name: "Düzeltici'ye anlat" }));
    expect(screen.getByRole("form", { name: "Düzeltici'ye anlat" })).toBeTruthy();
    await screen.findByRole("option", { name: "Uyum" });
    expect((screen.getByLabelText("Alan") as HTMLSelectElement).value).toBe("F");
    // Esc in the field leaves the field and keeps the form (and what was typed).
    await user.keyboard("{Escape}");
    expect(screen.getByRole("form", { name: "Düzeltici'ye anlat" })).toBeTruthy();
    screen.getByRole("button", { name: "Vazgeç" }).focus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("form", { name: "Düzeltici'ye anlat" })).toBeNull();
    // The focus goes back to the foot (Düzelt), never to the page, so the next Esc does not close the panel.
    const opener = screen.getByRole("button", { name: "Düzelt" });
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it("a source sheet of a file has the file actions in its head; a web page has none", async () => {
    const file = recordSheet.parse({
      record: {
        id: RECORD,
        title: "Örnek sözleşme.pdf",
        kind: "file",
        state: "read",
        url: null,
        path: null,
        doc_date: null,
        claims: [],
        pages: [],
      },
    });
    show(<SourceSheet slug={SLUG} id={RECORD} />, {
      [`GET ${base}/records/${RECORD}`]: [200, file],
    });
    expect(await screen.findByRole("button", { name: "Dosya işlemleri" })).toBeTruthy();
    document.body.replaceChildren();
    const web = recordSheet.parse({
      record: {
        id: RECORD,
        title: "Örnek sayfa",
        kind: "web",
        state: "read",
        url: "https://example.com/",
        path: null,
        doc_date: null,
        claims: [],
        pages: [],
      },
    });
    show(<SourceSheet slug={SLUG} id={RECORD} />, {
      [`GET ${base}/records/${RECORD}`]: [200, web],
    });
    await screen.findByText("Örnek sayfa");
    expect(screen.queryByRole("button", { name: "Dosya işlemleri" })).toBeNull();
  });
});
