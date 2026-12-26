// What the start and the configuration ask the service (docs/contracts/workspace.md). A draft saves itself: a moment
// after the hand rests, one order at a time, each with the number of the draft it was made on.

import {
  type WorkConfig,
  type WorkPatch,
  type WorkPlanIn,
  workConfig,
  workPeople,
  workPlan,
  workSetup,
  workStarted,
  workTry,
} from "@hq/contracts";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiFailure, ask } from "../../api/client.js";
import { read, refusalOf, useSend } from "../api.js";
import { failure } from "../words.js";
import { applied, problemOf, tidy } from "./patch.js";

export const setupQuery = read(workSetup, "setup");
export const peopleQuery = read(workPeople, "people");
export const configQuery = (team: string) => read(workConfig, `teams/${team}/config`);

/** Why the service said no: its own sentence where it sent one. */
export const sentenceOf = (error: unknown) =>
  failure(refusalOf(error), error instanceof ApiFailure ? error.said?.line : undefined);

/** Says the last value given once it has stood still. */
export function useRested<T>(value: T, ms: number): T {
  const [rested, setRested] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setRested(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return rested;
}

/** What the start would do. Asked again when the order changes; the plan before stays in sight meanwhile. */
export function usePlan(team: string, order: WorkPlanIn, ready: boolean) {
  const rested = useRested(JSON.stringify(order), 400);
  const plan = useQuery({
    queryKey: ["work", `teams/${team}/plan`, rested],
    queryFn: ({ signal }) =>
      ask(
        workPlan,
        `/work/teams/${team}/plan`,
        { method: "POST", body: JSON.parse(rested) },
        signal,
      ),
    placeholderData: keepPreviousData,
    enabled: ready,
    staleTime: 30_000,
  });
  /** It says something older than what stands in the form. */
  const old = plan.isPlaceholderData || plan.isFetching || rested !== JSON.stringify(order);
  return { plan, old };
}
export const useStart = (team: string) =>
  useSend<WorkPlanIn, ReturnType<typeof workStarted.parse>>(
    workStarted,
    () => `teams/${team}/runs`,
  );

export const useTry = (team: string) =>
  useSend<null, ReturnType<typeof workTry.parse>>(
    workTry,
    () => `teams/${team}/config/try`,
    "POST",
    () => ({}),
  );
export const usePublish = (team: string) =>
  useSend<{ note: string; rev: number }, WorkConfig>(
    workConfig,
    () => `teams/${team}/config/publish`,
  );
export const useRestore = (team: string) =>
  useSend<number, WorkConfig>(
    workConfig,
    (n) => `teams/${team}/config/restore/${n}`,
    "POST",
    () => ({}),
  );

export type Saving = "saved" | "saving" | "held" | "failed";
const REST_MS = 600;

/**
 * The draft of a team's settings. What is changed is on the screen at once and with the service a moment later. A draft
 * that cannot be saved yet (points that are not 100) is held here. If somebody else saved first, theirs is shown.
 */
export function useDraft(team: string, config: WorkConfig) {
  const queries = useQueryClient();
  const saved = config.draft;
  const [patch, setPatch] = useState<WorkPatch>(saved?.patch ?? {});
  const [state, setState] = useState<Saving>("saved");
  /** The last thing the service would not take, in a sentence. */
  const [refused, setRefused] = useState<string | null>(null);
  const now = useRef({ patch, sent: JSON.stringify(patch), rev: saved?.rev ?? null, busy: false });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  /** The service's word on the draft: after an order, or when somebody else changed it. */
  const take = useCallback((next: WorkConfig) => {
    now.current.rev = next.draft?.rev ?? null;
    now.current.patch = next.draft?.patch ?? {};
    now.current.sent = JSON.stringify(now.current.patch);
    setPatch(now.current.patch);
    setState("saved");
  }, []);
  // A page read again may hold a newer draft than ours. While ours is on its way, ours stands.
  useEffect(() => {
    const mine = now.current;
    if (mine.busy || JSON.stringify(mine.patch) !== mine.sent) return;
    if ((config.draft?.rev ?? null) !== mine.rev) take(config);
  }, [config, take]);

  const save = useCallback(async () => {
    const mine = now.current;
    if (mine.busy) return;
    const body = JSON.stringify(mine.patch);
    if (body === mine.sent) return setState("saved");
    const key = configQuery(team).queryKey;
    const live = queries.getQueryData<WorkConfig>(key)?.live;
    if (live && problemOf(applied(live, mine.patch))) return setState("held");
    mine.busy = true;
    setState("saving");
    try {
      const path = `/work/teams/${team}/config/draft`;
      const empty = Object.keys(mine.patch).length === 0;
      const next = await ask(
        workConfig,
        path,
        empty
          ? { method: "DELETE" }
          : { method: "PUT", body: { patch: JSON.parse(body), rev: mine.rev } },
      );
      mine.busy = false;
      mine.sent = body;
      mine.rev = next.draft?.rev ?? null;
      setRefused(null);
      queries.setQueryData(key, next);
      // Something was changed while this one was on its way.
      if (JSON.stringify(mine.patch) !== body) void save();
      else setState("saved");
    } catch (error) {
      mine.busy = false;
      const word = refusalOf(error);
      if (word === "not_possible") {
        // What cannot be is taken back: on the screen stands only what the service holds.
        mine.patch = JSON.parse(mine.sent);
        setPatch(mine.patch);
        setRefused(`${sentenceOf(error)} Son değişiklik geri alındı.`);
        setState("saved");
        return;
      }
      setRefused(
        word === "changed_since"
          ? "Siz bakarken biri bu ayarları değiştirdi. Son değişikliğiniz kaydedilmedi, şimdi onun taslağı duruyor."
          : sentenceOf(error),
      );
      setState("failed");
      if (word !== "changed_since") return;
      const theirs = await ask(workConfig, `/work/teams/${team}/config`).catch(() => null);
      if (!theirs) return;
      queries.setQueryData(key, theirs);
      take(theirs);
    }
  }, [queries, team, take]);

  const change = useCallback(
    (next: WorkPatch) => {
      now.current.patch = next;
      setPatch(next);
      setState("saving");
      setRefused(null);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void save(), REST_MS);
    },
    [save],
  );
  // Leaving the page sends what the hand just changed.
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      void save();
    },
    [save],
  );
  return {
    patch: tidy(config.live, patch),
    change,
    take,
    state,
    refused,
    again: () => void save(),
  };
}
