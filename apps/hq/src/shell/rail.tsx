// The Ask page's rail on a phone: a drawer from the left that the bar's rail button opens and
// closes. On a desk the rail always stands, and this state is not read.

import { createContext, type ReactNode, useContext, useMemo, useState } from "react";
import { Icon } from "./icons.js";

type Rail = { open: boolean; setOpen(open: boolean): void };

const RailContext = createContext<Rail>({ open: false, setOpen: () => {} });

export function RailProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const value = useMemo(() => ({ open, setOpen }), [open]);
  return <RailContext.Provider value={value}>{children}</RailContext.Provider>;
}

export function useRail(): Rail {
  return useContext(RailContext);
}

/** On a phone, on the Ask page: opens the rail of questions as a drawer, and closes it again. */
export function RailButton() {
  const rail = useRail();
  return (
    <button
      type="button"
      aria-label="Sorular"
      aria-expanded={rail.open}
      aria-controls="ask-rail"
      onClick={() => rail.setOpen(!rail.open)}
      className="grid size-[34px] flex-none cursor-pointer place-items-center text-grey-6 hover:bg-grey-2 hover:text-paper aria-expanded:bg-grey-2 aria-expanded:text-paper desk:hidden"
    >
      <Icon name="menu" />
    </button>
  );
}
