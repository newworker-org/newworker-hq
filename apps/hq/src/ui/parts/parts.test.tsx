import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { Plus } from "lucide-react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LAYER, LAYERS } from "../layers.js";
import { Button } from "./Button.js";
import { DialogBody } from "./Dialog.js";
import { Field } from "./Field.js";
import {
  Flow,
  FlowFigures,
  FlowPanel,
  type FlowProps,
  FlowTile,
  stuckLine,
  waitLine,
} from "./Flow.js";
import { HqMenu } from "./HqMenu.js";
import { menuRows } from "./hqMenuRows.js";
import { Menu } from "./Menu.js";
import { type PublicState, PublicTag, publicOf } from "./PublicTag.js";
import { STATES } from "./state.js";
import { toasts } from "./Toast.js";
import {
  createWindows,
  MAX_WINDOWS,
  MIN_H,
  MIN_W,
  type Win,
  WindowLayer,
  windows,
} from "./Window.js";

const win = (id: string, pinned = false): Win => ({
  id,
  mode: "serbest",
  title: `Örnek ${id}`,
  brain: { name: "Örnek Lojistik", colour: 2 },
  pinned,
});

describe("the layers", () => {
  it("are the eight of design/README.md 11.1, bottom to top, each one z step", () => {
    expect(LAYERS).toEqual(["page", "float", "window", "strip", "menu", "drop", "dialog", "toast"]);
    const z = LAYERS.map((name) => Number(LAYER[name].slice(2)));
    expect(z).toEqual([...z].sort((a, b) => a - b));
  });
});

describe("the states", () => {
  it("are those of 11.3, with the long wait as a kind of loading", () => {
    expect(STATES).toEqual([
      "rest",
      "hover",
      "pressed",
      "focus",
      "loading",
      "loading-long",
      "empty",
      "error",
      "done",
      "selected",
    ]);
  });
});

describe("Button", () => {
  it("is pressed on pointer-down, straight on the element, and lets go on release", () => {
    render(<Button label="Kaydet" />);
    const button = screen.getByRole("button", { name: "Kaydet" });
    fireEvent.pointerDown(button, { button: 0 });
    expect(button.hasAttribute("data-pressed")).toBe(true);
    fireEvent.pointerUp(window);
    expect(button.hasAttribute("data-pressed")).toBe(false);
  });

  it("says pressed and expanded to a screen reader, and draws a pressed one apart from hover", () => {
    render(<Button label="Aç" pressed expanded={false} />);
    const button = screen.getByRole("button", { name: "Aç" });
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(button.className).toContain("border-paper");
    expect(button.className).not.toContain("border-grey-3");
  });

  it("does nothing on a second press while it works, and keeps its words", () => {
    const press = vi.fn();
    render(<Button label="Kaydet" loading onPress={press} />);
    const button = screen.getByRole("button", { name: "Kaydet" });
    fireEvent.click(button);
    expect(press).not.toHaveBeenCalled();
    expect(button.getAttribute("aria-busy")).toBe("true");
  });

  it("says what it waits for after 10 s of loading", () => {
    vi.useFakeTimers();
    render(<Button label="Kaydet" loading waitLine="Sunucu bekleniyor" />);
    expect(screen.queryByText("Sunucu bekleniyor")).toBeNull();
    act(() => void vi.advanceTimersByTime(10_000));
    expect(screen.getByText("Sunucu bekleniyor")).toBeTruthy();
  });

  it("carries a forced state for the bench and no other", () => {
    render(<Button label="Kaydet" force="hover" />);
    expect(screen.getByRole("button").getAttribute("data-force")).toBe("hover");
  });
});

describe("Field", () => {
  it("is checked on leaving, never while typing, and keeps the value", () => {
    const check = (v: string) => (v.startsWith("Örnek") ? null : "Ad Örnek ile başlamalı.");
    render(<Field label="Ad" check={check} />);
    const box = screen.getByLabelText("Ad") as HTMLInputElement;
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "Yanlış" } });
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.blur(box);
    expect(screen.getByRole("alert").textContent).toBe("Ad Örnek ile başlamalı.");
    expect(box.value).toBe("Yanlış");
  });

  it("clears with Esc what was typed since the focus came, and sends one line with Enter", () => {
    const send = vi.fn();
    render(<Field label="Ad" onSend={send} />);
    const box = screen.getByLabelText("Ad") as HTMLInputElement;
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "Örnek" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(send).toHaveBeenCalledWith("Örnek");
    fireEvent.keyDown(box, { key: "Escape" });
    expect(box.value).toBe("");
  });
});

