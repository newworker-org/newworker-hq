// Amount: a number with its unit, for a form and for a cell of a table. The hand may type what it likes; what is outside
// the bounds is brought to the nearest one when the field is left. ↑ and ↓ take one step. A comma is a decimal point.

import { type KeyboardEvent, useEffect, useId, useState } from "react";
import { look } from "./state.js";

const written = (n: number, places: number) =>
  n.toLocaleString("tr-TR", { maximumFractionDigits: places, useGrouping: false });
/** What was typed as a number, or null. */
export function readAmount(typed: string, places: number): number | null {
  const plain = typed.trim().replace(",", ".");
  if (!/^\d+(\.\d*)?$/.test(plain)) return null;
  return Number(Number(plain).toFixed(places));
}

export function Amount({
  label,
  showLabel = false,
  value,
  onChange,
  low = 0,
  high,
  unit,
  places = 0,
  closed = false,
  was,
  className = "",
}: {
  /** What is counted, read out. In a cell the head of the column says it. */
  label: string;
  showLabel?: boolean;
  value: number;
  onChange?: (value: number) => void;
  low?: number;
  high?: number;
  /** "puan", "$": after the number. "%" stands before it, as Turkish writes it. */
  unit?: string;
  /** How many digits may stand after the comma. */
  places?: number;
  /** Can be read and not changed: the number alone. */
  closed?: boolean;
  /** The value it had: said beside it while it differs. */
  was?: number;
  className?: string;
}) {
  const id = useId();
  const [typed, setTyped] = useState(written(value, places));
  const [here, setHere] = useState(false);
  // A value from outside ("Varsayılana dön") takes the place of what was typed.
  useEffect(() => {
    if (!here) setTyped(written(value, places));
  }, [value, places, here]);
  const held = (n: number) => Math.min(high ?? n, Math.max(low, n));
  const take = (text: string) => {
    setTyped(text);
    const n = readAmount(text, places);
    if (n !== null && n === held(n) && n !== value) onChange?.(n);
  };
  const leave = () => {
    setHere(false);
    const n = readAmount(typed, places);
    const next = n === null ? value : held(n);
    setTyped(written(next, places));
    if (next !== value) onChange?.(next);
  };
  const step = (event: KeyboardEvent) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const next = held((readAmount(typed, places) ?? value) + (event.key === "ArrowUp" ? 1 : -1));
    setTyped(written(next, places));
    if (next !== value) onChange?.(next);
  };
  const first = unit === "%";
  const sign = unit && (
    <span aria-hidden="true" className={`lbl-plain text-grey-5 ${first ? "pl-2" : "pr-2"}`}>
      {unit}
    </span>
  );
  const before = was !== undefined && was !== value && (
    <span className="lbl-plain text-grey-5">varsayılan {written(was, places)}</span>
  );
  if (closed || !onChange)
    return (
      <span className={`inline-flex items-baseline gap-2 ${className}`}>
        {showLabel && <span className="text-grey-5">{label}</span>}
        <span className="whitespace-nowrap text-paper tabular-nums">
          {first && "%"}
          {written(value, places)}
          {unit && !first && <span className="text-grey-5"> {unit}</span>}
        </span>
        {before}
      </span>
    );
  return (
    <span data-part="amount" className={`inline-grid content-start gap-1.5 ${className}`}>
      <label htmlFor={id} className={showLabel ? "text-grey-5" : "sr-only"}>
        {label}
      </label>
      <span className="inline-flex items-center gap-2">
        <span
          className={`inline-flex h-8 items-center border border-grey-3 bg-night hov:border-grey-4 focus-within:border-paper ${look.motion}`}
        >
          {first && sign}
          <input
            id={id}
            type="text"
            inputMode={places > 0 ? "decimal" : "numeric"}
            autoComplete="off"
            value={typed}
            onFocus={(event) => {
              setHere(true);
              event.currentTarget.select();
            }}
            onBlur={leave}
            onKeyDown={step}
            onChange={(event) => take(event.target.value)}
            className="h-full w-12 min-w-0 bg-transparent px-2 text-right text-paper tabular-nums outline-none"
          />
          {!first && sign}
        </span>
        {before}
      </span>
    </span>
  );
}
