// The new Bugün (F10, sitting 2 part C): one queue in four steps, fixed answers per kind held 10 s with Geri al,
// ticks and a bulk bar on steps 3 and 4, Hepsi in place of the old second list. fetch answers with invented replies
// (Örnek names), each parsed through the contract's own shapes.

import { decideReply, fileAskReply, fileDecideReply, queueLine, queueReply } from "@hq/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { later, open, type Replies, signedIn } from "../test/open.js";
import { HOLD, resetHolds } from "../waiting/hold.js";

const guid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const LOJ = { slug: "ornek-lojistik", name: "Örnek Lojistik" };
const at = (n: number) =>
  new Date(Date.UTC(2026, 11, 6, 12, 0, 0) - n * 60_000).toISOString().replace(/\.\d+Z$/, "Z");
const FIRST = "GET /api/queue?state=open&limit=50";

const line = (n: number, rest: object = {}) =>
  queueLine.parse({
    id: guid(1000 + n),
    kind: "approve",
    title: `Örnek iş ${n}`,
    state: "open",
    created_at: at(n),
    brain: LOJ,
    points_at: { type: "record", id: guid(5000 + n) },
    ...rest,
  });
const score = (n: number) => line(n, { kind: "score", title: `Örnek bilgi ${n}` });
const spend = (n: number) =>
  line(n, {
    kind: "spend",
    title: "A model call by researcher was not made: the round's cap",
    points_at: null,
    cap: { cap: "round", raisable: true, waiting: 2, cap_usd: 12, spent_usd: 12 },
  });
const question = (n: number) =>
  line(n, {
    kind: "question",
    title: `Örnek soru ${n}`,
    points_at: null,
    question: {
      question: "Sunum hangi gün?",
      choices: [
        { key: "a", label: "22 Aralık" },
        { key: "b", label: "18 Aralık" },
      ],
      pick: "b",
      why: "Son toplantı notu böyle diyor.",
      chosen: null,
    },
  });
const queue = (items: unknown[], more: Replies = {}, first = FIRST): Replies => ({
  ...signedIn,
  [first]: [200, queueReply.parse({ items, next: null, next_id: null, total: items.length })],
  ...more,
});
const decided = (l: ReturnType<typeof line>) =>
  [200, decideReply.parse({ item: { ...l, state: "done" } })] as const;
const card = (n: number) =>
  document.querySelector(`[data-card="${guid(1000 + n)}"]`) as HTMLElement | null;
const DECIDE = (n: number) => `POST /api/queue/${guid(1000 + n)}/decide`;

beforeEach(() => {
  HOLD.ms = 10_000;
  resetHolds();
});
afterEach(() => {
  HOLD.ms = 10_000;
  resetHolds();
});

