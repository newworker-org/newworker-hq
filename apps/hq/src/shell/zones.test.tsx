// The side zone and the deck: Sabit takes room, Gizli is a thin handle and a rest of the pointer
// slides it over the page without moving it. The choice is kept in this browser.

import type { BrainCard } from "@hq/contracts";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as sample from "../test/fixtures.js";
import { headingIs, open, signedIn } from "../test/open.js";
import { POINT_MS } from "./Strip.js";

const side = () => screen.getByRole("complementary", { hidden: true });
const handle = () => screen.getByRole("button", { name: "Yan paneli aç" });
const strip = () => screen.getByRole("contentinfo");
const frame = () => document.querySelector("[data-panel]") as HTMLElement;

const feed = (...steps: unknown[]) =>
  ({
    ...signedIn,
    "GET /api/live": [200, { steps, cursor: "9", reset: false }],
    "GET /api/live?after=9": [200, { steps: [], cursor: "9", reset: false }],
  }) as const;

describe("the side zone", () => {
  it("at rest only a thin handle shows on the right edge, and nothing takes room", async () => {
    open("/brains");
    await headingIs("Beyinler");
    expect(handle()).toBeTruthy();
    expect(side().getAttribute("aria-hidden")).toBe("true");
    expect(frame().getAttribute("data-panel")).toBe("closed");
  });

  it("Sabit (the start): a press on the handle opens Sor as a column that takes its room", async () => {
    const { user } = open("/brains");
    await headingIs("Beyinler");
    await user.click(handle());
    expect(side().getAttribute("aria-hidden")).toBe("false");
    expect(side().getAttribute("data-mode")).toBe("pin");
    expect(side().className).toContain("side:w-panel");
    expect(side().className).toContain("side:static");
    expect(screen.queryByRole("button", { name: "Yan paneli aç" })).toBeNull();
  });

  it("Gizli: a short rest on the handle slides it over the page; nothing moves; leaving takes it back", async () => {
    localStorage.setItem("hq.side", "tuck");
    const { user } = open("/brains");
    await headingIs("Beyinler");
    expect(side().getAttribute("data-mode")).toBe("tuck");
    await user.hover(handle());
    // Not at once: the pointer must rest.
    expect(side().getAttribute("aria-hidden")).toBe("true");
    await waitFor(() => expect(side().getAttribute("aria-hidden")).toBe("false"), {
      timeout: 1000,
    });
    // It lies over the page: it is out of the flow at every width, and the page's room is the same.
    expect(side().className).toContain("fixed");
    expect(side().className).not.toContain("side:static");
    expect(side().className).not.toContain("side:w-panel");
    expect(frame().getAttribute("data-panel")).toBe("closed");
    // It is a place of its own, with the pin and a word for what it holds.
    // With nothing selected it is Sor, the question: the conversation, not an empty box.
    expect(within(side()).getByRole("region", { name: "Konuşma" })).toBeTruthy();
    expect(within(side()).queryByRole("heading", { name: "Sor" })).toBeNull();
    await user.hover(side());
    await user.unhover(side());
    await waitFor(() => expect(side().getAttribute("aria-hidden")).toBe("true"), {
      timeout: 1500,
    });
  });

  it("a press on its pin makes it Sabit and keeps the choice; a press on Sabit tucks it again", async () => {
    localStorage.setItem("hq.side", "tuck");
    const { user } = open("/brains");
    await headingIs("Beyinler");
    await user.keyboard(",");
    expect(side().getAttribute("aria-hidden")).toBe("false");
    // Tucked, an opened panel lies over the page and takes no room.
    expect(side().className).not.toContain("side:w-panel");
    await user.click(within(side()).getByRole("button", { name: "Yan paneli sabitle" }));
    expect(localStorage.getItem("hq.side")).toBe("pin");
    expect(side().className).toContain("side:w-panel");
    await user.click(within(side()).getByRole("button", { name: "Yan paneli sabitle" }));
    expect(localStorage.getItem("hq.side")).toBe("tuck");
  });

  it("under 760 px it is a sheet as wide as the screen", async () => {
    const { user } = open("/brains");
    await headingIs("Beyinler");
    await user.click(handle());
    expect(side().className).toContain("max-rail:w-screen");
  });

  it("the frame holds its edges: nothing of it can push the page out of place", async () => {
    open("/brains");
    await headingIs("Beyinler");
    expect(frame().className).toContain("overflow-clip");
  });
});

