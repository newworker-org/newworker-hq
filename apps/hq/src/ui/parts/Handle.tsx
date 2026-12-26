// Handle: what a row is held by to move it. It is dragged, or moved with the arrow keys while it has the focus. The list
// around it finds the row under the hand (hub/ours/order.tsx).

import { GripVertical } from "lucide-react";
import type { PointerEvent } from "react";
import { look } from "./state.js";

export function Handle({
  label,
  onHold,
  onMove,
  onDrop,
  onLost,
  onStep,
}: {
  /** What it moves, read out. */
  label: string;
  onHold: () => void;
  onMove: (event: PointerEvent) => void;
  onDrop: () => void;
  /** The hold ended without a drop. */
  onLost: () => void;
  /** An arrow key: one place up or down. */
  onStep: (by: -1 | 1) => void;
}) {
  return (
    <button
      type="button"
      data-part="handle"
      aria-label={label}
      title={label}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        onHold();
      }}
      onPointerMove={onMove}
      onPointerUp={onDrop}
      onPointerCancel={onLost}
      onKeyDown={(event) => {
        const by = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : null;
        if (by === null) return;
        event.preventDefault();
        onStep(by);
      }}
      className={`grid cursor-grab touch-none place-items-center text-grey-4 hov:text-paper active:cursor-grabbing ${look.motion} ${look.focus}`}
    >
      <GripVertical aria-hidden="true" size={16} strokeWidth={1.6} />
    </button>
  );
}
