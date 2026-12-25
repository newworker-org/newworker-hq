// A mark on the line of time that one of us can take to another day. A stage the customer knows opens the window that asks
// them for it; one that is not published yet just moves. The window is the way without a drag.

import { type PointerEvent, useRef, useState } from "react";
import { addDays } from "../dates.js";
import { useHubNav } from "../nav.js";
import { isClosed } from "../stages.js";
import type { HubTools } from "../tools.js";
import { useFrame } from "../windows/bits.js";
import { useOursAct } from "./api.js";

type Props = HubTools["Mark"] extends React.ComponentType<infer P> ? P : never;

export function Mark({ stage, day, at, perDay, onMove, children }: Props) {
  const nav = useHubNav();
  const { today } = useFrame();
  const act = useOursAct("edit");
  const [by, setBy] = useState(0);
  const held = useRef<{ x: number; to: string; moved: boolean } | null>(null);
  /** The press that ends a move is no press on the stage. */
  const swallow = useRef(false);
  if (isClosed(stage)) return <g transform={at}>{children}</g>;
  const move = (event: PointerEvent) => {
    const hand = held.current;
    if (!hand) return;
    const px = event.clientX - hand.x;
    if (!hand.moved && Math.abs(px) < 5) return;
    // Only now: with the pointer held from the start, a plain press would not reach the link.
    if (!hand.moved) event.currentTarget.setPointerCapture?.(event.pointerId);
    hand.moved = true;
    const to = addDays(day, Math.round(px / perDay));
    hand.to = to < today ? today : to;
    setBy(px);
    onMove(hand.to);
  };
  const end = (event: PointerEvent, keep: boolean) => {
    const hand = held.current;
    held.current = null;
    setBy(0);
    onMove(null);
    if (!hand?.moved) return;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    swallow.current = true;
    setTimeout(() => {
      swallow.current = false;
    });
    if (!keep || hand.to === day) return;
    if (stage.no === 0) act.mutate({ object: "stage", id: stage.id, change: { day: hand.to } });
    else nav.open({ kind: "ours", name: "tarih", about: `${stage.id}-${hand.to}` });
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the link inside is what the keyboard has; this only moves it.
    <g
      transform={by === 0 ? at : `translate(${by} 0) ${at}`}
      className="cursor-ew-resize touch-none"
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        held.current = { x: event.clientX, to: day, moved: false };
      }}
      onPointerMove={move}
      onPointerUp={(event) => end(event, true)}
      onPointerCancel={(event) => end(event, false)}
      onDragStart={(event) => event.preventDefault()}
      onClickCapture={(event) => {
        if (!swallow.current) return;
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      {children}
    </g>
  );
}
