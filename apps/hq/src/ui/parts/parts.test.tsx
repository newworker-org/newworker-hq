import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LAYER, LAYERS } from "../layers.js";
import { Button } from "./Button.js";
import { DialogBody } from "./Dialog.js";
import { Field } from "./Field.js";
import { StepFlowPanel } from "./StepFlow.js";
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

describe("StepFlowPanel", () => {
  const flow = {
    title: "Yeni Beyin",
    brain: () => null,
    last: "Beyni kur",
    steps: [
      { name: "Ad", body: () => <p>Ad adımı</p> },
      { name: "Bu mu?", body: () => <p>Son adım</p> },
    ],
  };

  it("closes on Esc at once when nothing was entered, and asks first when something was", () => {
    const close = vi.fn();
    const { unmount } = render(<StepFlowPanel {...flow} onClose={close} />);
    fireEvent.keyDown(screen.getByText("Ad adımı"), { key: "Escape" });
    expect(close).toHaveBeenCalledTimes(1);
    unmount();
    render(<StepFlowPanel {...flow} onClose={close} start={{ values: { ad: "Örnek" } }} />);
    fireEvent.keyDown(screen.getByText("Ad adımı"), { key: "Escape" });
    expect(close).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alertdialog")).toBeTruthy();
  });

  it("marks a done step with a tick and the current one as the step, never with yellow", () => {
    const { container } = render(<StepFlowPanel {...flow} start={{ at: 1 }} />);
    const [done, now] = screen.getAllByRole("listitem");
    expect(done?.querySelector("svg")).not.toBeNull();
    expect(now?.getAttribute("aria-current")).toBe("step");
    expect(container.innerHTML).not.toMatch(/yellow/);
  });

  it("runs the last press with what was typed, and says it is done", async () => {
    const run = vi.fn(async () => "Örnek kuruldu.");
    render(<StepFlowPanel {...flow} run={run} start={{ at: 1, values: { ad: "Örnek" } }} />);
    fireEvent.click(screen.getByRole("button", { name: "Beyni kur" }));
    expect(await screen.findByText("Örnek kuruldu.")).toBeTruthy();
    expect(run).toHaveBeenCalledWith({ ad: "Örnek" });
  });
});
