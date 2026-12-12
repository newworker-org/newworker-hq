// Geçmiş (plan 4, task G.2): the log at the HQ and in a Brain, its head, its states, a job that folds its steps.

import type { HistoryEntry } from "@hq/contracts";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as sample from "../test/fixtures.js";
import { headingIs, OWN, open, type Replies, signedIn } from "../test/open.js";
import { readySet, TWELVE, undoneReply } from "../test/resection-fixtures.js";

const entry = (over: Partial<HistoryEntry>): HistoryEntry => ({
  id: "00000000-0000-0000-0000-0000000000e1",
  job: false,
  steps: 1,
  at: "2026-11-27T13:00:00.000Z",
  kind: "setting",
  act: "section",
  person: { id: "00000000-0000-0000-0000-000000000091", name: "Örnek Kurucu" },
  worker: null,
  target: "B",
  result: "ok",
  cost_usd: null,
  source: "brain_section",
  source_id: null,
  detail: {},
  brain: { slug: "ornek-sirket", name: "Örnek Şirket" },
  ...over,
});

const JOB = "00000000-0000-0000-0000-0000000000f1";
const job = entry({
  id: JOB,
  job: true,
  steps: 2,
  kind: "step",
  act: "read",
  person: null,
  worker: "reader",
  target: null,
  cost_usd: 0.42,
  source: "run_step",
  at: "2026-11-27T13:30:00.000Z",
});
const house = entry({
  id: "00000000-0000-0000-0000-0000000000e2",
  kind: "night",
  act: "copy",
  person: null,
  worker: null,
  target: null,
  brain: null,
  source: "brain",
  at: "2026-11-26T09:00:00.000Z",
});
const page = (entries: HistoryEntry[], total = entries.length) => ({
  entries,
  total,
  page: 1,
  per_page: 50,
  people: [{ id: "00000000-0000-0000-0000-000000000091", name: "Örnek Kurucu" }],
  workers: ["reader"],
});
const lines = () => Array.from(document.querySelectorAll("[data-history-line] [data-row]"));
const count = () => document.querySelector("[data-count]")?.textContent;

