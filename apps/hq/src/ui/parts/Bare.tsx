// BareButton: a button with no look of its own but the states every part has (pressed in the same frame,
// keyboard focus, motion). The caller draws it with `className`: a road step, a quiet text link, a value
// that turns into a field. It is the one place the frame's small custom controls draw a raw button.

import type { ReactNode, Ref } from "react";
import { look, press } from "./state.js";

export function BareButton({
  className = "",
  children,
  onPress,
  pressed,
  current,
  title,
  label,
  data,
  closed,
  expanded,
  ref,
}: {
  className?: string;
  children: ReactNode;
  onPress: () => void;
  /** A choice that is on: read out as pressed. */
  pressed?: boolean;
  /** The step you are at (a road). */
  current?: "step";
  title?: string;
  /** The name read out, where the words drawn are not the name (a value that turns into a field). */
  label?: string;
  /** One data-* name and value, for a test or a style to find it. */
  data?: [name: string, value: string];
  /** Cannot be pressed now: read out as unavailable (aria-disabled), a press does nothing, the focus can still come. */
  closed?: boolean;
  /** Opens something under it: read out as open or closed. */
  expanded?: boolean;
  /** To give the focus back to it. */
  ref?: Ref<HTMLButtonElement>;
}) {
  return (
    <button
      ref={ref}
      type="button"
      title={title}
      aria-label={label}
      aria-pressed={pressed}
      aria-current={current}
      aria-expanded={expanded}
      aria-disabled={closed || undefined}
      {...(data ? { [`data-${data[0]}`]: data[1] } : {})}
      onPointerDown={closed ? undefined : press.onPointerDown}
      onClick={closed ? undefined : onPress}
      className={`${closed ? "cursor-default" : "cursor-pointer"} ${look.motion} ${look.focus} ${className}`}
    >
      {children}
    </button>
  );
}
