// The feed of /api/live, asked once for the whole frame: the strip at the bottom of every page and
// the Live page read the same list. It asks every second while the tab is in view, and not at all
// while it is hidden (events.md, "Live").

import type { liveStep } from "@hq/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";
import type { z } from "zod";
import { api, type FailureCode, failureCode } from "../api/client.js";
import { doorQuery } from "../api/queries.js";

export type LiveStep = z.infer<typeof liveStep>;

/** How often the page asks for new steps. */
export const EVERY_MS = 1000;
/** The most steps the page keeps: the newest ones. Older ones fall off the end. */
export const KEEP = 200;

export type LiveState = {
  /** Newest first. Undefined until the first answer. */
  steps: readonly LiveStep[] | undefined;
  /** Why the last ask failed, or null. The steps from before stay. */
  failed: FailureCode | null;
};

/** What the page keeps: the steps, newest first, and the lowest seq it takes from now on. */
export type LiveList = { steps: readonly LiveStep[]; floor: number };

/** The steps of one answer, each once, newest first, at most "keep" of them. */
function newestFirst(steps: readonly LiveStep[], keep: number): LiveStep[] {
  const unique = new Map(steps.map((s) => [s.seq, s]));
  return [...unique.values()].sort((a, b) => b.seq - a.seq).slice(0, keep);
}

/**
 * Takes one answer of /api/live. "sent" is the cursor the page asked with, null the first time.
 * Answers the new list, and whether it holds a step the page did not have before.
 *
 * - The first answer starts the list.
 * - An answer that says "reset" comes from a database made again, or restored from a backup: its
 *   steps replace the list, and that counts as new. The service decides it; the cursor is never read.
 * - Any other answer adds the steps the page does not have, by seq. The service sends up to
 *   500 numbers behind the cursor again, so only steps above the first answer's oldest are
 *   taken: the list never fills in older steps under the ones it opened with. A step saved a
 *   moment late still comes in, because it is never that far behind. Once the list is full, a
 *   step older than every kept one is dropped too, so a step that fell off the end stays off.
 */
export function takeAnswer(
  list: LiveList | null,
  sent: string | null,
  reply: { steps: readonly LiveStep[]; cursor: string; reset: boolean },
  keep = KEEP,
): { list: LiveList; fresh: boolean } {
  const reset = list !== null && sent !== null && reply.reset;
  if (list === null || reset) {
    const steps = newestFirst(reply.steps, keep);
    return { list: { steps, floor: steps.at(-1)?.seq ?? 0 }, fresh: reset };
  }
  const have = new Set(list.steps.map((s) => s.seq));
  const full = list.steps.length >= keep;
  const lowest = Math.max(list.floor, full ? (list.steps.at(-1)?.seq ?? 0) : 0);
  const fresh = reply.steps.filter((s) => !have.has(s.seq) && s.seq > lowest);
  if (fresh.length === 0) return { list, fresh: false };
  return {
    list: { steps: newestFirst([...list.steps, ...fresh], keep), floor: list.floor },
    fresh: true,
  };
}

/**
 * Asks for new steps every second while the tab is in view, and not at all while it is hidden.
 * "Not signed in" shuts the door: the gate shows the sign-in screen. Any other failure keeps
 * the steps the page has, says so, and the page asks again a second later.
 */
export function useLive(): LiveState {
  const queries = useQueryClient();
  const [state, setState] = useState<LiveState>({ steps: undefined, failed: null });

  useEffect(() => {
    let cursor: string | null = null;
    let list: LiveList | null = null;
    let stopped = false;
    let asking = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const later = () => {
      clearTimeout(timer);
      if (!stopped && !document.hidden) timer = setTimeout(ask, EVERY_MS);
    };
    async function ask() {
      if (stopped || asking || document.hidden) return;
      asking = true;
      try {
        const sent = cursor;
        const reply = await api.live(sent);
        if (stopped) return;
        cursor = reply.cursor;
        const taken = takeAnswer(list, sent, reply);
        list = taken.list;
        setState({ steps: list.steps, failed: null });
      } catch (error) {
        if (stopped) return;
        const code = failureCode(error);
        if (code === "not_signed_in") {
          stopped = true;
          queries.setQueryData(doorQuery.queryKey, false);
          return;
        }
        setState((last) => ({ steps: last.steps, failed: code }));
      } finally {
        asking = false;
      }
      later();
    }
    const seen = () => {
      if (document.hidden) clearTimeout(timer);
      else void ask();
    };

    document.addEventListener("visibilitychange", seen);
    void ask();
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", seen);
    };
  }, [queries]);

  return state;
}

const LiveContext = createContext<LiveState | null>(null);

/** Asks once, for everything below it. The frame holds it. */
export function LiveProvider({ children }: { children: ReactNode }) {
  return <LiveContext.Provider value={useLive()}>{children}</LiveContext.Provider>;
}

/**
 * C2.3: a customer's frame has no live feed (/live is the whole house, ours only): its places get no steps, and ask
 * for none.
 */
const NO_STEPS: LiveState = { steps: [], failed: null };
export function NoLiveProvider({ children }: { children: ReactNode }) {
  return <LiveContext.Provider value={NO_STEPS}>{children}</LiveContext.Provider>;
}

/** What the feed has now: the steps (newest first) and why the last ask failed. */
export function useLiveState(): LiveState {
  const state = useContext(LiveContext);
  if (state === null) throw new Error("useLiveState needs a LiveProvider above it");
  return state;
}
