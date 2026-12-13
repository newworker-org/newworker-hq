// The side zone: Sabit takes room, Gizli is a thin handle and a rest of the pointer
// slides it over the page without moving it. The choice is kept in this browser.

import type { BrainCard } from "@hq/contracts";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as sample from "../test/fixtures.js";
import { headingIs, open, signedIn } from "../test/open.js";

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
    const { user } = open("/brains?ask=empty&open=1");
    await headingIs("Beyinler");
    await waitFor(() => expect(side().getAttribute("aria-hidden")).toBe("false"));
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
      const { user } = open("/brains?ask=empty&open=1");
      await headingIs("Beyinler");
      await waitFor(() => expect(side().getAttribute("aria-hidden")).toBe("false"));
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

describe("the strip in a customer's Onlar view", () => {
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
  });
});