describe("the side zone, tucked and let in from the edge", () => {
  beforeEach(() => localStorage.setItem("hq.side", "tuck"));
  async function letIn() {
    const app = open("/brains");
    await headingIs("Beyinler");
    await app.user.hover(handle());
    await waitFor(() => expect(side().getAttribute("aria-hidden")).toBe("false"), {
      timeout: 1000,
    });
    return app;
  }

  it("Sabitle keeps it: it stays, as a column that takes its room, with the conversation in it", async () => {
    const { user } = await letIn();
    await user.click(within(side()).getByRole("button", { name: "Yan paneli sabitle" }));
    expect(localStorage.getItem("hq.side")).toBe("pin");
    await waitFor(() => expect(frame().getAttribute("data-panel")).toBe("open"));
    expect(side().getAttribute("aria-hidden")).toBe("false");
    expect(side().className).toContain("side:w-panel");
    expect(within(side()).getByRole("region", { name: "Konuşma" })).toBeTruthy();
  });

  it("Kapat lets go of it", async () => {
    const { user } = await letIn();
    await user.click(within(side()).getByRole("button", { name: "Kapat" }));
    await waitFor(() => expect(side().getAttribute("aria-hidden")).toBe("true"));
    expect(frame().getAttribute("data-panel")).toBe("closed");
  });

  it("the handle is a 4 px column in the row, not a strip laid over the page", async () => {
    open("/brains");
    await headingIs("Beyinler");
    expect(handle().className).toContain("w-1");
    expect(handle().className).toContain("flex-none");
    expect(handle().className).not.toContain("fixed");
  });

  it("a tap on a touch screen only opens it: Sabit is not saved", async () => {
    open("/brains");
    await headingIs("Beyinler");
    const tap = new MouseEvent("click", { bubbles: true });
    Object.defineProperty(tap, "pointerType", { value: "touch" });
    fireEvent(handle(), tap);
    await waitFor(() => expect(side().getAttribute("aria-hidden")).toBe("false"));
    expect(localStorage.getItem("hq.side")).toBe("tuck");
    expect(side().className).not.toContain("side:w-panel");
  });

  it("changing Sabit and Gizli while open moves the page over 320 ms through a spacer, not in one frame", async () => {
    const animate = vi.fn(() => ({ cancel() {} }));
    vi.stubGlobal("matchMedia", (q: string) => ({
      matches: q.includes("min-width: 1024"),
      addEventListener() {},
      removeEventListener() {},
    }));
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(432);
    HTMLElement.prototype.animate = animate as never;
    try {
      const { user } = open("/brains");
      await headingIs("Beyinler");
      await user.keyboard(",");
      const spacer = () => document.querySelector("[data-spacer]") as HTMLElement;
      expect(side().getAttribute("aria-hidden")).toBe("false");
      // Gizli to Sabit: the column comes into the flow, the spacer carries minus its width to nothing.
      await user.click(within(side()).getByRole("button", { name: "Yan paneli sabitle" }));
      expect(animate).toHaveBeenLastCalledWith(
        [{ marginInlineStart: "-432px" }, { marginInlineStart: "0px" }],
        expect.objectContaining({ duration: 320 }),
      );
      // Sabit to Gizli: it leaves the flow, the spacer holds its width and gives it back.
      await user.click(within(side()).getByRole("button", { name: "Yan paneli sabitle" }));
      expect(animate).toHaveBeenLastCalledWith(
        [{ inlineSize: "432px" }, { inlineSize: "0px" }],
        expect.objectContaining({ duration: 320 }),
      );
      expect(spacer()).toBeTruthy();
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
      delete (HTMLElement.prototype as { animate?: unknown }).animate;
    }
  });
});

