// WriteLine: a bare line to write in, as large as the words it stands for. It takes the hand at once, Enter writes,
// Esc leaves, and so does going elsewhere. Used where words are changed on the page itself (hub/ours/).

import { useEffect, useRef } from "react";

export function WriteLine({
  label,
  value,
  example,
  max,
  wrong = false,
  focus = true,
  onChange,
  onEnter,
  onLeave,
  onEsc,
  className = "w-full",
}: {
  label: string;
  value: string;
  example?: string;
  max?: number;
  wrong?: boolean;
  /** The hand goes on writing here at once. */
  focus?: boolean;
  onChange: (value: string) => void;
  onEnter?: () => void;
  onLeave?: () => void;
  onEsc?: () => void;
  className?: string;
}) {
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!focus) return;
    // Not every browser moves the hand into the line with select() alone.
    box.current?.focus();
    box.current?.select();
  }, [focus]);
  return (
    <input
      ref={box}
      type="text"
      aria-label={label}
      aria-invalid={wrong || undefined}
      placeholder={example}
      value={value}
      maxLength={max}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onLeave}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && !(event.key === "Escape" && onEsc)) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.key === "Enter") onEnter?.();
        else onEsc?.();
      }}
      className={`min-w-0 border bg-grey-1 px-1.5 py-0.5 text-paper outline-none focus:border-paper ${wrong ? "border-risk" : "border-grey-3"} ${className}`}
    />
  );
}
