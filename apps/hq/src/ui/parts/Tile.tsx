// Tile: one stop of a track as a real button (design/README.md 11.4). A small code and the name at
// the left, the count large at the right with a line under it when it is above zero, and a note
// line the caller fills (the waiting mark). Pressed is read out and drawn with the paper edge. Cannot be pressed when disabled.

import type { ReactNode } from "react";
import { look, press } from "./state.js";

export function Tile({
  code,
  word,
  count,
  note,
  pressed = false,
  disabled = false,
  onPress,
  className = "",
}: {
  /** "P1": the small code over the name. Left out for a stop that has none. */
  code?: string;
  word: string;
  count: number;
  /** Under the count: "2 karar bekliyor" with its mark. */
  note?: ReactNode;
  pressed?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      data-part="tile"
      aria-pressed={pressed}
      aria-label={`${code ? `${code} ` : ""}${word} ${count.toLocaleString("tr-TR")}`}
      disabled={disabled}
      onPointerDown={press.onPointerDown}
      onClick={() => onPress?.()}
      className={`grid h-[72px] cursor-pointer grid-cols-[1fr_auto] grid-rows-[auto_1fr] items-start gap-x-3 gap-y-1 border p-3 text-left select-none disabled:cursor-default ${
        pressed ? "border-paper bg-grey-2" : "border-grey-2 bg-night hov:bg-grey-1 prs:bg-grey-2"
      } ${look.motion} ${look.focus} ${className}`}
    >
      <span className="lbl flex gap-2 text-grey-5">
        {code && <span className="text-grey-6">{code}</span>}
        <span>{word}</span>
      </span>
      <span
        className={`row-span-2 self-center text-figure leading-none font-medium tabular-nums ${
          count > 0 ? "text-paper underline decoration-1 underline-offset-4" : "text-grey-4"
        }`}
      >
        {count.toLocaleString("tr-TR")}
      </span>
      <span className="self-end text-grey-6">{note}</span>
    </button>
  );
}
