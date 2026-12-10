// The hold: a decision waits 10 seconds in the browser before it is sent, and Geri al takes it back.
// fetch answers with invented replies (Örnek names), each parsed through the contract's shapes.

import { clashGroupReply, decideReply, queueLine, queueReply } from "@hq/contracts";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { open, type Replies, signedIn } from "../test/open.js";
import { HOLD, resetHolds } from "./hold.js";
import { REST_MS } from "./Item.js";

const guid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const LOJ = { slug: "ornek-lojistik", name: "Örnek Lojistik" };
const at = (n: number) =>
  new Date(Date.UTC(2026, 11, 6, 12, 0, 0) - n * 60_000).toISOString().replace(/\.\d+Z$/, "Z");
const line = (n: number, rest: Partial<ReturnType<typeof queueLine.parse>> = {}) =>
  queueLine.parse({
    id: guid(1000 + n),
    kind: "approve",
    title: `Örnek iş ${n}`,
    state: "open",
    created_at: at(n),
    brain: LOJ,
    points_at: { type: "claim", id: guid(5000 + n) },
    ...rest,
  });
const FIRST = "GET /api/queue?state=open&limit=50";
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const DECIDE = (n: number) => `POST /api/queue/${guid(1000 + n)}/decide`;
const done = (n: number) => () =>
  json(200, decideReply.parse({ item: { ...line(n), state: "done" } }));
const withQueue = (items: unknown[], more: Replies = {}): Replies => ({
  ...signedIn,
  [FIRST]: [200, queueReply.parse({ items, next: null, next_id: null })],
  ...more,
});
const posts = (calls: { call: string; body?: unknown }[]) =>
  calls.filter((c) => c.call.startsWith("POST"));

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  HOLD.ms = 10_000;
  sessionStorage.clear();
});
afterEach(() => {
  HOLD.ms = 10_000;
  resetHolds();
  sessionStorage.clear();
});
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const head = (n: number) => screen.findByRole("button", { name: new RegExp(`Örnek iş ${n}`) });

