// R5.1: at a round's end its first report opens by itself, over whatever page is open, and is in Raporlar with its id.
// fetch is answered from a table of invented replies ("Örnek" names only).

import { reportListReply } from "@hq/contracts";
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as sample from "../test/fixtures.js";
import { open, type Replies, signedIn } from "../test/open.js";
import { windows } from "../ui/parts/Window.js";
import { endedRounds } from "./RoundReport.js";

const SLUG = "ornek-danismanlik";
const api = `/api/brains/${SLUG}`;
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ROUND = uuid(9101);
const REPORT = uuid(9201);
const here = { slug: SLUG, name: "Örnek Danışmanlık" };

type State = "queued" | "running" | "waiting" | "person" | "done" | "failed" | "stopped";
const job = (state: State) => ({
  id: ROUND,
  worker: "research-plan",
  kind: "research",
  brain: here,
  started_by: { id: sample.me.person.id, name: "Örnek Kişi" },
  state,
  wait: null,
  at: null,
  stop_reason: null,
  ended_by: null,
  started_at: "2026-12-12T10:00:00Z",
  ended_at: null,
  cost_usd: 0,
});
const round = (state: State, close: object | null) => ({
  task_id: ROUND,
  depth: "standard",
  state,
  started_at: "2026-12-12T10:00:00Z",
  questions_asked: 14,
  questions_answered: 9,
  pages_read: 120,
  new_claims: 31,
  gaps_left: 5,
  make_deck: false,
  cost_usd: 2.5,
  close,
});
const line = (text: string) => ({ text, claims: [uuid(5001)] });
const LIST = reportListReply.parse({
  made: "research",
  reports: [
    {
      id: REPORT,
      number: 1,
      kind: "first",
      written_at: "2026-12-12T11:00:00+03:00",
      title: "Örnek Danışmanlık üç ilde hizmet veriyor.",
      frozen: true,
      pdf: null,
      printing: false,
    },
  ],
});
const REPORT_VIEW = {
  report: {
    id: REPORT,
    scope: "brain",
    scope_key: "",
    edition: 1,
    room: false,
    frozen: true,
    written_at: "2026-12-12T11:00:00+03:00",
    written_by: "reporter",
    number: 1,
    kind: "first",
    body: {
      lead: line("Örnek Danışmanlık üç ilde hizmet veriyor."),
      notable: [line("Örnek Danışmanlık yeni bir şube açtı.")],
      people: [],
      changed: [],
      gaps: [],
      next: [],
    },
  },
};

/** The jobs and the rounds as the round moves on: each read answers what `at` holds at that moment. */
function world() {
  const at = { jobs: [job("running")] as object[], round: round("running", null) };
  const reply = (body: () => unknown) => () =>
    new Response(JSON.stringify(body()), { status: 200 });
  const replies: Replies = {
    ...signedIn,
    "GET /api/jobs": reply(() => ({ jobs: at.jobs })),
    [`GET ${api}/research`]: reply(() => ({ rounds: [at.round] })),
    [`GET ${api}/reports`]: [200, LIST],
    [`GET ${api}/reports/${REPORT}`]: [200, REPORT_VIEW],
  };
  return { at, replies };
}

/** The first jobs read is in: the round is seen open. */
const seen = (app: ReturnType<typeof open>) =>
  waitFor(() => expect(app.queries.getQueryData(["jobs"])).toBeTruthy()).then(() =>
    act(() => new Promise((done) => setTimeout(done, 0))),
  );

afterEach(() => {
  cleanup();
  windows.reset();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.history.replaceState({}, "", "/");
});

describe("the report at the round's end", () => {
  it("opens by itself over Bugün once the round's close names its report, with its number and kind", async () => {
    const { at, replies } = world();
    const app = open("/today", replies);
    await seen(app);
    expect(screen.queryByRole("region", { name: /R-0001/ })).toBeNull();
    // The round ends; the close has written its report.
    at.jobs = [];
    at.round = round("done", { state: "done", report_id: REPORT });
    await act(() => app.queries.invalidateQueries({ queryKey: ["jobs"] }));
    const win = await screen.findByRole("region", { name: /R-0001 · İlk araştırma raporu/ });
    expect(await within(win).findByText(/üç ilde hizmet veriyor/)).toBeTruthy();
    // The page behind is still Bugün.
    expect(app.router.state.location.pathname).toBe("/today");
    // Raporlar lists it with its id.
    expect(within(win).getByRole("link", { name: "Tam sayfa" }).getAttribute("href")).toBe(
      `/brains/${SLUG}/reports/${REPORT}`,
    );
  });

  it("waits while the close is writing, then opens", async () => {
    const { at, replies } = world();
    const app = open("/today", replies);
    await seen(app);
    at.jobs = [];
    at.round = round("done", { state: "running", report_id: null });
    await act(() => app.queries.invalidateQueries({ queryKey: ["jobs"] }));
    await waitFor(() => expect(app.count(`GET ${api}/research`)).toBeGreaterThan(0));
    expect(screen.queryByRole("region", { name: /R-0001/ })).toBeNull();
    at.round = round("done", { state: "done", report_id: REPORT });
    await act(() => app.queries.invalidateQueries({ queryKey: ["brains", SLUG, "research"] }));
    expect(
      await screen.findByRole("region", { name: /R-0001 · İlk araştırma raporu/ }),
    ).toBeTruthy();
  });

  it("a round that failed, or a close that wrote nothing, opens nothing", async () => {
    const { at, replies } = world();
    const app = open("/today", replies);
    await seen(app);
    at.jobs = [];
    at.round = round("done", { state: "done", report_id: null });
    await act(() => app.queries.invalidateQueries({ queryKey: ["jobs"] }));
    await waitFor(() => expect(app.count(`GET ${api}/research`)).toBeGreaterThan(0));
    await act(() => new Promise((done) => setTimeout(done, 50)));
    expect(screen.queryByRole("region", { name: /R-0001/ })).toBeNull();
    expect(app.count(`GET ${api}/reports`)).toBe(0);
  });
});

describe("endedRounds", () => {
  const open = new Map([[ROUND, SLUG]]);
  it("names a round seen open that left the read or ended done", () => {
    expect(endedRounds([], open).ended).toEqual([{ id: ROUND, slug: SLUG }]);
    expect(endedRounds([job("done") as never], open).ended).toEqual([{ id: ROUND, slug: SLUG }]);
  });
  it("leaves out a round that failed or was stopped, and one still open", () => {
    expect(endedRounds([job("failed") as never], open).ended).toEqual([]);
    expect(endedRounds([job("stopped") as never], open).ended).toEqual([]);
    const still = endedRounds([job("person") as never], open);
    expect(still.ended).toEqual([]);
    expect(still.open.get(ROUND)).toBe(SLUG);
  });
  it("a round never seen open is not watched (a page opened after it ended)", () => {
    expect(endedRounds([job("done") as never], new Map()).ended).toEqual([]);
  });
});