describe("the deck", () => {
  const at = (h: number, m: number, s: number) =>
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 27, h, m, s) });
  beforeEach(() => at(14, 0, 5));

  const many = [
    sample.step(1, { task_id: "00000000-0000-4000-8000-000000000101" }),
    sample.step(2, {
      task_id: "00000000-0000-4000-8000-000000000102",
      worker: "reader",
      verb: "read",
    }),
    sample.step(3, {
      task_id: "00000000-0000-4000-8000-000000000103",
      worker: "reader",
      verb: "fetched",
      state: "failed",
      target: "kayit.pdf",
    }),
    sample.step(4, {
      task_id: "00000000-0000-4000-8000-000000000104",
      worker: "checker",
      verb: "checked",
      state: "blocked",
    }),
  ];

  async function peek() {
    const app = open("/brains", feed(...many));
    await headingIs("Beyinler");
    await within(strip()).findByText("Denetçi", { selector: "[data-newest] span" });
    await app.user.hover(strip());
    await waitFor(
      () => expect(strip().querySelector("[data-grown]")?.getAttribute("data-grown")).toBe("true"),
      { timeout: POINT_MS * 4 },
    );
    return app;
  }

  it("pulled up it has the tabs that have a source, Şimdi and Sorunlar; Sırada waits for its source", async () => {
    await peek();
    const tabs = within(strip()).getAllByRole("tab", { hidden: true });
    // Şimdi counts the tasks working now; Sorunlar reads only the latest lines, so it has no count.
    expect(tabs.map((t) => t.textContent)).toEqual(["Şimdi4", "Sorunlar"]);
    expect(within(strip()).queryByRole("tab", { name: "Sırada", hidden: true })).toBeNull();
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
  });

  it("Şimdi lists the newest steps; Sorunlar lists the steps that failed or were blocked, with their state", async () => {
    const { user } = await peek();
    const list = () => within(strip()).getAllByRole("listitem", { hidden: true });
    expect(list()).toHaveLength(4);
    await user.click(within(strip()).getByRole("tab", { name: /Sorunlar/ }));
    expect(list().map((li) => li.textContent)).toEqual([
      "14:00Denetçiornek.example.com kontrol · Örnek Şirketengellendi",
      "14:00Okuyucukayit.pdf indirme · Örnek Şirketolmadı",
    ]);
  });

  it("Şimdi has one row for each working task, with its newest step; Sorunlar skips a step the task did again", async () => {
    const t = (n: number) => `00000000-0000-4000-8000-00000000030${n}`;
    const steps = [
      // Old: not working now.
      { ...sample.step(1, { task_id: t(3) }), at: new Date(2026, 10, 27, 13, 0, 0).toISOString() },
      sample.step(2, { task_id: t(1), worker: "reader", verb: "fetched", state: "failed" }),
      sample.step(3, { task_id: t(1), worker: "reader", verb: "fetched", state: "ok" }),
      sample.step(4, { task_id: t(1), worker: "reader", verb: "read", state: "ok" }),
      sample.step(5, { task_id: t(2), worker: "checker", verb: "checked", state: "blocked" }),
    ];
    const app = open("/brains", feed(...steps));
    await headingIs("Beyinler");
    await within(strip()).findByText("Denetçi", { selector: "[data-newest] span" });
    await app.user.hover(strip());
    await waitFor(
      () => expect(strip().querySelector("[data-grown]")?.getAttribute("data-grown")).toBe("true"),
      { timeout: POINT_MS * 4 },
    );
    const list = () => within(strip()).getAllByRole("listitem", { hidden: true });
    // Two tasks, two rows: the reader's newest step (read) and the checker's.
    expect(list().map((li) => li.textContent?.slice(5, 14))).toEqual(["Denetçior", "Okuyucuor"]);
    expect(within(strip()).getAllByRole("tab", { hidden: true })[0]?.textContent).toBe("Şimdi2");
    await app.user.click(within(strip()).getByRole("tab", { name: /Sorunlar/ }));
    // The reader's failed step was fetched again and went through: it is not a problem.
    expect(list().map((li) => li.textContent)).toEqual([
      "14:00Denetçiornek.example.com kontrol · Örnek Şirketengellendi",
    ]);
  });

  it("the arrow keys move between the deck's tabs, and only the chosen tab is in the tab order", async () => {
    const { user } = await peek();
    const tabs = () => within(strip()).getAllByRole("tab", { hidden: true });
    expect(tabs().map((t) => t.getAttribute("tabindex"))).toEqual(["0", "-1"]);
    tabs()[0]?.focus();
    await user.keyboard("{ArrowRight}");
    expect(tabs()[1]?.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs()[1]);
    await user.keyboard("{ArrowRight}");
    expect(tabs()[0]?.getAttribute("aria-selected")).toBe("true");
    await user.keyboard("{End}");
    expect(tabs()[1]?.getAttribute("aria-selected")).toBe("true");
    await user.keyboard("{Home}");
    expect(tabs()[0]?.getAttribute("aria-selected")).toBe("true");
  });

  it("a quiet Sorunlar says so in one line", async () => {
    const app = open("/brains", feed(sample.step(1)));
    await headingIs("Beyinler");
    await within(strip()).findByText("Model denemesi", { selector: "[data-newest] span" });
    await app.user.hover(strip());
    await waitFor(
      () => expect(strip().querySelector("[data-grown]")?.getAttribute("data-grown")).toBe("true"),
      { timeout: POINT_MS * 4 },
    );
    await app.user.click(within(strip()).getByRole("tab", { name: /Sorunlar/ }));
    expect(within(strip()).getByText("Durmuş ya da olmamış bir iş yok.")).toBeTruthy();
  });

  it("Sabit takes its room above the strip, is kept in this browser, and under 760 px it is a sheet", async () => {
    const { user } = await peek();
    const grown = () => strip().querySelector("[data-grown]") as HTMLElement;
    expect(grown().className).toContain("absolute");
    expect(grown().className).toContain("max-rail:fixed");
    await user.click(within(strip()).getByRole("button", { name: "Alt şeridi sabitle" }));
    expect(localStorage.getItem("hq.deck")).toBe("pin");
    expect(grown().className).not.toContain("absolute bottom-full");
    expect(grown().className).toContain("relative");
    expect(
      within(strip())
        .getByRole("button", { name: /Canlı şerit/ })
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });
});