describe("a decision on a line is held", () => {
  it("Onayla sends nothing before 10 seconds and one call after; the line says what will happen", async () => {
    const { user, calls } = open(
      "/today?hepsi=1",
      withQueue([line(1), line(2)], { [DECIDE(1)]: done(1) }),
    );
    await user.click(await head(1));
    await user.click(screen.getByRole("button", { name: "Onayla" }));
    const strip = document.querySelector("[data-hold]") as HTMLElement;
    expect(strip.textContent).toContain("Onayla");
    expect(strip.textContent).toContain("10 saniye içinde kaydedilecek.");
    // One live region, and Geri al is described by it.
    const live = strip.querySelector('[role="status"]') as HTMLElement;
    expect(
      within(strip).getByRole("button", { name: "Geri al" }).getAttribute("aria-describedby"),
    ).toBe(live.id);
    // A held line is decided: its square is not yellow, and the column keeps its width.
    expect(document.querySelector(`[data-item="${guid(1001)}"] .bg-yellow`)).toBeNull();
    expect(document.querySelector(`[data-item="${guid(1002)}"] .bg-yellow`)).not.toBeNull();
    expect(within(strip).getByRole("button", { name: "Geri al" })).toBeTruthy();
    // The strip stands in the flow directly under its row.
    expect(strip.previousElementSibling?.tagName).toBe("BUTTON");
    expect(document.activeElement).toBe(within(strip).getByRole("button", { name: "Geri al" }));
    await wait(9_000);
    expect(posts(calls).length).toBe(0);
    await wait(1_100);
    await waitFor(() => expect(posts(calls).length).toBe(1));
    await waitFor(() => expect(document.querySelector(`[data-item="${guid(1001)}"]`)).toBeNull());
  });

  it("Geri al within 10 seconds: nothing is ever sent, the form is back, the focus is on Onayla", async () => {
    const { user, calls } = open("/today?hepsi=1", withQueue([line(1)], { [DECIDE(1)]: done(1) }));
    await user.click(await head(1));
    await user.click(screen.getByRole("button", { name: "Onayla" }));
    await user.click(screen.getByRole("button", { name: "Geri al" }));
    await wait(30_000);
    expect(posts(calls).length).toBe(0);
    expect(document.querySelector("[data-hold]")).toBeNull();
    const onayla = screen.getByRole("button", { name: "Onayla" }) as HTMLButtonElement;
    expect(onayla.disabled).toBe(false);
    expect(document.activeElement).toBe(onayla);
    expect(document.querySelector(`[data-item="${guid(1001)}"]`)).not.toBeNull();
  });

  it("the heading takes a held line off once, and gives it back at Geri al", async () => {
    const { user } = open("/today?hepsi=1", {
      ...withQueue([line(1), line(2)], { [DECIDE(1)]: done(1) }),
      [FIRST]: [
        200,
        queueReply.parse({ items: [line(1), line(2)], next: null, next_id: null, total: 12 }),
      ],
    });
    const heading = (t: string) =>
      waitFor(() => expect(document.querySelector("h1")?.textContent).toBe(t));
    await heading("12 iş sizi bekliyor.");
    await user.click(await head(1));
    await user.click(screen.getByRole("button", { name: "Onayla" }));
    await heading("11 iş sizi bekliyor.");
    await wait(2_000);
    await heading("11 iş sizi bekliyor.");
    await user.click(screen.getByRole("button", { name: "Geri al" }));
    await heading("12 iş sizi bekliyor.");
  });

  it("Reddet with a reason and a fix, then Geri al: both are still there", async () => {
    const { user, calls } = open("/today?hepsi=1", withQueue([line(1)], { [DECIDE(1)]: done(1) }));
    await user.click(await head(1));
    await user.click(screen.getByRole("button", { name: "Reddet" }));
    await user.click(screen.getByRole("radio", { name: "Eski" }));
    await user.type(screen.getByLabelText("Doğrusu ne?"), "Örnek doğru söz");
    await user.click(screen.getByRole("button", { name: "Gönder" }));
    expect(document.querySelector("[data-hold]")).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "Geri al" }));
    expect(screen.getByRole("radio", { name: "Eski" }).getAttribute("aria-checked")).toBe("true");
    expect((screen.getByLabelText("Doğrusu ne?") as HTMLTextAreaElement).value).toBe(
      "Örnek doğru söz",
    );
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Reddet" }));
    await wait(20_000);
    expect(posts(calls).length).toBe(0);
  });

  it("a double press starts one hold and sends one call", async () => {
    const { user, calls } = open("/today?hepsi=1", withQueue([line(1)], { [DECIDE(1)]: done(1) }));
    await user.click(await head(1));
    const go = screen.getByRole("button", { name: "Onayla" });
    fireEvent.click(go);
    fireEvent.click(go);
    expect(document.querySelectorAll("[data-hold]").length).toBe(1);
    await wait(10_500);
    await waitFor(() => expect(posts(calls).length).toBe(1));
  });

  it("pagehide sends a held decision at once, with keepalive", async () => {
    const { user, calls, fetch } = open(
      "/today?hepsi=1",
      withQueue([line(1)], { [DECIDE(1)]: done(1) }),
    );
    await user.click(await head(1));
    await user.click(screen.getByRole("button", { name: "Onayla" }));
    expect(posts(calls).length).toBe(0);
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    await waitFor(() => expect(posts(calls).length).toBe(1));
    const sent = fetch.mock.calls.find((c) => String(c[0]).endsWith("/decide"));
    expect((sent?.[1] as RequestInit | undefined)?.keepalive).toBe(true);
  });

  it("a hold started on Bugün is still sent after the app moves to another page", async () => {
    const { user, calls, router } = open(
      "/today?hepsi=1",
      withQueue([line(1)], { [DECIDE(1)]: done(1), "GET /api/ask": [200, {}] }),
    );
    await user.click(await head(1));
    await user.click(screen.getByRole("button", { name: "Onayla" }));
    await act(() => router.navigate({ to: "/rules" }));
    expect(document.querySelector("[data-item]")).toBeNull();
    await wait(10_500);
    await waitFor(() => expect(posts(calls).length).toBe(1));
  });

  // Leaving the screen during the hold: by brief A2 the hold is a module store that outlives the row,
  // so the decision is still sent, once, when its 10 seconds are over (and at once on pagehide).
  it("leaving the screen during the hold: the decision is still sent, once, never twice", async () => {
    const { user, calls } = open("/today?hepsi=1", withQueue([line(1)], { [DECIDE(1)]: done(1) }));
    await user.click(await head(1));
    await user.click(screen.getByRole("button", { name: "Onayla" }));
    cleanup();
    await wait(5_000);
    expect(posts(calls).length).toBe(0);
    await wait(30_000);
    expect(posts(calls).length).toBe(1);
  });

  it("Geri al, then leaving the screen: nothing is ever sent", async () => {
    const { user, calls } = open("/today?hepsi=1", withQueue([line(1)], { [DECIDE(1)]: done(1) }));
    await user.click(await head(1));
    await user.click(screen.getByRole("button", { name: "Onayla" }));
    await user.click(screen.getByRole("button", { name: "Geri al" }));
    cleanup();
    await wait(30_000);
    expect(posts(calls).length).toBe(0);
  });

  it("leaving the screen after the call went out sends no second call", async () => {
    const { user, calls } = open("/today?hepsi=1", withQueue([line(1)], { [DECIDE(1)]: done(1) }));
    await user.click(await head(1));
    await user.click(screen.getByRole("button", { name: "Onayla" }));
    await wait(10_500);
    await waitFor(() => expect(posts(calls).length).toBe(1));
    cleanup();
    window.dispatchEvent(new Event("pagehide"));
    await wait(30_000);
    expect(posts(calls).length).toBe(1);
  });

  it("the open line lives in the address (?is=) and is pinned again on load", async () => {
    const { user, router } = open("/today?hepsi=1", withQueue([line(1), line(2)]));
    await user.click(await head(2));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ is: guid(1002) }));
    cleanup();
    const again = open(`/today?is=${guid(1002)}`, withQueue([line(1), line(2)]));
    const second = await head(2);
    await waitFor(() => expect(second.getAttribute("aria-expanded")).toBe("true"));
    expect(again.calls.filter((c) => c.call.startsWith("POST")).length).toBe(0);
  });
});

