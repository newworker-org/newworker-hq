// Choice: one of a few, all of them in sight. "rows": each with a sentence and a figure at its right. "strip": two to
// four short words side by side. Native radios: the arrows move, one stop in the tab order.

import { type ReactNode, useId } from "react";
import { look, press } from "./state.js";

export type ChoiceOption<K extends string> = {
  key: K;
  name: string;
  /** What it means, one sentence. Only in rows. */
  does?: string;
  /** A figure at the row's right. */
  side?: ReactNode;
};

export function Choice<K extends string>({
  label,
  showLabel = false,
  options,
  value,
  onChange,
  shape = "rows",
  closed = false,
  className = "",
}: {
  label: string;
  showLabel?: boolean;
  options: ChoiceOption<K>[];
  value: K | null;
  onChange?: (key: K) => void;
  shape?: "rows" | "strip";
  closed?: boolean;
  className?: string;
}) {
  const name = useId();
  const still = closed || !onChange;
  const strip = shape === "strip";
  return (
    <fieldset data-part="choice" disabled={still} className={`min-w-0 ${className}`}>
      <legend className={showLabel ? "pb-1.5 text-grey-5" : "sr-only"}>{label}</legend>
      <div
        className={
          strip
            ? "inline-flex max-w-full overflow-x-auto border border-grey-3 [scrollbar-width:none]"
            : "grid"
        }
      >
        {options.map((option) => {
          const on = option.key === value;
          const radio = (
            <input
              type="radio"
              name={name}
              aria-label={option.name}
              checked={on}
              onChange={() => onChange?.(option.key)}
              className={
                strip
                  ? `absolute inset-0 m-0 cursor-[inherit] appearance-none -outline-offset-2! ${look.focus}`
                  : `col-start-1 row-start-1 m-0 size-4 cursor-[inherit] appearance-none border ${
                      on
                        ? still
                          ? "border-grey-4"
                          : "border-paper"
                        : `border-grey-4 ${still ? "" : "group-hover:border-paper"}`
                    } ${look.motion} ${look.focus}`
              }
            />
          );
          if (strip)
            return (
              // biome-ignore lint/a11y/noLabelWithoutControl: the radio stands inside it.
              <label
                key={option.key}
                onPointerDown={still ? undefined : press.onPointerDown}
                className={`relative flex h-8 flex-none items-center border-l border-grey-3 px-3 first:border-l-0 ${
                  on
                    ? `bg-grey-3 ${still ? "text-grey-6" : "text-paper"}`
                    : still
                      ? "text-grey-4"
                      : "cursor-pointer text-grey-6 hov:bg-grey-2 hov:text-paper"
                } ${look.motion}`}
              >
                {radio}
                <span>{option.name}</span>
              </label>
            );
          return (
            // biome-ignore lint/a11y/noLabelWithoutControl: the radio stands inside it.
            <label
              key={option.key}
              onPointerDown={still ? undefined : press.onPointerDown}
              className={`flex items-start gap-3 py-2 ${still ? "" : "group cursor-pointer"}`}
            >
              <span className="mt-0.5 grid size-4 flex-none place-items-center">
                {radio}
                {on && (
                  <i
                    aria-hidden="true"
                    className={`pointer-events-none col-start-1 row-start-1 size-2 ${still ? "bg-grey-5" : "bg-paper"}`}
                  />
                )}
              </span>
              <span className="grid min-w-0 flex-1">
                <span className={on ? "text-paper" : "text-grey-6"}>{option.name}</span>
                {option.does && <span className="text-grey-5">{option.does}</span>}
              </span>
              {option.side && (
                <span className="flex-none text-right text-grey-5 tabular-nums">{option.side}</span>
              )}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
