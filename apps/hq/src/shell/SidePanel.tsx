// The side panel's place in the frame, and what it shows for each kind.
// The widths are classes from src/index.css (--spacing-panel and the side breakpoint), so the
// numbers live in one place. Opening and closing take --nw-panel with --nw-ease.
//
// From 1024 px the panel is a column beside the page, and the middle narrows by its width.
// From 1600 px the page middle has a top width of 1168, so it keeps it. Under 1024 px the panel
// lies over the page, between the top bar and the strip.

import { useLayoutEffect, useRef } from "react";
import { Kbd } from "../ui/bits.js";
import { type PanelEntry, usePanel } from "./panel.js";

const TITLES: Record<PanelEntry["kind"], string> = {
  conversation: "Konuşma",
  fact: "Bilgi",
  details: "Ayrıntılar",
};

function Body({ entry }: { entry: PanelEntry }) {
  switch (entry.kind) {
    case "conversation":
      return (
        <div className="grid gap-4">
          <div className="grid gap-2">
            <p className="lbl text-grey-5">SORUNUZ</p>
            <p className="font-medium break-words whitespace-pre-wrap">{entry.payload.text}</p>
          </div>
          <p className="leading-normal text-grey-6">
            Soruları yanıtlama bir sonraki adımda yapılacak. Yazdığınız burada duruyor.
          </p>
        </div>
      );
    case "fact":
      return <p className="leading-normal text-grey-6">Bilgi sayfası daha yapılmadı.</p>;
    case "details":
      return <p className="leading-normal text-grey-6">Ayrıntılar daha yapılmadı.</p>;
  }
}

/**
 * The way back to a panel that was let go: only there when it holds something to restore.
 * The panel never opens by itself, so this is a touch, not news.
 */
export function PanelReopen() {
  const { state, reopen } = usePanel();
  if (state.open || state.current === null) return null;
  return (
    <button
      type="button"
      onClick={reopen}
      aria-label={`${TITLES[state.current.kind]}: paneli aç`}
      className="flex h-7 flex-none cursor-pointer items-center gap-1.5 px-2 text-grey-6 hover:bg-grey-2"
    >
      <span aria-hidden="true">→</span>
      <span className="max-desk:sr-only">{TITLES[state.current.kind]}</span>
    </button>
  );
}

export function SidePanel() {
  const { state, back, close } = usePanel();
  const { open, current } = state;
  const scroller = useRef<HTMLDivElement>(null);
  // Where each thing the panel showed was scrolled to, by the entry's own id.
  const places = useRef(new Map<number, number>());
  const shown = useRef<number | null>(null);

  // Before the screen is drawn: keep the place of the entry that goes, take the place of the one
  // that comes. Closing keeps the entry, and so its place; reopening brings it back.
  useLayoutEffect(() => {
    const box = scroller.current;
    if (box === null) return;
    if (shown.current !== null && shown.current !== (current?.id ?? null)) {
      places.current.set(shown.current, box.scrollTop);
    }
    shown.current = current?.id ?? null;
    box.scrollTop = current === null ? 0 : (places.current.get(current.id) ?? 0);
  }, [current]);

  const before = state.back.at(-1);
  // Closed, it still holds what it showed, out of sight and out of the tab order.
  const place = open
    ? "translate-x-0 side:w-panel"
    : "translate-x-full border-transparent side:w-0 side:translate-x-0";

  return (
    <aside
      aria-label="Yan panel"
      aria-hidden={!open}
      inert={!open}
      data-open={open}
      className={`fixed top-bar right-0 bottom-row z-10 w-panel max-w-full flex-none overflow-hidden border-l border-grey-2 bg-night transition-[width,translate] duration-(--nw-panel) ease-(--nw-ease) side:static side:z-auto side:max-w-none ${place}`}
    >
      <div className="flex h-full w-panel max-w-[100vw] flex-col">
        <div className="flex h-row flex-none items-center border-b border-grey-2 pl-pad">
          {before !== undefined && (
            <button
              type="button"
              onClick={back}
              className="num mr-3 flex h-7 cursor-pointer items-center gap-1.5 px-1.5 text-grey-6 hover:bg-grey-2"
            >
              <span aria-hidden="true">←</span> {TITLES[before.kind]}
              <span className="sr-only"> (geri)</span>
            </button>
          )}
          <h2 className="lbl flex-1 truncate text-grey-6">
            {current === null ? "" : TITLES[current.kind]}
          </h2>
          <button
            type="button"
            onClick={close}
            aria-label="Paneli kapat"
            className="flex h-[29px] cursor-pointer items-center gap-2 border-l border-grey-2 px-pad text-grey-6 -outline-offset-2 hover:bg-grey-2"
          >
            Kapat <Kbd>Esc</Kbd>
          </button>
        </div>
        <div
          ref={scroller}
          className="min-h-0 flex-1 overflow-auto p-pad [scrollbar-color:var(--color-grey-2)_transparent] [scrollbar-width:thin]"
        >
          {current !== null && <Body entry={current} />}
        </div>
      </div>
    </aside>
  );
}
