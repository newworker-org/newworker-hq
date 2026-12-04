import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as sample from "../test/fixtures.js";
import { headingIs, jump, open, type Replies, type Reply, signedIn } from "../test/open.js";
import { byDay, EVERY_MS, KEEP, type LiveStep, takeAnswer } from "./History.js";

const steps = (...seqs: number[]) => seqs.map((seq) => sample.step(seq) as LiveStep);
const range = (from: number, to: number) =>
  steps(...Array.from({ length: to - from + 1 }, (_, i) => from + i));
const seqs = (list: readonly LiveStep[]) => list.map((s) => s.seq);
const answer = (list: LiveStep[], cursor?: number, reset = false) => ({
  steps: list,
  cursor: String(cursor ?? list.at(-1)?.seq ?? 0),
  reset,
});

describe("taking one answer of /api/live", () => {
  it("the first answer starts the list, newest first, and is not new: the month was asked on load", () => {
    const one = takeAnswer(null, null, answer(steps(1, 2, 3)));
    expect(seqs(one.list.steps)).toEqual([3, 2, 1]);
    expect(one.fresh).toBe(false);
  });

  it("a step already kept is dropped by its seq", () => {
    const one = takeAnswer(null, null, answer(steps(1, 2, 3))).list;
    // The service reads a short way behind the cursor again: 2 and 3 come back.
    const two = takeAnswer(one, "3", answer(steps(2, 3, 4)));
    expect(seqs(two.list.steps)).toEqual([4, 3, 2, 1]);
    expect(two.fresh).toBe(true);
    expect(takeAnswer(two.list, "4", answer(steps(3, 4)))).toEqual({
      list: two.list,
      fresh: false,
    });
  });

  it("a step saved late, with a lower number, goes in its place", () => {
    const one = takeAnswer(null, null, answer(steps(3, 5))).list;
    expect(seqs(takeAnswer(one, "5", answer(steps(4, 6))).list.steps)).toEqual([6, 5, 4, 3]);
  });

  it("the overlap never fills in steps older than the first answer's oldest", () => {
    // The first answer is the latest 50. The next sends up to 500 numbers behind the cursor.
    const one = takeAnswer(null, null, answer(range(451, 500))).list;
    const two = takeAnswer(one, "500", answer(range(1, 501)));
    expect(seqs(two.list.steps)).toEqual(seqs(range(451, 501)).reverse());
    expect(two.fresh).toBe(true);
    expect(takeAnswer(two.list, "501", answer(range(1, 501))).fresh).toBe(false);
  });

  it("an empty first answer takes every step the service sends next", () => {
    // The service sends a step at or below the cursor again only when it was saved late.
    const one = takeAnswer(null, null, answer([], 7)).list;
    expect(seqs(takeAnswer(one, "7", answer(steps(5, 8, 9))).list.steps)).toEqual([9, 8, 5]);
  });

  it("keeps the newest only, and a step that fell off the end never comes back", () => {
    const one = takeAnswer(null, null, answer(steps(1, 2, 3)), 3).list;
    const full = takeAnswer(one, "3", answer(steps(4, 5)), 3).list;
    expect(seqs(full.steps)).toEqual([5, 4, 3]);
    expect(takeAnswer(full, "5", answer(steps(1, 2, 3, 4, 5)), 3).fresh).toBe(false);
    expect(seqs(takeAnswer(full, "5", answer(steps(2, 6)), 3).list.steps)).toEqual([6, 5, 4]);
  });

  it("a database made again: an answer that says reset replaces the list, and is new", () => {
    const full = takeAnswer(null, null, answer(range(4801, 5000)), 200).list;
    // Without reset the same steps are only an overlap: nothing changes.
    expect(takeAnswer(full, "5000", answer(range(4990, 5000)), 200).fresh).toBe(false);
    const again = takeAnswer(full, "5000", answer(range(1, 50), undefined, true), 200);
    expect(seqs(again.list.steps)).toEqual(seqs(range(1, 50)).reverse());
    expect(again.fresh).toBe(true);
    // An empty database: an empty list, and the next steps come in from 1.
    const empty = takeAnswer(full, "5000", answer([], 0, true), 200);
    expect(empty).toEqual({ list: { steps: [], floor: 0 }, fresh: true });
    expect(seqs(takeAnswer(empty.list, "0", answer(steps(1, 2))).list.steps)).toEqual([2, 1]);
  });

  it("one answer that holds a step twice keeps it once", () => {
    expect(seqs(takeAnswer(null, null, answer(steps(1, 1, 2))).list.steps)).toEqual([2, 1]);
  });
});

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status });
/** A reply that answers in turn from a list, the last one for good. */
function inTurn(...answers: (readonly [number, unknown?])[]): Reply {
  let i = 0;
  return () => {
    const [status, body] = answers[Math.min(i, answers.length - 1)] ?? [500];
    i += 1;
    return json(status, body);
  };
}

