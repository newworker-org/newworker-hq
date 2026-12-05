// The side zone and the deck: Sabit takes room, Gizli is a thin handle and a rest of the pointer
// slides it over the page without moving it. The choice is kept in this browser.

import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as sample from "../test/fixtures.js";
import { headingIs, open, signedIn } from "../test/open.js";
import { POINT_MS } from "./Strip.js";

const side = () => screen.getByRole("complementary", { hidden: true });
const handle = () => screen.getByRole("button", { name: "Yan panelin kenarı" });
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
    await headingIs("Brains");
    expect(handle()).toBeTruthy();
    expect(side().getAttribute("aria-hidden")).toBe("true");
    expect(frame().getAttribute("data-panel")).toBe("closed");
  });

  it("Sabit (the start): a press on the handle opens Sor as a column that takes its room", async () => {
    const { user } = open("/brains");
    await headingIs("Brains");
    await user.click(handle());
    expect(side().getAttribute("aria-hidden")).toBe("false");
    expect(side().getAttribute("data-mode")).toBe("pin");
    expect(side().className).toContain("side:w-panel");
    expect(side().className).toContain("side:static");
    expect(screen.queryByRole("button", { name: "Yan panelin kenarı" })).toBeNull();
  });

  it("Gizli: a short rest on the handle slides it over the page; nothing moves; leaving takes it back", async () => {
    localStorage.setItem("hq.side", "tuck");
    const { user } = open("/brains");
    await headingIs("Brains");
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
    expect(within(side()).getByRole("heading", { name: "Sor" })).toBeTruthy();
    await user.hover(side());
    await user.unhover(side());
    await waitFor(() => expect(side().getAttribute("aria-hidden")).toBe("true"), {
      timeout: 1500,
    });
  });

  it("a press on its pin makes it Sabit and keeps the choice; a press on Sabit tucks it again", async () => {
    localStorage.setItem("hq.side", "tuck");
    const { user } = open("/brains");
    await headingIs("Brains");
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
    await headingIs("Brains");
    await user.click(handle());
    expect(side().className).toContain("max-rail:w-screen");
  });

  it("the frame holds its edges: nothing of it can push the page out of place", async () => {
    open("/brains");
    await headingIs("Brains");
    expect(frame().className).toContain("overflow-clip");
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
    await headingIs("Brains");
    await within(strip()).findByText("Denetçi", { selector: "[data-newest] span" });
    await app.user.hover(strip());
    await waitFor(
      () => expect(strip().querySelector("[data-grown]")?.getAttribute("data-grown")).toBe("true"),
      { timeout: POINT_MS * 4 },
    );
    return app;
  }

  it("pulled up it has three tabs, Şimdi, Sırada and Sorunlar, with a count where a list has a source", async () => {
    await peek();
    const tabs = within(strip()).getAllByRole("tab", { hidden: true });
    expect(tabs.map((t) => t.textContent)).toEqual(["Şimdi4", "Sırada", "Sorunlar2"]);
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
  });

  it("Şimdi lists the newest steps; Sorunlar lists the steps that failed or were blocked, with their state", async () => {
    const { user } = await peek();
    const list = () => within(strip()).getAllByRole("listitem", { hidden: true });
    expect(list()).toHaveLength(4);
    await user.click(within(strip()).getByRole("tab", { name: /Sorunlar/ }));
    expect(list().map((li) => li.textContent)).toEqual([
      "14.00Denetçikontrol edildi · https://ornek.example.com/ · Örnek Şirketengellendi",
      "14.00Okuyucuindirildi · kayit.pdf · Örnek Şirketolmadı",
    ]);
  });

  it("Sırada says plainly that the queue has no source yet, and shows no number", async () => {
    const { user } = await peek();
    await user.click(within(strip()).getByRole("tab", { name: "Sırada" }));
    expect(within(strip()).getByText("Sıradaki işler henüz görünmüyor.")).toBeTruthy();
    expect(within(strip()).queryAllByRole("listitem", { hidden: true })).toHaveLength(0);
  });

  it("a quiet Sorunlar says so in one line", async () => {
    const app = open("/brains", feed(sample.step(1)));
    await headingIs("Brains");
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
