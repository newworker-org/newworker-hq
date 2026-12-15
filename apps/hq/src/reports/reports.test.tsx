// The report page: three scopes, sections only when they have lines, Bilmediklerimiz, the source squares that read
// nothing, the editions, asking once, the refusals, and the tab. fetch is answered from a table of invented replies.

import { claimSheet, groupsReply, reportListReply, reportsReply, thingSheet } from "@hq/contracts";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sampleMap } from "../map/sample.js";
import * as sample from "../test/fixtures.js";
import { later, open, type Replies, signedIn } from "../test/open.js";

const SLUG = "ornek-danismanlik";
const api = `/api/brains/${SLUG}`;
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const THING = uuid(7001);
const REPORT = uuid(8001);
const OLDER = uuid(8002);
const TASK = uuid(8999);

const line = (text: string, n = 1) => ({
  text,
  claims: Array.from({ length: n }, (_, i) => uuid(5000 + i)),
});
const body = (more: object = {}) => ({
  lead: line("Örnek Kimya ana müşterimizdir ve sözleşmesi bu yıl yenilenecek.", 2),
  notable: [line("Örnek Kimya ikinci fabrikasını açtı.", 7)],
  people: [],
  changed: [line("Yeni bir sözleşme taslağı geldi.")],
  gaps: [line("Yenileme tarihi kesin değil.")],
  next: [line("Sözleşme toplantısını ayarlayın.")],
  ...more,
});
const view = (id: string, edition: number, more: object = {}, scope = "group", key = "tur0") => ({
  id,
  scope,
  scope_key: key,
  edition,
  room: false,
  frozen: true,
  written_at: "2026-12-03T10:00:00+03:00",
  written_by: "reporter",
  body: body(),
  ...more,
});
const reportsOf = (latest: ReturnType<typeof view> | null, editions?: object[]) =>
  reportsReply.parse({
    latest,
    editions:
      editions ??
      (latest === null
        ? []
        : [
            { ...latest, body: undefined },
            { ...latest, id: OLDER, edition: latest.edition - 1, body: undefined },
          ].filter((e) => e.edition >= 1)),
  });
// In tests the Map is the invented sample (api/queries.ts): its holes are the ones the page shows.
const holeIn = (code: string) => sampleMap.holes.find((h) => h.section_code === code)?.label ?? "";
const AREA = sampleMap.holes[0]?.section_code ?? "";
const OTHER = sampleMap.holes.find((h) => h.section_code !== AREA)?.section_code ?? "";
const groups = groupsReply.parse({
  groups: Array.from({ length: 10 }, (_, i) => ({
    key: `tur${i}`,
    label: `Örnek tür ${i}`,
    plural: `Örnek türler ${i}`,
    area: i === 0 ? AREA : OTHER,
    source: "core",
    things: 3 + i,
    claims: 40 + i,
  })),
});
const sheet = (more: object = {}) =>
  thingSheet.parse({
    thing: {
      id: THING,
      name: "Örnek Kimya",
      type_key: "tur0",
      type_label: "Şirket",
      section_code: "B",
      kind: "company",
    },
    claims: [],
    ties: [],
    open_questions: [{ question_code: "q9", label: "Örnek soru dokuz mu?" }],
    report: null,
    ...more,
  });

/** Raporlar: three whole-Brain reports, newest first. */
const LIST = reportListReply.parse({
  made: "research",
  reports: [
    {
      id: REPORT,
      number: 3,
      kind: "first",
      written_at: "2026-12-03T10:00:00+03:00",
      title: "Örnek Kimya ana müşterimizdir.",
      frozen: true,
      pdf: null,
      printing: false,
      topic: null,
      headline: null,
    },
    {
      id: uuid(8003),
      number: 2,
      kind: "our_view",
      written_at: "2026-12-02T10:00:00+03:00",
      title: "",
      frozen: true,
      pdf: null,
      printing: false,
      topic: null,
      headline: null,
    },
    {
      id: uuid(8004),
      number: 1,
      kind: "guest",
      written_at: "2026-12-01T10:00:00+03:00",
      title: "Örnek misafir özeti",
      frozen: true,
      pdf: null,
      printing: false,
      topic: null,
      headline: null,
    },
  ],
});

