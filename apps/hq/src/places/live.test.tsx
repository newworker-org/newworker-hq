import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as sample from "../test/fixtures.js";
import { headingIs, jump, open, type Replies, type Reply, signedIn } from "../test/open.js";
import { EVERY_MS, KEEP, type LiveStep, takeAnswer } from "./Live.js";

const steps = (...seqs: number[]) => seqs.map((seq) => sample.step(seq) as LiveStep);
const range = (from: number, to: number) =>
  steps(...Array.from({ length: to - from + 1 }, (_, i) => from + i));
const seqs = (list: readonly LiveStep[]) => list.map((s) => s.seq);
const answer = (list: LiveStep[], cursor?: number) => ({
  steps: list,
  cursor: String(cursor ?? list.at(-1)?.seq ?? 0),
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

  it("an empty first answer takes every step after its cursor", () => {
    const one = takeAnswer(null, null, answer([], 7)).list;
    expect(seqs(takeAnswer(one, "7", answer(steps(5, 8, 9))).list.steps)).toEqual([9, 8]);
  });

  it("keeps the newest only, and a step that fell off the end never comes back", () => {
    const one = takeAnswer(null, null, answer(steps(1, 2, 3)), 3).list;
    const full = takeAnswer(one, "3", answer(steps(4, 5)), 3).list;
    expect(seqs(full.steps)).toEqual([5, 4, 3]);
    expect(takeAnswer(full, "5", answer(steps(1, 2, 3, 4, 5)), 3).fresh).toBe(false);
    expect(seqs(takeAnswer(full, "5", answer(steps(2, 6)), 3).list.steps)).toEqual([6, 5, 4]);
  });

  it("a database made again: a cursor below the one sent replaces the list, and is new", () => {
    const full = takeAnswer(null, null, answer(range(4801, 5000)), 200).list;
    const again = takeAnswer(full, "5000", answer(range(1, 50)), 200);
    expect(seqs(again.list.steps)).toEqual(seqs(range(1, 50)).reverse());
    expect(again.fresh).toBe(true);
    // An empty database: an empty list, and the next steps come in from 1.
    const empty = takeAnswer(full, "5000", answer([], 0), 200);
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
  within(screen.getByRole("table"))
    .getAllByRole("row")
    .slice(1)
    .map((row) => Array.from(row.querySelectorAll("td"), (td) => td.textContent));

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

describe("Live", () => {
  // The sample steps are from 27 Nov 2026, 14:00, in the browser's own time. On any other day
  // they would show "27 Nov" in place of the clock, so the day is fixed here. The time zone is
  // fixed for every test of the app in vite.config.ts. setTimeout stays real.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 27, 15, 0, 0) });
  });

  it("shows the steps newest first: time, Brain, worker, step and cost", async () => {
    open("/live", { ...signedIn, "GET /api/live": [200, { steps: sample.steps, cursor: "3" }] });
    await headingIs("Live");
    await screen.findByRole("table");
    const heads = within(screen.getByRole("table")).getAllByRole("columnheader");
    expect(heads.map((th) => th.textContent)).toEqual(["TIME", "BRAIN", "WORKER", "STEP", "COST"]);
    expect(rows()).toEqual([
      ["", "14:00:03", "Örnek Danışmanlık", "analyst", "wrote Annual report 20252 claims", "$0.42"],
      ["", "14:00:02", "Örnek Şirket", "model-try", "read ornek-model", "$0.000007"],
      ["", "14:00:01", "Örnek Şirket", "model-try", "queued", ""],
    ]);
  });

  it("no steps at all: one quiet line, as before", async () => {
    open("/live", { ...signedIn, "GET /api/live": [200, { steps: [], cursor: "0" }] });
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
      "GET /api/live": [200, { steps: sample.steps.slice(0, 2), cursor: "2" }],
      // The overlap: step 2 comes again with step 3.
      "GET /api/live?after=2": [200, { steps: sample.steps.slice(1), cursor: "3" }],
      "GET /api/live?after=3": [200, { steps: sample.steps.slice(2), cursor: "3" }],
    });
    await screen.findByRole("table");
    expect(rows()).toHaveLength(2);
    await waitFor(() => expect(rows()).toHaveLength(3), wait);
    await waitFor(() => expect(count("GET /api/live?after=3")).toBeGreaterThanOrEqual(1), wait);
    expect(rows().map((r) => r[1])).toEqual(["14:00:03", "14:00:02", "14:00:01"]);
    expect(count("GET /api/live")).toBe(1);
    expect(count("GET /api/live?after=2")).toBe(1);
  });

  it("a new step asks for the month again, and the top bar shows the new figure", async () => {
    const { count } = open("/live", {
      ...signedIn,
      "GET /api/month": inTurn([200, sample.month], [200, { ...sample.month, spent_usd: 38.01 }]),
      // Nothing at first, then one answer with nothing new, then step 3, then step 3 again.
      "GET /api/live": [200, { steps: [], cursor: "0" }],
      "GET /api/live?after=0": inTurn(
        [200, { steps: [], cursor: "0" }],
        [200, { steps: sample.steps.slice(2), cursor: "3" }],
      ),
      "GET /api/live?after=3": [200, { steps: sample.steps.slice(2), cursor: "3" }],
    });
    const bar = within(await screen.findByRole("banner"));
    await waitFor(() => expect(bar.getByText("$37.59")).toBeTruthy());
    await waitFor(() => expect(bar.getByText("$38.01")).toBeTruthy(), wait);
    await waitFor(() => expect(count("GET /api/live?after=3")).toBeGreaterThanOrEqual(2), wait);
    // Once on load, once for step 3. Answers with nothing new ask nothing.
    expect(count("GET /api/month")).toBe(2);
  });

  it("asks nothing while the tab is hidden, and asks at once when it is seen again", async () => {
    const { count } = open("/live", {
      ...signedIn,
      "GET /api/live": [200, { steps: sample.steps, cursor: "3" }],
      "GET /api/live?after=3": [200, { steps: [], cursor: "3" }],
    });
    await screen.findByRole("table");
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
      "GET /api/live": [200, { steps: sample.steps, cursor: "3" }],
      "GET /api/live?after=3": [401, { error: "not_signed_in" }],
    });
    await screen.findByRole("table");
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
      "GET /api/live": [200, { steps: sample.steps.slice(0, 2), cursor: "2" }],
      "GET /api/live?after=2": inTurn(
        [502, "<html>"],
        [200, { steps: sample.steps.slice(2), cursor: "3" }],
      ),
      "GET /api/live?after=3": [200, { steps: [], cursor: "3" }],
    };
    open("/live", replies);
    await screen.findByRole("table");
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
      "GET /api/live": inTurn([500, { error: "server_error" }], [200, { steps: [], cursor: "0" }]),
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
      "GET /api/live": [200, { steps: sample.steps, cursor: "3" }],
      "GET /api/live?after=3": [200, { steps: [], cursor: "3" }],
    });
    await screen.findByRole("table");
    await jump(user, "Beyinler");
    await headingIs("Brains");
    const after = count("GET /api/live?after=3");
    await pause();
    expect(count("GET /api/live?after=3")).toBeGreaterThan(after);
  });

  it("asks for the month once on load, also when the first answer brings steps", async () => {
    const { count } = open("/live", {
      ...signedIn,
      "GET /api/live": [200, answer(steps(1, 2, 3))],
      "GET /api/live?after=3": [200, answer(steps(2, 3))],
    });
    await screen.findByRole("table");
    await waitFor(() => expect(count("GET /api/live?after=3")).toBeGreaterThanOrEqual(2), wait);
    expect(count("GET /api/month")).toBe(1);
  });

  it("the second answer adds the new step only, not the older ones it sends again", async () => {
    open("/live", {
      ...signedIn,
      "GET /api/live": [200, answer(range(48, 50))],
      "GET /api/live?after=50": [200, answer(range(1, 51))],
      "GET /api/live?after=51": [200, answer(range(1, 51))],
    });
    await screen.findByRole("table");
    await waitFor(() => expect(rows()).toHaveLength(4), wait);
    await pause();
    expect(rows()).toHaveLength(4);
  });

  it("a database made again: the old steps go, the new ones show, the month is asked again", async () => {
    const { count } = open("/live", {
      ...signedIn,
      "GET /api/month": inTurn(
        [200, sample.month],
        [200, { ...sample.month, spent_usd: 0 }],
        [200, { ...sample.month, spent_usd: 0.42 }],
      ),
      "GET /api/live": [200, answer(range(4998, 5000))],
      // The service answers a cursor above every step like no cursor: here, an empty database.
      "GET /api/live?after=5000": [200, answer([], 0)],
      "GET /api/live?after=0": inTurn([200, answer([], 0)], [200, answer(steps(1))]),
      "GET /api/live?after=1": [200, answer(steps(1))],
    });
    await screen.findByRole("table");
    expect(rows()).toHaveLength(3);
    expect(
      await screen.findByText(
        "Şu anda çalışan bir şey yok. Bir iş başlayınca satırlar burada görünür.",
        {},
        wait,
      ),
    ).toBeTruthy();
    const bar = within(screen.getByRole("banner"));
    await waitFor(() => expect(bar.getByText("$0.00")).toBeTruthy());
    await waitFor(() => expect(rows()).toHaveLength(1), wait);
    await waitFor(() => expect(bar.getByText("$0.42")).toBeTruthy());
    expect(count("GET /api/month")).toBe(3);
  });

  it("opened in a hidden tab: asks nothing until the tab is seen", async () => {
    hidden = true;
    const { count } = open("/live");
    await headingIs("Live");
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
    await screen.findByRole("table");
    expect(rows()).toHaveLength(KEEP);
    expect(rows()[0]?.[1]).toBe("14:00:10"); // seq 250: 250 % 60 seconds
  });
});
