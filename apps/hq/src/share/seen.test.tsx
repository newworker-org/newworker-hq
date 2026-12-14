// What the prospect looked at (F5.6): a part told once it has stood in view 3 s, with its whole time; a scroll past
// told nothing; the page hidden tells every part standing, with keepalive; and the page itself sends it with the code.

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Read, SharePage } from "./SharePage.js";
import { watchParts } from "./seen.js";

/** An IntersectionObserver the test drives: `show(el, ratio)`. */
class FakeObserver {
  static all: FakeObserver[] = [];
  readonly els: Element[] = [];
  constructor(readonly call: (entries: Partial<IntersectionObserverEntry>[]) => void) {
    FakeObserver.all.push(this);
  }
  observe(el: Element) {
    this.els.push(el);
  }
  disconnect() {}
  unobserve() {}
  takeRecords() {
    return [];
  }
}
function show(el: Element, ratio: number, height = 100) {
  for (const o of FakeObserver.all)
    if (o.els.includes(el))
      o.call([
        {
          target: el,
          isIntersecting: ratio > 0,
          intersectionRatio: ratio,
          intersectionRect: { height: height * ratio } as DOMRectReadOnly,
        },
      ]);
}

let clock = 0;
const now = () => clock;

beforeEach(() => {
  FakeObserver.all = [];
  clock = 0;
  vi.stubGlobal("IntersectionObserver", FakeObserver);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const el of document.querySelectorAll("main[data-test-page]")) el.remove();
  Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
});

function page() {
  const root = document.createElement("main");
  root.dataset.testPage = "";
  root.innerHTML =
    '<section data-share-part="card"></section><section data-share-part="map"></section><section></section>';
  document.body.append(root);
  const [card, map] = [...root.querySelectorAll("section")] as unknown as [Element, Element];
  return { root, card, map };
}

describe("watchParts", () => {
  it("tells a part that stood 3 s or more, with its whole time; a scroll past tells nothing", () => {
    const { root, card } = page();
    const tell = vi.fn();
    watchParts(root, tell, now);
    show(card, 0.6);
    clock = 1500;
    show(card, 0.1);
    expect(tell).not.toHaveBeenCalled();
    clock = 10_000;
    show(card, 1);
    clock = 16_000;
    show(card, 0);
    expect(tell).toHaveBeenCalledWith("card", 7.5, false);
  });

  it("counts a tall part that covers half the screen", () => {
    const { root, map } = page();
    const tell = vi.fn();
    watchParts(root, tell, now);
    show(map, 0.3, window.innerHeight * 2);
    clock = 4000;
    show(map, 0, window.innerHeight * 2);
    expect(tell).toHaveBeenCalledWith("map", 4, false);
  });

  it("tells every part standing when the page is hidden, to outlive it, and starts again when it is back", () => {
    const { root, card } = page();
    const tell = vi.fn();
    watchParts(root, tell, now);
    show(card, 1);
    clock = 5000;
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(tell).toHaveBeenLastCalledWith("card", 5, true);
    clock = 60_000;
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    clock = 64_000;
    show(card, 0);
    // The hidden minute is not counted.
    expect(tell).toHaveBeenLastCalledWith("card", 9, false);
  });

  it("tells nothing once stopped", () => {
    const { root, card } = page();
    const tell = vi.fn();
    const stop = watchParts(root, tell, now);
    show(card, 1);
    stop();
    clock = 9000;
    window.dispatchEvent(new Event("pagehide"));
    expect(tell).not.toHaveBeenCalled();
  });
});

describe("the page tells what stood", () => {
  it("marks the card, the report and the map, and never a part it does not show", () => {
    const { container } = render(
      <Read
        data={{
          report: null,
          card: null,
          map: {
            brain: { slug: "ornek", name: "Örnek A.Ş.", kind: "company", phase: null },
            sections: [],
            things: [],
            ties: [],
            holes: [],
            total: { claims: 0, ties: 0, holes: 0 },
          },
        }}
        onSeen={() => {}}
      />,
    );
    const parts = [...container.querySelectorAll("[data-share-part]")].map(
      (el) => (el as HTMLElement).dataset.sharePart,
    );
    expect(parts).toEqual(["map"]);
  });

  it("sends POST seen with the code in its header and no cookie, after the code opened the page", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, init });
        const body = url.endsWith("/page")
          ? {
              report: null,
              card: null,
              map: {
                brain: { slug: "ornek", name: "Örnek A.Ş.", kind: "company", phase: null },
                sections: [],
                things: [],
                ties: [],
                holes: [],
                total: { claims: 0, ties: 0, holes: 0 },
              },
            }
          : { ok: true };
        return new Response(JSON.stringify(body), { status: 200 });
      }),
    );
    let t = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => t);
    render(<SharePage token={"A".repeat(43)} />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Kod"), "042917");
    await user.click(screen.getByRole("button", { name: "Aç" }));
    await screen.findByRole("heading", { name: "Örnek A.Ş." });
    const map = document.querySelector('[data-share-part="map"]') as Element;
    show(map, 1);
    t += 6000;
    show(map, 0);
    const seen = calls.find((c) => c.url.endsWith("/seen"));
    expect(seen?.url).toBe(`/api/p/${"A".repeat(43)}/seen`);
    expect(seen?.init?.method).toBe("POST");
    expect(seen?.init?.credentials).toBe("omit");
    expect(new Headers(seen?.init?.headers).get("x-share-code")).toBe("042917");
    expect(JSON.parse(String(seen?.init?.body))).toEqual({ part: "map", seconds: 6 });
  });
});