describe("the new Bugün", () => {
  it("with nothing waiting says so in one line and draws no step", async () => {
    open("/today", queue([]));
    expect(await screen.findByText(/Sizi bekleyen bir şey yok\./)).toBeTruthy();
    expect(document.querySelector("[data-step-block]")).toBeNull();
  });

  it("draws the first page at once, its count with '+', while the later pages are still on the way", async () => {
    const next = at(2);
    const rest = later();
    const SECOND = `GET /api/queue?state=open&before=${encodeURIComponent(next)}&before_id=${guid(1002)}&limit=50`;
    open("/today", {
      ...signedIn,
      [FIRST]: [
        200,
        queueReply.parse({ items: [score(1), score(2)], next, next_id: guid(1002), total: 3 }),
      ],
      [SECOND]: rest.reply,
    });
    await waitFor(() => expect(card(1)).not.toBeNull());
    expect(screen.getByText(/şey sizi bekliyor/).textContent).toMatch(/2\+ şey sizi bekliyor/);
    rest.answer(200, queueReply.parse({ items: [score(3)], next: null, next_id: null, total: 3 }));
    await waitFor(() => expect(card(3)).not.toBeNull());
    expect(screen.getByText(/şey sizi bekliyor/).textContent).toMatch(/3 şey sizi bekliyor/);
  });

  it("stands the four steps in their order, each with its count, and the head counts them all", async () => {
    open(
      "/today",
      queue([
        score(1),
        line(2, {
          kind: "allowance",
          title: "x",
          points_at: null,
          allowance: { level: 80, month: "2026-12-01" },
        }),
        spend(3),
        line(4, { points_at: { type: "change_set", id: guid(7004) } }),
      ]),
    );
    await waitFor(() => expect(document.querySelectorAll("[data-step-block]").length).toBe(4));
    const names = Array.from(document.querySelectorAll("[data-step-block] h2")).map(
      (h) => h.textContent,
    );
    expect(names).toEqual(["İş durdu", "Onay bekliyor", "Beyin soruyor", "Bilginize"]);
    expect(screen.getByText(/şey sizi bekliyor/).textContent).toMatch(/4 şey sizi bekliyor/);
  });

  it("a cap's card speaks Turkish from its fields, never the stored English title, and shows its two numbers", async () => {
    open("/today", queue([spend(1)]));
    await waitFor(() => expect(card(1)).not.toBeNull());
    const c = card(1) as HTMLElement;
    expect(c.textContent).not.toMatch(/model call/);
    expect(c.textContent).toMatch(/Araştırma turu 12 \$ sınırına geldi\. 2 adım bekliyor\./);
    expect(within(c).getByText("12 / 12 $")).toBeTruthy();
    expect(within(c).getByRole("button", { name: "Bitir, raporu yaz" })).toBeTruthy();
    expect(within(c).getByRole("button", { name: "3 $ ekle" })).toBeTruthy();
  });

  it("a question puts the agent's pick first and names it", async () => {
    open("/today", queue([question(1)]));
    await waitFor(() => expect(card(1)).not.toBeNull());
    const buttons = within(card(1) as HTMLElement)
      .getAllByRole("button")
      .map((b) => b.textContent);
    expect(buttons.indexOf("18 Aralık")).toBeLessThan(buttons.indexOf("22 Aralık"));
    expect(within(card(1) as HTMLElement).getByText("Ajanın önerisi: 18 Aralık")).toBeTruthy();
  });

  it("an answer folds the card to a held line with Geri al; Geri al gives it back and sends nothing", async () => {
    const { user, calls } = open(
      "/today",
      queue([line(1, { points_at: { type: "change_set", id: guid(7001) } })], {
        [DECIDE(1)]: decided(line(1)),
      }),
    );
    await waitFor(() => expect(card(1)).not.toBeNull());
    await user.click(within(card(1) as HTMLElement).getByRole("button", { name: "Onayla" }));
    expect(await within(card(1) as HTMLElement).findByText("Karar: Onayla")).toBeTruthy();
    await user.click(within(card(1) as HTMLElement).getByRole("button", { name: "Geri al" }));
    await waitFor(() =>
      expect(within(card(1) as HTMLElement).getByRole("button", { name: "Onayla" })).toBeTruthy(),
    );
    expect(calls.some((c) => c.call === DECIDE(1))).toBe(false);
  });

  it("a held answer is sent once when its time runs out, and the card leaves", async () => {
    HOLD.ms = 0;
    const { user, calls } = open(
      "/today",
      queue([score(1), score(2)], { [DECIDE(1)]: decided(score(1)) }),
    );
    await waitFor(() => expect(card(1)).not.toBeNull());
    await user.click(within(card(1) as HTMLElement).getByRole("button", { name: "Doğru" }));
    await waitFor(() => expect(card(1)).toBeNull());
    expect(card(2)).not.toBeNull();
    expect(calls.filter((c) => c.call === DECIDE(1)).length).toBe(1);
  });

  it("Yanlış asks one of the five reasons first, and sends it", async () => {
    HOLD.ms = 0;
    const { user, calls } = open("/today", queue([score(1)], { [DECIDE(1)]: decided(score(1)) }));
    await waitFor(() => expect(card(1)).not.toBeNull());
    await user.click(within(card(1) as HTMLElement).getByRole("button", { name: "Yanlış" }));
    await user.click(await screen.findByRole("button", { name: "Eski" }));
    await waitFor(() => expect(calls.some((c) => c.call === DECIDE(1))).toBe(true));
    const sent = calls.find((c) => c.call === DECIDE(1));
    expect(sent?.body).toEqual({ decision: "wrong", reason: "outdated" });
  });

  it("ticks on step 3 raise the bulk bar with the shared answer and its count; one Geri al takes all back", async () => {
    const { user, calls } = open("/today", queue([score(1), score(2), score(3)]));
    await waitFor(() => expect(card(3)).not.toBeNull());
    await user.click(within(card(1) as HTMLElement).getByRole("button", { name: "Seç" }));
    await user.click(within(card(2) as HTMLElement).getByRole("button", { name: "Seç" }));
    const bar = await screen.findByRole("toolbar", { name: "2 seçili" });
    await user.click(within(bar).getByRole("button", { name: "Doğru · 2" }));
    expect(await screen.findByText("2 karar: Doğru")).toBeTruthy();
    expect(card(1)).toBeNull();
    expect(card(3)).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "Geri al" }));
    await waitFor(() => expect(card(1)).not.toBeNull());
    expect(card(2)).not.toBeNull();
    expect(calls.some((c) => c.call.startsWith("POST"))).toBe(false);
  });

  it("past its cards a step says 'N daha', which turns the queue into Hepsi in place, and Öncelik sırası returns", async () => {
    const { user } = open("/today", queue(Array.from({ length: 9 }, (_, i) => score(i + 1))));
    const more = await screen.findByRole("button", { name: "3 daha" });
    await user.click(more);
    expect(document.querySelector("[data-whole]")).not.toBeNull();
    expect(
      screen.getByRole("button", { name: /Beyin soruyor 9/ }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(screen.getByText("1–9 / 9")).toBeTruthy();
    await user.type(screen.getByRole("textbox", { name: "Bekleyenlerde ara" }), "bilgi 7");
    await waitFor(() =>
      expect(document.querySelectorAll("[data-whole] [data-card]").length).toBe(1),
    );
    await user.click(screen.getByRole("button", { name: "Öncelik sırası" }));
    expect(document.querySelector("[data-whole]")).toBeNull();
    expect(document.querySelector("[data-step-block='ask']")).not.toBeNull();
  });

  it("a Brain's own Bugün reads that Brain's queue only", async () => {
    const mine = "GET /api/queue?state=open&brain=ornek-lojistik&limit=50";
    const { calls } = open("/brains/ornek-lojistik/today", queue([score(1)], {}, mine));
    await waitFor(() => expect(card(1)).not.toBeNull());
    expect(calls.some((c) => c.call === mine)).toBe(true);
  });

  describe("one card a file (line E4)", () => {
    const rec = (n: number) => guid(3000 + n);
    const ask = (n: number, k: number, rest: object = {}) => ({
      record_id: rec(n),
      folder: "Örnek klasör",
      live_facts: 18,
      questions: k,
      by_reason: { clash: 1, touches_confirmed: 1, low_confidence: k - 2, not_compared: 0 },
      spot_checks: 0,
      item_ids: Array.from({ length: k }, (_, i) => guid(8000 + n * 10 + i)),
      would: { live: 3, retire: 2 },
      ...rest,
    });
    const fileLine = (n: number, k = 3, title = "Ek protokol 3.pdf") =>
      queueLine.parse({
        id: rec(n),
        kind: "file",
        title,
        state: "open",
        created_at: at(n),
        brain: LOJ,
        points_at: { type: "record", id: rec(n) },
        file: ask(n, k),
      });
    const fileCard = (n: number) =>
      document.querySelector(`[data-card="${rec(n)}"]`) as HTMLElement | null;
    const askedAt = (n: number) => `GET /api/queue/file/${rec(n)}`;
    const askOf = (n: number) =>
      [
        200,
        fileAskReply.parse({
          record_id: rec(n),
          title: "Ek protokol 3.pdf",
          brain: LOJ,
          items: [
            {
              id: guid(8100),
              kind: "clash",
              reason: "clash",
              new: "Örnek Lojistik'in 55 çalışanı var.",
              old: {
                sentence: "Örnek Lojistik'in 40 çalışanı var.",
                file: "Ek protokol 1.pdf",
                page: 3,
              },
              pick: "new",
              note: null,
            },
            {
              id: guid(8101),
              kind: "approve",
              reason: "touches_confirmed",
              new: "Teslim süresi 5 gündür.",
              old: null,
              pick: "new",
              note: null,
            },
            {
              id: guid(8102),
              kind: "approve",
              reason: "low_confidence",
              new: "Depo İzmir'dedir.",
              old: null,
              pick: null,
              note: "Denetçi bu bilgiden emin değil.",
            },
          ],
        }),
      ] as const;

    it("one file is one card: its sentence, its chip, its folder, and the two answers in order", async () => {
      open("/today", queue([fileLine(1)]));
      await waitFor(() => expect(fileCard(1)).not.toBeNull());
      const c = fileCard(1) as HTMLElement;
      expect(c.textContent).toMatch(
        /Ek protokol 3\.pdf okundu\. 18 bilgi canlı, 3 bilgi size soruluyor\./,
      );
      expect(within(c).getByText("3 soru")).toBeTruthy();
      expect(c.textContent).toMatch(/Örnek klasör/);
      const names = within(c)
        .getAllByRole("button")
        .map((b) => b.textContent);
      expect(names.indexOf("Sorulara bak")).toBeGreaterThanOrEqual(0);
      expect(names.indexOf("Sorulara bak")).toBeLessThan(names.indexOf("Hepsini onayla"));
      expect(c.textContent).toMatch(/3 bilgi canlı olur\. 2 eski bilgi emekli olur\./);
      expect(document.querySelector("[data-step-block='ask'] [data-card]")).not.toBeNull();
    });

    it("Hepsini onayla is held for 10 seconds with Geri al, and sends the file's call once", async () => {
      HOLD.ms = 0;
      const { user, calls } = open(
        "/today",
        queue([fileLine(1)], {
          [`POST /api/queue/file/${rec(1)}/decide`]: [
            200,
            fileDecideReply.parse({ decided: 3, went_live: 3, retired: 2 }),
          ],
        }),
      );
      await waitFor(() => expect(fileCard(1)).not.toBeNull());
      await user.click(
        within(fileCard(1) as HTMLElement).getByRole("button", { name: "Hepsini onayla" }),
      );
      await waitFor(() => expect(fileCard(1)).toBeNull());
      expect(calls.filter((c) => c.call === `POST /api/queue/file/${rec(1)}/decide`).length).toBe(
        1,
      );
    });

    it("Hepsini onayla folds to a held line, and Geri al takes it back with nothing sent", async () => {
      const { user, calls } = open("/today", queue([fileLine(1)]));
      await waitFor(() => expect(fileCard(1)).not.toBeNull());
      await user.click(
        within(fileCard(1) as HTMLElement).getByRole("button", { name: "Hepsini onayla" }),
      );
      await user.click(
        await within(fileCard(1) as HTMLElement).findByRole("button", { name: "Geri al" }),
      );
      await waitFor(() =>
        expect(
          within(fileCard(1) as HTMLElement).getByRole("button", { name: "Sorulara bak" }),
        ).toBeTruthy(),
      );
      expect(calls.some((c) => c.call.startsWith("POST"))).toBe(false);
    });

    it("Sırayla karar ver counts a file card as 1, and the head counts lines", async () => {
      open("/today", queue([fileLine(1, 40), score(2)]));
      await waitFor(() => expect(fileCard(1)).not.toBeNull());
      expect(await screen.findByRole("button", { name: "Sırayla karar ver · 2" })).toBeTruthy();
      expect(screen.getByText(/şey sizi bekliyor/).textContent).toMatch(/2 şey sizi bekliyor/);
    });

    it("Sorulara bak opens the window with only the questions, their reasons, Öneri and the foot button", async () => {
      const { user } = open("/today", queue([fileLine(1)], { [askedAt(1)]: askOf(1) }));
      await waitFor(() => expect(fileCard(1)).not.toBeNull());
      await user.click(
        within(fileCard(1) as HTMLElement).getByRole("button", { name: "Sorulara bak" }),
      );
      expect(await screen.findByText("Örnek Lojistik'in 55 çalışanı var.")).toBeTruthy();
      const win = document.querySelector("[data-decide]") as HTMLElement;
      expect(win.querySelectorAll("[data-question]").length).toBe(3);
      for (const w of ["Çelişki", "Onaylı bilgiyi değiştiriyor", "Denetçi emin değil"])
        expect(within(win).getAllByText(w).length).toBeGreaterThan(0);
      expect(within(win).getByText("Ek protokol 1.pdf · s. 3")).toBeTruthy();
      expect(within(win).getByText("Denetçi bu bilgiden emin değil.")).toBeTruthy();
      expect(within(win).getAllByText("Öneri").length).toBe(2);
      expect(win.querySelectorAll("[data-choice$=':right']").length).toBe(1);
      expect(screen.getByRole("button", { name: "0 kararı kaydet" })).toBeTruthy();
    });

    it("the foot button counts the choices made and sends one decide call each, after the hold", async () => {
      HOLD.ms = 0;
      const { user, calls } = open(
        "/today",
        queue([fileLine(1)], {
          [askedAt(1)]: askOf(1),
          [`POST /api/queue/${guid(8100)}/decide`]: decided(line(0)),
          [`POST /api/queue/${guid(8102)}/decide`]: decided(line(0)),
        }),
      );
      await waitFor(() => expect(fileCard(1)).not.toBeNull());
      await user.click(
        within(fileCard(1) as HTMLElement).getByRole("button", { name: "Sorulara bak" }),
      );
      await screen.findByText("Örnek Lojistik'in 55 çalışanı var.");
      const win = () => document.querySelector("[data-decide]") as HTMLElement;
      await user.click(win().querySelector(`[data-choice="${guid(8100)}:old"]`) as HTMLElement);
      await user.click(win().querySelector(`[data-choice="${guid(8102)}:wrong"]`) as HTMLElement);
      await user.click(await screen.findByRole("button", { name: "2 kararı kaydet" }));
      await waitFor(() =>
        expect(calls.filter((c) => c.call.startsWith("POST /api/queue/")).length).toBe(2),
      );
      expect(calls.find((c) => c.call === `POST /api/queue/${guid(8100)}/decide`)?.body).toEqual({
        decision: "keep_old",
      });
      expect(calls.find((c) => c.call === `POST /api/queue/${guid(8102)}/decide`)?.body).toEqual({
        decision: "dismiss",
        reason: "misread",
      });
    });

    it("an upload with questions in several files is one group card, and Sorulara bak walks its files in turn", async () => {
      const batch = guid(9001);
      const up = queueLine.parse({
        id: batch,
        kind: "upload",
        title: "",
        state: "open",
        created_at: at(1),
        brain: LOJ,
        points_at: null,
        upload: {
          id: batch,
          at: "2026-12-09T09:00:00Z",
          files: 31,
          live_facts: 212,
          rows: [
            { ...ask(1, 5), title: "Ek protokol 1.pdf" },
            { ...ask(2, 4), title: "Ek protokol 2.pdf" },
          ],
        },
      });
      const { user } = open(
        "/today",
        queue([up], { [askedAt(1)]: askOf(1), [askedAt(2)]: askOf(2) }),
      );
      const card = (await waitFor(() => {
        const c = document.querySelector(`[data-card="${batch}"]`) as HTMLElement | null;
        expect(c).not.toBeNull();
        return c;
      })) as HTMLElement;
      expect(card.textContent).toMatch(
        /9 Aralık yüklemesi: 31 dosya okundu, 212 bilgi canlı\. 2 dosyada 9 bilgi size soruluyor\./,
      );
      expect(within(card).getByText("Ek protokol 1.pdf")).toBeTruthy();
      expect(within(card).getByText("Ek protokol 2.pdf")).toBeTruthy();
      expect(within(card).queryByRole("button", { name: "Hepsini onayla" })).toBeNull();
      await user.click(within(card).getByRole("button", { name: "Sorulara bak" }));
      expect(await screen.findByText("1 / 2")).toBeTruthy();
    });
  });
});
