import { screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EVERY_MS, type LiveStep, takeAnswer } from "../shell/liveFeed.js";
import * as sample from "../test/fixtures.js";
import { headingIs, jump, open, type Reply, signedIn } from "../test/open.js";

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

const wait = { timeout: EVERY_MS * 4 };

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

// The feed is the frame's, for the strip and Ekipler on every page. Geçmiş reads the log (places/History.tsx);
// how the feed keeps its steps is held by takeAnswer above. Here: when and how often it asks.
describe("the live feed asks /api/live from every page", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 27, 15, 0, 0) });
  });

  it("asks again every second with the cursor it got", async () => {
    const { count } = open("/today", {
      ...signedIn,
      "GET /api/live": [200, { steps: sample.steps.slice(0, 2), cursor: "2", reset: false }],
      "GET /api/live?after=2": [200, { steps: sample.steps.slice(1), cursor: "3", reset: false }],
      "GET /api/live?after=3": [200, { steps: sample.steps.slice(2), cursor: "3", reset: false }],
    });
    await waitFor(() => expect(count("GET /api/live?after=3")).toBeGreaterThanOrEqual(1), wait);
    expect(count("GET /api/live")).toBe(1);
    expect(count("GET /api/live?after=2")).toBe(1);
  });

  it("asks nothing while the tab is hidden, and asks at once when it is seen again", async () => {
    const { count } = open("/today", {
      ...signedIn,
      "GET /api/live": [200, { steps: sample.steps, cursor: "3", reset: false }],
      "GET /api/live?after=3": [200, { steps: [], cursor: "3", reset: false }],
    });
    await waitFor(() => expect(count("GET /api/live?after=3")).toBeGreaterThanOrEqual(1), wait);
    showTab(false);
    const before = count("GET /api/live?after=3");
    await pause();
    expect(count("GET /api/live?after=3")).toBe(before);
    showTab(true);
    await waitFor(() => expect(count("GET /api/live?after=3")).toBe(before + 1));
  });

  it("not signed in: the sign-in screen, and no more asks", async () => {
    const { count } = open("/today", {
      ...signedIn,
      "GET /api/live": [200, { steps: sample.steps, cursor: "3", reset: false }],
      "GET /api/live?after=3": [401, { error: "not_signed_in" }],
    });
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

  it("a failure is asked again, and the next answer goes on from its cursor", async () => {
    const { count } = open("/today", {
      ...signedIn,
      "GET /api/live": [200, { steps: sample.steps.slice(0, 2), cursor: "2", reset: false }],
      "GET /api/live?after=2": inTurn(
        [502, "<html>"],
        [200, { steps: sample.steps.slice(2), cursor: "3", reset: false }],
      ),
      "GET /api/live?after=3": [200, { steps: [], cursor: "3", reset: false }],
    });
    await waitFor(() => expect(count("GET /api/live?after=3")).toBeGreaterThanOrEqual(1), wait);
    expect(count("GET /api/live?after=2")).toBe(2);
  });

  it("goes on asking from every page, because the strip is on every page", async () => {
    const { count, user } = open("/today", {
      ...signedIn,
      "GET /api/live": [200, { steps: sample.steps, cursor: "3", reset: false }],
      "GET /api/live?after=3": [200, { steps: [], cursor: "3", reset: false }],
    });
    await waitFor(() => expect(count("GET /api/live?after=3")).toBeGreaterThanOrEqual(1), wait);
    await jump(user, "Beyinler");
    await headingIs("Beyinler");
    const after = count("GET /api/live?after=3");
    await pause();
    expect(count("GET /api/live?after=3")).toBeGreaterThan(after);
  });

  it("opened in a hidden tab: asks nothing until the tab is seen", async () => {
    hidden = true;
    const { count } = open("/today");
    await pause();
    expect(count("GET /api/live")).toBe(0);
    showTab(true);
    await waitFor(() => expect(count("GET /api/live")).toBe(1));
  });
});

/** A reply that answers in turn from a list, the last one for good. */
function inTurn(...answers: (readonly [number, unknown?])[]): Reply {
  let i = 0;
  return () => {
    const [status, body] = answers[Math.min(i, answers.length - 1)] ?? [500];
    i += 1;
    return json(status, body);
  };
}