describe("Geçmiş", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 27, 15, 0, 0) });
  });

  it("at the HQ: every Brain and the house, newest first by day, with the Brain and the cost", async () => {
    open("/live", {
      ...signedIn,
      "GET /api/history?": [200, page([job, entry({}), house], 3)],
    });
    await headingIs("Geçmiş");
    await waitFor(() => expect(lines()).toHaveLength(3));
    expect(count()).toBe("1 - 3 / 3");
    expect(screen.getByRole("heading", { level: 2, name: "Bugün" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Dün" })).toBeTruthy();
    const first = lines()[0]?.textContent ?? "";
    expect(first).toContain("2 adım");
    expect(first).toContain("Örnek Şirket");
    expect(first).toContain("0,42 $");
    expect(lines()[1]?.textContent).toContain("B alanı değişti");
    expect(lines()[2]?.textContent).toContain("HQ");
  });

  it("money shows only to the roles that may see it", async () => {
    open("/live", {
      ...signedIn,
      "GET /api/me": [200, { ...sample.me, person: { ...sample.me.person, role: "guest" } }],
      "GET /api/history?": [200, page([{ ...job, cost_usd: null }])],
    });
    await waitFor(() => expect(lines()).toHaveLength(1));
    expect(document.body.textContent).not.toMatch(/\$/);
  });

  it("a job opens its steps in place, and Esc folds it", async () => {
    const { count: asked } = open("/live", {
      ...signedIn,
      "GET /api/history?": [200, page([job])],
      [`GET /api/brains/ornek-sirket/history/jobs/${JOB}`]: [
        200,
        {
          steps: [
            entry({
              id: "00000000-0000-0000-0000-0000000000a1",
              kind: "step",
              act: "read",
              worker: "reader",
              person: null,
              target: null,
            }),
            entry({
              id: "00000000-0000-0000-0000-0000000000a2",
              kind: "step",
              act: "wrote",
              worker: "reader",
              person: null,
              target: null,
            }),
          ],
        },
      ],
    });
    await waitFor(() => expect(lines()).toHaveLength(1));
    const row = lines()[0] as HTMLElement;
    fireEvent.click(row);
    await waitFor(() => expect(asked(`GET /api/brains/ornek-sirket/history/jobs/${JOB}`)).toBe(1));
    const opened = row.parentElement as HTMLElement;
    await waitFor(() => expect(within(opened).getAllByRole("listitem")).toHaveLength(2));
    fireEvent.keyDown(row, { key: "Escape" });
    await waitFor(() => expect(within(opened).queryAllByRole("listitem")).toHaveLength(0));
  });

  it("keeps the view in the address: a kind chip asks for that kind and goes with ×", async () => {
    const { count: asked, router } = open("/live?ne=setting", {
      ...signedIn,
      "GET /api/history?kinds=setting": [200, page([entry({})])],
      "GET /api/history?": [200, page([job, entry({})])],
    });
    await waitFor(() => expect(lines()).toHaveLength(1));
    expect(asked("GET /api/history?kinds=setting")).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByRole("button", { name: "Ayar süzgecini kaldır" }));
    await waitFor(() => expect(lines()).toHaveLength(2));
    expect(router.state.location.search).toEqual({});
  });

  it("pages: the count says where, and the next page is in the address", async () => {
    const { router } = open("/live", {
      ...signedIn,
      "GET /api/history?": [200, page([entry({})], 120)],
      "GET /api/history?page=2": [200, { ...page([entry({ target: "C" })], 120), page: 2 }],
    });
    await waitFor(() => expect(count()).toBe("1 - 50 / 120"));
    fireEvent.click(screen.getByRole("button", { name: "Sonraki sayfa" }));
    await waitFor(() => expect(count()).toBe("51 - 100 / 120"));
    expect(router.state.location.search).toEqual({ sayfa: 2 });
  });

  it("empty: one sentence; with filters, one action that takes them away", async () => {
    open("/live?ara=yok", {
      ...signedIn,
      "GET /api/history?q=yok": [200, page([])],
      "GET /api/history?": [200, page([])],
    });
    expect(await screen.findByText("Bu süzgeçlere uyan satır yok.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Süzgeçleri kaldır" }));
    expect(
      await screen.findByText(
        "Henüz bir şey olmadı. Bir iş ya da bir karar olunca satırı burada görünür.",
      ),
    ).toBeTruthy();
  });

  it("an error: one line in place of the rows, with Yeniden dene", async () => {
    open("/live", { ...signedIn, "GET /api/history?": [500, { error: "server_error" }] });
    expect(await screen.findByRole("button", { name: "Yeniden dene" })).toBeTruthy();
  });

  it("in a Brain: its own log, under its Geçmiş tab, with no Brain column", async () => {
    const { count: asked } = open(`${OWN}/live`, {
      ...signedIn,
      "GET /api/brains/ornek-sirket/history?": [200, page([entry({})])],
    });
    await waitFor(() => expect(lines()).toHaveLength(1));
    expect(asked("GET /api/brains/ornek-sirket/history?")).toBeGreaterThanOrEqual(1);
    expect(lines()[0]?.textContent).not.toContain("Örnek Şirket");
  });

  describe("opening a line", () => {
    const SLUG = "ornek-sirket";
    const SET = "00000000-0000-0000-0000-0000000000c1";
    const ACT = "00000000-0000-0000-0000-0000000000d1";
    const CLAIM = "00000000-0000-0000-0000-0000000000d2";
    const change = entry({
      id: "00000000-0000-0000-0000-0000000000c2",
      kind: "change",
      act: "fix",
      target: null,
      source: "change_set",
      source_id: SET,
      detail: { lines: 12 },
    });
    const fact = entry({
      id: "00000000-0000-0000-0000-0000000000d3",
      kind: "fact",
      act: "confirm",
      target: "Örnek bilgi",
      source: "claim_act",
      source_id: ACT,
      detail: { claim_id: CLAIM },
    });
    const HISTORY = `GET /api/brains/${SLUG}/history?`;
    const opened = async (e: HTMLElement | undefined) => {
      fireEvent.click(e as HTMLElement);
      return screen.findByText("Ne zaman");
    };
    const setUrl = `GET /api/brains/${SLUG}/changes/${SET}`;
    const claimUrl = (id: string) => `GET /api/brains/${SLUG}/claims/${id}`;
    const claimBody = (id: string, short: string) => ({
      claim: {
        id,
        kind: "fact",
        short,
        body: short,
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
    const setReply = (state = "applied", lines = 12, examples = 2) => ({
      set: {
        id: SET,
        kind: "fix",
        state,
        record_id: null,
        new_record_id: null,
        lines,
        made_at: "2026-11-20T10:00:00.000Z",
        decided_at: "2026-11-20T10:05:00.000Z",
        applied_at: "2026-11-20T10:06:00.000Z",
        undo_until: "2026-12-20T10:06:00.000Z",
        undone_at: null,
        note: null,
      },
      by_action: { retire: 0, replace: lines },
      examples: Array.from({ length: examples }, (_, i) => ({
        n: i + 1,
        claim_id: `00000000-0000-0000-0000-0000000000b${i + 1}`,
        action: "replace",
        new_claim_id: null,
        before_state: "live",
        state: "applied",
      })),
    });
    const examplesOf = (n: number) =>
      Object.fromEntries(
        Array.from({ length: n }, (_, i) => [
          claimUrl(`00000000-0000-0000-0000-0000000000b${i + 1}`),
          [200, claimBody(`00000000-0000-0000-0000-0000000000b${i + 1}`, `Örnek bilgi ${i + 1}`)],
        ]),
      );
    const actsUrl = `GET /api/brains/${SLUG}/claims/${CLAIM}/acts`;
    const actsReply = (undoable: boolean) => ({
      acts: [
        {
          id: ACT,
          act: "confirm",
          reason: null,
          true_to: null,
          from_thing: null,
          to_thing: null,
          by: null,
          at: "2026-11-27T13:00:00.000Z",
          undone: null,
          undoable,
        },
      ],
    });
    const changeReplies = (): Replies => ({
      ...signedIn,
      [HISTORY]: [200, page([change])],
      [setUrl]: [200, setReply()],
      ...examplesOf(2),
    });

    const undoChange = `POST /api/brains/${SLUG}/changes/${SET}/undo`;
    const undoFact = `POST /api/brains/${SLUG}/claims/${CLAIM}/acts/${ACT}/undo`;

    it("Geri al on a change line undoes the set once, says it is going, and asks the history again", async () => {
      const { count: asked } = open(`${OWN}/live`, {
        ...changeReplies(),
        [undoChange]: [202, { task_id: "00000000-0000-0000-0000-0000000000c9" }],
      });
      await waitFor(() => expect(lines()).toHaveLength(1));
      await opened(lines()[0] as HTMLElement);
      expect(screen.getByText("Dokunulan bilgi")).toBeTruthy();
      const before = asked(HISTORY);
      const press = await screen.findByRole("button", { name: "Geri al" });
      fireEvent.click(press);
      fireEvent.click(press);
      await waitFor(() => expect(asked(undoChange)).toBe(1));
      expect(await screen.findByText("Geri alınıyor")).toBeTruthy();
      expect(screen.queryByText("Geri alındı.")).toBeNull();
      await waitFor(() => expect(asked(HISTORY)).toBeGreaterThan(before));
      expect(asked(undoChange)).toBe(1);
    });

    it("a set that is already undoing, or past its days, offers no Geri al", async () => {
      open(`${OWN}/live`, { ...changeReplies(), [setUrl]: [200, setReply("undoing")] });
      await waitFor(() => expect(lines()).toHaveLength(1));
      await opened(lines()[0] as HTMLElement);
      expect(await screen.findByText("Geri alınıyor")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Geri al" })).toBeNull();
    });

    describe("a re-sort (S3.3)", () => {
      const RES = "00000000-0000-4000-8000-0000000007a1";
      const line = entry({
        act: "resection_apply",
        target: null,
        source_id: RES,
        id: "00000000-0000-0000-0000-0000000000e9",
      });
      const url = `GET /api/brains/${SLUG}/resections/${RES}`;
      const undoUrl = `POST /api/brains/${SLUG}/resections/${RES}/undo`;
      const draft = (over: Record<string, unknown>) => ({
        resection: { ...readySet(TWELVE, "small", {}), state: "applied", ...over },
      });
      const base = (reply: unknown): Replies => ({
        ...signedIn,
        [HISTORY]: [200, page([line])],
        [url]: [200, reply],
        [undoUrl]: [200, undoneReply()],
      });
      const later = () => new Date(Date.now() + 5 * 86_400_000).toISOString();
      const past = () => new Date(Date.now() - 86_400_000).toISOString();

      it("Geri al calls undo once while it is applied and within its days", async () => {
        const { count } = open(`${OWN}/live`, base(draft({ undo_until: later() })));
        await waitFor(() => expect(lines()).toHaveLength(1));
        expect(screen.getByText("Alanlar yeniden ayrıldı")).toBeTruthy();
        await opened(lines()[0] as HTMLElement);
        const press = await screen.findByRole("button", { name: "Geri al" });
        fireEvent.click(press);
        fireEvent.click(press);
        await waitFor(() => expect(count(undoUrl)).toBe(1));
        expect(await screen.findByText("Geri alındı.")).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Geri al" })).toBeNull();
      });

      it.each([
        ["after the days", () => ({ undo_until: past() })],
        ["once undone", () => ({ state: "undone", undo_until: null })],
      ])("Geri al is hidden %s", async (_, over) => {
        open(`${OWN}/live`, base(draft(over())));
        await waitFor(() => expect(lines()).toHaveLength(1));
        await opened(lines()[0] as HTMLElement);
        await screen.findAllByText("Kim");
        await waitFor(() => expect(screen.queryByRole("button", { name: "Geri al" })).toBeNull());
      });
    });

    it("a fix line lists its facts, each a press that opens the fact, and says how many more", async () => {
      open(`${OWN}/live`, {
        ...changeReplies(),
        [setUrl]: [200, setReply("applied", 5, 2)],
        [claimUrl("00000000-0000-0000-0000-0000000000b1")]: [
          200,
          claimBody("00000000-0000-0000-0000-0000000000b1", "Örnek bilgi 1"),
        ],
      });
      await waitFor(() => expect(lines()).toHaveLength(1));
      await opened(lines()[0] as HTMLElement);
      expect(await screen.findByText("ve 3 bilgi daha")).toBeTruthy();
      const one = await screen.findByRole("button", { name: "Örnek bilgi 1" });
      expect(screen.getByText("Düzeltme")).toBeTruthy();
      fireEvent.click(one);
      // The fact sheet shows the fact's words besides the press that opened it.
      await waitFor(() =>
        expect(screen.getAllByText("Örnek bilgi 1").length).toBeGreaterThanOrEqual(2),
      );
    });

    it("Geri al on a fact line takes back that act, once, when the fact says it may be", async () => {
      const { count: asked } = open(`${OWN}/live`, {
        ...signedIn,
        [HISTORY]: [200, page([fact])],
        [actsUrl]: [200, actsReply(true)],
        [undoFact]: [200, { act: actsReply(false).acts[0] }],
      });
      await waitFor(() => expect(lines()).toHaveLength(1));
      await opened(lines()[0] as HTMLElement);
      const press = await screen.findByRole("button", { name: "Geri al" });
      fireEvent.click(press);
      fireEvent.click(press);
      await waitFor(() => expect(asked(undoFact)).toBe(1));
    });

    it("a fact line shows its words and a press that opens the fact", async () => {
      const { count: asked } = open(`${OWN}/live`, {
        ...signedIn,
        [HISTORY]: [200, page([fact])],
        [actsUrl]: [200, actsReply(false)],
        [claimUrl(CLAIM)]: [200, claimBody(CLAIM, "Örnek bilgi")],
      });
      await waitFor(() => expect(lines()).toHaveLength(1));
      await opened(lines()[0] as HTMLElement);
      fireEvent.click(await screen.findByRole("button", { name: "Bilgiyi aç" }));
      await waitFor(() => expect(asked(claimUrl(CLAIM))).toBeGreaterThanOrEqual(1));
    });

    it("no Geri al on a fact line when the server says this act is not undoable", async () => {
      open(`${OWN}/live`, {
        ...signedIn,
        [HISTORY]: [200, page([fact])],
        [actsUrl]: [200, actsReply(false)],
      });
      await waitFor(() => expect(lines()).toHaveLength(1));
      await opened(lines()[0] as HTMLElement);
      await screen.findByRole("button", { name: "Bilgiyi aç" });
      await waitFor(() => expect(screen.queryByRole("button", { name: "Geri al" })).toBeNull());
    });

    it("no Geri al for a step, a house line, a guest, or an act shown as taken back", async () => {
      const undoLine = entry({
        id: "00000000-0000-0000-0000-0000000000c3",
        kind: "undo",
        act: "fix",
        source: "change_set",
        source_id: SET,
      });
      open("/live", {
        ...signedIn,
        "GET /api/history?": [200, page([job, house, undoLine, change])],
      });
      await waitFor(() => expect(lines()).toHaveLength(4));
      for (const l of lines()) fireEvent.click(l);
      await waitFor(() => expect(screen.getAllByText("Ne zaman").length).toBeGreaterThan(1));
      expect(screen.queryByRole("button", { name: "Geri al" })).toBeNull();
    });

    it("no Geri al for a guest", async () => {
      open(`${OWN}/live`, {
        ...signedIn,
        "GET /api/me": [200, { ...sample.me, person: { ...sample.me.person, role: "guest" } }],
        [HISTORY]: [200, page([change])],
      });
      await waitFor(() => expect(lines()).toHaveLength(1));
      await opened(lines()[0] as HTMLElement);
      expect(screen.queryByRole("button", { name: "Geri al" })).toBeNull();
    });

    it("a setting line shows Önce and Sonra", async () => {
      const setting = entry({
        detail: {
          before: { name: null, color: null, definition: null },
          after: { name: "Örnek ad", color: "data-3", definition: "Örnek tanım" },
        },
      });
      open(`${OWN}/live`, { ...signedIn, [HISTORY]: [200, page([setting])] });
      await waitFor(() => expect(lines()).toHaveLength(1));
      await opened(lines()[0] as HTMLElement);
      // One head row, then a row for each field that changed; a colour is its square and a word.
      expect(screen.getAllByText("Önce").length).toBe(1);
      expect(screen.getByText("Örnek ad")).toBeTruthy();
      expect(screen.getByLabelText("Renk 3")).toBeTruthy();
      expect(screen.getByText("Türün rengi")).toBeTruthy();
      expect(screen.getByText("Örnek tanım")).toBeTruthy();
    });

    it("a refusal shows its own true line", async () => {
      open(`${OWN}/live`, {
        ...changeReplies(),
        [undoChange]: [409, { error: "too_late" }],
      });
      await waitFor(() => expect(lines()).toHaveLength(1));
      await opened(lines()[0] as HTMLElement);
      fireEvent.click(await screen.findByRole("button", { name: "Geri al" }));
      expect(await screen.findByText("Geri alma süresi doldu.")).toBeTruthy();
    });

    it("a fact undo refused as not undoable says it cannot be taken back, not that it was", async () => {
      open(`${OWN}/live`, {
        ...signedIn,
        [HISTORY]: [200, page([fact])],
        [actsUrl]: [200, actsReply(true)],
        [undoFact]: [409, { error: "not_undoable" }],
      });
      await waitFor(() => expect(lines()).toHaveLength(1));
      await opened(lines()[0] as HTMLElement);
      fireEvent.click(await screen.findByRole("button", { name: "Geri al" }));
      expect(await screen.findByText("Bu artık geri alınamaz.")).toBeTruthy();
      expect(screen.queryByText("Bu zaten geri alınmış.")).toBeNull();
    });

    describe("a merge made with Aynı (T8-5c)", () => {
      const ITEM = "00000000-0000-0000-0000-0000000000e1";
      const merged = (over: Partial<HistoryEntry> = {}) =>
        entry({
          id: "00000000-0000-0000-0000-0000000000e2",
          kind: "decision",
          act: "approve",
          target: "Bu iki şirket aynı şirket mi?",
          source: "queue_item",
          source_id: ITEM,
          detail: { item_kind: "match", state: "done" },
          ...over,
        });
      const undoMerge = `POST /api/brains/${SLUG}/merges/${ITEM}/undo`;
      const mergeUrl = `GET /api/brains/${SLUG}/merges/${ITEM}`;
      const mergeReply = (undoable = true) => ({
        match_id: "00000000-0000-0000-0000-0000000000e3",
        state: "merged",
        a: {
          id: "00000000-0000-0000-0000-0000000000e5",
          name: "Örnek Lojistik A.Ş.",
          source: null,
        },
        b: {
          id: "00000000-0000-0000-0000-0000000000e6",
          name: "Örnek Lojistik",
          source: "Örnek.pdf",
        },
        undoable,
      });

      it("Geri al takes the merge back once, says so, and asks the history again", async () => {
        const { count: asked } = open(`${OWN}/live`, {
          ...signedIn,
          [HISTORY]: [200, page([merged()])],
          [mergeUrl]: [200, mergeReply()],
          [undoMerge]: [200, { undone: true, match_id: "00000000-0000-0000-0000-0000000000e3" }],
        });
        await waitFor(() => expect(lines()).toHaveLength(1));
        // The line says what the answer did.
        expect(lines()[0]?.textContent).toContain("Aynı sayıldı");
        await opened(lines()[0] as HTMLElement);
        // The two things the card named, each a press to its sheet.
        expect(await screen.findByRole("button", { name: "Örnek Lojistik A.Ş." })).toBeTruthy();
        expect(screen.getByRole("button", { name: "Örnek Lojistik" })).toBeTruthy();
        const before = asked(HISTORY);
        const press = await screen.findByRole("button", { name: "Geri al" });
        fireEvent.click(press);
        fireEvent.click(press);
        expect(await screen.findByText("Geri alındı.")).toBeTruthy();
        expect(asked(undoMerge)).toBe(1);
        expect(screen.queryByRole("button", { name: "Geri al" })).toBeNull();
        await waitFor(() => expect(asked(HISTORY)).toBeGreaterThan(before));
      });

      it("a refusal says it cannot be taken back", async () => {
        open(`${OWN}/live`, {
          ...signedIn,
          [HISTORY]: [200, page([merged()])],
          [mergeUrl]: [200, mergeReply()],
          [undoMerge]: [409, { error: "not_undoable" }],
        });
        await waitFor(() => expect(lines()).toHaveLength(1));
        await opened(lines()[0] as HTMLElement);
        fireEvent.click(await screen.findByRole("button", { name: "Geri al" }));
        expect(await screen.findByText("Bu artık geri alınamaz.")).toBeTruthy();
      });

      const undoLine = entry({
        id: "00000000-0000-0000-0000-0000000000e4",
        kind: "undo",
        act: "merge",
        source: "queue_item",
        source_id: ITEM,
      });
      it("no Geri al when the server says the merge can no longer be taken back; the names still show", async () => {
        open(`${OWN}/live`, {
          ...signedIn,
          [HISTORY]: [200, page([merged()])],
          [mergeUrl]: [200, mergeReply(false)],
        });
        await waitFor(() => expect(lines()).toHaveLength(1));
        await opened(lines()[0] as HTMLElement);
        expect(await screen.findByRole("button", { name: "Örnek Lojistik A.Ş." })).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Geri al" })).toBeNull();
      });
      it.each([
        ["Farklı", [merged({ act: "dismiss" })], "founder"],
        ["another kind of card", [merged({ detail: { item_kind: "clash" } })], "founder"],
        ["a merge an undo line already names", [undoLine, merged()], "founder"],
        ["a guest", [merged()], "guest"],
      ] as const)("no Geri al on %s", async (_, shown, role) => {
        open(`${OWN}/live`, {
          ...signedIn,
          "GET /api/me": [200, { ...sample.me, person: { ...sample.me.person, role } }],
          [HISTORY]: [200, page([...shown])],
        });
        await waitFor(() => expect(lines()).toHaveLength(shown.length));
        await opened(lines()[shown.length - 1] as HTMLElement);
        expect(screen.queryByRole("button", { name: "Geri al" })).toBeNull();
      });
    });

    describe("a merge made in Ayarlar, Alanlar (S6.1)", () => {
      const MATCH = "00000000-0000-4000-8000-0000000000f1";
      const merged = entry({
        id: "00000000-0000-0000-0000-0000000000f2",
        kind: "setting",
        act: "subgroup_merge",
        target: "Örnek Liman Ltd. → Örnek Liman A.Ş.",
        source: "brain_section",
        source_id: MATCH,
        detail: { section_code: "B", match_id: MATCH },
      });
      const undo = `POST /api/brains/${SLUG}/subgroups/merges/${MATCH}/undo`;

      it("after a reload its line still offers Geri al, which takes it apart once", async () => {
        const { count: asked } = open(`${OWN}/live`, {
          ...signedIn,
          [HISTORY]: [200, page([merged])],
          [undo]: [200, { undone: true, match_id: MATCH }],
        });
        await waitFor(() => expect(lines()).toHaveLength(1));
        expect(lines()[0]?.textContent).toContain("Alt gruplar birleştirildi");
        await opened(lines()[0] as HTMLElement);
        const press = await screen.findByRole("button", { name: "Geri al" });
        fireEvent.click(press);
        fireEvent.click(press);
        expect(await screen.findByText("Geri alındı.")).toBeTruthy();
        expect(asked(undo)).toBe(1);
      });

      it("Nerede names the Brain and the area", async () => {
        open(`${OWN}/live`, {
          ...signedIn,
          [HISTORY]: [200, page([merged])],
          [`GET /api/brains/${SLUG}/sections`]: [
            200,
            {
              sections_version: 1,
              sections: [
                {
                  code: "B",
                  pos: 1,
                  us_only: false,
                  name: "Pazar",
                  color: "data-3",
                  definition: "Örnek tanım.",
                  default: { name: "Pazar", color: "data-3", definition: "Örnek tanım." },
                  own: { name: false, color: false, definition: false },
                },
              ],
            },
          ],
        });
        await waitFor(() => expect(lines()).toHaveLength(1));
        await opened(lines()[0] as HTMLElement);
        expect(await screen.findByText("Örnek Şirket · Pazar")).toBeTruthy();
      });

      it("no Geri al once its undo line is there; a refusal says it cannot be taken back", async () => {
        const unmerged = entry({
          ...merged,
          id: "00000000-0000-0000-0000-0000000000f3",
          act: "subgroup_unmerge",
        });
        open(`${OWN}/live`, { ...signedIn, [HISTORY]: [200, page([unmerged, merged])] });
        await waitFor(() => expect(lines()).toHaveLength(2));
        expect(lines()[0]?.textContent).toContain("Alt grup birleştirmesi geri alındı");
        await opened(lines()[1] as HTMLElement);
        expect(screen.queryByRole("button", { name: "Geri al" })).toBeNull();
      });

      it("a refused undo says so", async () => {
        open(`${OWN}/live`, {
          ...signedIn,
          [HISTORY]: [200, page([merged])],
          [undo]: [409, { error: "not_undoable" }],
        });
        await waitFor(() => expect(lines()).toHaveLength(1));
        await opened(lines()[0] as HTMLElement);
        fireEvent.click(await screen.findByRole("button", { name: "Geri al" }));
        expect(await screen.findByText("Bu artık geri alınamaz.")).toBeTruthy();
      });
    });

    it("cost shows only when the reply carries it", async () => {
      open(`${OWN}/live`, {
        ...signedIn,
        [HISTORY]: [200, page([entry({ cost_usd: 0.42 })])],
      });
      await waitFor(() => expect(lines()).toHaveLength(1));
      await opened(lines()[0] as HTMLElement);
      expect(screen.getByText("Bize maliyeti")).toBeTruthy();
    });
  });
});
