// Biz or Onlar for the Brain on screen. The bar's switch and the Brain's page read the same one.
// It is kept for one Brain at a time: another Brain opens in Biz.

import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import type { View } from "./scope.js";

type Chosen = { slug: string; view: View };
type Value = { chosen: Chosen | null; choose: (slug: string, view: View) => void };

const ViewContext = createContext<Value>({ chosen: null, choose: () => {} });

export function ViewProvider({ children }: { children: ReactNode }) {
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const choose = useCallback((slug: string, view: View) => setChosen({ slug, view }), []);
  const value = useMemo(() => ({ chosen, choose }), [chosen, choose]);
  return <ViewContext.Provider value={value}>{children}</ViewContext.Provider>;
}

/** The view of one Brain, and how to change it. Biz until the person says Onlar. */
export function useView(slug: string | null): [View, (view: View) => void] {
  const { chosen, choose } = useContext(ViewContext);
  const view: View = slug !== null && chosen?.slug === slug ? chosen.view : "our";
  return [view, (next) => slug !== null && choose(slug, next)];
}
