// A report whose body is a sheet opens the sheet, in the report window and on the report's own page; an old body
// keeps its old page; a source chip opens its fact. fetch is answered from a table of invented replies.

import { claimSheet, reportListReply, reportsReply } from "@hq/contracts";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { open, type Replies, signedIn } from "../test/open.js";
import { LOJISTIK } from "./sheet/fixtures.js";

const SLUG = "ornek-danismanlik";
const api = `/api/brains/${SLUG}`;
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SHEET_ID = uuid(9001);
const OLD_ID = uuid(9002);
const line = (text: string) => ({ text, claims: [uuid(5000)] });
const old = {
  lead: line("Örnek eski biçim ana müşterimizdir."),
  notable: [line("Örnek Kimya ikinci fabrikasını açtı.")],
  people: [],
  changed: [],
  gaps: [],
  next: [],
};
const row = (id: string, number: number, topic: string | null) => ({
  id,
  number,
  kind: "first",
  written_at: "2026-12-03T10:00:00+03:00",
  title: "Örnek",
  frozen: true,
  pdf: null,
  printing: false,
  topic,
  headline: null,
});
const LIST = reportListReply.parse({
  made: "research",
  reports: [row(SHEET_ID, 2, "sirket-ozeti"), row(OLD_ID, 1, null)],
});
const view = (id: string, number: number, body: object) => ({
  id,
  scope: "brain",
  scope_key: "",
  edition: 1,
  room: false,
  frozen: true,
  written_at: "2026-12-03T10:00:00+03:00",
  written_by: "reporter",
  body,
  number,
  kind: "first",
});
const FACT = LOJISTIK.headline.claims[0] as string;
const replies: Replies = {
  ...signedIn,
  [`GET ${api}/reports`]: [200, LIST],
  [`GET ${api}/groups`]: [200, { groups: [] }],
  [`GET ${api}/reports/${SHEET_ID}`]: [200, { report: view(SHEET_ID, 2, LOJISTIK) }],
  [`GET ${api}/reports/${OLD_ID}`]: [200, { report: view(OLD_ID, 1, old) }],
  [`GET ${api}/reports?scope=brain&key=`]: [
    200,
    reportsReply.parse({ latest: view(SHEET_ID, 2, LOJISTIK), editions: [] }),
  ],
  [`GET ${api}/claims/${FACT}`]: [
    200,
    claimSheet.parse({
      claim: {
        id: FACT,
        kind: "fact",
        short: "Örnek bilgi",
        body: "Örnek gövde",
        state: "live",
        trust: "draft",
        section_code: "B",
        true_from: null,
        true_to: null,
        quote: null,
        passage: null,
        source: null,
        check_verdict: null,
        marks: 0,
      },
    }),
  ],
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.history.replaceState({}, "", "/");
});

describe("a report whose body is a sheet", () => {
  it("opens the sheet on its own page, and a chip opens its fact", async () => {
    const server = open(`/brains/${SLUG}/reports/${SHEET_ID}`, replies);
    const article = await screen.findByRole("article", { name: "Rapor R-0002" });
    expect(within(article).getByRole("heading", { level: 2 }).textContent).toContain("4 depoyla");
    expect(within(article).getByText("Bizim görüşümüz")).toBeTruthy();
    await server.user.click(
      within(article).getAllByRole("button", { name: "Kaynak 1" })[0] as HTMLElement,
    );
    await waitFor(() =>
      expect(server.calls.some((c) => c.call.includes(`/claims/${FACT}`))).toBe(true),
    );
  });

  it("an old body keeps the old page", async () => {
    open(`/brains/${SLUG}/reports/${OLD_ID}`, replies);
    expect(await screen.findByText(/Örnek eski biçim/)).toBeTruthy();
    expect(screen.queryByRole("article", { name: /^Rapor R-/ })).toBeNull();
    expect(screen.getByRole("region", { name: "Öne çıkanlar" })).toBeTruthy();
  });

  it("opens the sheet in the report window from Raporlar", async () => {
    const { user } = open(`/brains/${SLUG}/reports`, replies);
    const list = await screen.findByRole("list", { name: "Raporlar" });
    const link = within(list).getAllByRole("link")[0] as HTMLElement;
    link.focus();
    await user.keyboard("{Enter}");
    const win = await screen.findByRole("region", { name: /R-0002 · İlk araştırma raporu/ });
    expect(await within(win).findByRole("article", { name: "Rapor R-0002" })).toBeTruthy();
  });

  it("the group and thing pages show a sheet too", async () => {
    open(`/brains/${SLUG}/reports/group/tur0`, {
      ...replies,
      [`GET ${api}/reports?scope=group&key=tur0`]: [
        200,
        reportsReply.parse({
          latest: {
            ...view(SHEET_ID, 2, LOJISTIK),
            scope: "group",
            scope_key: "tur0",
            number: null,
            kind: null,
          },
          editions: [],
        }),
      ],
    });
    expect(await screen.findByRole("article", { name: "Rapor" })).toBeTruthy();
  });
});
