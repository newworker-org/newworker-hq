// The strip under a line whose decision is held: what will happen, that it will be saved within 10
// seconds, and Geri al. A static sentence: no count, no bar. Once it is on its way: "Kaydediliyor."

import { useEffect, useRef } from "react";
import { button } from "../ui/bits.js";
import { cancelHold, type Hold } from "./hold.js";
import { W } from "./words.js";

export function HoldStrip({ holdKey, hold }: { holdKey: string; hold: Hold }) {
  const undo = useRef<HTMLButtonElement>(null);
  const held = hold.phase === "held";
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
      {hold.phase === "held" ? (
        <>
          <p role="status" className="min-w-0 flex-1 leading-normal">
            <span className="font-medium">{hold.decision}</span>
            <span className="text-grey-6"> · {W.holdNote}</span>
          </p>
          <button ref={undo} type="button" className={button()} onClick={() => cancelHold(holdKey)}>
            {W.undo}
          </button>
        </>
      ) : (
        <p role="status" className="leading-normal text-grey-6">
          {W.sending}
        </p>
      )}
    </div>
  );
}
