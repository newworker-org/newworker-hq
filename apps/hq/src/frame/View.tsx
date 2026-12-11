// Biz or Onlar for the Brain on screen. The bar's switch and the Brain's page read the same one.
// It is kept for one Brain at a time: another Brain opens in Biz.
// Onlar is a true view as (task C1.2): while the page is inside that Brain, its calls go to the service as its
// customer's Üye (the frame's own lists stay ours: api/client.ts). Everything the screen holds is asked again on each switch, and leaving the Brain goes back to Biz.

import { useQueryClient } from "@tanstack/react-query";
import { useLocation } from "@tanstack/react-router";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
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
      setChosen({ slug, view });
      // The same questions now get other answers: ask everything again, keeping what shows until the answer comes
      // (a reset would empty the sign-in's own question and take the frame, and this switch, away).
      setViewAs(view === "their" ? slug : null);
      void queries.invalidateQueries();
    },
    [queries],
  );
  // The calls follow what is chosen, and go back to ours when the frame goes.
  useEffect(() => () => setViewAs(null), []);
  // Onlar lasts while the page is inside its Brain: another place is ours again.
  const page = useLocation().pathname;
  useEffect(() => {
    if (chosen?.view !== "their") return;
    const at = `/brains/${chosen.slug}`;
    if (page !== at && !page.startsWith(`${at}/`)) choose(chosen.slug, "our");
  }, [page, chosen, choose]);
  const value = useMemo(() => ({ chosen, choose }), [chosen, choose]);
  return <ViewContext.Provider value={value}>{children}</ViewContext.Provider>;
}

/**
 * C2.3: a customer's own frame. Their one Brain is always seen as theirs, and there is no switch: the service answers
 * them as their role whatever the page asks (services/access/src/auth/face.ts).
 */
export function TheirViewProvider({ slug, children }: { slug: string; children: ReactNode }) {
  const value = useMemo<Value>(
    () => ({ chosen: { slug, view: "their" }, choose: () => {} }),
    [slug],
  );
  return <ViewContext.Provider value={value}>{children}</ViewContext.Provider>;
}

/** The view of one Brain, and how to change it. Biz until the person says Onlar. */
export function useView(slug: string | null): [View, (view: View) => void] {
  const { chosen, choose } = useContext(ViewContext);
  const view: View = slug !== null && chosen?.slug === slug ? chosen.view : "our";
  return [view, (next) => slug !== null && choose(slug, next)];
}
