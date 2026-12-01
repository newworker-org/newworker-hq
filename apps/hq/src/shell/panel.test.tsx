import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, render, renderHook, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { closedPanel, type Panel, PanelProvider, panelReducer, usePanel } from "./panel.js";
import { SidePanel } from "./SidePanel.js";

const css = readFileSync(join(import.meta.dirname, "..", "index.css"), "utf8");
const px = (name: string) => Number(new RegExp(`${name}:\\s*(\\d+)px;`).exec(css)?.[1]);

describe("the widths (one place: index.css)", () => {
  it("the panel is 432 px, and the wide screen starts at 1600 px", () => {
    expect(px("--spacing-panel")).toBe(432);
    expect(px("--breakpoint-wide")).toBe(1600);
  });
  it("from 1600 the middle keeps its width: its top width is 1600 minus the panel", () => {
    expect(px("--spacing-page")).toBe(px("--breakpoint-wide") - px("--spacing-panel"));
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
    s = panelReducer(s, { type: "open", kind: "fact", payload: { id: "F-1" } });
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
    s = panelReducer(s, { type: "open", kind: "fact", payload: { id: "F-1" } });
    s = panelReducer(s, { type: "back" });
    expect(s.current?.kind).toBe("conversation");
    expect(s.back).toEqual([]);
    expect(panelReducer(s, { type: "back" })).toBe(s);
  });

  it("close lets go fully, and reopen brings back the same thing with its back line", () => {
    let s = open();
    s = panelReducer(s, { type: "open", kind: "fact", payload: { id: "F-1" } });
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
    s = panelReducer(s, { type: "open", kind: "fact", payload: { id: "F-1" } });
    s = panelReducer(s, { type: "close" });
    s = panelReducer(s, { type: "open", kind: "details", payload: { about: "x" } });
    expect(s.back).toEqual([]);
  });
});

function Wrap({ children }: { children: ReactNode }) {
  return <PanelProvider>{children}</PanelProvider>;
}

const held: { panel: Panel | undefined } = { panel: undefined };
function Probe() {
  held.panel = usePanel();
  return null;
}

describe("the slot in a page", () => {
  const harness = () => {
    held.panel = undefined;
    render(
      <Wrap>
        <Probe />
        <SidePanel />
      </Wrap>,
    );
    return () => held.panel as Panel;
  };
  const side = () => screen.getByRole("complementary", { hidden: true });

  it("closed it is out of sight and out of the tab order; open it is a named place", () => {
    const get = harness();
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

  it("holds the typed text and one plain line that Ask is built next", () => {
    const get = harness();
    act(() => get().open("conversation", { text: "Ne kadar?" }));
    const panel = within(side());
    expect(panel.getByText("Ne kadar?")).toBeTruthy();
    expect(panel.getByText(/bir sonraki adımda yapılacak/)).toBeTruthy();
  });

  it("shows the back line only when there is something to go back to, and back works", async () => {
    const user = userEvent.setup();
    const get = harness();
    act(() => get().open("conversation", { text: "Ne kadar?" }));
    expect(screen.queryByRole("button", { name: /geri/ })).toBeNull();
    act(() => get().open("fact", { id: "F-1" }));
    const back = screen.getByRole("button", { name: /geri/ });
    expect(back.textContent).toContain("← Konuşma");
    await user.click(back);
    expect(within(side()).getByText("Ne kadar?")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /geri/ })).toBeNull();
  });

  it("closing keeps what it showed and the scroll place; reopening restores both", () => {
    const get = harness();
    act(() => get().open("conversation", { text: "Ne kadar?" }));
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
    // Another thing is shown meanwhile and scrolled elsewhere: the place of each is its own.
    act(() => get().reopen());
    expect(top).toBe(140);
    expect(within(side()).getByText("Ne kadar?")).toBeTruthy();
    act(() => get().open("fact", { id: "F-1" }));
    expect(top).toBe(0);
    act(() => get().back());
    expect(top).toBe(140);
  });

  it("the API: open, back, close, reopen, and foldAway closes", () => {
    const { result } = renderHook(() => usePanel(), { wrapper: Wrap });
    act(() => result.current.open("fact", { id: "F-1" }));
    expect(result.current.state.open).toBe(true);
    act(() => result.current.foldAway());
    expect(result.current.state.open).toBe(false);
    act(() => result.current.reopen());
    expect(result.current.state.open).toBe(true);
    act(() => result.current.close());
    expect(result.current.state.open).toBe(false);
  });
});