const base: Replies = {
  ...signedIn,
  [`GET ${api}/groups`]: [200, groups],

  [`GET ${api}/reports?scope=group&key=tur0`]: [200, reportsOf(view(REPORT, 2))],
  [`GET ${api}/reports`]: [200, LIST],
  [`GET ${api}/reports/${REPORT}`]: [
    200,
    { report: view(REPORT, 2, { number: 3, kind: "first" }, "brain", "") },
  ],
  [`GET ${api}/reports?scope=thing&key=${THING}`]: [
    200,
    reportsOf(view(REPORT, 1, {}, "thing", THING)),
  ],
  [`GET ${api}/things/${THING}`]: [200, sheet()],
  [`GET ${api}/reports/${OLDER}`]: [
    200,
    { report: view(OLDER, 1, { body: body({ lead: line("Eski baskının ilk cümlesi.") }) }) },
  ],
  [`POST ${api}/reports`]: [202, { task_id: TASK }],
};
/** How many watchers of the Map would read it: the ones that are not switched off. */
const asking = (queries: ReturnType<typeof open>["queries"]) =>
  (queries.getQueryCache().find({ queryKey: ["brains", SLUG, "map"] })?.observers ?? []).filter(
    (o) => o.options.enabled !== false,
  ).length;
const claimCalls = (calls: { call: string }[]) => calls.filter((c) => c.call.includes("/claims/"));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.history.replaceState({}, "", "/");
});

