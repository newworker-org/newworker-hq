import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as sample from "../test/fixtures.js";
import { headingIs, open, type Replies, type Reply, signedIn } from "../test/open.js";
import { addSteps, EVERY_MS, KEEP, type LiveStep } from "./Live.js";

const steps = (...seqs: number[]) => seqs.map((seq) => sample.step(seq) as LiveStep);
const seqs = (list: readonly LiveStep[]) => list.map((s) => s.seq);

describe("adding the steps of one answer", () => {
  it("newest first, and a step already kept is dropped by its seq", () => {
    const one = addSteps([], steps(1, 2, 3));
    expect(seqs(one.steps)).toEqual([3, 2, 1]);
    expect(one.fresh).toBe(true);
    // The service reads a short way behind the cursor again: 2 and 3 come back.
    const two = addSteps(one.steps, steps(2, 3, 4));
    expect(seqs(two.steps)).toEqual([4, 3, 2, 1]);
    expect(two.fresh).toBe(true);
    const same = addSteps(two.steps, steps(3, 4));
    expect(same).toEqual({ steps: two.steps, fresh: false });
  });

  it("a step saved late, with a lower number, goes in its place", () => {
    const got = addSteps(steps(5, 3), steps(4, 6));
    expect(seqs(got.steps)).toEqual([6, 5, 4, 3]);
  });

  it("keeps the newest only, and a step that fell off the end never comes back", () => {
    const full = addSteps([], steps(1, 2, 3, 4, 5), 3);
    expect(seqs(full.steps)).toEqual([5, 4, 3]);
    const again = addSteps(full.steps, steps(1, 2, 3, 4, 5), 3);
    expect(again).toEqual({ steps: full.steps, fresh: false });
    expect(seqs(addSteps(full.steps, steps(2, 6), 3).steps)).toEqual([6, 5, 4]);
    expect(KEEP).toBeGreaterThan(50);
  });

  it("one answer that holds a step twice keeps it once", () => {
    expect(seqs(addSteps([], steps(1, 1, 2)).steps)).toEqual([2, 1]);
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

describe("Live", () => {
  it("shows the steps newest first: time, Brain, worker, step and cost", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 27, 15, 0, 0) });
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
    expect(await screen.findByText("Nothing is running.")).toBeTruthy();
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
    expect(bar.getByText("$37.59").parentElement?.textContent).toBe("$37.59 of $150 · Nov");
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
    await new Promise((done) => setTimeout(done, EVERY_MS * 2.5));
    expect(count("GET /api/live?after=3")).toBe(before);
    showTab(true);
    await waitFor(() => expect(count("GET /api/live?after=3")).toBe(before + 1));
  });

  it("not signed in: the sign-in screen", async () => {
    open("/live", {
      ...signedIn,
      "GET /api/live": [200, { steps: sample.steps, cursor: "3" }],
      "GET /api/live?after=3": [401, { error: "not_signed_in" }],
    });
    await screen.findByRole("table");
    await waitFor(
      () =>
        expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
          "Sign in with your e-mail.",
        ),
      wait,
    );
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
    const line = "The HQ did not answer. Showing the last steps the HQ sent. Asking again.";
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
    expect(await screen.findByText("The HQ did not answer. Asking again.")).toBeTruthy();
    expect(await screen.findByText("Nothing is running.", {}, wait)).toBeTruthy();
  });

  it("stops asking when the person leaves Live", async () => {
    const { count, user } = open("/live", {
      ...signedIn,
      "GET /api/live": [200, { steps: sample.steps, cursor: "3" }],
      "GET /api/live?after=3": [200, { steps: [], cursor: "3" }],
    });
    await screen.findByRole("table");
    await user.click(screen.getByRole("link", { name: "BRAINS" }));
    await headingIs("Brains");
    const after = count("GET /api/live?after=3");
    await new Promise((done) => setTimeout(done, EVERY_MS * 2.5));
    expect(count("GET /api/live?after=3")).toBe(after);
  });
});