describe("a 401 on the send", () => {
  const key = `hq.bekleyen.item:${guid(1001)}`;
  it("a 401 after the person has gone to another page puts the address back on the line first", async () => {
    const { user, router } = open(
      "/today?hepsi=1",
      withQueue([line(1)], { [DECIDE(1)]: [401, { error: "x" }], "GET /api/ask": [200, {}] }),
    );
    await user.click(await head(1));
    await user.click(screen.getByRole("button", { name: "Onayla" }));
    await act(() => router.navigate({ to: "/rules" }));
    await wait(10_500);
    await waitFor(() => expect(router.state.location.href).toBe(`/today?hepsi=1&is=${guid(1001)}`));
    expect(sessionStorage.getItem(key)).not.toBeNull();
  });

  it("keeps the draft as unsent; coming back to the address restores the line, the choices and the sentence, and sends nothing", async () => {
    const first = open(
      `/today?is=${guid(1001)}`,
      withQueue([line(1)], { [DECIDE(1)]: [401, { error: "x" }] }),
    );
    await waitFor(async () => expect((await head(1)).getAttribute("aria-expanded")).toBe("true"));
    await first.user.click(screen.getByRole("button", { name: "Reddet" }));
    await first.user.click(screen.getByRole("radio", { name: "Gereksiz" }));
    await first.user.type(screen.getByLabelText("Doğrusu ne?"), "Örnek doğru söz");
    await first.user.click(screen.getByRole("button", { name: "Gönder" }));
    await wait(10_500);
    await waitFor(() => expect(posts(first.calls).length).toBe(1));
    await waitFor(() => expect(sessionStorage.getItem(key)).not.toBeNull());
    const draft = JSON.parse(sessionStorage.getItem(key) ?? "{}");
    expect(draft).toMatchObject({
      decision: "dismiss",
      reason: "not_needed",
      fix: "Örnek doğru söz",
      unsent: true,
    });
    expect(typeof draft.at).toBe("number");
    expect(localStorage.getItem(key)).toBeNull();
    cleanup();
    resetHolds();

    const again = open(`/today?is=${guid(1001)}`, withQueue([line(1)]));
    const row = await head(1);
    await waitFor(() => expect(row.getAttribute("aria-expanded")).toBe("true"));
    expect(screen.getByRole("radio", { name: "Gereksiz" }).getAttribute("aria-checked")).toBe(
      "true",
    );
    expect((screen.getByLabelText("Doğrusu ne?") as HTMLTextAreaElement).value).toBe(
      "Örnek doğru söz",
    );
    expect(
      screen.getByText("Bu karar kaydedilmedi. Seçimleriniz duruyor; yeniden gönderin."),
    ).toBeTruthy();
    await wait(30_000);
    expect(posts(again.calls).length).toBe(0);
  });

  it("a draft older than 24 hours is not shown", async () => {
    sessionStorage.setItem(
      key,
      JSON.stringify({
        decision: "dismiss",
        reason: "not_needed",
        fix: "Örnek eski söz",
        unsent: true,
        at: Date.now() - 25 * 60 * 60 * 1000,
      }),
    );
    open(`/today?is=${guid(1001)}`, withQueue([line(1)]));
    const row = await head(1);
    await waitFor(() => expect(row.getAttribute("aria-expanded")).toBe("true"));
    expect(screen.queryByText(/kaydedilmedi/)).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(sessionStorage.getItem(key)).toBeNull();
  });
});

