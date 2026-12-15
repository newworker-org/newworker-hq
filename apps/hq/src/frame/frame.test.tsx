// The Brain frame of page 5a, task 3: the Brain bar for each kind of Brain, the Brain menu, the
// company window, and Sor as one bar at the bottom right.

import type { BrainCard } from "@hq/contracts";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, onTestFinished } from "vitest";
import * as sample from "../test/fixtures.js";
import { headingIs, later, OWN, open, openCard, scopeSwitch, signedIn } from "../test/open.js";
import { DisChip, type DisState } from "../ui/parts/BrainButton.js";
import { windows } from "../ui/parts/Window.js";
import { BUILT } from "./built.js";
import { frameKind, menuOrder } from "./kind.js";
import { chipTime, disOf } from "./payWords.js";

const pub: BrainCard = {
  ...sample.brains[3],
  slug: "ornek-kimya",
  name: "Örnek Kimya",
  phase: "P1",
  share: { state: "draft", link_id: null, expires_at: null, opens: 0, last_opened_at: null },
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
  // The public Brain is a draft share (its `share`), so its Dış Beyin chip reads "taslak".
  "GET /api/brains/ornek-kimya/reports?scope=brain": [200, { latest: null, editions: [] }],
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

/** The one scope switch of the bar opens the picker at every level. */

describe("the tabs follow the scope", () => {
  it("the HQ: the mark, Bütün Beyinler ⌄, then Bugün, Beyinler, Geçmiş, Kurallar; no Brain name, no line, no phase", async () => {
    open("/today", replies);
    await headingIs("Bugün");
    expect(tabs()).toEqual(["Bugün", "Beyinler", "Sohbetler", "Geçmiş", "Kurallar"]);
    expect(banner().getByRole("link", { name: "Bugün" }).getAttribute("aria-current")).toBe("page");
    // The mark goes to the HQ's Bugün; HQ ⌄ is the one menu of pages and Brains (A1, A2).
    const mark = banner().getByRole("link", { name: "HQ · Bugün" });
    expect(mark.getAttribute("href")).toBe("/today");
    expect(mark.getAttribute("title")).toBe("HQ · Bugün");
    const hq = scopeSwitch();
    expect(hq.textContent).toBe("Bütün Beyinler");
    expect(hq.querySelector("[data-track]")).toBeNull();
    // One switch: no slash, no second dropdown.
    expect(banner().queryByText("/")).toBeNull();
    expect(bar().querySelectorAll("[data-part=scope-button]")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /şirket kartı/ })).toBeNull();
    expect(document.querySelector("[data-brain-line]")).toBeNull();
    expect(document.querySelector("[data-band]")).toBeNull();
    expect(banner().queryByRole("button", { name: "Onlar" })).toBeNull();
    // No Sabitle, no Ekle, no Araştır in the bar.
    expect(banner().queryByRole("button", { name: /Sabitle|Sabit|Ekle|Araştır/ })).toBeNull();
    expect(document.body.textContent).not.toMatch(/durdur|\$/i);
  });

  it("our own Brain is a Brain like any other: newworker ⌄ as the one switch, its own tabs, no track and no line", async () => {
    const { user, router } = open(OWN, replies);
    await headingIs("Örnek Şirket");
    expect(tabs()).toEqual([
      "Bugün",
      "Harita",
      "Sohbetler",
      "Dosyalar",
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
    // Our own Brain has no phase: the switch is its paper square and its name, no track.
    const button = bar().querySelector("[data-part=scope-button]") as HTMLElement;
    expect(button.tagName).toBe("BUTTON");
    expect(button.textContent).toBe("newworkerBizim Beyin");
    expect(button.querySelector("i")?.className).toContain("bg-paper");
    expect(button.querySelector("[data-track]")).toBeNull();
    expect(document.querySelector("[data-brain-line]")).toBeNull();
    await user.click(scopeSwitch());
    await user.click(screen.getByRole("option", { name: "Bütün Beyinler" }));
    await headingIs("Beyinler");
    // The Map is Beyinler at the HQ: the tab is kept.
    expect(router.state.location.pathname).toBe("/brains");
  });

  it("our own Brain's Bugün is its own; the switch's Bütün Beyinler keeps Bugün; the mark lands on the HQ's Bugün", async () => {
    const { user, router } = open(OWN, replies);
    await headingIs("Örnek Şirket");
    await user.click(banner().getByRole("link", { name: "Bugün" }));
    await headingIs("Bugün");
    expect(router.state.location.pathname).toBe(`${OWN}/today`);
    await user.click(scopeSwitch());
    await user.click(screen.getByRole("option", { name: "Bütün Beyinler" }));
    await headingIs("Bugün");
    expect(router.state.location.pathname).toBe("/today");
    expect(tabs()).toEqual(["Bugün", "Beyinler", "Sohbetler", "Geçmiş", "Kurallar"]);
    await user.click(banner().getByRole("link", { name: "Geçmiş" }));
    await headingIs("Geçmiş");
    await user.click(banner().getByRole("link", { name: "HQ · Bugün" }));
    await headingIs("Bugün");
    expect(router.state.location.pathname).toBe("/today");
  });

  it("from deep inside a Brain (a report) Bütün Beyinler lands on the HQ's Bugün, a tab the HQ has not", async () => {
    const { user, router } = open("/brains/ornek-tekstil/reports", replies);
    await waitFor(() =>
      expect(banner().getByRole("link", { name: "Raporlar" }).getAttribute("aria-current")).toBe(
        "page",
      ),
    );
    await user.click(scopeSwitch());
    await user.click(screen.getByRole("option", { name: "Bütün Beyinler" }));
    await headingIs("Bugün");
    expect(router.state.location.pathname).toBe("/today");
  });

  it("the HQ's Geçmiş into a Brain through the switch lands on that Brain's Geçmiş, and back", async () => {
    const { user, router } = open("/live", replies);
    await headingIs("Geçmiş");
    await user.click(scopeSwitch());
    await user.click(
      (await screen.findAllByRole("option", { name: /^Örnek Tekstil/ }))[0] as HTMLElement,
    );
    await waitFor(() => expect(router.state.location.pathname).toBe("/brains/ornek-tekstil/live"));
    await user.click(scopeSwitch());
    await user.click(screen.getByRole("option", { name: "Bütün Beyinler" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/live"));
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
    expect(line().className).not.toContain("transition-[left,right]");
    await user.click(banner().getByRole("link", { name: "Ekipler" }));
    await headingIs("Ekipler");
    expect(line().hasAttribute("data-moves")).toBe(true);
    // In 180, under the word (10 in from each side of the tab).
    expect(line().className).toContain("duration-(--nw-fast)");
    expect(line().className).toContain("_+_10px");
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
      "Sohbetler",
      "Dosyalar",
      "Raporlar",
      "Ekipler",
      "Geçmiş",
      "Kurallar",
      "Ayarlar",
    ]);
    expect(banner().getByRole("button", { name: "Biz" }).getAttribute("aria-pressed")).toBe("true");
    expect(bar().querySelector("[data-phase]")?.textContent).toBe("Veri yükleniyor");
    expect(scopeSwitch().textContent).toContain("Örnek Tekstil");
    // The Brain line, in the Brain's colour, drawn once on entering.
    const line = document.querySelector("[data-brain-line]") as HTMLElement;
    expect(line.className).toMatch(/\bbg-data-[1-6]\b/);
    expect(line.className).toContain("draw-line");
    await user.click(banner().getByRole("button", { name: "Onlar" }));
    expect(tabs()).toEqual(["Bugün", "Beyin", "Raporlar", "Ekipler", "Geçmiş", "Kurallar"]);
    // Onlar: as the company's people see it. No mark link, no HQ ⌄, no slash, no phase, no line.
    expect(bar().querySelector("[data-phase]")).toBeNull();
    expect(screen.getByRole("banner").textContent).not.toMatch(
      /P[0-5]|Veri yükleniyor|Görüşüldü|Aday|bekliyor/,
    );
    expect(banner().queryByRole("link", { name: "HQ · Bugün" })).toBeNull();
    expect(document.querySelector("header [data-part=scope-button]")).toBeNull();
    expect(document.querySelector("[data-brain-line]")).toBeNull();
    // The name only, and it opens nothing.
    expect(screen.queryByRole("button", { name: /şirket kartı/ })).toBeNull();
    expect(bar().querySelector("[data-part=brain-button]")?.textContent).toBe("Örnek Tekstil");
    // Beyin is the Map. Bugün of theirs is the waiting list of that Brain.
    expect(banner().getByRole("link", { name: "Beyin" }).getAttribute("href")).toBe(
      "/brains/ornek-tekstil",
    );
    await user.click(banner().getByRole("link", { name: "Bugün" }));
    await headingIs("Bugün");
    expect(router.state.location.pathname).toBe("/brains/ornek-tekstil/today");
    // Back to Biz, where the Brain's Bugün is the same place: the bar stays on it.
    await user.click(banner().getByRole("button", { name: "Biz" }));
    expect(router.state.location.pathname).toBe("/brains/ornek-tekstil/today");
    expect(tabs()).toEqual([
      "Bugün",
      "Harita",
      "Sohbetler",
      "Dosyalar",
      "Raporlar",
      "Ekipler",
      "Geçmiş",
      "Kurallar",
      "Ayarlar",
    ]);
  });

  it("on Sohbetler in Biz, switching to Onlar (which has no such tab) lands on the Map", async () => {
    const { user, router } = open("/brains/ornek-tekstil/sor?ask=empty", replies);
    await waitFor(() =>
      expect(banner().getByRole("link", { name: "Sohbetler" }).getAttribute("aria-current")).toBe(
        "page",
      ),
    );
    await user.click(banner().getByRole("button", { name: "Onlar" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/brains/ornek-tekstil"));
    expect(tabs()).not.toContain("Sohbetler");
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
      "Sohbetler",
      "Dosyalar",
      "Raporlar",
      "Geçmiş",
      "Ayarlar",
    ]);
    expect(bar().querySelector("[data-phase]")?.textContent).toBe("Görüşüldü");
    // The six-phase track: one passed, the current one, four coming.
    const steps = [...bar().querySelectorAll("[data-track] i")].map((i) =>
      i.getAttribute("data-step"),
    );
    expect(steps).toEqual(["passed", "now", "coming", "coming", "coming", "coming"]);
    expect(within(bar()).queryByRole("button", { name: /kopyala/ })).toBeNull();
    // The chip: the Brain's share state is a draft.
    const chip = await within(bar()).findByRole("button", { name: /taslak/ });
    expect(chip.textContent).toBe("Dış Beyin ·taslak");
    expect(banner().queryByRole("button", { name: "Onlar" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/durdur|\$/i);
  });

  it("from a Brain one press of the mark lands on Bugün, and the HQ's Beyinler leads back into a Brain", async () => {
    const { user, router } = open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    await user.click(banner().getByRole("link", { name: "HQ · Bugün" }));
    await headingIs("Bugün");
    expect(router.state.location.pathname).toBe("/today");
    await user.click(banner().getByRole("link", { name: "Beyinler" }));
    await headingIs("Beyinler");
    expect(router.state.location.pathname).toBe("/brains");
    await user.click(await screen.findByRole("link", { name: "Örnek Tekstil" }));
    await headingIs("Örnek Tekstil");
    expect(router.state.location.pathname).toBe("/brains/ornek-tekstil");
  });

  it("a company Brain's switch opens the Brain window from its first row, Şirket kartı", async () => {
    const { user } = open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    await user.click(scopeSwitch());
    const first = (await screen.findAllByRole("option"))[0] as HTMLElement;
    expect(first.textContent).toBe("Örnek TekstilŞirket kartı");
    await user.click(first);
    expect(await screen.findByRole("dialog", { name: /Örnek Tekstil/ })).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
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

describe("the HQ menu", () => {
  const hq = () => scopeSwitch();
  const field = () => screen.getByRole("combobox", { name: "Beyin ya da sayfa ara" });
  const names = () => screen.getAllByRole("option").map((o) => o.textContent ?? "");

  it("opens on a press with the focus in its field: the Brain's card, Bütün Beyinler, Son açılan, every Brain with ours first, the foot", async () => {
    const { user } = open(OWN, replies);
    await headingIs("Örnek Şirket");
    await user.click(hq());
    expect(hq().getAttribute("aria-expanded")).toBe("true");
    const box = await screen.findByRole("combobox", { name: "Beyin ya da sayfa ara" });
    expect(document.activeElement).toBe(box);
    await waitFor(() => expect(screen.getByText(/^Bütün beyinler · \d+$/)).toBeTruthy());
    const list = names();
    expect(list.slice(0, 2)).toEqual(["newworkerŞirket kartı", "Bütün Beyinler"]);
    expect(list).not.toContain("Geçmiş");
    expect(screen.getByText("Son açılan")).toBeTruthy();
    // Son açılan: the Brain I am in, marked.
    const recent = screen.getAllByRole("option").filter((o) => o.getAttribute("aria-current"));
    expect(recent.map((o) => o.textContent)).toEqual([
      "newworkerBizim Beyin",
      "newworkerBizim Beyin",
    ]);
    // Bütün beyinler: ours first, then by phase (the archived one is left out).
    const all = list.slice(list.indexOf("newworkerBizim Beyin", 3));
    expect(all[0]).toBe("newworkerBizim Beyin");
    expect(all.some((n) => n.startsWith("Örnek Arşiv"))).toBe(false);
    expect(all.findIndex((n) => n.startsWith("Örnek Kimya"))).toBeLessThan(
      all.findIndex((n) => n.startsWith("Örnek Tekstil")),
    );
    expect(list.at(-1)).toBe("Yeni Beyin");
  });

  it("types to narrow every row, folding Turkish letters; nothing found says Bulunamadı", async () => {
    const { user } = open(OWN, replies);
    await headingIs("Örnek Şirket");
    await user.click(hq());
    await user.type(field(), "kimya");
    await waitFor(() => expect(names()).toEqual(["Örnek KimyaGörüşüldü", "Yeni Beyin"]));
    await user.clear(field());
    await user.type(field(), "butun");
    expect(names()).toEqual(["Bütün Beyinler", "Yeni Beyin"]);
    await user.clear(field());
    await user.type(field(), "zzz");
    expect(screen.getByText("Bulunamadı")).toBeTruthy();
  });

  it("↑ ↓ move and Enter opens; the first row is chosen as soon as something is typed", async () => {
    const { user, router } = open(OWN, replies);
    await headingIs("Örnek Şirket");
    await user.click(hq());
    const at = () => screen.queryByRole("option", { selected: true })?.textContent;
    expect(at()).toBeUndefined();
    await user.keyboard("{ArrowDown}");
    expect(at()).toBe("newworkerŞirket kartı");
    await user.keyboard("{ArrowDown}{ArrowDown}{ArrowUp}");
    expect(at()).toBe("Bütün Beyinler");
    expect(field().getAttribute("aria-activedescendant")).toBe(
      screen.getByRole("option", { selected: true }).id,
    );
    await user.type(field(), "tekstil");
    expect(at()).toBe("Örnek TekstilVeri yükleniyor");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(router.state.location.pathname).toBe("/brains/ornek-tekstil"));
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
  });

  it("Esc closes it and gives the focus back to HQ ⌄; ↓ on the button opens it; a press outside closes it", async () => {
    const { user } = open(OWN, replies);
    await headingIs("Örnek Şirket");
    await user.click(hq());
    await screen.findByRole("combobox", { name: "Beyin ya da sayfa ara" });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    expect(document.activeElement).toBe(hq());
    expect(hq().getAttribute("aria-expanded")).toBe("false");
    await user.keyboard("{ArrowDown}");
    expect(await screen.findByRole("combobox", { name: "Beyin ya da sayfa ara" })).toBeTruthy();
    await user.type(field(), "x");
    fireEvent.pointerDown(screen.getByRole("main"));
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    await user.click(hq());
    expect((field() as HTMLInputElement).value).toBe("");
  });

  it("asks for the Brains once: the menu reads the answer the bottom strip already asked for", async () => {
    const { user, count } = open("/live", replies);
    await headingIs("Geçmiş");
    await waitFor(() => expect(count("GET /api/brains")).toBe(1));
    await user.click(hq());
    await screen.findByRole("listbox");
    expect(count("GET /api/brains")).toBe(1);
  });
});

describe("Yeni Beyin", () => {
  const yeni = async (user: ReturnType<typeof open>["user"]) => {
    await user.click(scopeSwitch());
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

describe("HQ ⌄: focus after a choice, and the Brains still being read", () => {
  const hq = () => scopeSwitch();
  const field = () => screen.getByRole("combobox", { name: "Beyin ya da sayfa ara" });

  it("Enter on a row, a press on a row, and a press on the same page leave the focus on the page's heading", async () => {
    const { user } = open(OWN, replies);
    await headingIs("Örnek Şirket");
    await user.click(hq());
    await user.type(field(), "beyinler{Enter}");
    await headingIs("Beyinler");
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 })),
    );
    await user.click(hq());
    await user.click(await screen.findByRole("option", { name: /^Bütün Beyinler/ }));
    await waitFor(() => expect(document.activeElement?.tagName).toBe("H1"));
    // The same page again: no change of address, the heading still takes it.
    await user.click(hq());
    await user.click(await screen.findByRole("option", { name: /^Bütün Beyinler/ }));
    await waitFor(() => expect(document.activeElement?.tagName).toBe("H1"));
  });

  it("+ Yeni Beyin never leaves the focus on the body, and the event opens the window again", async () => {
    const { user } = open("/brains", replies);
    await headingIs("Beyinler");
    await user.click(hq());
    await user.click(await screen.findByRole("option", { name: "Yeni Beyin" }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
    // The window closed while the address is as it was: the menu's word alone opens it.
    window.dispatchEvent(new Event("hq:new-brain"));
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("while the Brains are read, a text that matches no page shows nothing; once they come, Bulunamadı", async () => {
    const brains = later();
    const { user } = open(OWN, { ...replies, "GET /api/brains": brains.reply });
    await headingIs("Örnek Şirket");
    await user.click(hq());
    await user.type(field(), "zzz");
    expect(screen.queryByText("Bulunamadı")).toBeNull();
    brains.answer(200, { brains: sample.brains });
    expect(await screen.findByText("Bulunamadı")).toBeTruthy();
  });
});

describe("the Dış Beyin chip (A1.4)", () => {
  const now = Date.parse("2026-12-01T12:00:00Z");
  const at = (ms: number) => ({
    state: "open" as const,
    link_id: null,
    opens: 0,
    last_opened_at: null,
    expires_at: new Date(now + ms).toISOString(),
  });
  const H = 3_600_000;
  const D = 24 * H;

  it("says days and hours, hours alone in the last day, and a run-out link as süresi doldu", () => {
    expect(chipTime(3 * D + 4 * H)).toBe("3 gün 4 sa");
    expect(chipTime(2 * D)).toBe("2 gün");
    expect(chipTime(5 * H + 100)).toBe("5 sa");
    expect(chipTime(60_000)).toBe("1 sa");
    expect(disOf(at(3 * D + 4 * H), now)).toMatchObject({ left: "3 gün 4 sa", days: 4 });
    expect(disOf(at(5 * H), now)).toMatchObject({ left: "5 sa", last: true });
    expect(disOf(at(-H), now)).toEqual({ state: "over" });
    // From the share state alone: no share, no chip; a draft; an ended link.
    expect(disOf(null, now)).toBeNull();
    expect(disOf({ ...at(D), state: "draft", expires_at: null }, now)).toEqual({ state: "draft" });
    expect(disOf({ ...at(D), state: "ended" }, now)).toEqual({ state: "over" });
  });

  it("draws the three states: the last day's time in yellow, the end in grey-5", () => {
    const view = render(<DisChip dis={disOf(at(5 * H), now) as DisState} />);
    const chip = view.getByRole("button", { name: "Dış Beyin · 5 sa" });
    expect(within(chip).getByText("5 sa").className).toContain("text-yellow");
    view.unmount();
    const over = render(<DisChip dis={{ state: "over" }} />);
    const done = over.getByRole("button", { name: "Dış Beyin · süresi doldu" });
    expect(done.className).toContain("text-grey-5");
    expect(done.className).not.toMatch(/(?<![:\w-])text-paper/);
    over.unmount();
    const open3 = render(<DisChip dis={disOf(at(3 * D + 4 * H), now) as DisState} />);
    expect(open3.getByText("3 gün 4 sa").className).toContain("text-paper");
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

describe("a customer's Brain: the card from the Brain button", () => {
  it("the Brain button opens the company window: groups, states, their words, Bizim için", async () => {
    const { user } = open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    await openCard(user);
    const win = await screen.findByRole("dialog", { name: "Örnek Tekstil" });
    await within(win).findByRole("region", { name: "Kim" });
    for (const g of ["Kim", "Biçim", "Ne yapar", "Nasıl çalışır"]) {
      expect(within(win).getByRole("region", { name: g })).toBeTruthy();
    }
    expect(within(win).getAllByText("Onaylı", { exact: true }).length).toBeGreaterThan(0);
    expect(within(win).getAllByText("Bizden", { exact: true }).length).toBeGreaterThan(0);
    expect(within(win).getAllByText("Bulundu", { exact: true }).length).toBeGreaterThan(0);
    expect(within(win).getByRole("button", { name: "Haritada gör" })).toBeTruthy();
    expect(within(win).getByText("Kendi sözleriyle")).toBeTruthy();
    expect(within(win).getByRole("region", { name: "Bizim için" })).toBeTruthy();
    // The phase read does not answer here: no Yol tab.
    expect(within(win).queryByRole("tab", { name: "Yol" })).toBeNull();
  });

  it("there is no Sabitle in the bar: pins live on the left strip", async () => {
    open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    expect(banner().queryByRole("button", { name: /^Sabit/ })).toBeNull();
  });
});

afterEach(() => windows.reset());

describe("Sor in a Brain", () => {
  it("is one window: typing and Enter asks this Brain in the one Ask, and the Ask page holds the same conversation", async () => {
    const { user } = open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    await user.keyboard(",");
    const field = await screen.findByRole("textbox", { name: "Örnek Tekstil Beynine sor" });
    await user.type(field, "Siparişler nerede?{Enter}");
    const win = within(document.querySelector('[data-win-id="sor-ornek-tekstil"]') as HTMLElement);
    expect(await win.findByText("Siparişler nerede?")).toBeTruthy();
    // The side column stays shut: no second chat.
    expect(screen.getByRole("complementary", { hidden: true }).getAttribute("aria-hidden")).toBe(
      "true",
    );
    await user.click(win.getByRole("button", { name: "Kapat" }));
    await user.keyboard("gs");
    await waitFor(() => expect(document.querySelector("[data-ask='page']")).toBeTruthy());
    expect(
      within(document.querySelector("[data-ask='page']") as HTMLElement).getAllByText(
        "Siparişler nerede?",
      ).length,
    ).toBeGreaterThan(0);
  });
});
