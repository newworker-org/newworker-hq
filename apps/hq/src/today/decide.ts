// Answering an entry of Bugün. Every answer is held for 10 seconds first (waiting/hold.ts): the card folds to a
// line with "Geri al", and only then is the call made. A bulk answer holds each ticked entry under its own key, and
// one "Geri al" takes them all back. The same start is used by the cards and by the decision window.

import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { api, failureCode } from "../api/client.js";
import { brainsQuery, doorQuery, meQuery } from "../api/queries.js";
import { MONEY_ROLES } from "../ui/money.js";
import { type Colour, colourOf } from "../ui/parts/Swatch.js";
import { clearDraft } from "../waiting/draft.js";
import { cancelHold, startHold } from "../waiting/hold.js";
import { refreshAfterDecision } from "../waiting/refresh.js";
import type { Entry } from "./read.js";
import type { Answer, Who } from "./steps.js";

export const keyOf = (e: Pick<Entry, "id" | "group">): string =>
  e.group ? `group:${e.group.id}` : `item:${e.id}`;

/** The call an answer makes, once its hold has run out. */
export function sendOf(
  queries: QueryClient,
  e: Entry,
  a: Answer,
  reason?: string,
): ((keepalive: boolean) => Promise<unknown>) | null {
  const slug = e.line.brain?.slug ?? null;
  const act = a.act;
  const call = async (keepalive: boolean): Promise<unknown> => {
    if (act.type === "decide")
      return api.decide(e.line.id, { ...act.body, ...(reason ? { reason } : {}) } as never, {
        keepalive,
      });
    if (act.type === "group" && e.group && slug !== null) {
      const own = handRows(act);
      await api.decideGroup(
        slug,
        e.group.id,
        { decision: act.decision, ...(own.length > 0 ? { except: own.map(([id]) => id) } : {}) },
        { keepalive },
      );
      // Each row set the other way by hand is its own decision, after the group's.
      for (const [id, decision] of own) await api.decide(id, { decision }, { keepalive });
      return;
    }
    // Line E4: all of a file's questions in one call, or the choices made in the file window, one call each.
    if (act.type === "file") {
      for (const id of act.record_ids) await api.decideFile(id, { keepalive });
      return;
    }
    if (act.type === "items") {
      for (const d of act.decisions) await api.decide(d.id, d.body as never, { keepalive });
      return;
    }
    if (act.type === "danger" && e.line.danger && slug !== null)
      return api.decideDanger(slug, e.line.danger.request_id, act.step);
    throw new Error("nothing to send");
  };
  if (act.type === "open" || act.type === "go") return null;
  return async (keepalive) => {
    try {
      await call(keepalive);
    } catch (error) {
      const code = failureCode(error);
      if (code === "not_signed_in") queries.setQueryData(doorQuery.queryKey, false);
      if (code === "already_decided") refreshAfterDecision(queries, slug);
      throw error;
    }
    refreshAfterDecision(queries, slug);
    clearDraft(keyOf(e));
  };
}

/** The rows of a group answer set by hand the other way from it: they leave the group's decision, each decided alone. */
export function handRows(act: Answer["act"]): [string, "keep_old" | "take_new"][] {
  if (act.type !== "group" || !act.rows) return [];
  return Object.entries(act.rows).filter(([, d]) => d !== act.decision);
}

/** Start the hold of one answer on each of these entries (one for a card, several for the bulk bar). */
export function useAnswer() {
  const queries = useQueryClient();
  return useCallback(
    (entries: readonly Entry[], a: Answer, reason?: string) => {
      for (const e of entries) {
        const send = sendOf(queries, e, a, reason);
        if (send === null) continue;
        startHold(keyOf(e), send, { words: a.word, button: a.key, draft: { decision: a.key } });
      }
    },
    [queries],
  );
}

/** Geri al for every entry of a bulk answer (each one only while still held). */
export const undoAll = (keys: readonly string[]) => {
  for (const k of keys) cancelHold(k);
};

/** Who answers: whether this person may raise a cap, and whether they asked for a danger act themselves. */
export function useWho(): (e: Entry) => Who {
  const me = useQuery(meQuery).data?.person;
  const mayRaise = me !== undefined && MONEY_ROLES.includes(me.role);
  return useCallback(
    (e: Entry) => ({
      mayRaise,
      askedByMe: e.line.danger !== undefined && me?.id === e.line.danger.asked_by.id,
      group: e.group !== undefined,
    }),
    [mayRaise, me?.id],
  );
}

/** A Brain's colour square by its address: "own" (paper) for our own Brain. */
export function useColours(): (slug: string | undefined) => Colour | "own" {
  const brains = useQuery(brainsQuery).data?.brains;
  return useCallback(
    (slug) => {
      const b = brains?.find((x) => x.slug === slug);
      if (!b) return "own";
      if (b.kind === "own") return "own";
      const stored = b.color ? (Number(b.color.replace("data-", "")) as Colour) : null;
      return stored && stored >= 1 && stored <= 6 ? stored : colourOf(b.id);
    },
    [brains],
  );
}
