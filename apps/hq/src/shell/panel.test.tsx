import { readFileSync } from "node:fs";
import { join } from "node:path";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, render, renderHook, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { makeQueryClient } from "../api/queries.js";
import { AskProvider } from "../ask/store.js";
import { KeyboardProvider } from "./keyboard.js";
import { closedPanel, type Panel, PanelProvider, panelReducer, usePanel } from "./panel.js";
import { SidePanel } from "./SidePanel.js";

const css = readFileSync(join(import.meta.dirname, "..", "index.css"), "utf8");
const px = (name: string) => Number(new RegExp(`${name}:\\s*(\\d+)px;`).exec(css)?.[1]);

describe("the widths (one place: index.css)", () => {
  it("the panel is 432 px, and the wide screen starts at 1648 px (1600 and the 48 px rail)", () => {
    expect(px("--spacing-panel")).toBe(432);
    expect(px("--breakpoint-wide")).toBe(1648);
  });
  it("from 1648 the middle keeps its width: its top width is 1648 minus the rail and the panel", () => {
    expect(px("--spacing-page")).toBe(
      px("--breakpoint-wide") - px("--spacing-rail") - px("--spacing-panel"),
    );
  });
  it("from 1024 the middle narrows by the panel; under 1024 the panel lies over the page", () => {
    expect(px("--breakpoint-side")).toBe(1024);
  });
  it("opens and closes with the panel's time and easing, never a number of milliseconds", () => {
    expect(css).toMatch(/--nw-panel:\s*320ms;/);
    const panel = readFileSync(join(import.meta.dirname, "SidePanel.tsx"), "utf8");
    expect(panel).toContain("duration-(--nw-panel)");
    expect(panel).toContain("ease-(--nw-ease)");
    expect(panel).not.toMatch(/duration-\d/);
  });
});

describe("the slot's rules (the reducer)", () => {
  const open = (s = closedPanel, kind = "conversation" as const, text = "a") =>
    panelReducer(s, { type: "open", kind, payload: { text } });

  it("never opens by itself: it starts closed and holds nothing", () => {
    expect(closedPanel).toMatchObject({ open: false, current: null, back: [] });
    expect(panelReducer(closedPanel, { type: "reopen" })).toBe(closedPanel);
    expect(panelReducer(closedPanel, { type: "back" })).toBe(closedPanel);
  });

  it("open takes a kind and a payload", () => {
    const s = open();
    expect(s.open).toBe(true);
    expect(s.current).toMatchObject({ kind: "conversation", payload: { text: "a" } });
  });

  it("opening something else puts what it showed on the back line, one at a time", () => {
    let s = open();
    s = panelReducer(s, {
      type: "open",
      kind: "fact",
      payload: { slug: "ornek-sirket", id: "F-1" },
    });
    s = panelReducer(s, { type: "open", kind: "details", payload: { about: "x" } });
    expect(s.current?.kind).toBe("details");
    expect(s.back.map((e) => e.kind)).toEqual(["conversation", "fact"]);
  });

  it("opening what is already shown changes nothing", () => {
    const s = open();
    expect(open(s)).toBe(s);
  });

  it("back goes to what it showed before, and the line shortens", () => {
    let s = open();
    s = panelReducer(s, {
      type: "open",
      kind: "fact",
      payload: { slug: "ornek-sirket", id: "F-1" },
    });
    s = panelReducer(s, { type: "back" });
    expect(s.current?.kind).toBe("conversation");
    expect(s.back).toEqual([]);
    expect(panelReducer(s, { type: "back" })).toBe(s);
  });

  it("close lets go fully, and reopen brings back the same thing with its back line", () => {
    let s = open();
    s = panelReducer(s, {
      type: "open",
      kind: "fact",
      payload: { slug: "ornek-sirket", id: "F-1" },
    });
    const shown = s.current;
    s = panelReducer(s, { type: "close" });
    expect(s.open).toBe(false);
    expect(panelReducer(s, { type: "back" })).toBe(s);
    s = panelReducer(s, { type: "reopen" });
    expect(s.open).toBe(true);
    expect(s.current).toBe(shown);
    expect(s.back.map((e) => e.kind)).toEqual(["conversation"]);
  });

  it("the answer-ready mark: set only while closed, cleared by opening or reopening", () => {
    let s = open();
    expect(panelReducer(s, { type: "ready" })).toBe(s);
    s = panelReducer(s, { type: "close" });
    s = panelReducer(s, { type: "ready" });
    expect(s.ready).toBe(true);
    expect(panelReducer(s, { type: "reopen" }).ready).toBe(false);
    expect(open(s, "fact" as never).ready).toBe(false);
  });

  it("opening from closed starts fresh: the old back line goes with what was let go", () => {
    let s = open();
    s = panelReducer(s, {
      type: "open",
      kind: "fact",
      payload: { slug: "ornek-sirket", id: "F-1" },
    });
    s = panelReducer(s, { type: "close" });
    s = panelReducer(s, { type: "open", kind: "details", payload: { about: "x" } });
    expect(s.back).toEqual([]);
  });
});

