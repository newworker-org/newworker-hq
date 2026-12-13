// The Brain frame of page 5a, task 3: the Brain bar for each kind of Brain, the Brain menu, the
// company window, and Sor as one bar at the bottom right.

import type { BrainCard } from "@hq/contracts";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, onTestFinished } from "vitest";
import * as sample from "../test/fixtures.js";
import { headingIs, OWN, open, signedIn } from "../test/open.js";
import { BUILT } from "./built.js";
import { frameKind, menuOrder } from "./kind.js";

const pub: BrainCard = {
  ...sample.brains[3],
  slug: "ornek-kimya",
  name: "Örnek Kimya",
  phase: "P1",
} as BrainCard;
const cust: BrainCard = {
  ...sample.brains[4],
  slug: "ornek-tekstil",
  name: "Örnek Tekstil",
  phase: "P3",
} as BrainCard;
const replies = {
  ...signedIn,
  "GET /api/brains": [
    200,
    { brains: [...sample.brains.filter((b) => b.id !== pub.id && b.id !== cust.id), pub, cust] },
  ],
  "GET /api/brains/ornek-kimya": [200, { ...sample.brain, brain: pub }],
  "GET /api/brains/ornek-tekstil": [200, { ...sample.brain, brain: cust }],
  // Bugün is Bekleyen (waiting/): nothing waits.
  "GET /api/queue?state=open&limit=50": [200, { items: [], next: null }],
  "GET /api/queue?state=open&brain=ornek-tekstil&limit=50": [200, { items: [], next: null }],
  "GET /api/queue?state=open&brain=ornek-sirket&limit=50": [200, { items: [], next: null }],
} as const;

/** The bar with the band under it: the card and the phase are tiles of the band since W1.2. */
const bar = () => screen.getByRole("banner");
const banner = () => within(screen.getByRole("banner"));
/** The names of the tabs in the bar, in order. */
const tabs = () =>
  within(screen.getByRole("navigation", { name: "Yerler" }))
    .getAllByRole("link")
    .map((a) => a.textContent);

describe("the kind of frame", () => {
  it("ours has no phase; P0 and P1 are public; P2 to P5 a customer's; the menu puts ours first", () => {
    expect(frameKind({ kind: "own", phase: null })).toBe("own");
    expect(frameKind({ kind: "company", phase: "P0" })).toBe("public");
    expect(frameKind({ kind: "company", phase: "P1" })).toBe("public");
    for (const p of ["P2", "P3", "P4", "P5"] as const) {
      expect(frameKind({ kind: "company", phase: p })).toBe("customer");
    }
    const order = menuOrder([
      pub,
      cust,
      sample.own,
      { ...cust, slug: "x", name: "Örnek X", phase: "P5" },
    ]);
    expect(order.map((b) => b.name)).toEqual([
      "Örnek Şirket",
      "Örnek X",
      "Örnek Tekstil",
      "Örnek Kimya",
    ]);
  });
});

/** The Brain's own picker (its name or its arrow), not the word HQ, which opens the same list. */
const BRAIN_PICK = /^(?!HQ:).*Beyin seç/;

