// The compare view of a clash: the new bilgi beside the old, with the files and their dates.
// fetch answers with invented replies (Örnek names), each parsed through the contract's shapes.

import { claimSheet, clashGroupReply, queueLine, queueReply, recordSheet } from "@hq/contracts";
import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeQueryClient } from "../api/queries.js";
import { PanelProvider } from "../shell/panel.js";
import { answerWith, later, open as openApp, type Replies, signedIn } from "../test/open.js";
import { ADDRESS, onUpload } from "../test/upload.js";
import { Compare, newestOf } from "./Compare.js";
import { HOLD, resetHolds } from "./hold.js";

/** The upload review list shows the same lines, forms and holds the old Bekleyen page did. */
const open = (address: string, replies: Replies) => openApp(address, onUpload(replies));

const guid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const LOJ = { slug: "ornek-lojistik", name: "Örnek Lojistik" };
const at = (n: number) =>
  new Date(Date.UTC(2026, 11, 6, 12, 0, 0) - n * 60_000).toISOString().replace(/\.\d+Z$/, "Z");
const G = guid(900);
const OLD = { id: guid(801), title: "Örnek Açıklama 0001" };
const NEW = { id: guid(802), title: "Örnek Duyuru 6" };
const base = "GET /api/brains/ornek-lojistik";

const line = (n: number, rest: object = {}) =>
  queueLine.parse({
    id: guid(1000 + n),
    kind: "clash",
    title: `Örnek çelişki ${n}`,
    state: "open",
    created_at: at(n),
    brain: LOJ,
    points_at: { type: "claim", id: guid(5000 + n) },
    ...rest,
  });
const claim = (n: number, source: { id: string; title: string } | null = NEW, more = {}) =>
  claimSheet.parse({
    claim: {
      id: guid(5000 + n),
      kind: "fact",
      short: `Örnek bilgi ${n}`,
      body: `Örnek yeni söz ${n}.`,
      state: "proposed",
      trust: "draft",
      section_code: "B",
      true_from: "2026-03-05",
      true_to: null,
      quote: null,
      passage: null,
      source: source ? { ...source, kind: "file" } : null,
      check_verdict: null,
      marks: 0,
      ...more,
    },
  });
const record = (r: { id: string; title: string }, doc_date: string | null) =>
  recordSheet.parse({
    record: {
      ...r,
      kind: "file",
      state: "read",
      url: null,
      path: null,
      doc_date,
      claims: [],
      pages: [],
    },
  });
const files: Replies = {
  [`${base}/records/${OLD.id}`]: [200, record(OLD, "2026-01-10")],
  [`${base}/records/${NEW.id}`]: [200, record(NEW, null)],
};
const view = (n: number) => ({
  id: G,
  records: [OLD, NEW],
  state: "open",
  decision: null,
  open: n,
  created_at: at(0),
});
const FIRST = "GET /api/queue?state=open&limit=50";
const queue = (items: unknown[], more: Replies = {}): Replies => ({
  ...signedIn,
  [FIRST]: [200, queueReply.parse({ items, next: null, next_id: null })],
  ...files,
  ...more,
});

beforeEach(() => {
  HOLD.ms = 10_000;
  sessionStorage.clear();
});
afterEach(() => {
  resetHolds();
  sessionStorage.clear();
});

const sides = () => ({
  fresh: screen.getAllByRole("region", { name: "Yeni" }),
  old: screen.getAllByRole("region", { name: "Eski" }),
});

describe("a single clash with no group", () => {
  it("shows the new bilgi with its file and date, and says the old one cannot be shown", async () => {
    const one = line(1);
    const { user } = open(
      ADDRESS,
      queue([one], { [`${base}/claims/${guid(5001)}`]: [200, claim(1)] }),
    );
    await user.click(await screen.findByRole("button", { name: /Örnek çelişki 1/ }));
    const { fresh } = sides();
    expect(within(fresh[0] as HTMLElement).getByText("Örnek yeni söz 1.")).toBeTruthy();
    expect(within(fresh[0] as HTMLElement).getByText(/Örnek Duyuru 6 · /)).toBeTruthy();
    await waitFor(() => expect(within(fresh[0] as HTMLElement).getByText(/tarihsiz/)).toBeTruthy());
    expect(within(fresh[0] as HTMLElement).getByText(/05\.03\.2026 – bugüne kadar/)).toBeTruthy();
    expect(
      screen.getByText("Eski bilgi burada henüz gösterilemiyor; eski dosyayı açıp bakın."),
    ).toBeTruthy();
    // No old file is named, so the buttons keep the plain words.
    expect(screen.getByRole("button", { name: "Eskisi kalsın" })).toBeTruthy();
  });
});