describe("Dialog", () => {
  it("acts only when the typed name is right, and says so when it is wrong", () => {
    const act = vi.fn();
    render(
      <DialogBody
        title="Silinsin mi?"
        lines={["Geri alınamaz."]}
        typeName="Örnek Lojistik"
        act="Sil"
        danger
        onAct={act}
        typed="Örnek Loj"
      />,
    );
    expect(screen.getByRole("alert").textContent).toContain("Ad tutmuyor");
    fireEvent.click(screen.getByRole("button", { name: "Sil" }));
    expect(act).not.toHaveBeenCalled();
  });
});

describe("the windows", () => {
  beforeEach(() => {
    windows.reset();
    toasts.clear();
  });

  it("are at most three: a fourth closes the oldest unpinned one, and a toast offers it back", () => {
    windows.open(win("a", true));
    windows.open(win("b"));
    windows.open(win("c"));
    windows.open(win("d"));
    expect(windows.get().map((w) => w.id)).toEqual(["a", "c", "d"]);
    expect(windows.get()).toHaveLength(MAX_WINDOWS);
    expect(toasts.get()?.line).toBe("Örnek b kapandı");
    expect(toasts.get()?.action?.label).toBe("Geri aç");
  });

  it("give the focus back to what opened them when they close with the focus inside (G0, 12 Dec)", () => {
    const opener = document.createElement("button");
    const inside = document.createElement("button");
    const box = document.createElement("section");
    box.setAttribute("data-win-id", "a");
    box.append(inside);
    document.body.append(opener, box);
    try {
      opener.focus();
      windows.open(win("a"));
      inside.focus();
      windows.close("a");
      expect(document.activeElement).toBe(opener);
    } finally {
      opener.remove();
      box.remove();
    }
  });

  it("follow a page change only when pinned", () => {
    windows.open(win("a", true));
    windows.open(win("b"));
    windows.leavePage();
    expect(windows.get().map((w) => w.id)).toEqual(["a"]);
  });

  it("close nothing behind the person's back when all three are pinned", () => {
    for (const id of ["a", "b", "c"]) windows.open(win(id, true));
    windows.open(win("d"));
    expect(windows.get().map((w) => w.id)).toEqual(["a", "b", "c"]);
  });

  it("opened again while it fades: it stays, and the old close does not take the new one", () => {
    vi.useFakeTimers();
    try {
      windows.open(win("a"));
      windows.close("a");
      windows.open(win("a"));
      expect(windows.get().map((w) => [w.id, w.closing ?? false])).toEqual([["a", false]]);
      vi.advanceTimersByTime(300);
      expect(windows.get().map((w) => w.id)).toEqual(["a"]);
      // Closed, gone, opened again: the first close's timer is spent.
      windows.close("a");
      windows.remove("a");
      windows.open(win("a"));
      vi.advanceTimersByTime(300);
      expect(windows.get().map((w) => w.id)).toEqual(["a"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("close in two moves: marked closing (the 180 fade), then removed", () => {
    windows.open(win("a"));
    windows.close("a");
    expect(windows.get()[0]?.closing).toBe(true);
    windows.remove("a");
    expect(windows.get()).toEqual([]);
  });
});

describe("the one window part (B1)", () => {
  beforeEach(() => toasts.remove());

  const odak = (id: string, extra: Partial<Win> = {}): Win => ({
    id,
    mode: "odak",
    title: `Örnek ${id}`,
    brain: { name: "Örnek Lojistik", colour: 2 },
    body: <Field label="Örnek alan" />,
    foot: { sum: "31 örnek dosya", actions: <Button kind="main" label="İleri" /> },
    ...extra,
  });

  it("odak: one at a time, a new one takes the old one's place", () => {
    const store = createWindows();
    const gone = vi.fn();
    store.open(odak("a", { onClose: gone }));
    store.open(odak("b"));
    expect(store.get().map((w) => w.id)).toEqual(["b"]);
    expect(gone).toHaveBeenCalledWith("replace");
  });

  it("odak with a running job: Esc folds it into the tile the caller names, or closes it when there is none", () => {
    const store = createWindows();
    const tile = document.createElement("div");
    store.open(odak("a", { running: true, foldTo: () => tile }));
    store.escape("a");
    expect(store.get()[0]?.folding).toBe(true);
    store.open(odak("b", { running: true, foldTo: () => null }));
    store.escape("b");
    expect(store.get().find((w) => w.id === "b")?.closing).toBe(true);
    store.open(odak("c"));
    store.escape("c");
    expect(store.get().find((w) => w.id === "c")?.closing).toBe(true);
  });

  it("odak, drawn: the page dims, the first field has the focus, Tab stays inside, Esc closes and the focus goes back", () => {
    const store = createWindows();
    const opener = document.createElement("button");
    document.body.append(opener);
    try {
      render(<WindowLayer store={store} stage follow={false} />);
      opener.focus();
      act(() => store.open(odak("a")));
      const box = screen.getByRole("dialog", { name: "Örnek Lojistik · Örnek a" });
      expect(box.getAttribute("aria-modal")).toBe("true");
      expect(document.querySelector("[data-win-dim]")).toBeTruthy();
      expect(document.activeElement).toBe(screen.getByLabelText("Örnek alan"));
      expect(within(box).getByText("31 örnek dosya")).toBeTruthy();
      // Tab from the last control comes back to the first.
      const all = [...box.querySelectorAll<HTMLElement>("button,input")];
      all[all.length - 1]?.focus();
      fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Tab" });
      expect(box.contains(document.activeElement)).toBe(true);
      fireEvent.keyDown(box, { key: "Escape" });
      // No motion in the test's page: it is gone at once.
      expect(store.get()).toEqual([]);
      expect(document.activeElement).toBe(opener);
    } finally {
      opener.remove();
    }
  });

  it("odak: a press on the dimmed page closes it, but not the second one of a double press", () => {
    const clock = vi.spyOn(performance, "now").mockReturnValue(1000);
    try {
      const store = createWindows();
      render(<WindowLayer store={store} stage follow={false} />);
      const beside = () =>
        fireEvent.pointerDown(document.querySelector("[data-win-dim]") as Element, { button: 0 });
      act(() => store.open(odak("a")));
      clock.mockReturnValue(1300);
      beside();
      expect(store.live()).toHaveLength(1);
      // Its inside is replaced: it has to stand again.
      act(() => store.open({ ...odak("a"), step: "next" }));
      clock.mockReturnValue(1700);
      beside();
      expect(store.live()).toHaveLength(1);
      clock.mockReturnValue(1800);
      beside();
      expect(store.get()).toEqual([]);
    } finally {
      clock.mockRestore();
    }
  });

  it("serbest: no dim; Küçült folds it to its head, a press opens it; Sabitle and Büyüt are switches", () => {
    const store = createWindows();
    render(<WindowLayer store={store} stage follow={false} />);
    act(() => store.open(win("a")));
    expect(document.querySelector("[data-win-dim]")).toBeNull();
    const box = screen.getByRole("region", { name: /Örnek a/ });
    fireEvent.click(within(box).getByRole("button", { name: "Sabitle" }));
    expect(store.get()[0]?.pinned).toBe(true);
    expect(
      within(box).getByRole("button", { name: "Sabiti kaldır" }).getAttribute("aria-pressed"),
    ).toBe("true");
    fireEvent.click(within(box).getByRole("button", { name: "Büyüt" }));
    expect(store.get()[0]?.max).toBe(true);
    // Grown, the same place says "Küçült" (to its own size again), as the ruled preview's tip does.
    fireEvent.click(within(box).getAllByRole("button", { name: "Küçült" })[1] as HTMLElement);
    expect(store.get()[0]?.max).toBe(false);
    fireEvent.click(within(box).getByRole("button", { name: "Küçült" }));
    expect(store.get()[0]?.folded).toBe(true);
    expect(box.querySelector("[data-win-body]")).toBeNull();
    fireEvent.click(within(box).getByRole("button", { name: "Örnek a: aç" }));
    expect(store.get()[0]?.folded).toBe(false);
  });

  it("serbest: opened again it remembers where it was left", () => {
    const store = createWindows();
    store.remember("a", { x: 40, y: 50, w: 500, h: 400 });
    expect(store.place("a")).toEqual({ x: 40, y: 50, w: 500, h: 400 });
  });

  it("tabs: a press shows that view; the picker names the Brain the window works on", () => {
    const store = createWindows();
    const picked = vi.fn();
    render(<WindowLayer store={store} stage follow={false} />);
    act(() =>
      store.open(
        odak("a", {
          brain: null,
          pick: [
            { id: "ol", name: "Örnek Lojistik", colour: 2 },
            { id: "om", name: "Örnek Market", colour: 3 },
          ],
          onPick: picked,
          tabs: [
            { key: "x", label: "Örnek bir" },
            { key: "y", label: "Örnek iki" },
          ],
          body: (w: Win) => <p>{w.tab === "y" ? "Örnek iki gövde" : "Örnek bir gövde"}</p>,
        }),
      ),
    );
    expect(screen.getByText("Hangi Beyne?")).toBeTruthy();
    expect(screen.getByText("Örnek bir gövde")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Örnek iki" }));
    expect(screen.getByText("Örnek iki gövde")).toBeTruthy();
    act(() => store.pick("a", "om"));
    expect(picked).toHaveBeenCalledWith("om");
    expect(screen.getByRole("dialog", { name: "Örnek Market · Örnek a" })).toBeTruthy();
  });

  it("a fourth serbest closes the oldest unpinned, and Geri aç opens it again", () => {
    const store = createWindows();
    for (const id of ["a", "b", "c"]) store.open(win(id));
    store.open(win("d"));
    expect(store.get().map((w) => w.id)).toEqual(["b", "c", "d"]);
    expect(toasts.get()?.line).toBe("Örnek a kapandı");
    act(() => toasts.get()?.action?.run());
    expect(store.get().map((w) => w.id)).toEqual(["c", "d", "a"]);
  });

  it("an odak window does not count among the three", () => {
    const store = createWindows();
    for (const id of ["a", "b", "c"]) store.open(win(id));
    store.open(odak("o"));
    expect(store.get()).toHaveLength(4);
  });
});

describe("the window part, drawn (review of #389)", () => {
  beforeEach(() => toasts.remove());

  /** jsdom has no layout: offsets read what the part wrote, and the layer is 1000 × 800. */
  const layout = () => {
    const prop = (el: Element, k: string) =>
      Number.parseFloat(getComputedStyle(el).getPropertyValue(`--win-${k}`)) || 0;
    const proto = HTMLElement.prototype;
    const was = Object.getOwnPropertyDescriptors(proto);
    const rect = Element.prototype.getBoundingClientRect;
    Object.defineProperty(proto, "offsetLeft", {
      configurable: true,
      get() {
        return prop(this, "x");
      },
    });
    Object.defineProperty(proto, "offsetTop", {
      configurable: true,
      get() {
        return prop(this, "y");
      },
    });
    Object.defineProperty(proto, "offsetWidth", {
      configurable: true,
      get() {
        return prop(this, "w");
      },
    });
    Object.defineProperty(proto, "offsetHeight", {
      configurable: true,
      get() {
        return prop(this, "h");
      },
    });
    Element.prototype.getBoundingClientRect = function () {
      const big = this.hasAttribute("data-win-layer");
      return {
        x: 0,
        y: 0,
        left: 0,
        top: 0,
        right: big ? 1000 : 0,
        bottom: big ? 800 : 0,
        width: big ? 1000 : 0,
        height: big ? 800 : 0,
        toJSON() {},
      } as DOMRect;
    };
    return () => {
      for (const k of ["offsetLeft", "offsetTop", "offsetWidth", "offsetHeight"] as const)
        if (was[k]) Object.defineProperty(proto, k, was[k]);
        else Reflect.deleteProperty(proto, k);
      Element.prototype.getBoundingClientRect = rect;
    };
  };
  const at = (el: HTMLElement, k: string) => getComputedStyle(el).getPropertyValue(`--win-${k}`);

  it("drag moves a serbest window by its head, and it opens there next time", () => {
    const undo = layout();
    try {
      const store = createWindows();
      render(<WindowLayer store={store} stage follow={false} />);
      act(() => store.open(win("a")));
      const box = screen.getByRole("region", { name: /Örnek a/ });
      const head = box.querySelector("[data-win-head]") as HTMLElement;
      expect(head.className).toContain("touch-none");
      expect(head.getAttribute("style")).toBeNull();
      const x0 = Number.parseFloat(at(box, "x"));
      const y0 = Number.parseFloat(at(box, "y"));
      fireEvent.pointerDown(head, { button: 0, clientX: 100, clientY: 100 });
      fireEvent.pointerMove(window, { clientX: 130, clientY: 120 });
      expect(box.getAttribute("data-moving")).toBe("move");
      fireEvent.pointerUp(window);
      expect(box.hasAttribute("data-moving")).toBe(false);
      expect(at(box, "x")).toBe(`${x0 + 30}px`);
      expect(at(box, "y")).toBe(`${y0 + 20}px`);
      expect(store.place("a")?.x).toBe(x0 + 30);
      act(() => store.remove("a"));
      act(() => store.open(win("a")));
      expect(at(screen.getByRole("region", { name: /Örnek a/ }), "x")).toBe(`${x0 + 30}px`);
    } finally {
      undo();
    }
  });

  it("resize from the corner never goes under 360 × 320", () => {
    const undo = layout();
    try {
      const store = createWindows();
      render(<WindowLayer store={store} stage follow={false} />);
      act(() => store.open(win("a")));
      const box = screen.getByRole("region", { name: /Örnek a/ });
      const corner = box.querySelector("[data-win-size]") as HTMLElement;
      fireEvent.pointerDown(corner, { button: 0, clientX: 500, clientY: 500 });
      fireEvent.pointerMove(window, { clientX: -2000, clientY: -2000 });
      fireEvent.pointerUp(window);
      expect(at(box, "w")).toBe(`${MIN_W}px`);
      expect(at(box, "h")).toBe(`${MIN_H}px`);
      expect(store.place("a")).toMatchObject({ w: MIN_W, h: MIN_H });
    } finally {
      undo();
    }
  });

  it("a frame that goes away in the middle of a drag leaves no listener on the window", () => {
    const undo = layout();
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    try {
      const store = createWindows();
      const view = render(<WindowLayer store={store} stage follow={false} />);
      act(() => store.open(win("a")));
      const head = document.querySelector("[data-win-head]") as HTMLElement;
      const before = add.mock.calls.filter(([t]) => t === "pointermove").length;
      fireEvent.pointerDown(head, { button: 0, clientX: 10, clientY: 10 });
      expect(add.mock.calls.filter(([t]) => t === "pointermove").length).toBe(before + 1);
      view.unmount();
      expect(remove.mock.calls.filter(([t]) => t === "pointermove").length).toBeGreaterThanOrEqual(
        1,
      );
    } finally {
      add.mockRestore();
      remove.mockRestore();
      undo();
    }
  });

  it("opened again while it closes: it stays, with its opener, after the timers run", () => {
    vi.useFakeTimers();
    const opener = document.createElement("button");
    document.body.append(opener);
    try {
      const store = createWindows();
      render(<WindowLayer store={store} stage follow={false} />);
      act(() => store.open(win("a"), opener));
      act(() => store.close("a"));
      expect(store.opener("a")).toBeNull();
      act(() => store.open(win("a"), opener));
      expect(store.opener("a")).toBe(opener);
      act(() => void vi.advanceTimersByTime(400));
      expect(store.get().map((w) => [w.id, w.closing ?? false])).toEqual([["a", false]]);
      expect(screen.getByRole("region", { name: /Örnek a/ })).toBeTruthy();
    } finally {
      opener.remove();
      vi.useRealTimers();
    }
  });

  it("three pinned and a fourth asked: a toast says so and nothing opens", () => {
    const store = createWindows();
    for (const id of ["a", "b", "c"]) store.open(win(id, true));
    store.open(win("d"));
    expect(store.get().map((w) => w.id)).toEqual(["a", "b", "c"]);
    expect(toasts.get()?.line).toBe("Üç sabit pencere açık. Birini kapatın.");
  });

  it("leaving the page clears the openers and the pending removals of what it closes", () => {
    vi.useFakeTimers();
    try {
      const store = createWindows();
      const opener = document.createElement("button");
      document.body.append(opener);
      store.open(win("a"), opener);
      store.open(win("p", true), opener);
      store.close("a");
      store.leavePage();
      expect(store.opener("a")).toBeNull();
      expect(store.opener("p")).toBe(opener);
      store.open(win("a"));
      vi.advanceTimersByTime(400);
      expect(store.get().map((w) => w.id)).toEqual(["p", "a"]);
      opener.remove();
    } finally {
      vi.useRealTimers();
    }
  });

  it("grows from its body toward the start, only where the room is, and gives it back", () => {
    const undo = layout();
    try {
      const store = createWindows();
      render(<WindowLayer store={store} stage follow={false} />);
      act(() => store.open({ ...win("a"), size: { w: 400, h: 400 } }));
      const box = () => screen.getByRole("region", { name: /Örnek a/ });
      expect([at(box(), "x"), at(box(), "w")]).toEqual(["300px", "400px"]);
      act(() => store.resize("a", { grow: 200, side: "start" }));
      expect([at(box(), "x"), at(box(), "w")]).toEqual(["100px", "600px"]);
      expect(box().getAttribute("data-grown")).toBe("200");
      act(() => store.resize("a", { grow: 0 }));
      expect([at(box(), "x"), at(box(), "w")]).toEqual(["300px", "400px"]);
      expect(box().hasAttribute("data-grown")).toBe(false);
      // No room (300 - 400 is past the left edge): it stays as it was.
      act(() => store.resize("a", { grow: 400 }));
      expect([at(box(), "x"), at(box(), "w")]).toEqual(["300px", "400px"]);
      expect(box().hasAttribute("data-grown")).toBe(false);
    } finally {
      undo();
    }
  });

  it("a window dragged while grown remembers its own size, not the growth", () => {
    const undo = layout();
    try {
      const store = createWindows();
      render(<WindowLayer store={store} stage follow={false} />);
      act(() => store.open({ ...win("a"), size: { w: 400, h: 400 } }));
      act(() => store.resize("a", { grow: 200 }));
      const box = screen.getByRole("region", { name: /Örnek a/ });
      const head = box.querySelector("[data-win-head]") as HTMLElement;
      fireEvent.pointerDown(head, { button: 0, clientX: 100, clientY: 100 });
      fireEvent.pointerMove(window, { clientX: 110, clientY: 100 });
      fireEvent.pointerUp(window);
      expect([store.place("a")?.x, store.place("a")?.w]).toEqual([310, 400]);
    } finally {
      undo();
    }
  });

  it("odak: Tab skips what is hidden, and from the page behind the dim it comes into the window", () => {
    const store = createWindows();
    const page = document.createElement("button");
    document.body.append(page);
    try {
      render(<WindowLayer store={store} stage follow={false} />);
      act(() =>
        store.open({
          id: "o",
          mode: "odak",
          title: "Örnek o",
          body: (
            <div>
              <button type="button">Birinci</button>
              <div hidden>
                <button type="button">Gizli</button>
              </div>
              <div {...({ hidden: "until-found" } as object)}>
                <button type="button">Bulunca</button>
              </div>
              <div inert>
                <button type="button">Donuk</button>
              </div>
              <div {...({ style: { display: "none" } } as object)}>
                <button type="button">Yok</button>
              </div>
              <button type="button">Son</button>
            </div>
          ),
        }),
      );
      const box = screen.getByRole("dialog");
      screen.getByRole("button", { name: "Son" }).focus();
      fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Tab" });
      // The first reachable one is the head's Kapat; none of the hidden ones is ever chosen.
      expect(document.activeElement).toBe(within(box).getByRole("button", { name: "Kapat" }));
      page.focus();
      fireEvent.keyDown(page, { key: "Tab" });
      expect(document.activeElement).toBe(within(box).getByRole("button", { name: "Kapat" }));
      // Shift+Tab from the page goes to the last reachable one, never a hidden one.
      page.focus();
      fireEvent.keyDown(page, { key: "Tab", shiftKey: true });
      expect(document.activeElement).toBe(within(box).getByRole("button", { name: "Son" }));
    } finally {
      page.remove();
    }
  });
});

describe("Field inside a window", () => {
  it("uses Esc to clear, and the key goes no further", () => {
    const outer = vi.fn();
    render(
      // biome-ignore lint/a11y/noStaticElementInteractions: a stand-in for a window's Esc.
      <div onKeyDown={outer}>
        <Field label="Ad" />
      </div>,
    );
    const box = screen.getByLabelText("Ad") as HTMLInputElement;
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "Örnek" } });
    fireEvent.keyDown(box, { key: "Escape" });
    expect(box.value).toBe("");
    expect(outer).not.toHaveBeenCalled();
  });
});

describe("the flow window", () => {
  const steps = [{ name: "Dosyalar", chose: "40 dosya" }, { name: "Kontrol" }, { name: "Okuma" }];
  const base: Omit<FlowProps, "state" | "at"> = {
    title: "Ekle",
    target: { name: "Örnek Lojistik", colour: 2 },
    steps,
    question: "Hangi dosyalar eklenecek?",
    plan: [
      { name: "Geldi", line: "olduğu gibi saklanır" },
      { name: "Örnek Lojistik Beyni", line: "kaynağı olmayan bilgi girmez", end: true },
    ],
    sum: ["40 dosya", "yaklaşık 6 dk"],
    actions: <Button kind="main" label="İleri" />,
  };

  it("draws the steps, the one question, Ne olacak and the numbers of the foot", () => {
    render(<FlowPanel {...base} at={1} state="step" contained />);
    const items = screen.getAllByRole("listitem");
    expect(items.map((li) => li.getAttribute("data-step"))).toEqual(["done", "now", "later"]);
    expect(items[0]?.textContent).toContain("40 dosya");
    expect(screen.getByRole("heading", { level: 3 }).textContent).toBe("Hangi dosyalar eklenecek?");
    expect(screen.getByText("Ne olacak")).toBeTruthy();
    expect(screen.getByText("yaklaşık 6 dk")).toBeTruthy();
  });

  it("offers Sola al only while the job goes on", () => {
    const fold = vi.fn();
    const { unmount } = render(<FlowPanel {...base} at={0} state="step" onFold={fold} contained />);
    expect(screen.queryByRole("button", { name: "Sola al" })).toBeNull();
    unmount();
    for (const state of ["running", "waiting", "stuck"] as const) {
      const one = render(<FlowPanel {...base} at={2} state={state} onFold={fold} contained />);
      fireEvent.click(screen.getByRole("button", { name: "Sola al" }));
      one.unmount();
    }
    expect(fold).toHaveBeenCalledTimes(3);
    for (const state of ["failed", "result"] as const) {
      const one = render(<FlowPanel {...base} at={2} state={state} onFold={fold} contained />);
      expect(screen.queryByRole("button", { name: "Sola al" })).toBeNull();
      one.unmount();
    }
  });

  it("is never silent: waiting says for what and how long, stuck says the minutes as an alert", () => {
    expect(waitLine("Okuyucu sırada", 2)).toBe("Okuyucu sırada · 2 dk");
    expect(waitLine("Okuyucu sırada", 0)).toBe("Okuyucu sırada · az önce");
    expect(stuckLine(14)).toBe("Takıldı · 14 dk");
    render(
      <FlowPanel
        {...base}
        at={2}
        state="stuck"
        now={{ tone: "stuck", line: stuckLine(14) }}
        contained
      />,
    );
    expect(screen.getByRole("alert").textContent).toBe("Takıldı · 14 dk");
  });

  it("hands Sola al to the foot only while it may fold", () => {
    const actions = vi.fn((fold?: () => void) =>
      fold ? <Button label="Sola al" onPress={fold} /> : null,
    );
    const fold = vi.fn();
    render(
      <FlowPanel {...base} actions={actions} at={2} state="running" onFold={fold} contained />,
    );
    expect(actions).toHaveBeenLastCalledWith(expect.any(Function));
    render(<FlowPanel {...base} actions={actions} at={2} state="result" onFold={fold} contained />);
    expect(actions).toHaveBeenLastCalledWith(undefined);
  });

  it("over the page, Esc closes a flow that has not started and folds one that runs", async () => {
    const close = vi.fn();
    const fold = vi.fn();
    const { rerender } = render(
      <Flow {...base} at={0} state="step" open onClose={close} onFold={fold} />,
    );
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(close).toHaveBeenCalledTimes(1);
    rerender(<Flow {...base} at={2} state="running" open onClose={close} onFold={fold} />);
    fireEvent.keyDown(document.body, { key: "Escape" });
    await vi.waitFor(() => expect(fold).toHaveBeenCalledTimes(1));
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("shows yellow only as the live sign while the job moves, or still on what needs the person", () => {
    const yellow = (el: Element) => [...el.querySelectorAll(".bg-yellow")];
    for (const state of ["step", "stuck", "failed", "result"] as const) {
      const one = render(<FlowPanel {...base} at={1} state={state} contained />);
      expect(yellow(one.container), state).toEqual([]);
      one.unmount();
    }
    const run = render(
      <FlowPanel
        {...base}
        plan={[{ name: "Okundu", line: "metin okunur", on: true }]}
        now={{ tone: "live", line: "Okunuyor" }}
        at={1}
        state="running"
        contained
      />,
    );
    const signs = yellow(run.container);
    expect(signs.length).toBe(3);
    for (const sign of signs) expect(sign.classList.contains("live-blink")).toBe(true);
    run.unmount();
    const done = render(
      <FlowPanel {...base} at={2} state="result" contained>
        <FlowFigures items={[{ n: "4", label: "sizi bekliyor", tone: "needs" }]} />
      </FlowPanel>,
    );

    const still = yellow(done.container);
    expect(still.length).toBe(1);
    expect(still[0]?.classList.contains("live-blink")).toBe(false);
  });

  it("folds into a tile that opens it again, and shows a stuck job's minutes", () => {
    const open = vi.fn();
    render(
      <FlowTile
        glyph={Plus}
        colour={2}
        count="23/40"
        part={0.5}
        state="stuck"
        minutes={14}
        label="Ekle · Örnek Lojistik: aç"
        onOpen={open}
      />,
    );
    const tile = screen.getByRole("button", { name: "Ekle · Örnek Lojistik: aç" });
    expect(tile.textContent).toContain("14 dk");
    fireEvent.click(tile);
    expect(open).toHaveBeenCalledTimes(1);
  });
});

describe("Menu, a switch that cannot be pressed now", () => {
  it("shows the switch shut with its word, and a press does nothing", async () => {
    const pick = vi.fn();
    render(
      <Menu
        label="Katmanlar"
        items={[{ label: "Bağ çizgileri", on: false, closed: "bağ yok", onPick: pick }]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Katmanlar" }));
    const row = await screen.findByRole("menuitemcheckbox", { name: /Bağ çizgileri/ });
    expect(row.textContent).toContain("bağ yok");
    expect(row.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(row);
    expect(pick).not.toHaveBeenCalled();
  });
});

describe("the head: sub, and the picker asked open", () => {
  const base = (extra = {}) => ({
    id: "h",
    title: "Örnek h",
    brain: null,
    pick: [
      { id: "a", name: "Örnek Lojistik", colour: 2 as const },
      { id: "b", name: "newworker", colour: 1 as const },
    ],
    body: <p>Örnek gövde</p>,
    ...extra,
  });

  it("sub is words or a node", () => {
    const store = createWindows();
    render(<WindowLayer store={store} stage follow={false} />);
    act(() => store.open(base({ id: "s", sub: "Örnek söz" })));
    expect(screen.getByText("Örnek söz")).toBeTruthy();
    act(() => store.open(base({ id: "n", sub: <b data-testid="node">Örnek düğüm</b> })));
    expect(screen.getByTestId("node").parentElement?.className).toContain("text-grey-5");
  });

  it("pickOpen opens the picker once, and not again after it is closed", () => {
    const store = createWindows();
    render(<WindowLayer store={store} stage follow={false} />);
    act(() => store.open(base({ pickOpen: true })));
    const popup = () => document.querySelector("[data-win-pick]");
    expect(popup()).not.toBeNull();
    expect(store.get()[0]?.pickOpen).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Beyin seç" }));
    expect(popup()).toBeNull();
    act(() => store.tab("h", "x"));
    expect(popup()).toBeNull();
  });
});

describe("PublicTag (F3)", () => {
  const now = Date.parse("2026-12-13T10:00:00Z");
  const share = (state: "draft" | "open" | "ended", expires_at: string | null) => ({
    state,
    link_id: null,
    expires_at,
    opens: 0,
    last_opened_at: null,
  });
  it("shows the time left of an open link, in yellow on the last day", () => {
    const open = publicOf(share("open", "2026-12-16T10:30:00Z"), now);
    expect(open).toEqual({ left: "3 gün", last: false });
    const { container, rerender } = render(<PublicTag tag={open as PublicState} />);
    expect(container.textContent).toBe("Paylaşımda· 3 gün");
    expect(container.querySelector(".text-yellow")).toBeNull();
    const last = publicOf(share("open", "2026-12-13T15:30:00Z"), now);
    rerender(<PublicTag tag={last as PublicState} />);
    expect(container.textContent).toBe("Paylaşımda· 5 sa");
    expect(container.querySelector(".text-yellow")?.textContent).toBe("· 5 sa");
  });
  it("shows nothing for a draft, an ended link, a spent time or no share", () => {
    expect(publicOf(share("draft", null), now)).toBeNull();
    expect(publicOf(share("ended", "2026-12-20T00:00:00Z"), now)).toBeNull();
    expect(publicOf(share("open", "2026-12-12T00:00:00Z"), now)).toBeNull();
    expect(publicOf(null, now)).toBeNull();
    expect(publicOf(undefined, now)).toBeNull();
  });
});

describe("HQ menu public tag (F3)", () => {
  it("draws the tag on a public Brain's row only, and the row stays one line", () => {
    const brain = (slug: string, name: string, tag: PublicState | null) => ({
      id: slug,
      slug,
      name,
      ours: false,
      colour: 3 as const,
      phase: 1,
      word: "Görüşüldü",
      public: tag,
    });
    const brains = [brain("a", "Örnek Market", { left: "3 gün" }), brain("b", "Örnek Gıda", null)];
    render(
      <HqMenu
        rows={() =>
          menuRows({
            brains,
            recent: [],
            text: "",
            here: "hq",
            phaseWords: [],
          })
        }
        onGo={() => {}}
        defaultOpen
      />,
    );
    const market = screen.getByText("Örnek Market").closest('[role="option"]') as HTMLElement;
    const food = screen.getByText("Örnek Gıda").closest('[role="option"]') as HTMLElement;
    expect(within(market).getByText("Paylaşımda")).toBeTruthy();
    expect(within(food).queryByText("Paylaşımda")).toBeNull();
  });
});
