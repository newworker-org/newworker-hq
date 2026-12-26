// Fold: a line that opens in place. Closed it says what one needs to know (`line`); what stands behind it is drawn only
// while it is open. `head`: a part of a page, 52 px. Without: a line among others, 40 px,
// that goes to the edges of the part it stands in.

import { type ReactNode, useEffect, useId, useRef } from "react";
import { Icon } from "../../shell/icons.js";
import { look, press } from "./state.js";

export function Fold({
  name,
  line,
  side,
  open,
  onOpen,
  head = false,
  children,
}: {
  name: ReactNode;
  /** What it holds, in one line. */
  line?: ReactNode;
  /** At the right, before the arrow. It may hold an act of its own: it stands beside the press, not in it. */
  side?: ReactNode;
  open: boolean;
  onOpen: (open: boolean) => void;
  head?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  const top = useRef<HTMLDivElement>(null);
  const was = useRef(open);
  // Where a fold above closes as this one opens, its head would leave the page: it is brought back into sight.
  useEffect(() => {
    if (open && !was.current) top.current?.scrollIntoView?.({ block: "nearest" });
    was.current = open;
  }, [open]);
  return (
    <div
      data-part="fold"
      className={`border-b border-grey-2 last:border-b-0 ${head ? "" : "-mx-4"}`}
    >
      <div
        ref={top}
        className={`relative flex scroll-mt-4 items-center gap-3 px-4 hov:bg-grey-2 ${head ? "min-h-13 max-rail:py-2" : "min-h-10"} ${look.motion}`}
      >
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          onPointerDown={press.onPointerDown}
          onClick={() => onOpen(!open)}
          className={`flex min-w-0 flex-1 cursor-pointer items-center gap-x-4 text-left after:absolute after:inset-0 ${look.motion} ${look.focus} -outline-offset-2! ${head ? "max-rail:grid" : ""}`}
        >
          <span
            className={`truncate ${head ? "w-48 flex-none font-medium text-paper max-rail:w-auto" : "min-w-0 flex-1 text-grey-7"}`}
          >
            {name}
          </span>
          {line && !(head && open) && (
            <span
              className={`truncate text-grey-5 ${head ? "min-w-0 flex-1" : "flex-none tabular-nums"}`}
            >
              {line}
            </span>
          )}
        </button>
        {side && <span className="relative flex flex-none items-center gap-3">{side}</span>}
        <span
          aria-hidden="true"
          className={`pointer-events-none flex-none text-grey-5 transition-transform ${open ? "rotate-180" : ""}`}
        >
          <Icon name="down" size={16} />
        </span>
      </div>
      {open && (
        <div id={id} className={`px-4 pb-4 ${head ? "" : "pt-2"}`}>
          {children}
        </div>
      )}
    </div>
  );
}