describe("a clash group of one", () => {
  // Folding a group of one into a plain row was the old page's own rule; the upload list shows it as its group.
  const one = line(1, { group_id: G });
  const replies = (): Replies =>
    queue([one], {
      [`${base}/clash-groups/${G}`]: [200, clashGroupReply.parse({ group: view(1), items: [one] })],
      [`${base}/claims/${guid(5001)}`]: [200, claim(1)],
    });

  it("names both files with their dates, in the compare view and on the buttons", async () => {
    const { user } = open(ADDRESS, replies());
    // No group head and no "1 iş": the one clash is a row of its own.
    await user.click(await screen.findByRole("button", { name: /\d iş/ }));
    const { fresh, old } = sides();
    await waitFor(() =>
      expect(within(old[0] as HTMLElement).getByText(/10\.01\.2026/)).toBeTruthy(),
    );
    expect(within(old[0] as HTMLElement).getByText(/Örnek Açıklama 0001/)).toBeTruthy();
    expect(within(fresh[0] as HTMLElement).getByText(/tarihsiz/)).toBeTruthy();
    expect(
      within(old[0] as HTMLElement).getByRole("button", { name: "Eski dosyayı aç" }),
    ).toBeTruthy();
    expect(
      screen.getByText("Eski bilgi burada henüz gösterilemiyor; eski dosyayı açıp bakın."),
    ).toBeTruthy();
    const choices = within(screen.getByRole("group", { name: "Grup kararı" }));
    await waitFor(() =>
      expect(
        choices.getByRole("button", { name: "Eskisi kalsın: Örnek Açıklama 0001" }),
      ).toBeTruthy(),
    );
    expect(choices.getByRole("button", { name: "Yenisi geçsin: Örnek Duyuru 6" })).toBeTruthy();
    expect(choices.getByRole("button", { name: "İkisi de doğru" })).toBeTruthy();
  });
});

describe("a clash group of three", () => {
  const three = [1, 2, 3].map((n) => line(n, { group_id: G }));
  const reads = (source = NEW): Replies =>
    Object.fromEntries(
      [1, 2, 3].map((n) => [`${base}/claims/${guid(5000 + n)}`, [200, claim(n, source)] as const]),
    );
  const group = (more: Replies = {}): Replies =>
    queue(three, {
      [`${base}/clash-groups/${G}`]: [200, clashGroupReply.parse({ group: view(3), items: three })],
      ...reads(),
      ...more,
    });

  it("shows three example pairs, and its buttons wait until the examples are read", async () => {
    const slow = later();
    const { user } = open(ADDRESS, group({ [`${base}/claims/${guid(5002)}`]: slow.reply }));
    await user.click(await screen.findByRole("button", { name: /\d iş/ }));
    const choices = () => within(screen.getByRole("group", { name: "Grup kararı" }));
    await waitFor(() => expect(sides().fresh.length).toBeGreaterThanOrEqual(1));
    // One fact is still being read: nothing is decided blind.
    for (const b of choices().getAllByRole("button"))
      expect((b as HTMLButtonElement).disabled).toBe(true);
    slow.answer(200, claim(2));
    await waitFor(() => expect(sides().fresh.length).toBe(3));
    expect(sides().old.length).toBe(3);
    await waitFor(() =>
      expect(
        (choices().getByRole("button", { name: /Yenisi geçsin/ }) as HTMLButtonElement).disabled,
      ).toBe(false),
    );
  });

  it("keeps the plain words and says so when the new facts come from both files", async () => {
    const { user } = open(
      ADDRESS,
      group({ [`${base}/claims/${guid(5002)}`]: [200, claim(2, OLD)] }),
    );
    await user.click(await screen.findByRole("button", { name: /\d iş/ }));
    expect(await screen.findByText("Bu grupta yeni bilgi iki dosyadan da geliyor.")).toBeTruthy();
    const choices = within(screen.getByRole("group", { name: "Grup kararı" }));
    await waitFor(() =>
      expect(
        (choices.getByRole("button", { name: "Yenisi geçsin" }) as HTMLButtonElement).disabled,
      ).toBe(false),
    );
  });

  it("works with the plain words when a read failed", async () => {
    const { user } = open(ADDRESS, group({ [`${base}/claims/${guid(5002)}`]: [500, {}] }));
    await user.click(await screen.findByRole("button", { name: /\d iş/ }));
    const choices = within(screen.getByRole("group", { name: "Grup kararı" }));
    await waitFor(() =>
      expect((choices.getAllByRole("button")[0] as HTMLButtonElement).disabled).toBe(false),
    );
  });
});