describe("a decision held when the page goes away", () => {
  const key = `hq.bekleyen.item:${guid(1001)}`;
  const CHECK = "GET /api/queue?state=open&brain=ornek-lojistik&kind=approve&limit=50";
  const stored = () => JSON.parse(sessionStorage.getItem(key) ?? "null");
  const leftDraft = () =>
    sessionStorage.setItem(
      key,
      JSON.stringify({ decision: "approve", left: true, at: Date.now() }),
    );

  it("is sent at once, and its draft says it left instead of unsent", async () => {
    const { user, calls } = open("/today?hepsi=1", withQueue([line(1)], { [DECIDE(1)]: done(1) }));
    await user.click(await head(1));
    await user.click(screen.getByRole("button", { name: "Onayla" }));
    expect(stored().unsent).toBe(true);
    act(() => {
      document.dispatchEvent(new Event("freeze"));
    });
    expect(stored().left).toBe(true);
    expect(stored().unsent).toBeUndefined();
    await waitFor(() => expect(posts(calls).length).toBe(1));
  });

  it("back on the page, a line still open says it was not saved", async () => {
    leftDraft();
    const { user } = open(
      "/today?hepsi=1",
      withQueue([line(1)], {
        [CHECK]: [200, queueReply.parse({ items: [line(1)], next: null, next_id: null })],
      }),
    );
    await user.click(await head(1));
    expect(await screen.findByText(/Bu karar kaydedilmedi/)).toBeTruthy();
    expect(stored().unsent).toBe(true);
    expect(stored().left).toBeUndefined();
  });

  it("back on the page, a line the service has closed says nothing, goes, and its draft is dropped", async () => {
    leftDraft();
    const { user } = open(
      "/today?hepsi=1",
      withQueue([line(1), line(2)], {
        [CHECK]: [200, queueReply.parse({ items: [line(2)], next: null, next_id: null })],
      }),
    );
    await user.click(await head(1));
    await waitFor(() => expect(sessionStorage.getItem(key)).toBeNull());
    expect(screen.queryByText(/Bu karar kaydedilmedi/)).toBeNull();
    await waitFor(() => expect(screen.queryByRole("button", { name: /Örnek iş 1/ })).toBeNull());
  });
});

