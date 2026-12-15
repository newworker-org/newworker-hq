// The side panel's place in the frame, and what it shows for each kind.
// The widths are classes from src/index.css (--spacing-panel and the side breakpoint), so the
// numbers live in one place. Opening and closing take --nw-panel with --nw-ease.
//
// From 1024 px the panel is a column beside the page, and the middle narrows by its width.
// From 1600 px the page middle has a top width of 1168, so it keeps it. Under 1024 px the panel
// lies over the page, between the top bar and the strip.

import { useLocation } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Conversation } from "../ask/Conversation.js";
import { DetailsView, ProofView } from "../ask/Proof.js";
import { isSorPage } from "../ask/sorWindow.js";
import { ChangeCard } from "../changes/ChangeCard.js";
import { ChangesList } from "../changes/ChangesList.js";
import { FactSheet } from "../sheets/FactSheet.js";
import { SourceSheet } from "../sheets/SourceSheet.js";
import { ThingSheet } from "../sheets/ThingSheet.js";
import { Tip } from "../ui/bits.js";
import { useKeyboard } from "./keyboard.js";
import { type PanelEntry, usePanel } from "./panel.js";
import { glide } from "./room.js";
import { ZoneButton } from "./ZoneButton.js";
import { useZone } from "./zone.js";

/** The pointer rests on the handle this long before the panel slides over the page, and leaves this long after it goes. */
export const SIDE_REST_MS = 200;
export const SIDE_LEAVE_MS = 300;

/** A thing is titled with its own name, when the opener knows it. */
const titleOf = (e: PanelEntry) =>
  e.kind === "thing" && e.payload.name ? e.payload.name : TITLES[e.kind];

const TITLES: Record<PanelEntry["kind"], string> = {
  conversation: "Konuşma",
  fact: "Bilgi",
  thing: "Konu",
  source: "Kaynak",
  details: "Ayrıntılar",
  proof: "Kaynak",
  change: "Değişiklik",
  changes: "Değişiklikler",
};

function Body({ entry }: { entry: PanelEntry }) {
  switch (entry.kind) {
    case "conversation":
      return null;
    case "fact":
      return (
        <FactSheet
          slug={entry.payload.slug}
          id={entry.payload.id}
          replaces={entry.payload.replaces}
        />
      );
    case "thing":
      return <ThingSheet slug={entry.payload.slug} id={entry.payload.id} />;
    case "source":
      return <SourceSheet slug={entry.payload.slug} id={entry.payload.id} />;
    case "details":
      return <DetailsView about={entry.payload.about} />;
    case "proof":
      return <ProofView answerId={entry.payload.answerId} n={entry.payload.n} />;
    case "change":
      return <ChangeCard slug={entry.payload.slug} id={entry.payload.id} />;
    case "changes":
      return <ChangesList slug={entry.payload.slug} recordId={entry.payload.recordId} />;
  }
}

/**
 * `noTalk` (C2.3, the customer's frame): the panel only shows what a press opened (a fact, a topic, a source). No
 * handle at the edge, and never the conversation: their frame has no text field to ask in.
 */