describe("Compare with the older facts' ids", () => {
  const run = (older: string[]) => {
    const replies: Replies = {
      ...files,
      [`${base}/claims/${guid(5001)}`]: [200, claim(1)],
      [`${base}/claims/${guid(6001)}`]: [
        200,
        claim(0, OLD, {
          id: guid(6001),
          body: "Örnek eski söz.",
          true_from: "2025-01-02",
          true_to: "2026-03-04",
        }),
      ],
    };
    answerWith(replies);
    render(
      <QueryClientProvider client={makeQueryClient()}>
        <PanelProvider>
          <Compare
            slug="ornek-lojistik"
            newClaimId={guid(5001)}
            olderClaimIds={older}
            oldFile={OLD}
          />
        </PanelProvider>
      </QueryClientProvider>,
    );
  };

  it("shows the old body and its period beside the new", async () => {
    run([guid(6001)]);
    expect(await screen.findByText("Örnek eski söz.")).toBeTruthy();
    expect(screen.getByText(/02\.01\.2025 – 04\.03\.2026/)).toBeTruthy();
    expect(screen.getByText("Örnek yeni söz 1.")).toBeTruthy();
    expect(screen.queryByText(/henüz gösterilemiyor/)).toBeNull();
    expect(screen.queryByText(/eski bilgi daha/)).toBeNull();
  });

  it("draws Yeni and Eski without a frame: they stand inside the open line's own box", async () => {
    run([guid(6001)]);
    await screen.findByText("Örnek eski söz.");
    for (const side of [
      ...screen.getAllByRole("region", { name: "Yeni" }),
      ...screen.getAllByRole("region", { name: "Eski" }),
    ])
      expect(side.className).not.toMatch(/\bborder\b/);
  });

  it("three ids say +2 eski bilgi daha", async () => {
    run([guid(6001), guid(6002), guid(6003)]);
    expect(await screen.findByText("+2 eski bilgi daha")).toBeTruthy();
  });
});

describe("a clash line that carries its older facts", () => {
  it("shows the first older fact's words and how many more there are", async () => {
    const one = line(1, { other_claim_ids: [guid(6001), guid(6002), guid(6003)] });
    const { user } = open(
      ADDRESS,
      queue([one], {
        [`${base}/claims/${guid(5001)}`]: [200, claim(1)],
        [`${base}/claims/${guid(6001)}`]: [
          200,
          claim(0, OLD, { id: guid(6001), body: "Örnek eski söz." }),
        ],
      }),
    );
    await user.click(await screen.findByRole("button", { name: /Örnek çelişki 1/ }));
    expect(await screen.findByText("Örnek eski söz.")).toBeTruthy();
    expect(screen.getByText("+2 eski bilgi daha")).toBeTruthy();
  });
});

