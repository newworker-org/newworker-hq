// The Ask page's rail on a phone: a drawer from the left that the bar's rail button opens and
// closes. On a desk the rail always stands, and this state is not read.

import { createContext, type ReactNode, useContext, useMemo, useState } from "react";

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