export function SidePanel({ noTalk = false }: { noTalk?: boolean }) {
  const { state, back, close, reopen, open: openPanel } = usePanel();
  const { open, current } = state;
  const [mode, setMode] = useZone("side");
  const { pin } = useKeyboard();
  // A peek: tucked, the pointer rested on the handle and the panel lies over the page. Nothing moves.
  const [peek, setPeek] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const later = (on: boolean, ms: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setPeek(on), ms);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => (peek ? pin(() => setPeek(false)) : undefined), [peek, pin]);

  // What the panel opens with when it is let in from the edge: where it was, or Sor, the question.
  const letIn = () => {
    if (current === null) openPanel("conversation", { text: "" });
    else reopen();
  };
  // Sabitle while the panel lies over the page from a rest on the edge: it stays, now as a column.
  // The mode is the zone button's to change (it is in the header of every kind); this follows it.
  useEffect(() => {
    if (mode === "pin" && peek) {
      setPeek(false);
      if (!open) letIn();
    }
  });
  // Sabit and Gizli change while the panel is open: the page beside it takes or gives the room
  // over --nw-panel, not in one frame (room.ts).
  const aside = useRef<HTMLElement>(null);
  const spacer = useRef<HTMLDivElement>(null);
  const was = useRef(mode);
  useLayoutEffect(() => {
    const before = was.current;
    was.current = mode;
    if (before === mode || !open || !matchMedia?.("(min-width: 1024px)").matches) return;
    glide(spacer.current, mode === "pin" ? "take" : "give", aside.current?.offsetWidth ?? 0, "x");
  }, [mode, open]);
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

  // The conversation has its own header and field. On the Ask page the page is the conversation,
  // so the panel does not hold a second one there.
  const onAsk = isSorPage(useLocation({ select: (l) => l.pathname }));
  const tucked = mode === "tuck";
  // Tucked and let in from the edge with nothing before it, the panel is Sor: the question, not an empty box.
  const waiting = tucked && peek && !open && current === null;
  const talk = !noTalk && (current?.kind === "conversation" || waiting);
  const before = state.back.at(-1);
  // Sabit and open: a column that takes its room (from 1024 px). Gizli: it never takes room; open or
  // peeking, it lies over the page and slides from its own edge. Closed, it still holds what it
  // showed, out of sight and out of the tab order.
  const showing = (open || (tucked && peek)) && !(noTalk && current?.kind === "conversation");
  const place = showing
    ? tucked
      ? "translate-x-0"
      : "translate-x-0 side:w-panel"
    : tucked
      ? "translate-x-full border-transparent"
      : "translate-x-full border-transparent side:w-0 side:translate-x-0";
  // z-30: the Map's own cards and bars stand at z-20, and a panel lying over the page must cover them.
  const frame = tucked ? "fixed z-30" : "fixed z-30 side:static side:z-auto side:max-w-none";

  return (
    <>
      {/* The handle: a thin 4 px column at the right edge of the row while the panel is not showing, so it
          never lies over the page's scrollbar or the pinned deck. A rest of the pointer slides the panel
          over the page (Gizli only); a click opens it, kept (Sabit); a tap on a touch screen only opens it. */}
      {!showing && !noTalk && (
        <button
          type="button"
          data-handle=""
          aria-label="Yan paneli aç"
          onPointerEnter={(e) => tucked && e.pointerType !== "touch" && later(true, SIDE_REST_MS)}
          onPointerLeave={() => clearTimeout(timer.current)}
          onClick={(e) => {
            clearTimeout(timer.current);
            const touch = (e.nativeEvent as PointerEvent).pointerType === "touch";
            if (!touch) setMode("pin");
            setPeek(false);
            // Sor is what the side is for: with nothing shown before, it opens the conversation.
            letIn();
          }}
          className="group relative z-10 w-1 flex-none cursor-pointer self-stretch outline-none -outline-offset-2 focus-visible:outline-1"
        >
          <i className="absolute inset-y-0 right-0 block w-1 bg-grey-2 transition-colors duration-(--nw-fast) ease-(--nw-ease) group-hover:bg-grey-4" />
        </button>
      )}
      <div ref={spacer} aria-hidden="true" data-spacer="" className="hidden flex-none side:block" />
      <aside
        ref={aside}
        aria-label="Yan panel"
        aria-hidden={!showing}
        inert={!showing}
        data-open={open}
        data-mode={mode}
        tabIndex={-1}
        onPointerLeave={(e) => {
          if (tucked && !open && e.pointerType !== "touch") later(false, SIDE_LEAVE_MS);
        }}
        onPointerEnter={() => tucked && clearTimeout(timer.current)}
        // Kapat (here or in the conversation's own header) lets go of a panel that only lies over the page.
        onClickCapture={(e) => {
          const kapat = "button[aria-label='Kapat'],button[aria-label='Paneli kapat']";
          if (peek && (e.target as Element).closest(kapat)) setPeek(false);
        }}
        className={`top-(--bar-h) right-0 bottom-row w-panel max-w-full flex-none overflow-hidden outline-none border-l border-grey-2 bg-grey-1 transition-[width,translate] duration-(--nw-panel) ease-(--nw-ease) motion-reduce:transition-none max-rail:w-screen ${frame} ${place}`}
      >
        <div className="flex h-full w-panel max-w-[100vw] flex-col max-rail:w-screen">
          {talk ? (
            !onAsk && <Conversation size="panel" />
          ) : (
            <>
              <div className="flex h-row flex-none items-center border-b border-grey-2 pl-pad">
                {before !== undefined && (
                  <button
                    type="button"
                    onClick={back}
                    aria-label={`Geri: ${titleOf(before)}`}
                    className="num mr-3 flex h-7 cursor-pointer items-center gap-1.5 px-1.5 text-grey-6 hover:bg-grey-2"
                  >
                    <span aria-hidden="true">←</span>{" "}
                    {titleOf(before) === (current === null ? "Sor" : titleOf(current))
                      ? "Geri"
                      : titleOf(before)}
                  </button>
                )}
                <h2 className="lbl flex-1 truncate text-grey-6">
                  {current === null ? "Sor" : titleOf(current)}
                </h2>
                <ZoneButton zone="side" />
                <button
                  type="button"
                  onClick={() => {
                    setPeek(false);
                    close();
                  }}
                  aria-label="Paneli kapat"
                  className="group relative flex h-[29px] cursor-pointer items-center gap-2 border-l border-grey-2 px-pad text-grey-6 -outline-offset-2 hover:bg-grey-2"
                >
                  Kapat
                  <Tip name="Kapat" keys="Esc" />
                </button>
              </div>
              <div
                ref={scroller}
                className="min-h-0 flex-1 overflow-auto p-pad [scrollbar-color:var(--color-grey-2)_transparent] [scrollbar-width:thin]"
              >
                {current === null ? (
                  <p className="text-grey-5">
                    Seçili bir şey yok. Bir soru sorun ya da bir kart seçin.
                  </p>
                ) : (
                  <Body key={current.id} entry={current} />
                )}
              </div>
            </>
          )}
        </div>
      </aside>
    </>
  );
}