const wait = { timeout: EVERY_MS * 4 };
const rows = () =>
  Array.from(within(screen.getByRole("main")).queryAllByRole("listitem"), (li) =>
    Array.from(li.children, (c) => c.textContent),
  );
const days = () =>
  Array.from(screen.getByRole("main").querySelectorAll("section > h2"), (h) => h.textContent);

let hidden = false;
Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
const showTab = (shown: boolean) => {
  hidden = !shown;
  document.dispatchEvent(new Event("visibilitychange"));
};
afterEach(() => {
  hidden = false;
});

/** Waits this long, in real time: long enough for two or three asks. */
const pause = () => new Promise((done) => setTimeout(done, EVERY_MS * 2.5));

describe("cutting the days", () => {
  it("a step saved late (higher seq, older time) joins its own day, so no day shows twice", () => {
    const at = (day: number, hour: number) => new Date(Date.UTC(2026, 10, day, hour)).toISOString();
    const list = [
      sample.step(3, { at: at(27, 9) }),
      sample.step(4, { at: at(26, 9) }),
      sample.step(5, { at: at(27, 8) }),
    ] as LiveStep[];
    const days = byDay(list);
    expect(days.map((d) => d.key)).toEqual(["2026-11-27", "2026-11-26"]);
    expect(days[0]?.steps.map((x) => x.seq)).toEqual([3, 5]);
  });
});

