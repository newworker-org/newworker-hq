// Check: a thing that is in or out, with its word beside it. A native box, so Space, the tab order and what is read out
// come from the browser. The whole line takes the press.

import type { ReactNode } from "react";
import { look, press } from "./state.js";

export function Check({
  label,
  on,
  onChange,
  closed = false,
  children,
  className = "",
}: {
  /** What is in or out, read out in full. */
  label: string;
  on: boolean;
  onChange?: (on: boolean) => void;
  /** Can be read and not changed. */
  closed?: boolean;
  /** Drawn in place of the label, where one line is not all there is to see. */
  children?: ReactNode;
  className?: string;
}) {
  const still = closed || !onChange;
  return (
    <label
      data-part="check"
      onPointerDown={still ? undefined : press.onPointerDown}
      className={`flex min-w-0 items-center gap-3 ${still ? "" : "group cursor-pointer"} ${className}`}
    >
      <span className="relative grid size-4 flex-none place-items-center">
        <input
          type="checkbox"
          aria-label={label}
          checked={on}
          disabled={still}
          onChange={(event) => onChange?.(event.target.checked)}
          className={`absolute inset-0 m-0 cursor-[inherit] appearance-none border ${
            still
              ? "border-grey-3"
              : `${on ? "border-paper bg-paper" : "border-grey-4 group-hover:border-paper"}`
          } ${look.motion} ${look.focus}`}
        />
        {on && (
          <svg
            viewBox="0 0 12 12"
            aria-hidden="true"
            fill="none"
            className={`pointer-events-none relative size-3 ${still ? "text-grey-5" : "text-night"}`}
          >
            <path d="M2 6.2 5 9.2 10 3.4" stroke="currentColor" strokeWidth="1.8" />
          </svg>
        )}
      </span>
      <span className="min-w-0 flex-1">{children ?? label}</span>
    </label>
  );
}
