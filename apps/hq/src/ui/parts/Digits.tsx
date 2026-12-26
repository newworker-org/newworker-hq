// A code of a few digits, one square a digit. It is one field: a paste fills it whole, spaces and letters fall away, and
// a phone offers the code that has just come.

import { useId } from "react";

export function Digits({
  label,
  value,
  onChange,
  many = 6,
  wrong = false,
}: {
  label: string;
  value: string;
  onChange: (digits: string) => void;
  many?: number;
  /** The last one was not right: the squares say so with their edge, the words stand elsewhere. */
  wrong?: boolean;
}) {
  const id = useId();
  const at = Math.min(value.length, many - 1);
  return (
    <div data-part="digits" className="grid gap-2">
      <label htmlFor={id} className="lbl-plain text-grey-6">
        {label}
      </label>
      <div className="group relative">
        <div aria-hidden="true" className="flex gap-2">
          {Array.from({ length: many }, (_, i) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: a place has no other name.
              key={i}
              className={`grid h-12 min-w-0 flex-1 place-items-center border bg-grey-1 text-head font-medium tabular-nums ${wrong ? "border-risk" : "border-grey-3"} ${i === at ? "group-focus-within:border-paper" : ""}`}
            >
              {value[i]}
            </span>
          ))}
        </div>
        <input
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value.replace(/\D/g, "").slice(0, many))}
          inputMode="numeric"
          autoComplete="one-time-code"
          aria-invalid={wrong || undefined}
          // biome-ignore lint/a11y/noAutofocus: the page asks for this one thing.
          autoFocus
          className="absolute inset-0 w-full cursor-text bg-transparent text-transparent caret-transparent outline-none selection:bg-transparent"
        />
      </div>
    </div>
  );
}