describe("Geçmiş", () => {
  // The sample steps are from 27 Nov 2026, 14:00, in the browser's own time. On any other day
  // they would show "27 Nov" in place of the clock, so the day is fixed here. The time zone is
  // fixed for every test of the app in vite.config.ts. setTimeout stays real.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 27, 15, 0, 0) });
  });

  it("shows the steps newest first, under their day: time, agent and team, what it did, Brain", async () => {
    open("/live", {
      ...signedIn,
      "GET /api/live": [200, { steps: sample.steps, cursor: "3", reset: false }],
    });
    await headingIs("Geçmiş");
    await screen.findByText("Geçmiş · bütün işler");
    expect(days()).toEqual(["Bugün"]);
    expect(rows()).toEqual([
      ["14:00", "Çalışan", "yazıldı · Annual report 20252 bilgi", "Örnek Danışmanlık"],
      ["14:00", "Model denemesiAlım ekibi", "okundu", "Örnek Şirket"],
      ["14:00", "Model denemesiAlım ekibi", "sıraya alındı", "Örnek Şirket"],
    ]);
  });

  it("cuts the days in Istanbul time: Bugün, Dün, then dates", async () => {
    const at = (day: number, hour: number, minute: number) =>
      new Date(Date.UTC(2026, 10, day, hour, minute)).toISOString();
    // 26 Nov 21:30 UTC is already 27 Nov 00:30 in Istanbul (UTC+3).
    const list = [
      sample.step(5, { at: at(27, 11, 5) }),
      sample.step(4, { at: at(26, 21, 30) }),
      sample.step(3, { at: at(26, 9, 0) }),
      sample.step(2, { at: at(20, 9, 0) }),
      sample.step(1, { at: at(20, 8, 0) }),
    ];
    open("/live", {
      ...signedIn,
      "GET /api/live": [200, { steps: list, cursor: "5", reset: false }],
    });
    await screen.findByText("Geçmiş · bütün işler");
    expect(days()).toEqual(["Bugün", "Dün", "20 Kasım Cuma"]);
    expect(rows().map((r) => r[0])).toEqual(["14:05", "00:30", "12:00", "12:00", "11:00"]);
  });

  it("says the page keeps only the newest steps, when it holds that many", async () => {
    open("/live", { ...signedIn, "GET /api/live": [200, answer(range(1, KEEP))] });
    expect(await screen.findByText(/En yeni 200 iş gösteriliyor/)).toBeTruthy();
  });

  it("no steps at all: one quiet line, as before", async () => {
    open("/live", {
      ...signedIn,
      "GET /api/live": [200, { steps: [], cursor: "0", reset: false }],
    });
    expect(
      await screen.findByText(
        "Şu anda çalışan bir şey yok. Bir iş başlayınca satırlar burada görünür.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("asks again every second with the cursor it got, and shows a step only once", async () => {
    const { count } = open("/live", {
      ...signedIn,
      "GET /api/live": [200, { steps: sample.steps.slice(0, 2), cursor: "2", reset: false }],
      // The overlap: step 2 comes again with step 3.
      "GET /api/live?after=2": [200, { steps: sample.steps.slice(1), cursor: "3", reset: false }],
      "GET /api/live?after=3": [200, { steps: sample.steps.slice(2), cursor: "3", reset: false }],
    });
    await screen.findByText("Geçmiş · bütün işler");
    expect(rows()).toHaveLength(2);
    await waitFor(() => expect(rows()).toHaveLength(3), wait);
    await waitFor(() => expect(count("GET /api/live?after=3")).toBeGreaterThanOrEqual(1), wait);
    expect(rows().map((r) => r[0])).toEqual(["14:00", "14:00", "14:00"]);
    expect(count("GET /api/live")).toBe(1);
    expect(count("GET /api/live?after=2")).toBe(1);
  });

  it("asks nothing while the tab is hidden, and asks at once when it is seen again", async () => {
    const { count } = open("/live", {
      ...signedIn,
      "GET /api/live": [200, { steps: sample.steps, cursor: "3", reset: false }],
      "GET /api/live?after=3": [200, { steps: [], cursor: "3", reset: false }],
    });
    await screen.findByText("Geçmiş · bütün işler");
    showTab(false);
    const before = count("GET /api/live?after=3");
    await pause();
    expect(count("GET /api/live?after=3")).toBe(before);
    showTab(true);
    await waitFor(() => expect(count("GET /api/live?after=3")).toBe(before + 1));
  });

  it("not signed in: the sign-in screen, and no more asks", async () => {
    const { count } = open("/live", {
      ...signedIn,
      "GET /api/live": [200, { steps: sample.steps, cursor: "3", reset: false }],
      "GET /api/live?after=3": [401, { error: "not_signed_in" }],
    });
    await screen.findByText("Geçmiş · bütün işler");
    await waitFor(
      () =>
        expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
          "E-postanızla giriş yapın.",
        ),
      wait,
    );
    const asked = count("GET /api/live?after=3");
    await pause();
    expect(count("GET /api/live?after=3")).toBe(asked);
  });

  it("a failure keeps the last steps and says so, then the next answer clears it", async () => {
    const replies: Replies = {
      ...signedIn,
      "GET /api/live": [200, { steps: sample.steps.slice(0, 2), cursor: "2", reset: false }],
      "GET /api/live?after=2": inTurn(
        [502, "<html>"],
        [200, { steps: sample.steps.slice(2), cursor: "3", reset: false }],
      ),
      "GET /api/live?after=3": [200, { steps: [], cursor: "3", reset: false }],
    };
    open("/live", replies);
    await screen.findByText("Geçmiş · bütün işler");
    const line =
      "HQ yanıt vermedi. HQ'nun son gönderdiği satırlar gösteriliyor. Yeniden soruluyor.";
    expect(await screen.findByText(line, {}, wait)).toBeTruthy();
    expect(rows()).toHaveLength(2);
    await waitFor(() => expect(rows()).toHaveLength(3), wait);
    expect(screen.queryByText(line)).toBeNull();
  });

  it("a failure before any answer says so and keeps asking", async () => {
    open("/live", {
      ...signedIn,
      "GET /api/live": inTurn(
        [500, { error: "server_error" }],
        [200, { steps: [], cursor: "0", reset: false }],
      ),
    });
    expect(await screen.findByText("HQ yanıt vermedi. Yeniden soruluyor.")).toBeTruthy();
    expect(
      await screen.findByText(
        "Şu anda çalışan bir şey yok. Bir iş başlayınca satırlar burada görünür.",
        {},
        wait,
      ),
    ).toBeTruthy();
  });

  it("goes on asking from every page, because the strip is on every page", async () => {
    const { count, user } = open("/live", {
      ...signedIn,
      "GET /api/live": [200, { steps: sample.steps, cursor: "3", reset: false }],
      "GET /api/live?after=3": [200, { steps: [], cursor: "3", reset: false }],
    });
    await screen.findByText("Geçmiş · bütün işler");
    await jump(user, "Beyinler");
    await headingIs("Beyinler");
    const after = count("GET /api/live?after=3");
    await pause();
    expect(count("GET /api/live?after=3")).toBeGreaterThan(after);
  });

  it("the second answer adds the new step only, not the older ones it sends again", async () => {
    open("/live", {
      ...signedIn,
      "GET /api/live": [200, answer(range(48, 50))],
      "GET /api/live?after=50": [200, answer(range(1, 51))],
      "GET /api/live?after=51": [200, answer(range(1, 51))],
    });
    await screen.findByText("Geçmiş · bütün işler");
    await waitFor(() => expect(rows()).toHaveLength(4), wait);
    await pause();
    expect(rows()).toHaveLength(4);
  });

  it("a database made again: the old steps go and the new ones show", async () => {
    open("/live", {
      ...signedIn,
      "GET /api/live": [200, answer(range(4998, 5000))],
      // The service answers a cursor above every step like no cursor: here, an empty database.
      "GET /api/live?after=5000": [200, answer([], 0, true)],
      "GET /api/live?after=0": inTurn([200, answer([], 0)], [200, answer(steps(1))]),
      "GET /api/live?after=1": [200, answer(steps(1))],
    });
    await screen.findByText("Geçmiş · bütün işler");
    expect(rows()).toHaveLength(3);
    expect(
      await screen.findByText(
        "Şu anda çalışan bir şey yok. Bir iş başlayınca satırlar burada görünür.",
        {},
        wait,
      ),
    ).toBeTruthy();
    await waitFor(() => expect(rows()).toHaveLength(1), wait);
  });

  it("opened in a hidden tab: asks nothing until the tab is seen", async () => {
    hidden = true;
    const { count } = open("/live");
    await headingIs("Geçmiş");
    await pause();
    expect(count("GET /api/live")).toBe(0);
    showTab(true);
    expect(
      await screen.findByText(
        "Şu anda çalışan bir şey yok. Bir iş başlayınca satırlar burada görünür.",
      ),
    ).toBeTruthy();
    expect(count("GET /api/live")).toBe(1);
  });

  it("keeps at most KEEP steps in memory, the newest", async () => {
    open("/live", { ...signedIn, "GET /api/live": [200, answer(range(1, KEEP + 50))] });
    await screen.findByText("Geçmiş · bütün işler");
    expect(rows()).toHaveLength(KEEP);
    expect(rows()[0]?.[0]).toBe("14:00");
  });
});
