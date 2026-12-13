// Button: main, quiet, icon, dangerous (design/README.md 11.4). S 24 or M 32, 12 px sides, icon 16.
// Copies Linear: pressed on pointer-down, the label holds while loading, a second press does
// nothing. The width never changes between states: the label, the result word and the loading
// label share one grid cell, so the widest sets it. A dangerous act opens a dialog (the caller's).

import { Tooltip } from "@base-ui/react/tooltip";
import type { LucideIcon } from "lucide-react";
import { Icon } from "../../shell/icons.js";
import { LAYER } from "../layers.js";
import { ErrorLine, LoadLine, WaitLine } from "./Busy.js";
import { LONG_WAIT_MS, look, press, type State, stateAttrs, useAfter } from "./state.js";

export type ButtonKind = "main" | "quiet" | "icon" | "danger";
export type Size = "S" | "M";

const KIND: Record<ButtonKind, string> = {
  main: "border-paper bg-paper text-night hov:bg-grey-7 hov:border-grey-7 prs:bg-grey-6 prs:border-grey-6 data-[st^=loading]:text-grey-5",
  quiet:
    "border-grey-3 text-grey-6 hov:bg-grey-2 hov:text-paper prs:bg-grey-3 prs:text-paper data-[st^=loading]:text-grey-5",
  icon: "border-transparent text-grey-6 hov:bg-grey-2 hov:text-paper prs:bg-grey-3 prs:text-paper data-[st^=loading]:text-grey-5",
  danger: "border-risk text-paper hov:bg-grey-2 prs:bg-grey-3 data-[st^=loading]:text-grey-5",
};

// A closed button: grey words on a grey edge, no hover or press look.
const CLOSED = "border-grey-2 text-grey-4";

// A pressed (switched on) quiet button: the paper edge and word, apart from hover's grey fill.
const QUIET_ON =
  "border-paper text-paper hov:bg-grey-2 prs:bg-grey-3 data-[st^=loading]:text-grey-5";

const SIZE: Record<Size, { box: string; square: string }> = {
  S: { box: "h-6 px-3", square: "size-6" },
  M: { box: "h-8 px-3", square: "size-8" },
};

export type ButtonProps = {
  kind?: ButtonKind;
  size?: Size;
  /** The word on the button. An icon button reads it out and shows it in its tip. */
  label: string;
  icon?: Parameters<typeof Icon>[0]["name"];
  /** A tool's own glyph, for an icon the frame's set does not hold (the Map's tools). Drawn as Icon draws. */
  glyph?: LucideIcon;
  /** The key, in the icon button's tip ("Kapat  Esc"). */
  keys?: string;
  onPress?: () => void;
  loading?: boolean;
  /** After 10 s of loading: what it waits for ("Sunucu bekleniyor"). */
  waitLine?: string;
  /** What went wrong and what to do: a risk edge and this sentence under it. */
  error?: string;
  /** The result word, shown in place of the label for 2 s ("Kaydedildi"). */
  done?: string;
  /** The result word it may show later: the button is as wide as it from the start. */
  reserve?: string;
  force?: State;
  /** A switch button: on or off, read out as pressed. Drawn apart from hover. */
  pressed?: boolean;
  /** A button that folds something: open or closed, read out as expanded. */
  expanded?: boolean;
  type?: "button" | "submit";
  /** An address: the button is a link (Tam sayfa), drawn the same. */
  href?: string;
  /**
   * Closed until something is done first (a danger act until the Brain's name is typed): grey words, no hover, and a
   * press does nothing. It stays in the tab order and is read out as unavailable (aria-disabled).
   */
  closed?: boolean;
  className?: string;
};

export function Button({
  kind = "quiet",
  size = "M",
  label,
  icon,
  glyph: Glyph,
  keys,
  onPress,
  loading = false,
  waitLine = "Sunucu bekleniyor",
  error,
  done,
  reserve,
  force,
  pressed,
  expanded,
  type = "button",
  href,
  closed = false,
  className = "",
}: ButtonProps) {
  const forcedLoading = force === "loading" || force === "loading-long";
  const busy = loading || forcedLoading;
  const long = useAfter(loading, LONG_WAIT_MS) || force === "loading-long";
  const now: State = loading
    ? long
      ? "loading-long"
      : "loading"
    : error
      ? "error"
      : done
        ? "done"
        : "rest";
  const shownError =
    force === "error"
      ? (error ?? "Kaydedilemedi. Yeniden deneyin.")
      : now === "error"
        ? error
        : undefined;
  const shownDone = force === "done" ? (done ?? "Kaydedildi") : now === "done" ? done : undefined;
  const isIcon = kind === "icon";
  const attrs = {
    "data-part": "button",
    "data-kind": kind,
    ...stateAttrs(now, force),
    "aria-busy": busy || undefined,
    "aria-label": isIcon ? label : undefined,
    "aria-pressed": pressed,
    "aria-expanded": expanded,
    "aria-disabled": closed || undefined,
    onPointerDown: closed ? undefined : press.onPointerDown,
    onClick: () => {
      // A second press while it works does nothing (Linear). A closed button does nothing.
      if (!busy && !closed) onPress?.();
    },
    className: `lbl-plain relative inline-grid flex-none ${closed ? "cursor-default" : "cursor-pointer"} place-items-center border select-none ${
      isIcon ? SIZE[size].square : SIZE[size].box
    } ${closed ? CLOSED : pressed && kind === "quiet" ? QUIET_ON : KIND[kind]} ${look.motion} ${look.focus} ${shownError ? "border-risk" : ""} ${className}`,
  };
  const inner = (
    <>
      {isIcon && Glyph ? (
        <Glyph
          aria-hidden="true"
          size={16}
          strokeWidth={1.6}
          strokeLinecap="square"
          strokeLinejoin="miter"
          className="flex-none"
        />
      ) : isIcon && icon ? (
        <Icon name={icon} />
      ) : (
        <>
          {/* One cell for every word the button can say: the width is the widest of them. */}
          <span
            className={`col-start-1 row-start-1 inline-flex items-center gap-2 ${shownDone ? "invisible" : ""}`}
          >
            {icon && <Icon name={icon} />}
            {label}
          </span>
          {reserve !== undefined || shownDone ? (
            <span
              aria-live="polite"
              className={`col-start-1 row-start-1 ${shownDone ? "" : "invisible"} ${kind === "main" ? "text-grey-3" : "text-grey-5"}`}
            >
              {shownDone ?? reserve}
            </span>
          ) : null}
        </>
      )}
      {busy && <LoadLine dark={kind === "main"} />}
      {busy && long && <WaitLine>{waitLine}</WaitLine>}
      {shownError && <ErrorLine>{shownError}</ErrorLine>}
    </>
  );
  const body = href ? (
    <a href={href} {...attrs}>
      {inner}
    </a>
  ) : (
    <button type={type} {...attrs}>
      {inner}
    </button>
  );

  if (!isIcon) return body;
  // The icon button names itself and its key after 500 ms of rest (11.4).
  return (
    <Tooltip.Root open={force === "hover" ? true : undefined}>
      <Tooltip.Trigger delay={500} render={body} />
      <Tooltip.Portal>
        <Tooltip.Positioner sideOffset={6} className={LAYER.menu}>
          <Tooltip.Popup className="lbl-plain bg-paper px-2 py-1 text-night">
            {keys ? `${label}  ${keys}` : label}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