function Wrap({ children }: { children: ReactNode }) {
  return <PanelProvider>{children}</PanelProvider>;
}
// The slot holds the conversation, which needs the Ask state and a router.
function Slot({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={makeQueryClient()}>
      <PanelProvider>
        <AskProvider>
          <KeyboardProvider>{children}</KeyboardProvider>
        </AskProvider>
      </PanelProvider>
    </QueryClientProvider>
  );
}

const held: { panel: Panel | undefined } = { panel: undefined };
function Probe() {
  held.panel = usePanel();
  return null;
}

describe("the slot in a page", () => {
  const harness = async () => {
    held.panel = undefined;
    const root = createRootRoute({
      component: () => (
        <Slot>
          <Probe />
          <SidePanel />
        </Slot>
      ),
    });
    const router = createRouter({
      routeTree: root,
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });
    render(<RouterProvider router={router} />);
    await screen.findByRole("complementary", { hidden: true });
    return () => held.panel as Panel;
  };
  const side = () => screen.getByRole("complementary", { hidden: true });

  it("closed it is out of sight and out of the tab order; open it is a named place", async () => {
    const get = await harness();
    expect(side().getAttribute("aria-hidden")).toBe("true");
    expect(side().hasAttribute("inert")).toBe(true);
    expect(side().className).toContain("side:w-0");
    act(() => get().open("conversation", { text: "Ne kadar?" }));
    expect(side().getAttribute("aria-hidden")).toBe("false");
    expect(side().hasAttribute("inert")).toBe(false);
    expect(side().className).toContain("side:w-panel");
    expect(side().getAttribute("data-open")).toBe("true");
    // Under 1024 px it lies over the page: fixed, with the same width.
    expect(side().className).toContain("fixed");
    expect(side().className).toContain("w-panel");
  });

  it("holds the conversation: a question handed over is asked, in the panel's own field", async () => {
    const get = await harness();
    act(() => get().open("conversation", { text: "Ne kadar?" }));
    const panel = within(side());
    expect(panel.getAllByText("Ne kadar?").length).toBeGreaterThan(0);
    expect(panel.getByRole("textbox", { name: "Beyin'e sor" })).toBeTruthy();
  });

  it("shows the back line only when there is something to go back to, and back works", async () => {
    const user = userEvent.setup();
    const get = await harness();
    act(() => get().open("conversation", { text: "" }));
    expect(screen.queryByRole("button", { name: /Geri/ })).toBeNull();
    act(() => get().open("fact", { slug: "ornek-sirket", id: "F-1" }));
    const back = screen.getByRole("button", { name: /Geri/ });
    expect(back.textContent).toContain("← Konuşma");
    await user.click(back);
    expect(within(side()).getByRole("textbox", { name: "Beyin'e sor" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Geri/ })).toBeNull();
  });

  it("a thing is titled with its own name, here and on the back line", async () => {
    const get = await harness();
    act(() => get().open("thing", { slug: "ornek-sirket", id: "T-1", name: "Örnek Proje" }));
    expect(within(side()).getByRole("heading", { name: "Örnek Proje" })).toBeTruthy();
    act(() => get().open("details", { about: "x" }));
    expect(screen.getByRole("button", { name: /Geri/ }).textContent).toContain("← Örnek Proje");
  });

  it("a back button whose two titles are the same says Geri, and names the page in its label", async () => {
    const user = userEvent.setup();
    const get = await harness();
    act(() => get().open("thing", { slug: "ornek-sirket", id: "T-1", name: "Örnek Proje" }));
    act(() => get().open("thing", { slug: "ornek-sirket", id: "T-2", name: "Örnek Proje" }));
    const back = screen.getByRole("button", { name: "Geri: Örnek Proje" });
    expect(back.textContent).toBe("← Geri");
    await user.click(back);
    expect(screen.queryByRole("button", { name: /Geri/ })).toBeNull();
  });

  it("closing keeps what it showed and the scroll place; reopening restores both", async () => {
    const get = await harness();
    act(() => get().open("fact", { slug: "ornek-sirket", id: "F-1" }));
    const box = side().querySelector<HTMLElement>(".overflow-auto");
    if (!box) throw new Error("no scroll box");
    // jsdom does not scroll: the box keeps the number it was given, as a browser would.
    let top = 0;
    const place = (n: number) => {
      top = n;
    };
    Object.defineProperty(box, "scrollTop", { get: () => top, set: place });
    top = 140;
    act(() => get().close());
    expect(side().getAttribute("aria-hidden")).toBe("true");
    act(() => get().reopen());
    expect(top).toBe(140);
    expect(within(side()).getByRole("heading", { name: "Bilgi", level: 2 })).toBeTruthy();
    // Another thing is shown meanwhile and scrolled elsewhere: the place of each is its own.
    act(() => get().open("details", { about: "yok" }));
    expect(top).toBe(0);
    act(() => get().back());
    expect(top).toBe(140);
  });

  it("the API: open, back, close, reopen, and foldAway closes", () => {
    const { result } = renderHook(() => usePanel(), { wrapper: Wrap });
    act(() => result.current.open("fact", { slug: "ornek-sirket", id: "F-1" }));
    expect(result.current.state.open).toBe(true);
    act(() => result.current.foldAway());
    expect(result.current.state.open).toBe(false);
    act(() => result.current.reopen());
    expect(result.current.state.open).toBe(true);
    act(() => result.current.close());
    expect(result.current.state.open).toBe(false);
  });
});