describe("the three pages", () => {
  it("Raporlar: one card a report, newest first; a card opens its window with its kind; Esc closes it and the focus goes back", async () => {
    const { user } = open(`/brains/${SLUG}/reports`, base);
    const list = await screen.findByRole("list", { name: "Raporlar" });
    const cards = within(list).getAllByRole("article");
    expect(cards.map((c) => c.getAttribute("aria-label"))).toEqual([
      "R-0003 Örnek Kimya ana müşterimizdir.",
      "R-0002 Bizim görüşümüz",
      "R-0001 Örnek misafir özeti",
    ]);
    expect(within(cards[0] as HTMLElement).getByText("03.12.2026")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Rapor hazırla" })).toBeTruthy();
    const link = within(cards[0] as HTMLElement).getAllByRole("link")[0] as HTMLElement;
    expect(link.getAttribute("href")).toBe(`/brains/${SLUG}/reports/${REPORT}`);
    link.focus();
    await user.keyboard("{Enter}");
    const win = await screen.findByRole("region", { name: /R-0003 · İlk araştırma raporu/ });
    expect(await within(win).findByText("03.12.2026")).toBeTruthy();
    expect(within(win).getByText(/ana müşterimizdir/)).toBeTruthy();
    for (const name of [
      "Öne çıkanlar",
      "Ne değişti",
      "Sıradaki adımlar",
      "Bilmediklerimiz",
      "Gruplar",
    ]) {
      expect(within(win).getByRole("region", { name })).toBeTruthy();
    }
    // The older group pages open from inside the report.
    expect(
      within(within(win).getByRole("region", { name: "Gruplar" }))
        .getAllByRole("link")[0]
        ?.getAttribute("href"),
    ).toBe(`/brains/${SLUG}/reports/group/tur0`);
    expect(within(win).getByRole("link", { name: "Tam sayfa" }).getAttribute("href")).toBe(
      `/brains/${SLUG}/reports/${REPORT}`,
    );
    // The page behind is as it was.
    expect(screen.getByRole("list", { name: "Raporlar" })).toBe(list);
    await waitFor(() => expect(win.contains(document.activeElement)).toBe(true));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("region", { name: /R-0003 ·/ })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(link));
    expect(screen.getByRole("list", { name: "Raporlar" })).toBe(list);
  });

  it("Raporlar in Onlar: only what the service gives a customer; an open window of ours asks again as Onlar", async () => {
    const theirs = (init?: RequestInit) => new Headers(init?.headers).get("x-hq-view") === "member";
    const OURS = uuid(8003);
    const THEIR_LIST = reportListReply.parse({
      made: "research",
      reports: [
        { ...LIST.reports[0], number: 2, title: "" },
        { ...LIST.reports[2], number: 1 },
      ],
    });
    const json = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      });
    const { user } = open(`/brains/${SLUG}/reports`, {
      ...base,
      [`GET /api/brains/${SLUG}`]: [
        200,
        { ...sample.brain, brain: { ...sample.brain.brain, phase: "P3" } },
      ],
      [`GET ${api}/reports`]: (init) => json(200, theirs(init) ? THEIR_LIST : LIST),
      [`GET ${api}/reports/${OURS}`]: (init) =>
        theirs(init)
          ? json(404, { error: "not_found" })
          : json(200, {
              report: view(
                OURS,
                1,
                {
                  number: 2,
                  kind: "our_view",
                  body: body({ lead: line("Örnek yalnız bizim görüşümüz.") }),
                },
                "brain",
                "",
              ),
            }),
      [`GET ${api}/reports/${REPORT}`]: (init) =>
        json(200, {
          report: view(
            REPORT,
            2,
            theirs(init)
              ? { number: 2, kind: "first", body: body({ lead: line("—") }) }
              : { number: 3, kind: "first" },
            "brain",
            "",
          ),
        }),
    });
    // The service is told "Onlar" by the page's address, which the memory router does not set.
    window.history.pushState({}, "", `/brains/${SLUG}/reports`);
    const list = await screen.findByRole("list", { name: "Raporlar" });
    // Ours, opened in Biz.
    await user.click(within(list).getAllByRole("link")[1] as HTMLElement);
    const win = await screen.findByRole("region", { name: /R-0002 · Bizim görüşümüz/ });
    expect(await within(win).findByText(/yalnız bizim görüşümüz/)).toBeTruthy();
    expect(within(win).getByRole("region", { name: "Gruplar" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Onlar" }));
    await waitFor(() => expect(screen.queryByText(/yalnız bizim görüşümüz/)).toBeNull());
    expect(screen.queryByRole("region", { name: "Gruplar" })).toBeNull();
    await waitFor(() =>
      expect(
        within(screen.getByRole("list", { name: "Raporlar" }))
          .getAllByRole("article")
          .map((c) => c.getAttribute("aria-label")),
      ).toEqual(["R-0002 İlk araştırma raporu", "R-0001 Örnek misafir özeti"]),
    );
    expect(screen.queryByText("Bizim görüşümüz")).toBeNull();
    expect(screen.queryByRole("button", { name: "Rapor hazırla" })).toBeNull();
    expect(screen.getByRole("link", { name: "Raporlar 2" })).toBeTruthy();

    // Their first report: the lead the service hid is not drawn, and there are no groups.
    await user.click(
      within(screen.getByRole("list", { name: "Raporlar" })).getAllByRole("link")[0] as HTMLElement,
    );
    const first = await screen.findByRole("region", { name: /R-0002 · İlk araştırma raporu/ });
    expect(await within(first).findByText("03.12.2026")).toBeTruthy();
    expect(within(first).queryByText("—")).toBeNull();
    expect(within(first).queryByRole("region", { name: "Gruplar" })).toBeNull();
  });

  it("Shift+R on Raporlar asks for a report", async () => {
    const server = open(`/brains/${SLUG}/reports`, base);
    await screen.findByRole("list", { name: "Raporlar" });
    fireEvent.keyDown(document.body, { key: "R", shiftKey: true });
    await waitFor(() => expect(server.count(`POST ${api}/reports`)).toBe(1));
  });

  it("an old ?baski= link opens that report's own page", async () => {
    open(`/brains/${SLUG}/reports?baski=${OLDER}`, base);
    expect(await screen.findByText(/Eski baskının ilk cümlesi/)).toBeTruthy();
  });

  it("PDF on a card: the file under its number, and a word while it is not printed yet", async () => {
    const PDF = `/brains/${SLUG}/reports/${REPORT}/pdf`;
    let printed = false;
    const made = vi.fn(() => "blob:ornek");
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: made, revokeObjectURL: () => {} }));
    const server = open(`/brains/${SLUG}/reports`, {
      ...base,
      [`GET ${api}/reports`]: [
        200,
        {
          ...LIST,
          reports: LIST.reports.map((r, i) => ({
            ...r,
            pdf: i === 0 ? PDF : null,
            printing: i === 1,
          })),
        },
      ],
      [`GET /api${PDF}`]: () =>
        printed
          ? new Response("%PDF-", { status: 200, headers: { "content-type": "application/pdf" } })
          : new Response(JSON.stringify({ error: "not_ready" }), { status: 409 }),
    });
    const list = await screen.findByRole("list", { name: "Raporlar" });
    const cards = within(list).getAllByRole("article");
    // Only a report with a file has the mark; one being printed says so, in words and not as a button.
    expect(within(cards[1] as HTMLElement).queryByRole("button", { name: "PDF" })).toBeNull();
    expect(within(cards[1] as HTMLElement).getByText("PDF hazırlanıyor")).toBeTruthy();
    expect(within(cards[2] as HTMLElement).queryByText(/PDF/)).toBeNull();
    fireEvent.click(within(cards[0] as HTMLElement).getByRole("button", { name: "PDF" }));
    expect(await screen.findByText("PDF hazırlanıyor. Birazdan yeniden deneyin.")).toBeTruthy();
    // No window opened: the mark is not the card.
    expect(screen.queryByRole("region", { name: /R-0003 ·/ })).toBeNull();
    printed = true;
    fireEvent.click(within(cards[0] as HTMLElement).getByRole("button", { name: "PDF" }));
    await waitFor(() => expect(made).toHaveBeenCalledTimes(1));
    expect(server.count(`GET /api${PDF}`)).toBe(2);
  });

  it("Raporlar with none: one sentence and the one action", async () => {
    open(`/brains/${SLUG}/reports`, {
      ...base,
      [`GET ${api}/reports`]: [200, { made: "files", reports: [] }],
    });
    expect(await screen.findByText("Bu Beyinde henüz rapor yok.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Rapor hazırla" })).toBeTruthy();
  });

  it("G then R goes to the Raporlar of the Brain on screen", async () => {
    open(`/brains/${SLUG}`, base);
    await screen.findByRole("link", { name: /^Raporlar/ });
    fireEvent.keyDown(document.body, { key: "g" });
    fireEvent.keyDown(document.body, { key: "r" });
    expect(await screen.findByRole("list", { name: "Raporlar" })).toBeTruthy();
  });

  it("a group: its own head, and the holes of its area only", async () => {
    open(`/brains/${SLUG}/reports/group/tur0`, base);
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe(
      "Rapor · Örnek türler 0",
    );
    expect(await screen.findByText(holeIn(AREA))).toBeTruthy();
    expect(screen.queryByText(holeIn(OTHER))).toBeNull();
    expect(screen.queryByRole("region", { name: "Gruplar" })).toBeNull();
  });

  it("a thing: its name, and the open questions of its sheet", async () => {
    const server = open(`/brains/${SLUG}/reports/thing/${THING}`, base);
    await waitFor(() =>
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Rapor · Örnek Kimya"),
    );
    expect(await screen.findByText("Örnek soru dokuz mu?")).toBeTruthy();
    // Its questions come from the sheet: the page does not watch the Map (the frame's counts may).
    const onThing = asking(server.queries);
    cleanup();
    const group = open(`/brains/${SLUG}/reports/group/tur0`, base);
    expect(await screen.findByText(holeIn(AREA))).toBeTruthy();
    expect(asking(group.queries) - onThing).toBe(1);
  });

  it("Bilmediklerimiz: the first seven questions, then Tümü; one label in two places is listed twice", async () => {
    // One report's own page shows every question of the Brain.
    const { user } = open(`/brains/${SLUG}/reports/${REPORT}`, base);
    const unknowns = within(await screen.findByRole("region", { name: "Bilmediklerimiz" }));
    await unknowns.findByText(holeIn(AREA));
    const all = sampleMap.holes.length;
    expect(all).toBeGreaterThan(7);
    expect(unknowns.getAllByRole("listitem")).toHaveLength(1 + 7);
    await user.click(unknowns.getByRole("button", { name: `Tümü (${all})` }));
    expect(unknowns.getAllByRole("listitem")).toHaveLength(1 + all);
    cleanup();
    open(`/brains/${SLUG}/reports/thing/${THING}`, {
      ...base,
      [`GET ${api}/things/${THING}`]: [
        200,
        sheet({
          open_questions: [
            { question_code: "q1", label: "Örnek aynı soru mu?" },
            { question_code: "q2", label: "Örnek aynı soru mu?" },
          ],
        }),
      ],
    });
    expect(await screen.findAllByText("Örnek aynı soru mu?")).toHaveLength(2);
  });

  it("Bilmediklerimiz is drawn with its sentence when there is nothing, and the empty page offers Rapor hazırla", async () => {
    open(`/brains/${SLUG}/reports/thing/${THING}`, {
      ...base,
      [`GET ${api}/things/${THING}`]: [200, sheet({ open_questions: [] })],
      [`GET ${api}/reports?scope=thing&key=${THING}`]: [200, reportsOf(null)],
    });
    expect(await screen.findByText("Bu konuda henüz rapor yok.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Rapor hazırla" })).toBeTruthy();
    expect(await screen.findByText("Şu an açık bir soru yok.")).toBeTruthy();
  });
});

