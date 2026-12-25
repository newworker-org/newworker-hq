// Moving in the hub: pages, and the windows over them. A window is in the address (address.ts), so the browser's own
// back button takes a step back inside it and then closes it, a link opens it, and a reload keeps it.
//
// Closing with the cross, Esc or a press beside it leaves no trace: it goes back over the steps the window made, so the
// next "back" is the page before, never the window again. A window opened by a link has no steps of its own: the word is
// taken off the address in place.

import { type AnyRouter, useRouter, useRouterState } from "@tanstack/react-router";
import { useMemo } from "react";
import { type HubSearch, type HubWindow, readWindow, writeWindow } from "./address.js";
import { place } from "./place.js";

/**
 * How many steps of the browser's history the open window made, and whether the first of its insides came from a link
 * (hubDeep: under it lies no page of ours without a window). Kept with the entry, so a reload knows both.
 */
type Steps = { hubSteps?: number; hubDeep?: boolean };
const stepsNow = (router: AnyRouter) => {
  const { hubSteps = 0, hubDeep = false } = router.state.location.state as Steps;
  return { hubSteps, hubDeep };
};

/** Out of the hub, with a full load: the door's own pages are not part of it. An object, so the preview and a test can stand in. */
export const outside = { go: (to: string) => window.location.assign(to) };

type Going = { to: string; search: HubSearch; replace?: boolean; state?: Steps };
/** The app's own router type is the HQ's (router.tsx). These addresses are the hub's, so they are given as words. */
const travel = (router: AnyRouter, going: Going) => void router.navigate(going as never);

export function hubNav(router: AnyRouter) {
  const here = () => router.state.location.pathname;
  const search = () => router.state.location.search as HubSearch;
  return {
    page: (to: string) => travel(router, { to, search: {} }),
    /** Picks one product on the page one is on, or all of them. It is not a step of its own for "back". */
    pick: (urun: string | undefined) =>
      travel(router, { to: here(), search: urun ? { urun } : {}, replace: true }),
    /** Opens a window, or takes a step inside the open one. `instead`: the open one is over, and no way leads back to it. */
    open: (win: HubWindow, { instead = false } = {}) => {
      const { hubSteps, hubDeep } = stepsNow(router);
      const shown = search().ac !== undefined;
      travel(router, {
        to: here(),
        search: { ...search(), ac: writeWindow(win) },
        replace: instead && shown,
        state: {
          hubSteps: hubSteps + (instead && shown ? 0 : 1),
          hubDeep: hubDeep || (shown && hubSteps === 0),
        },
      });
    },
    /** One step back inside the window. */
    back: () => router.history.back(),
    close: () => {
      const { hubSteps, hubDeep } = stepsNow(router);
      const path = here();
      const { ac: _, ...rest } = search();
      const takeOff = () => travel(router, { to: path, search: rest, replace: true });
      if (hubSteps === 0) return takeOff();
      if (hubDeep) {
        // Back at the inside the link opened: its word goes too.
        const stop = router.history.subscribe(() => {
          stop();
          takeOff();
        });
      }
      router.history.go(-hubSteps);
    },
  };
}

export function useHubNav() {
  const router = useRouter();
  return useMemo(() => hubNav(router), [router]);
}

/** The window the address names, how many steps deep it is, the page under it, and the product picked on it. */
export function useHere(): {
  win: HubWindow | null;
  ac: string | undefined;
  steps: number;
  deep: boolean;
  path: string;
  urun: string | undefined;
} {
  const ac = useRouterState({ select: (s) => (s.location.search as HubSearch).ac });
  const urun = useRouterState({ select: (s) => (s.location.search as HubSearch).urun });
  const steps = useRouterState({ select: (s) => (s.location.state as Steps).hubSteps ?? 0 });
  const deep = useRouterState({ select: (s) => (s.location.state as Steps).hubDeep ?? false });
  const path = useRouterState({ select: (s) => s.location.pathname });
  const win = useMemo(() => readWindow(ac), [ac]);
  return { win, ac: win ? ac : undefined, steps, deep, path, urun };
}

/** The address of a page as the browser writes it (the preview keeps it after a "#"). */
export function useHrefs(): (to: string) => string {
  const router = useRouter();
  return useMemo(() => (to: string) => router.history.createHref(`${place().base}${to}`), [router]);
}
