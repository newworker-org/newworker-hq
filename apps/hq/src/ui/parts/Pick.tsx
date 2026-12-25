// Pick: one choice among several that a person presses on and off: a person who comes, an hour that suits. The state is
// said by the ground, a mark and aria-pressed, never by colour alone. Used by the customer's pages (hub/).

import type { ReactNode } from "react";
import { look, press } from "./state.js";

export function Pick({
  on,
  onPress,
  label,
  closed = false,
  tab,
  row = false,
  className = "",
  children,
}: {
  on: boolean;
  onPress: () => void;
  /** What it is, read out in full ("5 Ocak Salı, 10.00"). */
  label: string;
  /** Cannot be chosen (a day that has passed). */
  closed?: boolean;
  /** In a grid moved with the arrow keys only one cell is in the tab order. */
  tab?: 0 | -1;
  /** The head of a row, without a box: the bar at its left edge says which row is open. */
  row?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      data-part="pick"
      aria-pressed={on}
      aria-label={label}
      disabled={closed}
      tabIndex={tab}
      onPointerDown={press.onPointerDown}
      onClick={onPress}
      className={`min-w-0 cursor-pointer select-none disabled:cursor-default disabled:border-transparent disabled:bg-night disabled:text-grey-4 ${
        row
          ? `border-l-3 ${on ? "border-paper" : "border-transparent hov:border-grey-3 prs:border-grey-4"}`
          : `flex items-center border ${
              on
                ? "border-paper bg-(--nw-wait-soft,var(--color-grey-2)) text-paper"
                : "border-grey-3 bg-grey-1 text-paper hov:border-paper prs:bg-grey-2"
            }`
      } ${look.motion} ${look.focus} ${className}`}
    >
      {children}
    </button>
  );
}

/** A box that is ticked once: a task that is done. Ticked by somebody else, or not mine to tick, it is only drawn. */
export function Tick({
  on,
  label,
  onPress,
  busy = false,
}: {
  on: boolean;
  /** What a press does, read out ("Tamamlandı olarak işaretle: ..."). */
  label: string;
  /** None: it cannot be ticked here. */
  onPress?: () => void;
  busy?: boolean;
}) {
  const box = `grid size-4.5 flex-none place-items-center border ${
    on || busy
      ? "border-(--nw-good-word,var(--color-paper)) bg-(--nw-good-soft,var(--color-grey-2)) text-(--nw-good-word,var(--color-paper))"
      : "border-grey-4"
  }`;
  const mark = (on || busy) && (
    <svg viewBox="0 0 12 12" aria-hidden="true" className="size-3" fill="none">
      <path d="M2 6.2 5 9.2 10 3.4" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
  if (on || !onPress) return <span className={box}>{mark}</span>;
  return (
    <button
      type="button"
      data-part="tick"
      aria-label={label}
      aria-busy={busy || undefined}
      onPointerDown={press.onPointerDown}
      onClick={() => {
        if (!busy) onPress();
      }}
      // The box is small, what takes the press is not.
      className={`relative cursor-pointer after:absolute after:-inset-3 hov:border-paper hov:bg-grey-2 ${box} ${look.motion} ${look.focus}`}
    >
      {mark}
    </button>
  );
}