describe("the tabs follow the scope", () => {
  it("the HQ: the mark, the word HQ and the picker's arrow, then Bugün, Beyinler, Geçmiş; no Brain name, no card, no phase", async () => {
    open("/today", replies);
    await headingIs("Bugün");
    expect(tabs()).toEqual(["Bugün", "Beyinler", "Geçmiş"]);
    expect(banner().getByRole("link", { name: "Bugün" }).getAttribute("aria-current")).toBe("page");
    // The mark goes to Bugün; the word HQ is the picker (his word of 5 Dec): no Brain name stands in the bar.
    expect(banner().getByRole("link", { name: "HQ, ana sayfa" }).getAttribute("href")).toBe(
      "/today",
    );
    expect(banner().queryByRole("link", { name: "HQ" })).toBeNull();
    expect(screen.getAllByRole("button", { name: /Beyin seç/ }).map((b) => b.textContent)).toEqual([
      "HQ",
    ]);
    expect(screen.queryByRole("button", { name: /şirket kartı/ })).toBeNull();
    expect(document.querySelector("[data-band]")).toBeNull();
    expect(banner().queryByRole("button", { name: "Onlar" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/durdur|\$/i);
  });

  it("our own Brain is a Brain like any other: HQ / newworker, and its own Bugün, Harita, Raporlar", async () => {
    const { user, router } = open(OWN, replies);
    await headingIs("Örnek Şirket");
    expect(tabs()).toEqual([
      "Bugün",
      "Harita",
      "Raporlar",
      "Ekipler",
      "Geçmiş",
      "Kurallar",
      "Ayarlar",
    ]);
    expect(banner().getByRole("link", { name: "Harita" }).getAttribute("aria-current")).toBe(
      "page",
    );
    expect(banner().getByRole("link", { name: "Harita" }).getAttribute("href")).toBe(OWN);
    expect(banner().getByRole("link", { name: "Bugün" }).getAttribute("href")).toBe(`${OWN}/today`);
    expect(banner().getByRole("link", { name: "Raporlar" }).getAttribute("href")).toBe(
      `${OWN}/reports`,
    );
    expect(document.title).toBe("newworker · HQ");
    // Our own Brain has no company card and no phase: its name opens the picker, as the arrow does.
    expect(within(bar()).queryByRole("button", { name: "Şirket kartı" })).toBeNull();
    expect(bar().querySelector("[data-phase]")).toBeNull();
    const name = screen.getByRole("button", { name: BRAIN_PICK });
    expect(name.textContent).toBe("newworker");
    // A name is neither alive nor waiting: our square in the bar is paper, never yellow.
    expect(name.querySelector("i")?.className).toContain("bg-paper");
    expect(name.querySelector("i")?.className).not.toContain("yellow");
    await user.click(name);
    expect(screen.getAllByRole("option")[0]?.textContent).toBe("HQ");
    await user.click(screen.getByRole("option", { name: "HQ" }));
    await headingIs("Bugün");
    expect(router.state.location.pathname).toBe("/today");
  });

  it("our own Brain's Bugün is its own; one press of the mark or of HQ lands on the HQ's Bugün", async () => {
    const { user, router } = open(OWN, replies);
    await headingIs("Örnek Şirket");
    await user.click(banner().getByRole("link", { name: "Bugün" }));
    await headingIs("Sizi bekleyen iş yok.");
    expect(router.state.location.pathname).toBe(`${OWN}/today`);
    expect(tabs()).toEqual([
      "Bugün",
      "Harita",
      "Raporlar",
      "Ekipler",
      "Geçmiş",
      "Kurallar",
      "Ayarlar",
    ]);
    await user.click(banner().getByRole("link", { name: "Harita" }));
    await headingIs("Örnek Şirket");
    await user.click(banner().getByRole("button", { name: "HQ: Beyin seç" }));
    await user.click(screen.getByRole("option", { name: "HQ" }));
    await headingIs("Bugün");
    expect(router.state.location.pathname).toBe("/today");
    expect(tabs()).toEqual(["Bugün", "Beyinler", "Geçmiş"]);
    await user.click(banner().getByRole("link", { name: "Geçmiş" }));
    await headingIs("Geçmiş");
    await user.click(banner().getByRole("link", { name: "HQ, ana sayfa" }));
    await headingIs("Bugün");
    expect(router.state.location.pathname).toBe("/today");
  });

  it("from deep inside a Brain (a report) one press on HQ lands on the HQ's Bugün", async () => {
    const { user, router } = open("/brains/ornek-tekstil/reports", replies);
    await waitFor(() =>
      expect(banner().getByRole("link", { name: "Raporlar" }).getAttribute("aria-current")).toBe(
        "page",
      ),
    );
    await user.click(banner().getByRole("button", { name: "HQ: Beyin seç" }));
    await user.click(screen.getByRole("option", { name: "HQ" }));
    await headingIs("Bugün");
    expect(router.state.location.pathname).toBe("/today");
  });

  it.each([
    ["/", "/today"],
    ["/map", OWN],
    ["/report", `${OWN}/reports`],
  ])("the old address %s goes to %s", async (from, to) => {
    const { router } = open(from, replies);
    await waitFor(() => expect(router.state.location.pathname).toBe(to));
  });

  it("the line under the open tab stands still on the first draw and travels only when the tab changes", async () => {
    // The move is checked between two tabs of one scope.
    const { user } = open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    const line = () => document.querySelector("[data-line]") as HTMLElement;
    expect(line()).toBeTruthy();
    expect(line().hasAttribute("data-moves")).toBe(false);
    expect(line().className).not.toContain("transition-[inset-inline]");
    await user.click(banner().getByRole("link", { name: "Ekipler" }));
    await headingIs("Ekipler");
    expect(line().hasAttribute("data-moves")).toBe(true);
    // It moves for a reader and stands still for one who asked for less motion.
    expect(line().className).toContain("motion-reduce:transition-none");
  });

  it("the row of tabs scrolls sideways at every width, never under the buttons", async () => {
    open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    const row = screen.getByRole("navigation", { name: "Yerler" });
    expect(row.className).toContain("overflow-x-auto");
    expect(row.className).not.toContain("max-[759px]");
  });

  it("a customer's Brain in Biz: Bugün, Harita, Raporlar, Ekipler; in Onlar: Bugün, Beyin, Raporlar, Ekipler, Kurallar", async () => {
    const { user, router } = open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    expect(tabs()).toEqual([
      "Bugün",
      "Harita",
      "Raporlar",
      "Ekipler",
      "Geçmiş",
      "Kurallar",
      "Ayarlar",
    ]);
    expect(banner().getByRole("button", { name: "Biz" }).getAttribute("aria-pressed")).toBe("true");
    expect(bar().querySelector("[data-phase]")?.textContent).toBe("Veri yükleniyor");
    expect(screen.getByRole("button", { name: BRAIN_PICK })).toBeTruthy();
    await user.click(banner().getByRole("button", { name: "Onlar" }));
    expect(tabs()).toEqual(["Bugün", "Beyin", "Raporlar", "Ekipler", "Geçmiş", "Kurallar"]);
    // Only newworker's own people see phases: in Onlar there is none, and the name is a plain name.
    expect(bar().querySelector("[data-phase]")).toBeNull();
    expect(screen.getByRole("banner").textContent).not.toMatch(
      /P[0-5]|Veri yükleniyor|Görüşüldü|Aday/,
    );
    expect(screen.queryByRole("button", { name: BRAIN_PICK })).toBeNull();
    // In Onlar the name still opens the customer's own card.
    expect(banner().getByRole("button", { name: /Örnek Tekstil/ })).toBeTruthy();
    // Beyin is the Map. Bugün of theirs is the waiting list of that Brain.
    expect(banner().getByRole("link", { name: "Beyin" }).getAttribute("href")).toBe(
      "/brains/ornek-tekstil",
    );
    await user.click(banner().getByRole("link", { name: "Bugün" }));
    await headingIs("Sizi bekleyen iş yok.");
    expect(router.state.location.pathname).toBe("/brains/ornek-tekstil/today");
    // Back to Biz, where the Brain's Bugün is the same place: the bar stays on it.
    await user.click(banner().getByRole("button", { name: "Biz" }));
    expect(router.state.location.pathname).toBe("/brains/ornek-tekstil/today");
    expect(tabs()).toEqual([
      "Bugün",
      "Harita",
      "Raporlar",
      "Ekipler",
      "Geçmiş",
      "Kurallar",
      "Ayarlar",
    ]);
  });

  it("the phase word of P3 does not read as a loading message, and P0 is Aday", async () => {
    open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    expect(bar().querySelector("[data-phase]")?.textContent).toBe("Veri yükleniyor");
    expect(within(bar()).queryByText("Yükleniyor")).toBeNull();
    cleanup();
    const p0 = { ...pub, phase: "P0" } as BrainCard;
    open("/brains/ornek-kimya", {
      ...replies,
      "GET /api/brains/ornek-kimya": [200, { ...sample.brain, brain: p0 }],
    });
    await headingIs("Örnek Kimya");
    expect(bar().querySelector("[data-phase]")?.textContent).toBe("Aday");
  });

  it("a public Brain: Bugün, Harita and Raporlar, the phase, the chip (no link made in this visit: no time left), no copy, no Biz / Onlar, no money", async () => {
    open("/brains/ornek-kimya", replies);
    await headingIs("Örnek Kimya");
    expect(tabs()).toEqual([
      "Bugün",
      "Harita",
      "Raporlar",
      "Ekipler",
      "Geçmiş",
      "Kurallar",
      "Ayarlar",
    ]);
    const phase = bar().querySelector("[data-phase]") as HTMLElement;
    expect(phase.textContent).toBe("Görüşüldü");
    expect(phase.querySelectorAll("i.border-data-1")).toHaveLength(2);
    expect(within(bar()).getByText("Dış Beyin")).toBeTruthy();
    expect(within(bar()).queryByRole("button", { name: /kopyala/ })).toBeNull();
    // No sample time any more: the chip shows a time only for a link made in this visit (share-out/).
    expect(within(bar()).getByRole("button", { name: "Dış Beyin" }).textContent).toBe("Dış Beyin");
    expect(banner().queryByRole("button", { name: "Onlar" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/durdur|\$/i);
  });

  it("from a Brain one press of the mark lands on Bugün, and the HQ's Beyinler leads back into a Brain", async () => {
    const { user, router } = open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    await user.click(banner().getByRole("link", { name: "HQ, ana sayfa" }));
    await headingIs("Bugün");
    expect(router.state.location.pathname).toBe("/today");
    await user.click(banner().getByRole("link", { name: "Beyinler" }));
    await headingIs("Beyinler");
    expect(router.state.location.pathname).toBe("/brains");
    await user.click(await screen.findByRole("link", { name: "Örnek Tekstil" }));
    await headingIs("Örnek Tekstil");
    expect(router.state.location.pathname).toBe("/brains/ornek-tekstil");
  });

  it("a company Brain's name opens its company card; the arrow beside it opens the picker", async () => {
    const { user } = open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    await user.click(banner().getByRole("button", { name: /Örnek Tekstil: şirket kartı/ }));
    expect(await screen.findByRole("dialog", { name: /Örnek Tekstil/ })).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(screen.getByRole("button", { name: BRAIN_PICK }));
    expect(await screen.findByRole("combobox", { name: "Beyin ara" })).toBeTruthy();
  });

  it("a place that is not built has no tab, and its typed address is the not-found page with a way to Bugün", async () => {
    BUILT.brainHistory = false;
    onTestFinished(() => {
      BUILT.brainHistory = true;
    });
    open("/brains/ornek-tekstil/live", replies);
    await headingIs("Sayfa bulunamadı");
    expect(screen.queryByText(/sonraki sette/)).toBeNull();
    const back = within(screen.getByRole("main")).getByRole("link", { name: "Bugün" });
    expect(back.getAttribute("href")).toBe("/today");
  });

  it("a Brain's Geçmiş is built: its address opens the log", async () => {
    open("/brains/ornek-tekstil/live", replies);
    await headingIs("Geçmiş");
  });

  it("an unknown tab of a Brain is not found", async () => {
    open("/brains/ornek-tekstil/nothing", replies);
    await headingIs("Sayfa bulunamadı");
  });
});

describe("the picker", () => {
  // Inside a Brain its own picker; at the HQ the word HQ, the only one there.
  const trigger = () => screen.getAllByRole("button", { name: /Beyin seç/ }).at(-1) as HTMLElement;
  const names = () => screen.getAllByRole("option").map((o) => o.textContent ?? "");

  it("opens on a press: a search field, HQ first, then newworker, customers before public Brains, the archived one left out, and the two foot rows", async () => {
    const { user } = open(OWN, replies);
    await headingIs("Örnek Şirket");
    await user.click(trigger());
    const field = await screen.findByRole("combobox", { name: "Beyin ara" });
    expect(document.activeElement).toBe(field);
    const list = names();
    expect(list.slice(0, 2)).toEqual(["HQ", "newworker"]);
    expect(list.some((n) => n.startsWith("Örnek Arşiv"))).toBe(false);
    expect(list.findIndex((n) => n.startsWith("Örnek Tekstil"))).toBeLessThan(
      list.findIndex((n) => n.startsWith("Örnek Kimya")),
    );
    expect(list.slice(-2)).toEqual(["Tüm Beyinler", "Yeni Beyin"]);
    // The groups are named by phase.
    expect(screen.getByText("Veri yükleniyor")).toBeTruthy();
    expect(screen.getByText("Görüşüldü")).toBeTruthy();
  });

  it("boşluk beside a Brain is its open questions (holes), never its gap claims", async () => {
    const { user } = open(OWN, {
      ...replies,
      "GET /api/brains": [
        200,
        {
          brains: [
            ...sample.brains.filter((b) => b.id !== pub.id && b.id !== cust.id),
            { ...pub, gaps: 2, holes: 7 },
            { ...cust, gaps: 4, holes: 0 },
          ],
        },
      ],
    });
    await headingIs("Örnek Şirket");
    await user.click(trigger());
    await screen.findByRole("combobox", { name: "Beyin ara" });
    expect(names().find((n) => n.startsWith("Örnek Kimya"))).toBe("Örnek Kimya7 boşluk");
    expect(names().find((n) => n.startsWith("Örnek Tekstil"))).toBe("Örnek Tekstil");
  });

  it("types to narrow the list, folding Turkish letters", async () => {
    const { user } = open(OWN, replies);
    await headingIs("Örnek Şirket");
    await user.click(trigger());
    await user.type(await screen.findByRole("combobox", { name: "Beyin ara" }), "kimya");
    expect(names().map((n) => n.replace(/\d+ boşluk$/, ""))).toEqual([
      "Örnek Kimya",
      "Tüm Beyinler",
      "Yeni Beyin",
    ]);
    await user.clear(screen.getByRole("combobox", { name: "Beyin ara" }));
    await user.type(screen.getByRole("combobox", { name: "Beyin ara" }), "zzz");
    expect(screen.getByText("Bu adla Beyin yok.")).toBeTruthy();
  });

  it("the arrow keys move and Enter opens that Brain; the name then is the Brain's", async () => {
    const { user, router } = open(OWN, replies);
    await headingIs("Örnek Şirket");
    await user.click(trigger());
    const field = await screen.findByRole("combobox", { name: "Beyin ara" });
    const at = () => screen.getByRole("option", { selected: true }).textContent;
    expect(at()).toBe("HQ");
    await user.keyboard("{ArrowDown}");
    expect(at()).toBe("newworker");
    await user.keyboard("{ArrowDown}");
    const third = at();
    expect(third).not.toBe("newworker");
    expect(field.getAttribute("aria-activedescendant")).toBe(
      screen.getByRole("option", { selected: true }).id,
    );
    await user.keyboard("{ArrowUp}{ArrowUp}{ArrowUp}");
    // Up from the first goes round to the last row.
    expect(at()).toBe("Yeni Beyin");
    await user.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}");
    expect(at()).toBe(third);
    await user.keyboard("{Enter}");
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/brains\/ornek-/));
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getByRole("button", { name: /: şirket kartı/ }).textContent).toBe(
      third?.replace(/\d+ boşluk$/, ""),
    );
  });

  it("Esc closes it and gives the focus back; the foot rows go to Beyinler and to the New Brain dialog", async () => {
    const { user, router } = open(OWN, replies);
    await headingIs("Örnek Şirket");
    await user.click(trigger());
    await screen.findByRole("combobox", { name: "Beyin ara" });
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(document.activeElement).toBe(trigger());
    await user.click(trigger());
    await user.click(await screen.findByRole("option", { name: "Yeni Beyin" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/brains"));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // At the HQ the picker is the arrow beside the word HQ.
    await user.click(screen.getByRole("button", { name: "HQ: Beyin seç" }));
    await user.click(await screen.findByRole("option", { name: "Tüm Beyinler" }));
    await headingIs("Beyinler");
  });

  it("asks for the Brains once: the picker reads the answer the bottom strip already asked for", async () => {
    // Geçmiş asks for no list of Brains itself; the bottom strip's numbers at the HQ do (W2.1).
    const { user, count } = open("/live", replies);
    await headingIs("Geçmiş");
    await waitFor(() => expect(count("GET /api/brains")).toBe(1));
    await user.click(trigger());
    await screen.findByRole("listbox");
    expect(count("GET /api/brains")).toBe(1);
  });

  it("a press on the name inside the button closes it, once; Tab leaves it; the typed text is gone when it opens again", async () => {
    const { user } = open(OWN, replies);
    await headingIs("Örnek Şirket");
    await user.click(trigger());
    await user.type(await screen.findByRole("combobox", { name: "Beyin ara" }), "kim");
    // A press on what is inside the button (its name) is a press on the button.
    const inside = trigger().firstElementChild as HTMLElement;
    await user.click(inside);
    expect(screen.queryByRole("listbox")).toBeNull();
    await user.click(trigger());
    expect((await screen.findByRole("combobox", { name: "Beyin ara" })).getAttribute("value")).toBe(
      "",
    );
    expect((screen.getByRole("combobox", { name: "Beyin ara" }) as HTMLInputElement).value).toBe(
      "",
    );
    await user.type(screen.getByRole("combobox", { name: "Beyin ara" }), "kim");
    await user.tab();
    expect(screen.queryByRole("listbox")).toBeNull();
    await user.click(trigger());
    expect(
      ((await screen.findByRole("combobox", { name: "Beyin ara" })) as HTMLInputElement).value,
    ).toBe("");
    // A press outside lets go too, and clears.
    await user.type(screen.getByRole("combobox", { name: "Beyin ara" }), "x");
    await user.click(document.body);
    expect(screen.queryByRole("listbox")).toBeNull();
    await user.click(trigger());
    expect(
      ((await screen.findByRole("combobox", { name: "Beyin ara" })) as HTMLInputElement).value,
    ).toBe("");
  });
});

describe("Yeni Beyin", () => {
  // Inside a Brain its own picker; at the HQ the word HQ, the only one there.
  const trigger = () => screen.getAllByRole("button", { name: /Beyin seç/ }).at(-1) as HTMLElement;
  const yeni = async (user: ReturnType<typeof open>["user"]) => {
    await user.click(trigger());
    await user.click(await screen.findByRole("option", { name: "Yeni Beyin" }));
  };

  it("opens the dialog from Brains, again after Esc, and leaves ?yeni=1 out of the address once it is closed", async () => {
    const { user, router } = open("/brains", replies);
    await headingIs("Beyinler");
    await yeni(user);
    expect(await screen.findByRole("dialog")).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(router.state.location.search).toEqual({}));
    expect(router.state.location.href).toBe("/brains");
    // The second use opens it again.
    await yeni(user);
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("from our own Brain, then from the HQ: each use opens the dialog", async () => {
    const { user, router } = open(OWN, replies);
    await headingIs("Örnek Şirket");
    await yeni(user);
    expect(await screen.findByRole("dialog")).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(router.state.location.href).toBe("/brains"));
    await yeni(user);
    expect(await screen.findByRole("dialog")).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(router.state.location.href).toBe("/brains"));
  });
});

describe("the phone menu and the counts in it", () => {
  it("holds the counts and the rail; Esc and a press outside close it", async () => {
    // The bar's count inside a Brain is what waits there (bilgi, bağ, boşluk stand in the Map's head).
    const { user } = open("/brains/ornek-tekstil", {
      ...replies,
      "GET /api/queue?state=open&brain=ornek-tekstil": [200, { items: [], next: null }],
    });
    await headingIs("Örnek Tekstil");
    const button = () => screen.getByRole("button", { name: "Menü" });
    await user.click(button());
    const menu = screen.getByRole("navigation", { name: "Menü" });
    // The counts are in the menu (the bar shows them only from 1100 px), and so are the rail's teams.
    await waitFor(() => expect(menu.querySelector("[data-counts]")).toBeTruthy());
    // No team square in the rail: the teams live on the strip and in Ekipler (frame/built.ts).
    expect(within(menu).queryByRole("link", { name: /Araştırma/ })).toBeNull();
    expect(button().getAttribute("aria-expanded")).toBe("true");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("navigation", { name: "Menü" })).toBeNull();
    await user.click(button());
    expect(screen.getByRole("navigation", { name: "Menü" })).toBeTruthy();
    fireEvent.pointerDown(screen.getByRole("main"));
    expect(screen.queryByRole("navigation", { name: "Menü" })).toBeNull();
    // A press on the menu's own button toggles it, as before.
    await user.click(button());
    await user.click(button());
    expect(screen.queryByRole("navigation", { name: "Menü" })).toBeNull();
  });

  it("the bar has a solid ground, and what stands under it starts at the bar's own height", async () => {
    open(OWN, replies);
    await headingIs("Örnek Şirket");
    expect(banner().getAllByRole("link")[0]?.closest("header")?.className).toContain("bg-night");
    const side = screen.getByRole("complementary", { hidden: true });
    expect(side.className).toContain("top-(--bar-h)");
    expect(side.className).not.toContain("top-bar");
  });
});

describe("a customer's Brain: card and pin", () => {
  it("the card tile in the band opens the company window: groups, states, their words; Bizim için only in Biz", async () => {
    const { user } = open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    await user.click(within(bar()).getByRole("button", { name: "Şirket kartı" }));
    const win = await screen.findByRole("dialog", { name: "Örnek Tekstil" });
    await within(win).findByRole("region", { name: "Kim" });
    for (const g of ["Kim", "Biçim", "Ne yapar", "Nasıl çalışır"]) {
      expect(within(win).getByRole("region", { name: g })).toBeTruthy();
    }
    expect(within(win).getAllByText("Onaylı", { exact: true }).length).toBeGreaterThan(0);
    expect(within(win).getAllByText("Bizden", { exact: true }).length).toBeGreaterThan(0);
    expect(within(win).getAllByText("Bulundu", { exact: true }).length).toBeGreaterThan(0);
    // The foot: back to the Map (Yeni araştırma turu shows only where the Brain's page can start one).
    expect(within(win).getByRole("button", { name: "Haritada gör" })).toBeTruthy();
    expect(within(win).getByText("Kendi sözleriyle")).toBeTruthy();
    expect(win.querySelector("[data-initials]")?.textContent).toBe("ÖT");
    expect(within(win).getByRole("region", { name: "Bizim için" })).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await user.click(banner().getByRole("button", { name: "Onlar" }));
    // In Onlar there is no band: the Brain's name opens their card.
    await user.click(banner().getByRole("button", { name: /Örnek Tekstil: şirket kartı/ }));
    const theirs = await screen.findByRole("dialog", { name: "Örnek Tekstil" });
    await within(theirs).findByRole("region", { name: "Kim" });
    expect(within(theirs).queryByRole("region", { name: "Bizim için" })).toBeNull();
  });

  it("Sabitle pins the Brain into the rail and Sabit lets it go again", async () => {
    localStorage.clear();
    const { user } = open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    const rail = () => within(screen.getByRole("navigation", { name: "Sabitler" }));
    expect(rail().queryByRole("link", { name: "Örnek Tekstil" })).toBeNull();
    // Screen words are Archivo: the mono face is for codes and numbers. The mono classes are the
    // bare words `num` and `lbl`; the size step `text-num` is not one of them.
    const pin = banner().getByRole("button", { name: "Sabitle" }).className;
    expect(pin).not.toMatch(/(?<![\w-])(num|lbl)(?![\w-])/);
    // One size for the bar's small controls: Sabitle stands at the step of Biz/Onlar beside it.
    const view = banner().getByRole("button", { name: "Biz" }).className;
    const step = (c: string) => c.match(/\btext-(title|head|name|num)\b/)?.[1];
    expect(step(pin)).toBe(step(view));
    expect(step(pin)).toBeDefined();
    await user.click(banner().getByRole("button", { name: "Sabitle" }));
    expect(rail().getByRole("link", { name: "Örnek Tekstil" }).getAttribute("href")).toBe(
      "/brains/ornek-tekstil",
    );
    expect(JSON.parse(localStorage.getItem("hq.pins") ?? "[]")).toHaveLength(1);
    await user.click(banner().getByRole("button", { name: "Sabit" }));
    expect(rail().queryByRole("link", { name: "Örnek Tekstil" })).toBeNull();
  });
});

describe("Sor in a Brain", () => {
  it("is one bar: typing and Enter asks this Brain in the one Ask, and the column opens", async () => {
    const { user } = open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    const field = screen.getByRole("textbox", { name: "Örnek Tekstil Beynine sor" });
    await user.type(field, "Siparişler nerede?{Enter}");
    const side = screen.getByRole("complementary", { hidden: true });
    await waitFor(() => expect(side.getAttribute("aria-hidden")).toBe("false"));
    // The same conversation the column holds: the question is its turn. No second chat.
    await waitFor(() =>
      expect(within(side).getAllByText("Siparişler nerede?").length).toBeGreaterThan(0),
    );
    expect(screen.queryByRole("textbox", { name: "Örnek Tekstil Beynine sor" })).toBeNull();
    // It went to this Brain: the column's Brain pick names it.
    expect(side.querySelector("[data-brain]")?.textContent).toContain("Örnek Tekstil");
    // The column's Büyüt opens the Ask page that is built.
    await user.click(within(side).getByRole("button", { name: "Büyüt" }));
    await waitFor(() => expect(document.querySelector("[data-ask='page']")).toBeTruthy());
  });
});