describe("a clash group decision is held the same way", () => {
  const G = guid(900);
  const lines = Array.from({ length: 3 }, (_, i) =>
    line(i, { kind: "clash", group_id: G, title: `Örnek çelişki ${i}` }),
  );
  const view = {
    id: G,
    records: [
      { id: guid(801), title: "Örnek Fiyat Listesi A" },
      { id: guid(802), title: "Örnek Fiyat Listesi B" },
    ],
    state: "open",
    decision: null,
    open: 3,
    created_at: at(0),
  };
  const GROUP = `GET /api/brains/ornek-lojistik/clash-groups/${G}`;
  const DECIDE_G = `POST /api/brains/ornek-lojistik/clash-groups/${G}/decide`;
  const replies = (): Replies =>
    withQueue(lines, {
      [GROUP]: [200, clashGroupReply.parse({ group: view, items: lines })],
      [DECIDE_G]: [
        200,
        { group: { ...view, state: "decided", decision: "take_new", open: 1 }, closed: 2 },
      ],
    });

  const choice = (name: string) =>
    within(screen.getByRole("group", { name: "Grup kararı" })).getByRole("button", {
      name,
    }) as HTMLButtonElement;

  it("is sent after 10 seconds with the same except as at the press; Geri al gives back the lines taken out", async () => {
    const { user, calls } = open("/today?hepsi=1", replies());
    await user.click(await screen.findByRole("button", { name: /\d iş/ }));
    await user.click(screen.getAllByRole("button", { name: "Ayrı karar ver" })[0] as HTMLElement);
    await waitFor(() => expect(choice("Yenisi geçsin").disabled).toBe(false));
    await user.click(choice("Yenisi geçsin"));
    const strip = document.querySelector("[data-hold]") as HTMLElement;
    expect(strip.textContent).toContain("Yenisi geçsin");
    // One of three is taken out: the strip says what will be written, 2, as the panel did.
    expect(strip.textContent).toContain("2 iş");
    expect(strip.textContent).not.toContain("3 iş");
    expect(document.querySelector(`[data-group="${G}"] > button .bg-yellow`)).toBeNull();
    expect(document.activeElement).toBe(within(strip).getByRole("button", { name: "Geri al" }));
    // While it is held the buttons of the group are off.
    expect(
      (screen.getAllByRole("button", { name: "Ayrı karar ver" })[0] as HTMLButtonElement).disabled,
    ).toBe(true);
    await user.click(within(strip).getByRole("button", { name: "Geri al" }));
    expect(posts(calls).length).toBe(0);
    // The line taken out is still out, and the focus is on the button that was pressed.
    expect(screen.getAllByRole("button", { name: "Gruba geri koy" }).length).toBe(1);
    expect(document.activeElement).toBe(choice("Yenisi geçsin"));
    await user.click(choice("Yenisi geçsin"));
    expect(posts(calls).length).toBe(0);
    await wait(10_500);
    await waitFor(() => expect(posts(calls).length).toBe(1));
    expect(posts(calls)[0]?.body).toEqual({ decision: "take_new", except: [lines[0]?.id] });
  });
  it("a pointer resting on a group row and then leaving the screen never calls onPoint late", async () => {
    open("/today?hepsi=1", replies());
    const row = (await screen.findByRole("button", { name: /\d iş/ })).closest("li") as HTMLElement;
    const ids: unknown[] = [];
    const set = globalThis.setTimeout;
    const clear = globalThis.clearTimeout;
    const cleared: unknown[] = [];
    globalThis.setTimeout = ((f: () => void, ms?: number, ...a: unknown[]) => {
      const id = (set as (...x: unknown[]) => unknown)(f, ms, ...a);
      if (ms === REST_MS) ids.push(id);
      return id;
    }) as typeof setTimeout;
    globalThis.clearTimeout = ((id: unknown) => {
      cleared.push(id);
      return (clear as (x: unknown) => void)(id);
    }) as typeof clearTimeout;
    try {
      fireEvent.pointerEnter(row, { pointerType: "mouse" });
      expect(ids.length).toBe(1);
      cleared.length = 0;
      cleanup();
      // The rest timer of the row is cleared with the row.
      expect(cleared).toContain(ids[0]);
    } finally {
      globalThis.setTimeout = set;
      globalThis.clearTimeout = clear;
    }
  });

  it("a line whose own decision is held goes back to the group with that hold taken back: nothing of it is sent", async () => {
    const { user, calls } = open("/today?hepsi=1", replies());
    await user.click(await screen.findByRole("button", { name: /\d iş/ }));
    await user.click(screen.getAllByRole("button", { name: "Ayrı karar ver" })[0] as HTMLElement);
    const own = within(screen.getByRole("group", { name: "Karar" }));
    await user.click(own.getAllByRole("button")[0] as HTMLElement);
    expect(document.querySelector(`[data-hold="item:${lines[0]?.id}"]`)).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "Gruba geri koy" }));
    expect(document.querySelector(`[data-hold="item:${lines[0]?.id}"]`)).toBeNull();
    await wait(10_500);
    expect(posts(calls).length).toBe(0);
    expect(screen.queryByRole("button", { name: "Gruba geri koy" })).toBeNull();
  });
  it("a group draft that left is shown as unsent only if the group is still open", async () => {
    const gkey = `hq.bekleyen.group:${G}`;
    sessionStorage.setItem(
      gkey,
      JSON.stringify({ decision: "take_new", left: true, at: Date.now() }),
    );
    const first = open("/today?hepsi=1", replies());
    await first.user.click(await screen.findByRole("button", { name: /\d iş/ }));
    expect(await screen.findByText(/Bu karar kaydedilmedi/)).toBeTruthy();
    expect(JSON.parse(sessionStorage.getItem(gkey) ?? "null").unsent).toBe(true);
    cleanup();
    resetHolds();
    sessionStorage.setItem(
      gkey,
      JSON.stringify({ decision: "take_new", left: true, at: Date.now() }),
    );
    const decided = { ...view, state: "decided", decision: "take_new", open: 1 };
    const second = open(
      "/today?hepsi=1",
      withQueue(lines, { [GROUP]: [200, clashGroupReply.parse({ group: decided, items: [] })] }),
    );
    await second.user.click(await screen.findByRole("button", { name: /\d iş/ }));
    await waitFor(() => expect(sessionStorage.getItem(gkey)).toBeNull());
    expect(screen.queryByText(/Bu karar kaydedilmedi/)).toBeNull();
  });
  it("while a line taken out has its own hold, the group's buttons are off and its Geri al stays", async () => {
    const { user, calls } = open("/today?hepsi=1", replies());
    await user.click(await screen.findByRole("button", { name: /\d iş/ }));
    await user.click(screen.getAllByRole("button", { name: "Ayrı karar ver" })[0] as HTMLElement);
    await waitFor(() => expect(choice("Yenisi geçsin").disabled).toBe(false));
    const own = within(screen.getByRole("group", { name: "Karar" }));
    await user.click(own.getAllByRole("button")[0] as HTMLElement);
    expect(choice("Yenisi geçsin").disabled).toBe(true);
    expect(choice("Eskisi kalsın").disabled).toBe(true);
    await user.click(
      within(document.querySelector("[data-hold]") as HTMLElement).getByRole("button", {
        name: "Geri al",
      }),
    );
    await waitFor(() => expect(choice("Yenisi geçsin").disabled).toBe(false));
    expect(posts(calls).length).toBe(0);
  });
});
