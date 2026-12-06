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
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import * as sample from "../test/fixtures.js";
import { headingIs, open, type Replies, signedIn } from "../test/open.js";
import { DecideForm } from "./DecideForm.js";
import { DECISION_WORD } from "./words.js";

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
const page = (items: unknown[], next: string | null = null, next_id: string | null = null) =>
  queueReply.parse({ items, next, next_id });

const FIRST = "GET /api/queue?state=open&limit=50";
const withQueue = (replies: Replies = {}): Replies => ({ ...signedIn, ...replies });
const row = (id: string) => document.querySelector(`[data-item="${id}"]`) as HTMLElement;
const lineTitles = () =>
  Array.from(
    document.querySelectorAll("[data-item]"),
    (e) => e.querySelector("button")?.textContent,
  );

describe("the one fixed form", () => {
  const wordsOf = (kind: QueueItemKind) => DECISIONS_OF[kind].map((d) => DECISION_WORD[d]);

  it.each(QUEUE_ITEM_KINDS)("a %s item shows exactly its decisions", (kind) => {
    const { unmount } = render(
      <DecideForm
        kind={kind}
        fact={kind === "approve"}
        busy={false}
        message={null}
        onSend={() => {}}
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
    open("/today", withQueue({ [FIRST]: [200, page([])] }));
    await headingIs("Sizi bekleyen iş yok.");
  });

  it("counts what is loaded and adds a plus while more wait", async () => {
    const items = Array.from({ length: 50 }, (_, i) => line(i));
    open(
      "/today",
      withQueue({ [FIRST]: [200, page(items, items[49]?.created_at, items[49]?.id)] }),
    );
    await headingIs("50+ iş sizi bekliyor.");
  });

  it("pages with before and before_id, and a line that comes twice is shown once", async () => {
    const one = Array.from({ length: 50 }, (_, i) => line(i));
    const two = Array.from({ length: 50 }, (_, i) => line(49 + i));
    const key = `${FIRST}&before=${encodeURIComponent(one[49]?.created_at ?? "")}&before_id=${one[49]?.id}`;
    const call = key
      .replace("state=open&limit=50&before", "state=open&before")
      .replace(/&limit=50&/, "&");
    const { user, calls } = open(
      "/today",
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
    const { user } = open("/today", withQueue(replies));
    await headingIs("50+ iş sizi bekliyor.");
    for (let p = 1; p < 20; p++) {
      const more = await screen.findByRole("button", { name: "Daha fazla" });
      await waitFor(() => expect((more as HTMLButtonElement).disabled).toBe(false));
      await user.click(more);
      await waitFor(() =>
        expect(document.querySelectorAll("[data-item]").length).toBe((p + 1) * 50),
      );
    }
    await headingIs("1.000 iş sizi bekliyor.");
    expect(
      new Set(
        Array.from(document.querySelectorAll("[data-item]"), (e) => e.getAttribute("data-item")),
      ).size,
    ).toBe(1000);
  }, 60_000);
});

describe("the count in the bar", () => {
  it("the word bekliyor opens Bugün", async () => {
    const teams = {
      teams: [
        { key: "a", mark: "AR", name: "Araştırma", working: 0, waiting_for_person: 2, stopped: 0 },
      ],
    };
    const { user, router } = open("/", {
      ...withQueue({ [FIRST]: [200, page([])] }),
      "GET /api/teams": [200, teams],
    });
    await user.click(await screen.findByRole("link", { name: "bekliyor" }));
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
      expect(router.state.location.search).toEqual({ tur: "score", beyin: "ornek-lojistik" }),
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

describe("deciding in place", () => {
  const decideCall = (id: string) => `POST /api/queue/${id}/decide`;
  const two = [line(1), line(2)];

  it("point opens, a click pins, Esc lets go", async () => {
    const { user } = open("/today", withQueue({ [FIRST]: [200, page(two)] }));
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
    const { user } = open("/today", withQueue({ [FIRST]: [200, page(two)] }));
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
      "/today",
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
      "/today",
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

  it("an archived Brain keeps the line with its sentence, and a change set has no buttons", async () => {
    const cs = line(3, { points_at: { type: "change_set", id: guid(77) } });
    const { user } = open(
      "/today",
      withQueue({
        [FIRST]: [200, page([line(1), cs])],
        [decideCall(guid(1001))]: [409, { error: "brain_archived" }],
      }),
    );
    await user.click(await screen.findByRole("button", { name: /Örnek iş 1/ }));
    await user.click(screen.getByRole("button", { name: "Onayla" }));
    expect(await screen.findByText("Bu Beyin arşivde.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /Örnek iş 3/ }));
    expect(screen.getByText("Bu değişiklik daha sonra onaylanabilecek.")).toBeTruthy();
    expect(within(row(guid(1003))).queryByRole("button", { name: "Onayla" })).toBeNull();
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
    const decided = group(298, []).group;
    const { user, calls } = open(
      "/today",
      withQueue({
        [FIRST]: [200, page([...lines, line(60)])],
        [GROUP_CALL]: [200, group(300, lines.slice(0, 10))],
        [`POST /api/brains/ornek-lojistik/clash-groups/${G}/decide`]: [
          200,
          { group: { ...decided, state: "decided", decision: "take_new" }, closed: 298 },
        ],
      }),
    );
    const head = await screen.findByRole("button", {
      name: /Çelişki: Örnek Fiyat Listesi A ve Örnek Fiyat Listesi B/,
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
    await waitFor(() => expect(document.querySelector(`[data-group="${G}"]`)).toBeNull());
    expect(
      calls.find((c) => c.call.endsWith("/decide") && c.call.includes("clash-groups"))?.body,
    ).toEqual({
      decision: "take_new",
      except: [lines[0]?.id, lines[1]?.id],
    });
    // The two taken out stay, each as its own line.
    expect(screen.getByRole("button", { name: /Örnek çelişki 0/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Örnek çelişki 1/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Örnek çelişki 2$/ })).toBeNull();
  });

  it("refuses the 101st line taken out", async () => {
    const lines = clashLines(50);
    const more = clashLines(120);
    const { user } = open(
      "/today",
      withQueue({
        [FIRST]: [200, page(lines)],
        [GROUP_CALL]: [200, group(120, more.slice(0, 10))],
        [`GET /api/brains/ornek-lojistik/clash-groups/${G}/items`]: [
          200,
          { items: more, next: null },
        ],
      }),
    );
    await user.click(await screen.findByRole("button", { name: /Çelişki: / }));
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
