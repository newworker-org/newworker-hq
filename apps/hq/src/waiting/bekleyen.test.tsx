// Bekleyen: the waiting list on Bugün. fetch answers with invented replies (Örnek names), each parsed
// through the contract's own shapes before it is sent.

import {
  clashGroupReply,
  DECISIONS_OF,
  decideBodyFor,
  decideReply,
  QUEUE_ITEM_KINDS,
  type QueueItemKind,
  queueLine,
  queueReply,
} from "@hq/contracts";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as sample from "../test/fixtures.js";
import { headingIs, later, open, type Replies, signedIn } from "../test/open.js";
import { DecideForm } from "./DecideForm.js";
import { HOLD, resetHolds } from "./hold.js";
import { DECISION_WORD } from "./words.js";

// These tests are about what a decision does, not about the 10 seconds before it is sent (hold.test.tsx).
beforeEach(() => {
  HOLD.ms = 0;
  sessionStorage.clear();
});
afterEach(() => {
  HOLD.ms = 10_000;
  resetHolds();
  sessionStorage.clear();
});

const guid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const LOJ = { slug: "ornek-lojistik", name: "Örnek Lojistik" };
const at = (n: number) => new Date(Date.UTC(2026, 11, 6, 12, 0, 0) - n * 60_000).toISOString();

type Rest = Partial<ReturnType<typeof queueLine.parse>>;
function line(n: number, rest: Rest = {}) {
  return queueLine.parse({
    id: guid(1000 + n),
    kind: "approve",
    title: `Örnek iş ${n}`,
    state: "open",
    created_at: at(n).replace(/\.\d+Z$/, "Z"),
    brain: LOJ,
    points_at: { type: "claim", id: guid(5000 + n) },
    ...rest,
  });
}
const page = (
  items: unknown[],
  next: string | null = null,
  next_id: string | null = null,
  total?: number,
) => queueReply.parse({ items, next, next_id, ...(total === undefined ? {} : { total }) });

const FIRST = "GET /api/queue?state=open&limit=50";
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const withQueue = (replies: Replies = {}): Replies => ({ ...signedIn, ...replies });
const row = (id: string) => document.querySelector(`[data-item="${id}"]`) as HTMLElement;
/** Past 30 rows the list stands in heads: open every head that is shut. */
const unfold = async (user: ReturnType<typeof userEvent.setup>) => {
  for (const head of document.querySelectorAll<HTMLElement>(
    '[aria-label="Sizi bekleyen"] > li > button[aria-expanded="false"]',
  ))
    await user.click(head);
};
const lineTitles = () =>
  Array.from(
    document.querySelectorAll("[data-item]"),
    (e) => e.querySelector("button")?.textContent,
  );

