import { act, fireEvent, render, screen } from "@testing-library/react";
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
import { Menu } from "./Menu.js";
import { STATES } from "./state.js";
import { toasts } from "./Toast.js";
import { MAX_WINDOWS, type Win, windows } from "./Window.js";

const win = (id: string, pinned = false): Win => ({
  id,
  kind: "chat",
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