describe("one clash of two facts, whichever way round it was written", () => {
  // Fact 1 is in the older file, fact 2 in the newer one. Item 1 was written for fact 1 against fact 2 (the wrong
  // way round), item 2 for fact 2 against fact 1. Both are one clash, and the newer file is on the Yeni side.
  const lines = [
    line(1, { group_id: G, other_claim_ids: [guid(5002)] }),
    line(2, { group_id: G, other_claim_ids: [guid(5001)] }),
  ];
  const replies = (): Replies =>
    queue(lines, {
      [`${base}/records/${NEW.id}`]: [200, record(NEW, "2026-02-20")],
      [`${base}/clash-groups/${G}`]: [200, clashGroupReply.parse({ group: view(2), items: lines })],
      [`${base}/claims/${guid(5001)}`]: [200, claim(1, OLD)],
      [`${base}/claims/${guid(5002)}`]: [200, claim(2, NEW)],
    });

  it("shows it once, the newer file as Yeni", async () => {
    const { user } = open(ADDRESS, replies());
    await user.click(await screen.findByRole("button", { name: /\d iş/ }));
    await waitFor(() => expect(sides().fresh.length).toBe(1));
    expect(sides().old.length).toBe(1);
    expect(within(sides().fresh[0] as HTMLElement).getByText("Örnek yeni söz 2.")).toBeTruthy();
    expect(within(sides().old[0] as HTMLElement).getByText("Örnek yeni söz 1.")).toBeTruthy();
    const choices = within(screen.getByRole("group", { name: "Grup kararı" }));
    await waitFor(() =>
      expect(choices.getByRole("button", { name: "Yenisi geçsin: Örnek Duyuru 6" })).toBeTruthy(),
    );
  });
});

describe("a lone clash written the wrong way round", () => {
  // The line was written for fact 1 (in the older file) against fact 2 (in the newer one): the service decides by the
  // files' dates, so the screen puts fact 2 and its file on Yeni, and the buttons name the files that way.
  const one = line(1, { group_id: G, other_claim_ids: [guid(5002)] });
  const replies = (): Replies =>
    queue([one], {
      [`${base}/records/${NEW.id}`]: [200, record(NEW, "2026-02-20")],
      [`${base}/clash-groups/${G}`]: [200, clashGroupReply.parse({ group: view(1), items: [one] })],
      [`${base}/claims/${guid(5001)}`]: [200, claim(1, OLD)],
      [`${base}/claims/${guid(5002)}`]: [200, claim(2, NEW)],
    });

  it("puts the newer file's fact on Yeni, and Yenisi geçsin names the newer file", async () => {
    const { user } = open(ADDRESS, replies());
    await user.click(await screen.findByRole("button", { name: /\d iş/ }));
    await waitFor(() =>
      expect(within(sides().fresh[0] as HTMLElement).getByText("Örnek yeni söz 2.")).toBeTruthy(),
    );
    await waitFor(() =>
      expect(within(sides().old[0] as HTMLElement).getByText("Örnek yeni söz 1.")).toBeTruthy(),
    );
    const choices = within(screen.getByRole("group", { name: "Grup kararı" }));
    await waitFor(() =>
      expect(choices.getByRole("button", { name: "Yenisi geçsin: Örnek Duyuru 6" })).toBeTruthy(),
    );
    expect(
      choices.getByRole("button", { name: "Eskisi kalsın: Örnek Açıklama 0001" }),
    ).toBeTruthy();
  });
});

describe("newestOf: the service's rule for which fact is new", () => {
  const days: Record<string, string | null> = {
    a: "2025-01-10",
    b: "2026-03-02",
    c: "2025-06-01",
    d: null,
  };
  const dayOf = (id: string) => days[id] ?? null;
  it("the newest file among the own fact and all its older facts is new; the rest are old", () => {
    expect(newestOf("a", ["c", "b"], dayOf)).toEqual({ newId: "b", olderIds: ["a", "c"] });
    expect(newestOf("b", ["a", "c"], dayOf)).toEqual({ newId: "b", olderIds: ["a", "c"] });
  });
  it("a missing or equal date keeps the own way", () => {
    expect(newestOf("d", ["b"], dayOf)).toEqual({ newId: "d", olderIds: ["b"] });
    expect(newestOf("a", ["d"], dayOf)).toEqual({ newId: "a", olderIds: ["d"] });
    expect(newestOf("a", ["a2"], (id) => (id === "a2" ? "2025-01-10" : dayOf(id)))).toEqual({
      newId: "a",
      olderIds: ["a2"],
    });
  });
});
