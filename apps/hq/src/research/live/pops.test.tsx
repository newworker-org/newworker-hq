// The pop layer's wiring (R2.3): what it hands back and what it leaves alone. The drawing itself is a canvas; its pace is
// tested in pace.test.ts and its look in the walk's pictures.

import { act, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LiveRound, THROWN_MS } from "./LiveRound.js";
import { Pops } from "./Pops.js";
import { liveSample } from "./samples.js";
import type { LiveEvent, LiveState } from "./useLiveRound.js";

const ev = (seq: number, kind: LiveEvent["kind"], standing = false): LiveEvent =>
  ({
    seq: String(seq),
    at: new Date().toISOString(),
    kind,
    claim_id: `c${seq}`,
    topic_id: "t1",
    to_topic_id: null,
    area: "B",
    question: null,
    host: "ornek-haber.com.tr",
    name: null,
    standing,
  }) as LiveEvent;

const nowhere = () => null;

afterEach(() => vi.useRealTimers());

describe("the pop layer (10.4, 10.5)", () => {
  it("says how many facts Denetle threw out, once each, and never for what stood before", () => {
    const thrown = vi.fn();
    const { rerender } = render(
      <Pops
        events={[ev(1, "fact", true), ev(2, "thrown", true)]}
        target={nowhere}
        onThrown={thrown}
      />,
    );
    expect(thrown).not.toHaveBeenCalled();
    const next = [
      ev(1, "fact", true),
      ev(2, "thrown", true),
      ev(3, "fact"),
      ev(4, "thrown"),
      ev(5, "thrown"),
    ];
    rerender(<Pops events={next} target={nowhere} onThrown={thrown} />);
    expect(thrown).toHaveBeenCalledTimes(1);
    expect(thrown).toHaveBeenLastCalledWith(2);
    rerender(<Pops events={[...next]} target={nowhere} onThrown={thrown} />);
    expect(thrown).toHaveBeenCalledTimes(1);
  });

  it("is a still layer the pointer passes through", () => {
    const { container } = render(<Pops events={[]} target={nowhere} onThrown={() => {}} />);
    const layer = container.querySelector("canvas[data-live-pops]");
    expect(layer?.getAttribute("aria-hidden")).toBe("true");
    expect(layer?.className).toContain("pointer-events-none");
  });

  it("the top line says Denetçi N bilgiyi attı for 4 s, then goes back to the step", () => {
    vi.useFakeTimers();
    const reply = liveSample("mid");
    const state = (events: LiveEvent[]): LiveState => ({ reply, events, caughtUp: true });
    const props = { left: { current: null }, lit: null, onLight: () => {}, target: nowhere };
    const { container, rerender } = render(<LiveRound state={state([])} {...props} />);
    rerender(<LiveRound state={state([ev(1, "fact"), ev(2, "thrown")])} {...props} />);
    act(() => {
      vi.advanceTimersByTime(700);
    });
    expect(container.textContent).toContain("Denetçi 1 bilgiyi attı");
    act(() => {
      vi.advanceTimersByTime(THROWN_MS + 700);
    });
    expect(container.textContent).not.toContain("bilgiyi attı");
  });
});