describe("the one fixed form", () => {
  // A spend item (A1.1, A2.3): its approve raises the cap and its dismiss ends the work. A question: one
  // button per choice.
  const wordsOf = (kind: QueueItemKind) =>
    kind === "spend"
      ? ["Sınırı yükselt", "İşi bitir"]
      : kind === "question"
        ? ["2025", "2024"]
        : DECISIONS_OF[kind].map((d) => DECISION_WORD[d]);

  // A danger request takes no decision here (S4.1b): it is decided in Ayarlar' Tehlike bölgesi, and its card never
  // draws this form (DangerCard.tsx).
  const deciding = QUEUE_ITEM_KINDS.filter((k) => DECISIONS_OF[k].length > 0);
  it("only a danger request takes no decision here", () => {
    expect(QUEUE_ITEM_KINDS.filter((k) => DECISIONS_OF[k].length === 0)).toEqual(["danger"]);
  });

  it.each(deciding)("a %s item shows exactly its decisions", (kind) => {
    const { unmount } = render(
      <DecideForm
        kind={kind}
        fact={kind === "approve"}
        busy={false}
        message={null}
        onSend={() => {}}
        mayRaise
        question={{
          choices: [
            { key: "y2025", label: "2025" },
            { key: "y2024", label: "2024" },
          ],
          pick: "y2025",
        }}
      />,
    );
    const group = within(screen.getByRole("group", { name: "Karar" }));
    expect(group.getAllByRole("button").map((b) => b.textContent)).toEqual(wordsOf(kind));
    unmount();
  });

  it("Onayla sends no reason and no fix; Gönder waits for a reason on Reddet", async () => {
    const user = userEvent.setup();
    const sent: unknown[] = [];
    render(
      <DecideForm kind="approve" fact busy={false} message={null} onSend={(b) => sent.push(b)} />,
    );
    expect(screen.queryByRole("radio")).toBeNull();
    // Reddet shows the five reasons and Gönder, off.
    await user.click(screen.getByRole("button", { name: "Reddet" }));
    expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual([
      "Yanlış okundu",
      "Eski",
      "Yanlış şeye bağlı",
      "Gizli kalmalı",
      "Gereksiz",
    ]);
    const go = screen.getByRole("button", { name: "Gönder" }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    await user.click(screen.getByRole("radio", { name: "Eski" }));
    expect(go.disabled).toBe(false);
    await user.type(screen.getByLabelText("Doğrusu ne?"), "Örnek doğru söz");
    await user.type(screen.getByLabelText("Kısa hâli"), "Örnek kısa");
    await user.click(go);
    expect(sent).toEqual([
      {
        decision: "dismiss",
        reason: "outdated",
        fix: { body: "Örnek doğru söz", short: "Örnek kısa" },
      },
    ]);
    expect(decideBodyFor("approve", true).safeParse(sent[0]).success).toBe(true);
    await user.click(screen.getByRole("button", { name: "Onayla" }));
    expect(sent[1]).toEqual({ decision: "approve" });
    expect(decideBodyFor("approve", true).safeParse(sent[1]).success).toBe(true);
  });

  it("Yanlış of a spot check needs a reason, Doğru does not, and an approve item that is no fact needs none", async () => {
    const user = userEvent.setup();
    const sent: unknown[] = [];
    const { unmount } = render(
      <DecideForm
        kind="score"
        fact={false}
        busy={false}
        message={null}
        onSend={(b) => sent.push(b)}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Yanlış" }));
    expect((screen.getByRole("button", { name: "Gönder" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    await user.click(screen.getByRole("radio", { name: "Gereksiz" }));
    await user.click(screen.getByRole("button", { name: "Gönder" }));
    expect(sent).toEqual([{ decision: "wrong", reason: "not_needed" }]);
    unmount();
    render(
      <DecideForm
        kind="approve"
        fact={false}
        busy={false}
        message={null}
        onSend={(b) => sent.push(b)}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Reddet" }));
    expect(sent[1]).toEqual({ decision: "dismiss" });
  });
});

describe("the list", () => {
  it("says there is nothing when it is empty", async () => {
    open("/today?hepsi=1", withQueue({ [FIRST]: [200, page([])] }));
    await headingIs("Sizi bekleyen iş yok.");
  });

  it("counts what is loaded and adds a plus while more wait", async () => {
    const items = Array.from({ length: 50 }, (_, i) => line(i));
    open(
      "/today?hepsi=1",
      withQueue({ [FIRST]: [200, page(items, items[49]?.created_at, items[49]?.id)] }),
    );
    await headingIs("50+ iş sizi bekliyor.");
  });

  it("shows the service's exact total, with no plus, when the reply has it", async () => {
    const items = Array.from({ length: 50 }, (_, i) => line(i));
    open(
      "/today?hepsi=1",
      withQueue({ [FIRST]: [200, page(items, items[49]?.created_at, items[49]?.id, 1234)] }),
    );
    await headingIs("1.234 iş sizi bekliyor.");
  });

  it("pages with before and before_id, and a line that comes twice is shown once", async () => {
    const one = Array.from({ length: 50 }, (_, i) => line(i));
    const two = Array.from({ length: 50 }, (_, i) => line(49 + i));
    const key = `${FIRST}&before=${encodeURIComponent(one[49]?.created_at ?? "")}&before_id=${one[49]?.id}`;
    const call = key
      .replace("state=open&limit=50&before", "state=open&before")
      .replace(/&limit=50&/, "&");
    const { user, calls } = open(
      "/today?hepsi=1",
      withQueue({
        [FIRST]: [200, page(one, one[49]?.created_at, one[49]?.id)],
        [`GET /api/queue?state=open&before=${encodeURIComponent(one[49]?.created_at ?? "")}&before_id=${one[49]?.id}&limit=50`]:
          [200, page(two)],
      }),
    );
    void call;
    await headingIs("50+ iş sizi bekliyor.");
    await user.click(screen.getByRole("button", { name: "Daha fazla" }));
    await headingIs("99 iş sizi bekliyor.");
    await unfold(user);
    expect(new Set(lineTitles()).size).toBe(99);
    expect(screen.queryByRole("button", { name: "Daha fazla" })).toBeNull();
    expect(calls.filter((c) => c.call.includes("before_id=")).length).toBe(1);
  });

  it("1,000 items load in 20 pages with no line twice", async () => {
    const all = Array.from({ length: 1000 }, (_, i) => line(i));
    const replies: Replies = {};
    for (let p = 0; p < 20; p++) {
      const items = all.slice(p * 50, p * 50 + 50);
      const last = items[49];
      const prev = all[p * 50 - 1];
      const key =
        p === 0
          ? FIRST
          : `GET /api/queue?state=open&before=${encodeURIComponent(prev?.created_at ?? "")}&before_id=${prev?.id}&limit=50`;
      replies[key] = [
        200,
        page(items, p < 19 ? (last?.created_at ?? null) : null, p < 19 ? (last?.id ?? null) : null),
      ];
    }
    const { user } = open("/today?hepsi=1", withQueue(replies));
    await headingIs("50+ iş sizi bekliyor.");
    for (let p = 1; p < 20; p++) {
      const more = await screen.findByRole("button", { name: "Daha fazla" });
      await waitFor(() => expect((more as HTMLButtonElement).disabled).toBe(false));
      await user.click(more);
      await waitFor(() =>
        expect(
          document.querySelector('[aria-label="Sizi bekleyen"] > li > button')?.textContent,
        ).toContain(((p + 1) * 50).toLocaleString("tr-TR")),
      );
    }
    await headingIs("1.000 iş sizi bekliyor.");
    await unfold(user);
    expect(
      new Set(
        Array.from(document.querySelectorAll("[data-item]"), (e) => e.getAttribute("data-item")),
      ).size,
    ).toBe(1000);
  }, 60_000);
});

describe("the heading is the service's number", () => {
  const decideCall = (id: string) => `POST /api/queue/${id}/decide`;
  const ok = (n: number) => () =>
    json(200, decideReply.parse({ item: { ...line(n), state: "done" } }));
  const three = [line(1), line(2), line(3)];

  it("falls after a decision: the number read again, not a tally of this visit", async () => {
    let decided = false;
    const { user } = open(
      "/today?hepsi=1",
      withQueue({
        [FIRST]: () =>
          json(200, decided ? page(three.slice(1), null, null, 11) : page(three, null, null, 12)),
        [decideCall(guid(1001))]: () => {
          decided = true;
          return ok(1)();
        },
      }),
    );
    await headingIs("12 iş sizi bekliyor.");
    await user.click(await screen.findByRole("button", { name: /Örnek iş 1/ }));
    await user.click(screen.getByRole("button", { name: "Onayla" }));
    await headingIs("11 iş sizi bekliyor.");
    // Read again (a reconnect, a retry): the number is the service's, nothing is taken off twice.
    await waitFor(() => expect(document.querySelector(`[data-item="${guid(1001)}"]`)).toBeNull());
    await headingIs("11 iş sizi bekliyor.");
  });

  it("is right after another chip is chosen: a decision made under Tümü is not taken off a clash total", async () => {
    let decided = false;
    const CLASH = "GET /api/queue?state=open&kind=clash&limit=50";
    const { user } = open(
      "/today?hepsi=1",
      withQueue({
        [FIRST]: () =>
          json(200, decided ? page(three.slice(1), null, null, 4) : page(three, null, null, 5)),
        [CLASH]: [200, page([line(9, { kind: "clash" })], null, null, 12)],
        [decideCall(guid(1001))]: () => {
          decided = true;
          return ok(1)();
        },
      }),
    );
    await user.click(await screen.findByRole("button", { name: /Örnek iş 1/ }));
    await user.click(screen.getByRole("button", { name: "Onayla" }));
    await headingIs("4 iş sizi bekliyor.");
    await user.click(screen.getByRole("button", { name: "Çelişki" }));
    await headingIs("12 iş sizi bekliyor.");
  });

  it("is right after a group decision: the group's full size goes, not its loaded lines", async () => {
    const G = guid(900);
    const lines = Array.from({ length: 3 }, (_, i) =>
      line(i, { kind: "clash", group_id: G, title: `Örnek çelişki ${i}` }),
    );
    const group = (open: number, state: "open" | "decided") =>
      clashGroupReply.parse({
        group: {
          id: G,
          records: [
            { id: guid(801), title: "Örnek Fiyat Listesi A" },
            { id: guid(802), title: "Örnek Fiyat Listesi B" },
          ],
          state,
          decision: state === "open" ? null : "take_new",
          open,
          created_at: at(0).replace(/\.\d+Z$/, "Z"),
        },
        items: state === "open" ? lines : [],
      });
    let done = false;
    const { user } = open(
      "/today?hepsi=1",
      withQueue({
        [FIRST]: () =>
          json(
            200,
            done ? page([line(60)], null, null, 1) : page([...lines, line(60)], null, null, 3001),
          ),
        [`GET /api/brains/ornek-lojistik/clash-groups/${G}`]: () =>
          json(200, done ? group(0, "decided") : group(3000, "open")),
        [`POST /api/brains/ornek-lojistik/clash-groups/${G}/decide`]: () => {
          done = true;
          return json(200, { group: group(0, "decided").group, closed: 3000 });
        },
      }),
    );
    await headingIs("3.001 iş sizi bekliyor.");
    await user.click(await screen.findByRole("button", { name: /\d iş/ }));
    const panel = within(document.getElementById(`group-${G}`) as HTMLElement);
    await user.click(
      within(panel.getByRole("group", { name: "Grup kararı" })).getByRole("button", {
        name: "Yenisi geçsin",
      }),
    );
    await headingIs("1 iş sizi bekliyor.");
  });
});

describe("the count in the bar", () => {
  it("the word bekliyor opens Bugün", async () => {
    const { user, router } = open("/live", {
      ...withQueue({ [FIRST]: [200, page([])] }),
      "GET /api/queue?state=open": [200, page([line(1), line(2)])],
    });
    await user.click(await screen.findByRole("link", { name: "2 bekliyor" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/today"));
  });
});

describe("the address", () => {
  it("keeps tur and beyin: the call carries kind and brain, and a chip changes the address", async () => {
    const { calls, user, router } = open(
      "/today?tur=clash&beyin=ornek-lojistik",
      withQueue({
        "GET /api/queue?state=open&brain=ornek-lojistik&kind=clash&limit=50": [200, page([])],
        "GET /api/queue?state=open&brain=ornek-lojistik&kind=score&limit=50": [200, page([])],
      }),
    );
    await headingIs("Sizi bekleyen iş yok.");
    expect(
      calls.some(
        (c) => c.call === "GET /api/queue?state=open&brain=ornek-lojistik&kind=clash&limit=50",
      ),
    ).toBe(true);
    expect(screen.getByRole("button", { name: "Çelişki" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    await user.click(screen.getByRole("button", { name: "Kontrol örneği" }));
    await waitFor(() =>
      expect(router.state.location.search).toEqual({
        hepsi: 1,
        tur: "score",
        beyin: "ornek-lojistik",
      }),
    );
  });

  it("the Onlar tab Bugün of a Brain asks with brain=<slug>", async () => {
    const { calls } = open(
      "/brains/ornek-lojistik/today",
      withQueue({
        "GET /api/brains/ornek-lojistik": [200, { ...sample.brain, brain: sample.brains[4] }],
        "GET /api/queue?state=open&brain=ornek-lojistik&limit=50": [200, page([line(1)])],
      }),
    );
    expect(await screen.findByText("Örnek iş 1")).toBeTruthy();
    expect(
      calls.some((c) => c.call === "GET /api/queue?state=open&brain=ornek-lojistik&limit=50"),
    ).toBe(true);
    // Inside a Brain the Brain's own list has no Brain chip.
    expect(screen.queryByRole("button", { name: /Tüm Beyinler/ })).toBeNull();
  });

  it("Diğer leaves out the kinds that have a chip and reads on to fill a page", async () => {
    const mixed = [
      line(1, { kind: "clash" }),
      line(2, { kind: "match", points_at: { type: "thing_match", id: guid(9) } }),
    ];
    open("/today?tur=other", withQueue({ [FIRST]: [200, page(mixed)] }));
    expect(await screen.findByText("Örnek iş 2")).toBeTruthy();
    expect(screen.queryByText("Örnek iş 1")).toBeNull();
  });
});

describe("a clash with nothing to compare", () => {
  const formWords = ["Eskisi kalsın", "Yenisi geçsin", "İkisi de doğru"];
  it.each([
    ["no fact to point at", { points_at: null }],
    ["no Brain", { brain: null }],
  ])("shows a plain line and no decision form: %s", async (_name, rest) => {
    const blind = line(1, { kind: "clash", ...rest });
    const { user } = open("/today?hepsi=1", withQueue({ [FIRST]: [200, page([blind, line(2)])] }));
    await user.click(await screen.findByRole("button", { name: /Örnek iş 1/ }));
    // It waits on no decision of the reader's: the head counts only the other line.
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("1 iş sizi bekliyor.");
    expect(await screen.findByText(/karar verilemez/)).toBeTruthy();
    for (const name of formWords) expect(screen.queryByRole("button", { name })).toBeNull();
    // Its square is grey: nothing waits on a decision. With a Brain it has one move, to open it.
    expect(row(blind.id).querySelector("i.bg-yellow")).toBeNull();
    expect(row(blind.id).querySelector("i.bg-grey-4")).not.toBeNull();
    expect(!!screen.queryByRole("link", { name: "Beyni aç" })).toBe(blind.brain !== null);
  });
});

describe("deciding in place", () => {
  const decideCall = (id: string) => `POST /api/queue/${id}/decide`;
  const two = [line(1), line(2)];

  it("point opens, a click pins, Esc lets go", async () => {
    const { user } = open("/today?hepsi=1", withQueue({ [FIRST]: [200, page(two)] }));
    await screen.findByText("Örnek iş 1");
    const head = within(row(guid(1001))).getByRole("button", { name: /Örnek iş 1/ });
    expect(head.getAttribute("aria-expanded")).toBe("false");
    await user.hover(head);
    await waitFor(() => expect(head.getAttribute("aria-expanded")).toBe("true"));
    await user.unhover(head);
    await waitFor(() => expect(head.getAttribute("aria-expanded")).toBe("false"));
    await user.click(head);
    await user.unhover(head);
    expect(head.getAttribute("aria-expanded")).toBe("true");
    // The line beside it goes quiet; it does not move.
    expect(within(row(guid(1002))).getByRole("button", { name: /Örnek iş 2/ }).className).toContain(
      "text-grey-5",
    );
    await user.keyboard("{Escape}");
    await waitFor(() => expect(head.getAttribute("aria-expanded")).toBe("false"));
  });

  it("Tab reaches each line and each button of the open one", async () => {
    const { user } = open("/today?hepsi=1", withQueue({ [FIRST]: [200, page(two)] }));
    await screen.findByText("Örnek iş 1");
    await user.tab();
    await user.tab();
    const first = within(row(guid(1001))).getByRole("button", { name: /Örnek iş 1/ });
    // The mark and the filters come first; walk on until the first line has the focus.
    for (let i = 0; i < 60 && document.activeElement !== first; i++) await user.tab();
    expect(document.activeElement).toBe(first);
    expect(first.getAttribute("aria-expanded")).toBe("true");
    const second = within(row(guid(1002))).getByRole("button", { name: /Örnek iş 2/ });
    const names: string[] = [];
    for (let i = 0; i < 8 && document.activeElement !== second; i++) {
      await user.tab();
      names.push((document.activeElement as HTMLElement).textContent ?? "");
    }
    expect(names.slice(0, 2)).toEqual(["Onayla", "Reddet"]);
    expect(document.activeElement).toBe(second);
    expect(second.getAttribute("aria-expanded")).toBe("true");
  });

  it("an approval leaves the line, sends a body with no reason, and refreshes the Brain", async () => {
    const claim = {
      id: guid(5001),
      kind: "fact",
      short: "Örnek",
      body: "Örnek Lojistik'in depo sayısı üçtür.",
      state: "proposed",
      trust: "draft",
      section_code: "B",
      true_from: "2026-01-02",
      true_to: null,
      quote: "Örnek alıntı",
      passage: { id: guid(7), page: 4, body: "x", context: null },
      source: { id: guid(8), title: "Örnek Sözleşme", kind: "file" },
      check_verdict: null,
      marks: 0,
    };
    const { user, calls } = open(
      "/today?hepsi=1",
      withQueue({
        [FIRST]: [200, page(two)],
        [`GET /api/brains/ornek-lojistik/claims/${guid(5001)}`]: [200, { claim }],
        [decideCall(guid(1001))]: [200, decideReply.parse({ item: { ...two[0], state: "done" } })],
      }),
    );
    await user.click(await screen.findByRole("button", { name: /Örnek iş 1/ }));
    expect(await screen.findByText("Örnek Lojistik'in depo sayısı üçtür.")).toBeTruthy();
    expect(screen.getByText(/Örnek Sözleşme, s\. 4/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Bilgiyi aç" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Kaynağı aç" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Onayla" }));
    await waitFor(() => expect(document.querySelector(`[data-item="${guid(1001)}"]`)).toBeNull());
    expect(calls.find((c) => c.call === decideCall(guid(1001)))?.body).toEqual({
      decision: "approve",
    });
    expect(screen.getByText("Örnek iş 2")).toBeTruthy();
    await headingIs("1 iş sizi bekliyor.");
  });

  it("409 already_decided removes the line and says why; 403 keeps the line and says why", async () => {
    const { user } = open(
      "/today?hepsi=1",
      withQueue({
        [FIRST]: [200, page(two)],
        [decideCall(guid(1001))]: [409, { error: "already_decided" }],
        [decideCall(guid(1002))]: [403, { error: "not_allowed" }],
      }),
    );
    await user.click(await screen.findByRole("button", { name: /Örnek iş 1/ }));
    await user.click(screen.getByRole("button", { name: "Onayla" }));
    expect(await screen.findByText("Bu iş zaten karara bağlandı.")).toBeTruthy();
    await waitFor(() => expect(document.querySelector(`[data-item="${guid(1001)}"]`)).toBeNull());
    await user.click(screen.getByRole("button", { name: /Örnek iş 2/ }));
    await user.click(screen.getByRole("button", { name: "Onayla" }));
    expect(await screen.findByText("Kendi yazdığınızı onaylayamazsınız.")).toBeTruthy();
    expect(document.querySelector(`[data-item="${guid(1002)}"]`)).not.toBeNull();
  });

  it("an archived Brain keeps the line with its sentence, and a change set opens its card with the same two buttons", async () => {
    const cs = line(3, { points_at: { type: "change_set", id: guid(77) } });
    const { user } = open(
      "/today?hepsi=1",
      withQueue({
        [FIRST]: [200, page([line(1), cs])],
        [decideCall(guid(1001))]: [409, { error: "brain_archived" }],
        // The card's own read: the page of changes is B10D's (changes/changes.test.tsx).
        [`GET /api/brains/ornek-lojistik/changes/${guid(77)}`]: [404, { error: "not_found" }],
      }),
    );
    await user.click(await screen.findByRole("button", { name: /Örnek iş 1/ }));
    await user.click(screen.getByRole("button", { name: "Onayla" }));
    expect(await screen.findByText("Bu Beyin arşivde.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /Örnek iş 3/ }));
    expect(screen.queryByText("Bu değişiklik daha sonra onaylanabilecek.")).toBeNull();
    expect(within(row(guid(1003))).getByRole("button", { name: "Onayla" })).toBeTruthy();
    expect(within(row(guid(1003))).getByRole("button", { name: "Reddet" })).toBeTruthy();
  });
});

describe("a clash group", () => {
  const G = guid(900);
  const clashLines = (n: number, from = 0) =>
    Array.from({ length: n }, (_, i) =>
      line(from + i, { kind: "clash", group_id: G, title: `Örnek çelişki ${from + i}` }),
    );
  const group = (openCount: number, items: unknown[]) =>
    clashGroupReply.parse({
      group: {
        id: G,
        records: [
          { id: guid(801), title: "Örnek Fiyat Listesi A" },
          { id: guid(802), title: "Örnek Fiyat Listesi B" },
        ],
        state: "open",
        decision: null,
        open: openCount,
        created_at: at(0).replace(/\.\d+Z$/, "Z"),
      },
      items,
    });
  const GROUP_CALL = `GET /api/brains/ornek-lojistik/clash-groups/${G}`;

  it("300 items fold into one line with 300; the decision sends except for the lines taken out", async () => {
    const lines = clashLines(50);
    const decided = group(2, []).group;
    let done = false;
    const { user, calls } = open(
      "/today?hepsi=1",
      withQueue({
        [FIRST]: [200, page([...lines, line(60)])],
        [GROUP_CALL]: () =>
          json(
            200,
            done
              ? {
                  ...group(2, lines.slice(0, 2)),
                  group: { ...decided, state: "decided", decision: "take_new" },
                }
              : group(300, lines.slice(0, 10)),
          ),
        [`POST /api/brains/ornek-lojistik/clash-groups/${G}/decide`]: () => {
          done = true;
          return json(200, {
            group: { ...decided, state: "decided", decision: "take_new" },
            closed: 298,
          });
        },
      }),
    );
    const head = await screen.findByRole("button", {
      name: /Örnek Fiyat Listesi A ve Örnek Fiyat Listesi B/,
    });
    expect(head.textContent).toContain("300 iş");
    // One line for the group, one for the other item.
    expect(document.querySelectorAll("[data-item],[data-group]").length).toBe(2);
    await user.click(head);
    const panel = within(document.getElementById(`group-${G}`) as HTMLElement);
    expect(panel.getAllByRole("button", { name: "Ayrı karar ver" }).length).toBe(10);
    await user.click(panel.getAllByRole("button", { name: "Ayrı karar ver" })[0] as HTMLElement);
    await user.click(panel.getAllByRole("button", { name: "Ayrı karar ver" })[0] as HTMLElement);
    expect(panel.getByText(/298 işe uygulanır, 2 işe ayrı karar verilecek/)).toBeTruthy();
    await user.click(
      within(panel.getByRole("group", { name: "Grup kararı" })).getByRole("button", {
        name: "Yenisi geçsin",
      }),
    );
    expect(
      calls.find((c) => c.call.endsWith("/decide") && c.call.includes("clash-groups"))?.body,
    ).toEqual({
      decision: "take_new",
      except: [lines[0]?.id, lines[1]?.id],
    });
    // The group stays one line, decided, with the two taken out still open inside it.
    await waitFor(() =>
      expect(document.querySelector(`[data-group="${G}"]`)?.textContent).toContain(
        "karara bağlandı · 2 iş",
      ),
    );
    expect(document.querySelectorAll("[data-item]").length).toBe(1);
    await user.click(screen.getByRole("button", { name: /\d iş/ }));
    const after = within(document.getElementById(`group-${G}`) as HTMLElement);
    expect(after.getByText(/Açık kalan 2 iş tek tek/)).toBeTruthy();
    expect(after.queryByRole("group", { name: "Grup kararı" })).toBeNull();
    expect(after.getAllByRole("group", { name: "Karar" }).length).toBe(2);
  });

  it("refuses the 101st line taken out", async () => {
    const lines = clashLines(50);
    const more = clashLines(120);
    const { user } = open(
      "/today?hepsi=1",
      withQueue({
        [FIRST]: [200, page(lines)],
        [GROUP_CALL]: [200, group(120, more.slice(0, 10))],
        [`GET /api/brains/ornek-lojistik/clash-groups/${G}/items`]: [
          200,
          { items: more, next: null },
        ],
      }),
    );
    await user.click(await screen.findByRole("button", { name: /\d iş/ }));
    await user.click(await screen.findByRole("button", { name: "Tümünü göster" }));
    await waitFor(() =>
      expect(screen.getAllByRole("button", { name: "Ayrı karar ver" }).length).toBe(120),
    );
    for (let i = 0; i < 100; i++) {
      fireEvent.click(screen.getAllByRole("button", { name: "Ayrı karar ver" })[0] as HTMLElement);
    }
    await waitFor(() =>
      expect(screen.getAllByRole("button", { name: "Ayrı karar ver" }).length).toBe(20),
    );
    fireEvent.click(screen.getAllByRole("button", { name: "Ayrı karar ver" })[0] as HTMLElement);
    expect(await screen.findByText("En fazla 100 iş ayrı bırakılabilir.")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Ayrı karar ver" }).length).toBe(20);
  }, 30_000);
});

const claimOf = (n: number, short = `Örnek bilgi ${n}`) => ({
  claim: {
    id: guid(5000 + n),
    kind: "fact",
    short,
    body: `${short} sözü.`,
    state: "proposed",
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
});

describe("one decision, one call; nothing stays pinned; focus moves on", () => {
  const decideCall = (id: string) => `POST /api/queue/${id}/decide`;
  const two = [line(1), line(2)];
  const okay = (n: number) => () =>
    json(200, decideReply.parse({ item: { ...two[n], state: "done" } }));

  it("a double click and a held Enter send one POST", async () => {
    const { user, calls } = open(
      "/today?hepsi=1",
      withQueue({ [FIRST]: [200, page(two)], [decideCall(guid(1001))]: okay(0) }),
    );
    await user.click(await screen.findByRole("button", { name: /Örnek iş 1/ }));
    const go = screen.getByRole("button", { name: "Onayla" });
    fireEvent.click(go);
    fireEvent.click(go);
    fireEvent.keyDown(go, { key: "Enter", repeat: true });
    fireEvent.click(go);
    await waitFor(() => expect(document.querySelector(`[data-item="${guid(1001)}"]`)).toBeNull());
    expect(calls.filter((c) => c.call === decideCall(guid(1001))).length).toBe(1);
    expect(screen.queryByText("Bu iş zaten karara bağlandı.")).toBeNull();
  });

  it("after a decision nothing is pinned or greyed, and focus goes to the next line, then the heading", async () => {
    const { user } = open(
      "/today?hepsi=1",
      withQueue({
        [FIRST]: [200, page(two)],
        [decideCall(guid(1001))]: okay(0),
        [decideCall(guid(1002))]: okay(1),
      }),
    );
    await user.click(await screen.findByRole("button", { name: /Örnek iş 1/ }));
    await user.click(screen.getByRole("button", { name: "Onayla" }));
    await waitFor(() => expect(document.querySelector(`[data-item="${guid(1001)}"]`)).toBeNull());
    const next = within(row(guid(1002))).getByRole("button", { name: /Örnek iş 2/ });
    await waitFor(() => expect(document.activeElement).toBe(next));
    expect(next.getAttribute("aria-expanded")).toBe("false");
    expect(next.className).not.toContain("text-grey-5");
    // Pointing still opens a line.
    await user.hover(next);
    await waitFor(() => expect(next.getAttribute("aria-expanded")).toBe("true"));
    await user.click(next);
    await user.click(screen.getByRole("button", { name: "Onayla" }));
    await waitFor(() => expect(document.querySelector("[data-item]")).toBeNull());
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 })),
    );
  });

  it("Esc returns the focus to the line that was open", async () => {
    const { user } = open("/today?hepsi=1", withQueue({ [FIRST]: [200, page(two)] }));
    const head = await screen.findByRole("button", { name: /Örnek iş 1/ });
    await user.click(head);
    (screen.getByRole("button", { name: "Onayla" }) as HTMLElement).focus();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(head.getAttribute("aria-expanded")).toBe("false"));
    expect(document.activeElement).toBe(head);
  });

  it("the list is read again quietly: a line that came back closed goes, the others do not move", async () => {
    let reads = 0;
    const three = [line(1), line(2), line(3)];
    const { user } = open(
      "/today?hepsi=1",
      withQueue({
        [FIRST]: () => json(200, page(++reads === 1 ? three : [three[0], three[2], line(0)])),
        [decideCall(guid(1001))]: okay(0),
      }),
    );
    await user.click(await screen.findByRole("button", { name: /Örnek iş 1/ }));
    await user.click(screen.getByRole("button", { name: "Onayla" }));
    // Line 2 closed elsewhere: it goes. Line 0 is new: it is not added.
    await waitFor(() =>
      expect(
        Array.from(document.querySelectorAll("[data-item]"), (e) => e.getAttribute("data-item")),
      ).toEqual([guid(1003)]),
    );
  });
});

describe("clash groups, the second round", () => {
  const G = guid(900);
  const lines = (n: number, from = 0) =>
    Array.from({ length: n }, (_, i) =>
      line(from + i, { kind: "clash", group_id: G, title: `Örnek çelişki ${from + i}` }),
    );
  const view = (open: number, state: "open" | "decided" = "open") => ({
    id: G,
    records: [
      { id: guid(801), title: "Örnek Fiyat Listesi A" },
      { id: guid(802), title: "Örnek Fiyat Listesi B" },
    ],
    state,
    decision: state === "decided" ? "take_new" : null,
    open,
    created_at: at(0).replace(/\.\d+Z$/, "Z"),
  });
  const GROUP = `GET /api/brains/ornek-lojistik/clash-groups/${G}`;
  const DECIDE = `POST /api/brains/ornek-lojistik/clash-groups/${G}/decide`;

  it("a group someone else decided stays one line and says so; its closed lines never unfold", async () => {
    const all = lines(50);
    open(
      "/today?hepsi=1",
      withQueue({
        [FIRST]: [200, page([...all, line(60)])],
        [GROUP]: [
          200,
          clashGroupReply.parse({ group: view(3, "decided"), items: all.slice(0, 3) }),
        ],
      }),
    );
    const head = await screen.findByRole("button", { name: /\d iş/ });
    expect(head.textContent).toContain("karara bağlandı · 3 iş");
    expect(document.querySelectorAll("[data-item]").length).toBe(1);
    expect(document.querySelectorAll("[data-group]").length).toBe(1);
    // The heading counts what is open: 3 in the group and 1 line.
    await headingIs("4 iş sizi bekliyor.");
  });

  it("the heading counts a folded group by its open count, not by what is loaded", async () => {
    const all = lines(50);
    open(
      "/today?hepsi=1",
      withQueue({
        [FIRST]: [200, page([...all, line(60)], at(60), guid(1060))],
        [GROUP]: [200, clashGroupReply.parse({ group: view(300), items: all.slice(0, 10) })],
      }),
    );
    await headingIs("301+ iş sizi bekliyor.");
  });

  it("a 409 on the group shows what is still open, and says it was decided", async () => {
    const all = lines(3);
    let decided = false;
    const { user } = open(
      "/today?hepsi=1",
      withQueue({
        [FIRST]: [200, page(all)],
        [GROUP]: () =>
          json(
            200,
            decided
              ? { group: view(2, "decided"), items: all.slice(0, 2) }
              : { group: view(3), items: all },
          ),
        [DECIDE]: () => {
          decided = true;
          return json(409, { error: "already_decided" });
        },
      }),
    );
    await user.click(await screen.findByRole("button", { name: /\d iş/ }));
    await user.click(screen.getByRole("button", { name: "Eskisi kalsın" }));
    expect(await screen.findByText("Bu iş zaten karara bağlandı.")).toBeTruthy();
    await waitFor(() =>
      expect(document.querySelector(`[data-group="${G}"]`)?.textContent).toContain(
        "karara bağlandı · 2 iş",
      ),
    );
  });

  it("lines the service left open (the person's own facts) stay, with a plain line", async () => {
    const all = lines(5);
    let decided = false;
    const { user } = open(
      "/today?hepsi=1",
      withQueue({
        [FIRST]: [200, page(all)],
        [GROUP]: () =>
          json(
            200,
            decided
              ? { group: view(3, "decided"), items: all.slice(0, 3) }
              : { group: view(5), items: all },
          ),
        [DECIDE]: () => {
          decided = true;
          return json(200, { group: view(3, "decided"), closed: 2 });
        },
      }),
    );
    await user.click(await screen.findByRole("button", { name: /\d iş/ }));
    await user.click(screen.getByRole("button", { name: "Yenisi geçsin" }));
    expect(await screen.findByText("3 işi siz yazdınız; başka biri onaylamalı.")).toBeTruthy();
    await waitFor(() =>
      expect(document.querySelector(`[data-group="${G}"]`)?.textContent).toContain("3 iş"),
    );
  });

  it("while the group decision is on its way nothing is taken out or put back", async () => {
    const all = lines(3);
    const slow = later();
    let decided = false;
    const { user, calls } = open(
      "/today?hepsi=1",
      withQueue({
        [FIRST]: [200, page(all)],
        [GROUP]: () =>
          json(
            200,
            decided ? { group: view(0, "decided"), items: [] } : { group: view(3), items: all },
          ),
        [DECIDE]: slow.reply,
      }),
    );
    await user.click(await screen.findByRole("button", { name: /\d iş/ }));
    await user.click(screen.getByRole("button", { name: "Yenisi geçsin" }));
    for (const b of screen.getAllByRole("button", { name: "Ayrı karar ver" })) {
      expect((b as HTMLButtonElement).disabled).toBe(true);
    }
    expect(
      (screen.getByRole("button", { name: "Eskisi kalsın" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    decided = true;
    slow.answer(200, { group: view(0, "decided"), closed: 3 });
    await waitFor(() => expect(document.querySelector(`[data-group="${G}"]`)).toBeNull());
    expect(calls.filter((c) => c.call === DECIDE).length).toBe(1);
  });

  it("a line pointed at shows its fact's short line; a line taken out reads its fact only when asked", async () => {
    // Five lines: the first three are the group's examples (read at once), the others are read on demand.
    const all = lines(5);
    const { user, calls } = open(
      "/today?hepsi=1",
      withQueue({
        [FIRST]: [200, page(all)],
        [GROUP]: [200, { group: view(5), items: all }],
        ...Object.fromEntries(
          [0, 1, 2, 3, 4].map((n) => [
            `GET /api/brains/ornek-lojistik/claims/${guid(5000 + n)}`,
            [200, claimOf(n)] as const,
          ]),
        ),
      }),
    );
    const claimCalls = () => calls.filter((c) => c.call.includes("/claims/")).length;
    await user.click(await screen.findByRole("button", { name: /\d iş/ }));
    await waitFor(() => expect(claimCalls()).toBe(3));
    await user.hover(screen.getAllByRole("button", { name: "Ayrı karar ver" })[3] as HTMLElement);
    expect(await screen.findByText("Örnek bilgi 3")).toBeTruthy();
    expect(claimCalls()).toBe(4);
    // Take all five out: their forms stand, and no further fact is read until one is asked for.
    for (let i = 0; i < 5; i++) {
      fireEvent.click(screen.getAllByRole("button", { name: "Ayrı karar ver" })[0] as HTMLElement);
    }
    expect(screen.getAllByRole("group", { name: "Karar" }).length).toBe(5);
    expect(claimCalls()).toBe(4);
    await user.click(screen.getAllByRole("button", { name: "Bilgiyi göster" })[4] as HTMLElement);
    expect(await screen.findByText("Örnek bilgi 4 sözü.")).toBeTruthy();
    expect(claimCalls()).toBe(5);
  });
});

describe("Daha fazla reads on until something new shows", () => {
  const G = guid(900);
  const grouped = (from: number) =>
    Array.from({ length: 50 }, (_, i) =>
      line(from + i, { kind: "clash", group_id: G, title: `Örnek çelişki ${from + i}` }),
    );
  const pages = (all: ReturnType<typeof grouped>[], last: ReturnType<typeof line>[] = []) => {
    const replies: Replies = {};
    const chunks = [...all, last];
    chunks.forEach((items, p) => {
      const prev = chunks[p - 1]?.at(-1);
      const key =
        p === 0
          ? FIRST
          : `GET /api/queue?state=open&before=${encodeURIComponent(prev?.created_at ?? "")}&before_id=${prev?.id}&limit=50`;
      const tail = items.at(-1);
      replies[key] = [
        200,
        page(
          items,
          p < chunks.length - 1 ? (tail?.created_at ?? null) : null,
          p < chunks.length - 1 ? (tail?.id ?? null) : null,
        ),
      ];
    });
    return replies;
  };
  const GROUP = `GET /api/brains/ornek-lojistik/clash-groups/${G}`;
  const view = {
    id: G,
    records: [
      { id: guid(801), title: "Örnek Fiyat Listesi A" },
      { id: guid(802), title: "Örnek Fiyat Listesi B" },
    ],
    state: "open",
    decision: null,
    open: 400,
    created_at: at(0).replace(/\.\d+Z$/, "Z"),
  };

  it("one press reads past pages of the same group to the next new line", async () => {
    const a = grouped(0);
    const b = grouped(50);
    const c = grouped(100);
    const { user, calls } = open(
      "/today?hepsi=1",
      withQueue({
        ...pages([a, b, c], [line(500)]),
        [GROUP]: [200, { group: view, items: a.slice(0, 10) }],
      }),
    );
    await headingIs("400+ iş sizi bekliyor.");
    await user.click(await screen.findByRole("button", { name: "Daha fazla" }));
    expect(await screen.findByText("Örnek iş 500")).toBeTruthy();
    expect(calls.filter((c) => c.call.includes("before_id=")).length).toBe(3);
  });

  it("when six reads find nothing new it says so plainly", async () => {
    const all = Array.from({ length: 9 }, (_, i) => grouped(i * 50));
    const { user } = open(
      "/today?hepsi=1",
      withQueue({
        ...pages(all, [line(900)]),
        [GROUP]: [200, { group: view, items: all[0]?.slice(0, 10) }],
      }),
    );
    await user.click(await screen.findByRole("button", { name: "Daha fazla" }));
    expect(await screen.findByText(/Yeni iş çıkmadı/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Daha fazla" })).toBeTruthy();
  });
});

describe("a Brain that does not exist", () => {
  const gone = {
    ...signedIn,
    "GET /api/queue?state=open&brain=yok-boyle-beyin&limit=50": [400, { error: "bad_request" }],
    "GET /api/queue?state=open&limit=50": [200, { items: [], next: null }],
    "GET /api/brains/yok-boyle-beyin": [404, { error: "not_found" }],
  } as const;

  it("on /today the filter says so and one button clears it", async () => {
    const { user, router } = open("/today?beyin=yok-boyle-beyin", gone);
    expect(await screen.findByText("Bu Beyin yok.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Yeniden dene/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Tüm Beyinler" }));
    await waitFor(() => expect(router.state.location.search).not.toHaveProperty("beyin"));
    await headingIs("Sizi bekleyen iş yok.");
  });

  it("on a Brain's own Bugün the button goes to Beyinler", async () => {
    const { user, router } = open("/brains/yok-boyle-beyin/today", gone);
    expect(await screen.findByText("Bu Beyin yok.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Tüm Beyinler" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/brains"));
  });

  it("any other failure keeps its retry", async () => {
    open("/today?beyin=yok-boyle-beyin", {
      ...gone,
      "GET /api/brains/yok-boyle-beyin": [200, { ...sample.brain, brain: sample.brains[4] }],
    });
    expect((await screen.findByRole("alert")).textContent).toBe("Liste okunamadı.");
    expect(screen.getByRole("button", { name: /Yeniden dene/ })).toBeTruthy();
  });

  it("while the Brain is still being read there is no retry, then the answer shows", async () => {
    const slow = later();
    open("/today?beyin=yok-boyle-beyin", {
      ...gone,
      "GET /api/brains/yok-boyle-beyin": slow.reply,
    });
    await new Promise((r) => setTimeout(r, 150));
    expect(screen.queryByRole("button", { name: /Yeniden dene/ })).toBeNull();
    expect(screen.queryByText("Liste okunamadı.")).toBeNull();
    slow.answer(404, { error: "not_found" });
    expect(await screen.findByText("Bu Beyin yok.")).toBeTruthy();
  });
});

describe("every row says what it is about", () => {
  const US = "\u001f";
  const fact = (n: number, area = "Riskli alan: İnsanlar", rest: Rest = {}) =>
    line(n, { title: `Örnek bilgi ${n}${US}${area}`, ...rest });

  it("a row is the fact's short line with the kind beside it, not the area", async () => {
    const { user } = open(
      "/today?hepsi=1",
      withQueue({
        [FIRST]: [200, page([fact(1), fact(2, "Kontrol örneği", { kind: "score" })])],
      }),
    );
    const first = await screen.findByRole("button", { name: /Örnek bilgi 1/ });
    expect(first.textContent).toContain("Onay");
    expect(first.textContent).not.toContain("Riskli alan");
    const spot = await screen.findByRole("button", { name: /Örnek bilgi 2/ });
    expect(spot.textContent).toContain("Kontrol örneği");
    await user.click(first);
  });

  it("past 30 rows the list stands in heads with counts, and a head opens in place", async () => {
    const items = [
      ...Array.from({ length: 40 }, (_, i) => fact(i)),
      ...Array.from({ length: 10 }, (_, i) => fact(100 + i, "Kontrol örneği", { kind: "score" })),
    ];
    const { user } = open(
      "/today?hepsi=1",
      withQueue({ [FIRST]: [200, page(items, null, null, 50)] }),
    );
    const head = await screen.findByRole("button", { name: /Riskli alan: İnsanlar/ });
    expect(head.textContent).toContain("40");
    expect(document.querySelectorAll("[data-item]").length).toBe(0);
    await user.click(head);
    expect(document.querySelectorAll("[data-item]").length).toBe(40);
    expect(head.getAttribute("aria-expanded")).toBe("true");
    const spots = screen.getByRole("button", { name: /Kontrol örneği.*10/ });
    expect(spots.getAttribute("aria-expanded")).toBe("false");
  });

  it("a head says its true count: the service's total for a kind's only area, else at least the loaded rows", async () => {
    const items = [
      ...Array.from({ length: 33 }, (_, i) => fact(i)),
      ...Array.from({ length: 17 }, (_, i) => fact(100 + i, "Riskli alan: Para ve kurallar")),
    ];
    const peopleOnly = Array.from({ length: 50 }, (_, i) => fact(i));
    const last = (l: typeof items) => l[49] as { created_at: string; id: string };
    open(
      "/today?hepsi=1",
      withQueue({ [FIRST]: [200, page(items, last(items).created_at, last(items).id, 66)] }),
    );
    const people = await screen.findByRole("button", { name: /Riskli alan: İnsanlar/ });
    expect(people.textContent).toContain("en az 33");
    expect(people.textContent).not.toContain("+");
    cleanup();
    open(
      "/today?tur=approve",
      withQueue({
        "GET /api/queue?state=open&kind=approve&limit=50": [
          200,
          page(peopleOnly, last(peopleOnly).created_at, last(peopleOnly).id, 66),
        ],
      }),
    );
    const only = await screen.findByRole("button", { name: /Riskli alan: İnsanlar/ });
    expect(only.textContent).toContain("66");
    expect(only.textContent).not.toContain("en az");
  });

  it("10,000 open items: one keyed page of 50 is read, and it stands in a few heads", async () => {
    const items = Array.from({ length: 50 }, (_, i) => fact(i, `Alan ${i % 3}`));
    const { calls } = open(
      "/today?hepsi=1",
      withQueue({
        [FIRST]: [200, page(items, items[49]?.created_at, items[49]?.id, 10_000)],
      }),
    );
    await headingIs("10.000 iş sizi bekliyor.");
    expect(document.querySelectorAll('[aria-label="Sizi bekleyen"] > li').length).toBe(3);
    // GET /api/queues is the bottom strip's wait (W2.1), and its clash count one line of the clash items (S3.1d):
    // neither is this list.
    expect(
      calls.filter((c) => c.call.includes("/api/queue?") && !c.call.endsWith("kind=clash&limit=1"))
        .length,
    ).toBe(1);
  });

  it("a pinned open row has its own height: the panel is in the flow, not over the next row", async () => {
    const { user } = open(
      "/today?hepsi=1",
      withQueue({ [FIRST]: [200, page([fact(1), fact(2)])] }),
    );
    await user.click(await screen.findByRole("button", { name: /Örnek bilgi 1/ }));
    const panel = document.getElementById(`item-${guid(1001)}`) as HTMLElement;
    expect(panel).toBeTruthy();
    expect(panel.className).not.toContain("absolute");
    expect(row(guid(1001)).contains(panel)).toBe(true);
  });

  const MATCH = `Bu iki şirket aynı mı?${US}Örnek Bursa A.Ş.${US}Örnek Fatura 3${US}Örnek Bursa Anonim${US}Örnek Sözleşme 9${US}şirket`;
  const match = line(7, {
    kind: "match",
    title: MATCH,
    points_at: { type: "thing_match", id: guid(7007) },
  });

  it("a match names both things with their sources and asks in Turkish", async () => {
    const { user, calls } = open(
      "/today?hepsi=1",
      withQueue({
        [FIRST]: [200, page([match])],
        [`POST /api/queue/${match.id}/decide`]: [
          200,
          decideReply.parse({ item: { ...match, state: "done" } }),
        ],
      }),
    );
    const head = await screen.findByRole("button", {
      name: /Örnek Bursa A\.Ş\. ↔ Örnek Bursa Anonim/,
    });
    expect(head.textContent).toContain("Eşleşme");
    await user.click(head);
    const panel = within(document.getElementById(`item-${match.id}`) as HTMLElement);
    expect(panel.getByText("Bu iki şirket aynı mı?")).toBeTruthy();
    expect(panel.getByText("Örnek Bursa A.Ş.")).toBeTruthy();
    expect(panel.getByText("Örnek Bursa Anonim")).toBeTruthy();
    expect(panel.getByText(/Kaynak: Örnek Fatura 3/)).toBeTruthy();
    expect(panel.getByText(/Kaynak: Örnek Sözleşme 9/)).toBeTruthy();
    expect(panel.getByRole("button", { name: "Farklı şirketler" })).toBeTruthy();
    await user.click(panel.getByRole("button", { name: "Aynı şirket" }));
    await waitFor(() =>
      expect(calls.find((c) => c.call.endsWith(`/queue/${match.id}/decide`))?.body).toEqual({
        decision: "approve",
      }),
    );
  });
});