describe("the sources of a line", () => {
  it("five squares and +N; a press opens the fact; a line of 2000 facts reads no fact until pressed", async () => {
    const long = view(REPORT, 2, {
      body: body({ notable: [line("Çok kaynaklı bir cümle.", 2000)] }),
    });
    const fact = uuid(5000);
    const server = open(`/brains/${SLUG}/reports/group/tur0`, {
      ...base,
      [`GET ${api}/reports?scope=group&key=tur0`]: [200, reportsOf(long)],
      [`GET ${api}/claims/${fact}`]: [
        200,
        claimSheet.parse({
          claim: {
            id: fact,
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
    });
    const notable = within(await screen.findByRole("region", { name: "Öne çıkanlar" }));
    expect(notable.getAllByRole("button", { name: /^Kaynak bilgi \d$/ })).toHaveLength(5);
    expect(notable.getByRole("button", { name: "Diğer 1995 kaynak bilgi" }).textContent).toBe(
      "+1995",
    );
    expect(claimCalls(server.calls)).toHaveLength(0);
    // The square turns paper when its whole 16 px button is under the pointer or has the focus.
    const square = notable.getByRole("button", { name: "Kaynak bilgi 1" });
    expect(square.classList.contains("group")).toBe(true);
    const mark = square.querySelector("i")?.classList;
    expect(mark?.contains("group-hover:bg-paper")).toBe(true);
    expect(mark?.contains("group-focus-visible:bg-paper")).toBe(true);
    await server.user.click(notable.getByRole("button", { name: "Kaynak bilgi 1" }));
    await waitFor(() => expect(claimCalls(server.calls).length).toBeGreaterThan(0));
  });
});

describe("the editions", () => {
  it("1,000 editions: five rows, then fifty after Tümü; ?baski= shows the banner and the older body", async () => {
    const editions = Array.from({ length: 1000 }, (_, i) => ({
      id: uuid(20000 + i),
      edition: 1000 - i,
      room: i === 3,
      frozen: true,
      written_at: "2026-12-03T10:00:00+03:00",
      written_by: "reporter",
    }));
    const latest = view(editions[0]?.id ?? REPORT, 1000);
    const { user } = open(`/brains/${SLUG}/reports/group/tur0`, {
      ...base,
      [`GET ${api}/reports?scope=group&key=tur0`]: [200, reportsOf(latest, editions)],
    });
    const list = within(await screen.findByRole("region", { name: "Baskılar" }));
    expect(list.getByText("1.000 baskı")).toBeTruthy();
    expect(list.getAllByRole("listitem")).toHaveLength(5);
    expect(list.getByText("Paylaşım baskısı")).toBeTruthy();
    expect(list.getByText("Gösterilen")).toBeTruthy();
    await user.click(list.getByRole("button", { name: "Tümü (1.000)" }));
    expect(list.getAllByRole("listitem")).toHaveLength(50);
  });

  it("choosing an edition keeps the open list and the writing mark", async () => {
    const editions = Array.from({ length: 20 }, (_, i) => ({
      id: uuid(30000 + i),
      edition: 20 - i,
      room: false,
      frozen: true,
      written_at: "2026-12-03T10:00:00+03:00",
      written_by: "reporter",
    }));
    const tenth = editions[9]?.id ?? "";
    const { user } = open(`/brains/${SLUG}/reports/group/tur0`, {
      ...base,
      [`GET ${api}/reports?scope=group&key=tur0`]: [
        200,
        reportsOf(view(editions[0]?.id ?? REPORT, 20), editions),
      ],
      [`GET ${api}/reports/${tenth}`]: [200, { report: view(tenth, 11) }],
    });
    await user.click(await screen.findByRole("button", { name: "Yeniden yaz" }));
    expect(await screen.findByText("Raporcu yazıyor.")).toBeTruthy();
    const list = within(screen.getByRole("region", { name: "Baskılar" }));
    await user.click(list.getByRole("button", { name: "Tümü (20)" }));
    await user.click(list.getByRole("link", { name: "11. baskı · 3 Ara" }));
    expect(await screen.findByText("Bu eski bir baskı. En yenisi: 20. baskı.")).toBeTruthy();
    const after = within(screen.getByRole("region", { name: "Baskılar" }));
    expect(after.getAllByRole("listitem")).toHaveLength(20);
    expect(after.getByText("Gösterilen")).toBeTruthy();
    expect(screen.getByText("Raporcu yazıyor.")).toBeTruthy();
  });

  it.each([
    ["the newest edition's own id", REPORT, 2],
    ["a room edition newer than the newest", uuid(8500), 3],
  ])("?baski= with %s shows no old-edition banner", async (_, id, edition) => {
    open(`/brains/${SLUG}/reports/group/tur0?baski=${id}`, {
      ...base,
      [`GET ${api}/reports/${id}`]: [200, { report: view(id, edition, { room: id !== REPORT }) }],
    });
    expect(await screen.findByText(`${edition}. baskı · 3 Ara · Raporcu`)).toBeTruthy();
    expect(screen.queryByText(/Bu eski bir baskı/)).toBeNull();
  });

  it("an older edition: the banner, its own lead and the way back", async () => {
    open(`/brains/${SLUG}/reports/group/tur0?baski=${OLDER}`, base);
    expect(await screen.findByText("Bu eski bir baskı. En yenisi: 2. baskı.")).toBeTruthy();
    expect(screen.getByText(/Eski baskının ilk cümlesi/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "En yenisini aç" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Yeniden yaz" })).toBeTruthy();
  });
});

describe("an edition of another page", () => {
  const OTHER_THING = uuid(7002);
  it.each([
    ["the whole Brain's edition", view(OLDER, 1)],
    ["another thing's edition", view(OLDER, 1, {}, "thing", OTHER_THING)],
    ["a drop summary", view(OLDER, 1, {}, "batch", uuid(9001))],
    ["another group's edition", view(OLDER, 1, {}, "group", "tur1")],
  ])("%s on a thing page is the sheets' not-found sentence", async (_, report) => {
    open(`/brains/${SLUG}/reports/thing/${THING}?baski=${OLDER}`, {
      ...base,
      [`GET ${api}/reports/${OLDER}`]: [200, { report }],
    });
    expect(
      await screen.findByText("Bu sayfa bulunamadı. Silinmiş ya da görmeye izniniz olmayabilir."),
    ).toBeTruthy();
    expect(screen.queryByText(/ana müşterimizdir/)).toBeNull();
  });

  it("a group page refuses another group's edition, and keeps its own", async () => {
    open(`/brains/${SLUG}/reports/group/tur0?baski=${OLDER}`, {
      ...base,
      [`GET ${api}/reports/${OLDER}`]: [200, { report: view(OLDER, 1, {}, "group", "tur1") }],
    });
    expect(await screen.findByText(/Bu sayfa bulunamadı/)).toBeTruthy();
    cleanup();
    open(`/brains/${SLUG}/reports/group/tur0?baski=${OLDER}`, {
      ...base,
      [`GET ${api}/reports/${OLDER}`]: [200, { report: view(OLDER, 1, {}, "group", "tur0") }],
    });
    expect(await screen.findByText(/ana müşterimizdir/)).toBeTruthy();
    expect(screen.queryByText(/Bu sayfa bulunamadı/)).toBeNull();
  });
});

describe("asking for a new edition", () => {
  it("two presses send one POST; the live mark shows; a newer edition replaces the page", async () => {
    let calls = 0;
    const server = open(`/brains/${SLUG}/reports/group/tur0`, {
      ...base,
      [`GET ${api}/reports?scope=group&key=tur0`]: () => {
        calls += 1;
        const latest =
          calls > 2
            ? view(uuid(8100), 3, { body: body({ lead: line("Üçüncü baskının cümlesi.") }) })
            : view(REPORT, 2);
        return new Response(JSON.stringify(reportsOf(latest)), { status: 200 });
      },
    });
    const button = await screen.findByRole("button", { name: "Yeniden yaz" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(await screen.findByText("Raporcu yazıyor.")).toBeTruthy();
    expect(server.count(`POST ${api}/reports`)).toBe(1);
    // The poll itself brings the third edition, 3 s later: nothing is asked again by hand.
    expect(await screen.findByText(/Üçüncü baskının cümlesi/, {}, { timeout: 8000 })).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("Raporcu yazıyor.")).toBeNull());
    expect(document.activeElement?.tagName).toBe("H1");
  }, 15000);

  it("a press that comes after the POST is answered but before the page redrew sends nothing", async () => {
    const post = later();
    const server = open(`/brains/${SLUG}/reports/group/tur0`, {
      ...base,
      [`POST ${api}/reports`]: post.reply,
    });
    const button = await screen.findByRole("button", { name: "Yeniden yaz" });
    fireEvent.click(button);
    await waitFor(() => expect(server.count(`POST ${api}/reports`)).toBe(1));
    post.answer(202, { task_id: TASK });
    // Only microtasks: the answer is read and the request ends, but React has not drawn the mark yet.
    for (let i = 0; i < 200; i += 1) await Promise.resolve();
    expect(screen.queryByText("Raporcu yazıyor.")).toBeNull();
    fireEvent.click(button);
    expect(await screen.findByText("Raporcu yazıyor.")).toBeTruthy();
    expect(server.count(`POST ${api}/reports`)).toBe(1);
  });

  it("the poll asks every 3 s while the writer is at work, and stops on leaving the page", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const asks = `GET ${api}/reports?scope=group&key=tur0`;
    const server = open(`/brains/${SLUG}/reports/group/tur0`, base);
    fireEvent.click(await screen.findByRole("button", { name: "Yeniden yaz" }));
    expect(await screen.findByText("Raporcu yazıyor.")).toBeTruthy();
    await waitFor(() => expect(server.count(asks)).toBe(2));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(server.count(asks)).toBe(3);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(server.count(asks)).toBe(4);
    cleanup();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(server.count(asks)).toBe(4);
  });

  it("the poll stops after the give-up", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const asks = `GET ${api}/reports?scope=group&key=tur0`;
    const server = open(`/brains/${SLUG}/reports/group/tur0`, base);
    fireEvent.click(await screen.findByRole("button", { name: "Yeniden yaz" }));
    expect(await screen.findByText("Raporcu yazıyor.")).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_200_000);
    });
    expect(await screen.findByText(/Yeni baskı gelmedi/)).toBeTruthy();
    const after = server.count(asks);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(server.count(asks)).toBe(after);
  });

  it("Shift+R on the empty page asks for the first edition", async () => {
    const server = open(`/brains/${SLUG}/reports/group/tur0`, {
      ...base,
      [`GET ${api}/reports?scope=group&key=tur0`]: [200, reportsOf(null)],
    });
    await screen.findByRole("button", { name: "Rapor hazırla" });
    fireEvent.keyDown(document.body, { key: "R", shiftKey: true });
    await waitFor(() => expect(server.count(`POST ${api}/reports`)).toBe(1));
    expect(await screen.findByText("Raporcu yazıyor.")).toBeTruthy();
  });

  it("after 1,200 s with no newer edition: the sentence, and the button again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    open(`/brains/${SLUG}/reports/group/tur0`, base);
    fireEvent.click(await screen.findByRole("button", { name: "Yeniden yaz" }));
    expect(await screen.findByText("Raporcu yazıyor.")).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_200_000);
    });
    expect(
      await screen.findByText("Yeni baskı gelmedi. Biraz sonra yeniden deneyin."),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Yeniden yaz" })).toBeTruthy();
  });

  it.each([
    [429, "budget_reached", "Aylık sınır doldu; rapor şimdi yazılamaz."],
    [409, "brain_archived", "Bu Beyin arşivde."],
    [404, "not_found", "Bu sayfa bulunamadı. Silinmiş ya da görmeye izniniz olmayabilir."],
    [500, "server_error", "Rapor şimdi istenemedi. Biraz sonra yeniden deneyin."],
  ])("a %s answer says its own sentence", async (status, code, said) => {
    open(`/brains/${SLUG}/reports/group/tur0`, {
      ...base,
      [`POST ${api}/reports`]: [status, { error: code }],
    });
    fireEvent.click(await screen.findByRole("button", { name: "Yeniden yaz" }));
    expect(await screen.findByText(said)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Yeniden yaz" })).toBeTruthy();
  });

  it("a 404 is the sheets' own sentence, and u runs the main action", async () => {
    const server = open(`/brains/${SLUG}/reports/group/tur0`, base);
    await screen.findByRole("button", { name: "Yeniden yaz" });
    fireEvent.keyDown(document.body, { key: "u" });
    await waitFor(() => expect(server.count(`POST ${api}/reports`)).toBe(1));
    cleanup();
    open(`/brains/${SLUG}/reports/group/tur0`, {
      ...base,
      [`GET ${api}/reports?scope=group&key=tur0`]: [404, { error: "not_found" }],
    });
    expect(await screen.findByText(/Bu sayfa bulunamadı/)).toBeTruthy();
  });
});

describe("the way in", () => {
  it("the tab Raporlar stands after Harita in every Brain, ours too", async () => {
    open(`/brains/${SLUG}`, base);
    // It shows its count once the list has come.
    const tab = await screen.findByRole("link", { name: "Raporlar 3" });
    expect(tab.getAttribute("href")).toBe(`/brains/${SLUG}/reports`);
    cleanup();
    open(`/brains/${SLUG}/reports/group/tur0`, base);
    const brainTab = await screen.findByRole("link", { name: /^Raporlar/ });
    expect(brainTab.getAttribute("aria-current")).toBe("page");
  });
});
