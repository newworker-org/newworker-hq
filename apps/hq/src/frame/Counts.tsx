// The counts readout in the bar: what waits, for the scope. No money. One number for one thing (A3).
// Since 11 Dec the bar shows only "bekliyor": bilgi, bağ and boşluk stand in the Map's head (part 12.5),
// so the bar no longer repeats them. countParts still takes a Map for the places that show one:
//   bilgi, bağ, boşluk  the Map of the scope's Brain (GET /api/brains/:slug/map, total), in the Onlar view
//                       without the parts that are ours alone (map/place.ts forView). Only inside a
//                       Brain: the HQ has no Map of its own.
//   bekliyor            the open Bekleyen items (GET /api/queue), never what teams hold: all Brains at
//                       the HQ, one Brain's inside it. "50+" when the first page is full and
//                       more wait. Left out on Bugün, whose heading says it.

import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "@tanstack/react-router";
import { queueQuery } from "../api/queries.js";
import type { MapReply } from "../map/types.js";
import type { Scope, View } from "./scope.js";

/** "of" names whose count it is when that is not the scope on screen (M9): bekliyor at the HQ is every Brain's. */
export type CountPart = { key: string; n: number | string; word: string; of?: string };

/** The HQ's waiting count is the queue of all Brains, and says so. */
export const ALL_BRAINS = "tüm Beyinlerde";

const f = (n: number) => n.toLocaleString("tr-TR");

/** The parts of the line, from what was read. A part with no source is not in the list. */
export function countParts(
  map: Pick<MapReply, "total"> | undefined,
  waiting: number | string | null,
  waitingOf?: string,
): CountPart[] {
  const parts: CountPart[] = [];
  if (map) {
    parts.push({ key: "bilgi", n: map.total.claims, word: "bilgi" });
    parts.push({ key: "bag", n: map.total.ties, word: "bağ" });
    parts.push({ key: "bosluk", n: map.total.holes, word: "boşluk" });
  }
  if (waiting !== null)
    parts.push({
      key: "bekliyor",
      n: waiting,
      word: "bekliyor",
      ...(waitingOf === undefined ? {} : { of: waitingOf }),
    });
  return parts;
}

/** What the queue's first page says: its count, "50+" when more wait. The service's own total, when it sends one. */
export function waitingCount(reply: {
  items: readonly unknown[];
  next: string | null;
  total?: number;
}): number | string {
  if (reply.total !== undefined) return reply.total;
  return reply.next !== null ? `${reply.items.length}+` : reply.items.length;
}

const isToday = (path: string) => path === "/today" || /^\/brains\/[^/]+\/today$/.test(path);

export function useCountParts(scope: Scope, _view: View): CountPart[] {
  const path = useLocation({ select: (l) => l.pathname });
  const queue = useQuery({
    ...queueQuery(scope.type === "brain" ? { brain: scope.slug } : {}),
    enabled: !isToday(path),
  }).data;
  // bilgi, bağ, boşluk left the bar (the lead's ruling on gap line 6, 11 Dec): the Map's head says
  // them, so the view no longer changes the bar. It stays in the signature for the callers.
  return countParts(
    undefined,
    queue && !isToday(path) ? waitingCount(queue) : null,
    scope.type === "brain" ? undefined : ALL_BRAINS,
  );
}

export function Counts({
  parts,
  className = "",
  to = "/today",
}: {
  parts: CountPart[];
  className?: string;
  /** Where bekliyor leads: the list on Bugün. */
  to?: string;
}) {
  if (parts.length === 0) return null;
  return (
    <p data-counts="" className={`text-name whitespace-nowrap text-grey-5 ${className}`}>
      {parts.map((p, i) => (
        <span key={p.key}>
          {i > 0 && " · "}
          <b className="num font-medium text-paper">{typeof p.n === "number" ? f(p.n) : p.n}</b>{" "}
          {p.key === "bekliyor" ? (
            // What waits for a person is the list on Bugün.
            <Link to={to} className="underline underline-offset-2 hover:text-paper">
              {p.word}
            </Link>
          ) : (
            p.word
          )}
          {p.of !== undefined && ` ${p.of}`}
        </span>
      ))}
    </p>
  );
}
