// The strip under a line whose decision is held: what will happen, that it will be saved within 10
// seconds, and Geri al. A static sentence: no count, no bar. Once it is on its way: "Kaydediliyor."

import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { button } from "../ui/bits.js";
import { cancelHold, type Hold } from "./hold.js";
import { W } from "./words.js";

export function HoldStrip({ holdKey, hold }: { holdKey: string; hold: Hold }) {
  const undo = useRef<HTMLButtonElement>(null);
  const held = hold.phase === "held";
  const id = useId();
  // One live region for the strip's whole life. It is mounted empty and written a moment later, so a
  // screen reader announces it; a region that arrives already full is mostly skipped.
  const [said, setSaid] = useState<ReactNode>(null);
  const words = held ? (
    <>
      <span className="font-medium">{hold.decision}</span>
      <span className="text-grey-6"> · {W.holdNote}</span>
    </>
  ) : (
    <span className="text-grey-6">{W.sending}</span>
  );
  const phase = hold.phase;
  // biome-ignore lint/correctness/useExhaustiveDependencies: written once for each phase, not for each render
  useEffect(() => setSaid(words), [phase]);
  // The panel has just closed under the person's hand: the focus goes to Geri al.
  useEffect(() => {
    if (held) undo.current?.focus();
  }, [held]);
  if (hold.phase === "failed") return null;
  return (
    // The strip is not part of the line's own focus (a focus here must not pin the line again).
    // biome-ignore lint/a11y/noStaticElementInteractions: it only stops a focus from reaching the line
    <div
      data-hold={holdKey}
      onFocus={(e) => e.stopPropagation()}
      className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-grey-2 bg-grey-1 px-pad py-2"
    >
      <p id={id} role="status" className="min-w-0 flex-1 leading-normal">
        {said}
      </p>
      {held && (
        <button
          ref={undo}
          type="button"
          aria-describedby={id}
          className={button()}
          onClick={() => cancelHold(holdKey)}
        >
          {W.undo}
        </button>
      )}
    </div>
  );
}