describe("the strip and the deck in a customer's Onlar view", () => {
  const cust = {
    ...(sample.brains[4] as BrainCard),
    slug: "ornek-tekstil",
    name: "Örnek Tekstil",
    phase: "P3" as const,
  };
  it("show only that Brain's steps, in Biz and in Onlar (W2.1: inside a Brain the strip is that Brain's)", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 27, 14, 0, 5) });
    const mine = sample.step(1, {
      task_id: "00000000-0000-4000-8000-000000000401",
      brain_slug: "ornek-tekstil",
      brain_name: "Örnek Tekstil",
      target: "kendi.pdf",
    });
    const other = sample.step(2, {
      task_id: "00000000-0000-4000-8000-000000000402",
      brain_slug: "ornek-danismanlik",
      brain_name: "Örnek Danışmanlık",
      target: "baska.pdf",
    });
    const { user } = open("/brains/ornek-tekstil", {
      ...feed(mine, other),
      "GET /api/brains": [200, { brains: [...sample.brains.slice(0, 4), cust] }],
      "GET /api/brains/ornek-tekstil": [200, { ...sample.brain, brain: cust }],
    });
    await headingIs("Örnek Tekstil");
    // Biz: this Brain's steps only; the other Brain's newest line is not here.
    expect(await within(strip()).findAllByText(/kendi\.pdf/)).toBeTruthy();
    expect(strip().textContent).not.toMatch(/baska/);
    await user.click(within(screen.getByRole("banner")).getByRole("button", { name: "Onlar" }));
    await waitFor(() => expect(strip().textContent).not.toMatch(/baska|Örnek Danışmanlık/));
    expect(strip().textContent).toMatch(/kendi\.pdf/);
    const rows = within(strip()).getAllByRole("listitem", { hidden: true });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.textContent).toContain("Örnek Tekstil");
  });
});
