// Biz or Onlar for the Brain on screen. The bar's switch and the Brain's page read the same one.
// It is kept for one Brain at a time: another Brain opens in Biz.
// Onlar is a true view as (task C1.2): the reads of that Brain go to the service as its customer's Üye, and what the
// screen holds of it is asked again on each switch.

import { useQueryClient } from "@tanstack/react-query";
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import { setViewAs } from "../api/client.js";
import type { View } from "./scope.js";

type Chosen = { slug: string; view: View };
type Value = { chosen: Chosen | null; choose: (slug: string, view: View) => void };

const ViewContext = createContext<Value>({ chosen: null, choose: () => {} });

export function ViewProvider({ children }: { children: ReactNode }) {
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const queries = useQueryClient();
  const choose = useCallback(
    (slug: string, view: View) => {
      setViewAs(view === "their" ? slug : null);
      setChosen({ slug, view });
      // The same questions now get other answers: ask again what the screen holds of this Brain.
      void queries.resetQueries({ predicate: (q) => q.queryKey.includes(slug) });
    },
    [queries],
  );
  const value = useMemo(() => ({ chosen, choose }), [chosen, choose]);
  return <ViewContext.Provider value={value}>{children}</ViewContext.Provider>;
}

/** The view of one Brain, and how to change it. Biz until the person says Onlar. */
export function useView(slug: string | null): [View, (view: View) => void] {
  const { chosen, choose } = useContext(ViewContext);
  const view: View = slug !== null && chosen?.slug === slug ? chosen.view : "our";
  return [view, (next) => slug !== null && choose(slug, next)];
}
