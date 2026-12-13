// The strip's card, by keyboard: Tab from a tile goes into the card and keeps it; Esc lets the card go first.

import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CARD_LEAVE_MS, CARD_REST_MS, StripView } from "./StripView.js";
import type { TileView } from "./stripWords.js";

const tile: TileView = {
  id: "j1",
  state: "stuck",
  kind: "upload",
  colour: null,
  name: "Örnek yükleme",
  slim: "takıldı",
  line: "takıldı",
  tone: "r",
  when: "",
  progress: null,
  card: {
    head: "Örnek yükleme",
    colour: null,
    who: "Örnek Kişi",
    steps: [],
    now: "",
    tone: "",
    figs: [],
    acts: [
      { id: "open", label: "Aç", main: true },
      { id: "remove", label: "Kaldır", main: false },
    ],
  },
};
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

function strip() {
  return render(
    <StripView
      wide
      onWiden={() => {}}
      starters={null}
      tiles={[tile]}
      count={1}
      more={0}
      onIsler={() => {}}
      onTile={() => {}}
      onTileAct={() => {}}
      pins={[]}
      onPin={() => {}}
      onUnpin={() => {}}
      plus={[]}
      onTogglePin={() => {}}
    />,
  );
}

describe("the strip's card by keyboard", () => {
  afterEach(() => vi.useRealTimers());

  it("a card that names its team lets the name open the team's window (B5)", async () => {
    vi.useFakeTimers();
    const asked = vi.fn();
    const named = {
      ...tile,
      card: {
        ...tile.card,
        who: "Beyin ekibi · Okuyucu",
        team: { key: "beyin", slug: "ornek-lojistik", name: "Beyin ekibi" },
      },
    };
    render(
      <StripView
        wide
        onWiden={() => {}}
        starters={null}
        tiles={[named]}
        count={1}
        more={0}
        onIsler={() => {}}
        onTile={() => {}}
        onTileAct={() => {}}
        onTeam={asked}
        pins={[]}
        onPin={() => {}}
        onUnpin={() => {}}
        plus={[]}
        onTogglePin={() => {}}
      />,
    );
    fireEvent.pointerEnter(document.querySelector("[data-card-key]") as HTMLElement);
    await wait(CARD_REST_MS + 20);
    const card = document.querySelector("[data-strip-card]") as HTMLElement;
    expect(card.textContent).toContain("Beyin ekibi · Okuyucu");
    fireEvent.click(within(card).getByRole("button", { name: "Beyin ekibi" }));
    expect(asked).toHaveBeenCalledWith({
      key: "beyin",
      slug: "ornek-lojistik",
      name: "Beyin ekibi",
    });
  });

  it("Tab from a tile goes into the card and the card stays open", async () => {
    vi.useFakeTimers();
    strip();
    const t = document.querySelector("[data-card-key]") as HTMLElement;
    fireEvent.pointerEnter(t);
    await wait(CARD_REST_MS + 20);
    const card = document.querySelector("[data-strip-card]") as HTMLElement;
    expect(card).toBeTruthy();
    act(() => t.focus());
    fireEvent.keyDown(t, { key: "Tab" });
    const aç = within(card).getByRole("button", { name: "Aç" });
    expect(document.activeElement).toBe(aç);
    await wait(CARD_LEAVE_MS + 200);
    expect(document.querySelector("[data-strip-card]")).toBeTruthy();
    // Tab on to Kaldır inside the card: still open.
    const kaldır = within(card).getByRole("button", { name: "Kaldır" });
    act(() => kaldır.focus());
    await wait(CARD_LEAVE_MS + 200);
    expect(document.querySelector("[data-strip-card]")).toBeTruthy();
    // Focus leaving for the page lets it go.
    act(() => (document.body.appendChild(document.createElement("button")) as HTMLElement).focus());
    await wait(CARD_LEAVE_MS + 50);
    expect(document.querySelector("[data-strip-card]")).toBeNull();
  });

  it("Esc closes the card and is spent: a listener under it (a window) does not see it unhandled", async () => {
    vi.useFakeTimers();
    strip();
    const t = document.querySelector("[data-card-key]") as HTMLElement;
    fireEvent.pointerEnter(t);
    await wait(CARD_REST_MS + 20);
    expect(document.querySelector("[data-strip-card]")).toBeTruthy();
    const under = vi.fn((e: KeyboardEvent) => !e.defaultPrevented);
    window.addEventListener("keydown", under);
    fireEvent.keyDown(document.body, { key: "Escape" });
    window.removeEventListener("keydown", under);
    expect(under).not.toHaveBeenCalled();
    expect(document.querySelector("[data-strip-card]")).toBeNull();
    // With no card open, Esc reaches the window as before.
    const again = vi.fn();
    window.addEventListener("keydown", again);
    fireEvent.keyDown(document.body, { key: "Escape" });
    window.removeEventListener("keydown", again);
    expect(again).toHaveBeenCalled();
    expect(screen).toBeTruthy();
  });
});
