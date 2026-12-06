// The counts readout in the bar: bilgi, bağ, boşluk and what waits, for the scope. No money.
// Sources, each one read and none invented:
//   bilgi, bağ, boşluk  the Map of the scope's Brain (GET /api/brains/:slug/map, total), in the
//                       Onlar view without the parts that are ours alone (map/place.ts forView).
//                       For newworker it is our own Brain's Map.
//   bekliyor            what teams hold for a person (GET /api/teams, sum of waiting_for_person),
//                       in the newworker scope only. There is no count of waits for one Brain yet,
//                       so inside a Brain it is left out. It is also left out until the route answers.

import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { mapQuery, teamsQuery } from "../api/queries.js";
import { forView } from "../map/place.js";
import type { MapReply } from "../map/types.js";
import type { Scope, View } from "./scope.js";

export type CountPart = { key: string; n: number; word: string };

const f = (n: number) => n.toLocaleString("tr-TR");

/** The parts of the line, from what was read. A part with no source is not in the list. */
export function countParts(
  map: Pick<MapReply, "total"> | undefined,
  waiting: number | null,
): CountPart[] {
  const parts: CountPart[] = [];
  if (map) {
    parts.push({ key: "bilgi", n: map.total.claims, word: "bilgi" });
    parts.push({ key: "bag", n: map.total.ties, word: "bağ" });
    parts.push({ key: "bosluk", n: map.total.holes, word: "boşluk" });
  }
  if (waiting !== null) parts.push({ key: "bekliyor", n: waiting, word: "bekliyor" });
  return parts;
}

export function useCountParts(scope: Scope, view: View, ownSlug: string | null): CountPart[] {
  const slug = scope.type === "brain" ? scope.slug : ownSlug;
  const map = useQuery({ ...mapQuery(slug ?? "-"), enabled: slug !== null }).data;
  const teams = useQuery(teamsQuery).data?.teams;
  const waiting =
    scope.type === "newworker" && teams
      ? teams.reduce((sum, t) => sum + t.waiting_for_person, 0)
      : null;
  return countParts(map ? forView(map, view) : undefined, waiting);
}

export function Counts({ parts, className = "" }: { parts: CountPart[]; className?: string }) {
  if (parts.length === 0) return null;
  return (
    <p data-counts="" className={`text-[13px] whitespace-nowrap text-grey-5 ${className}`}>
      {parts.map((p, i) => (
        <span key={p.key}>
          {i > 0 && " · "}
          <b className="num font-medium text-paper">{f(p.n)}</b>{" "}
          {p.key === "bekliyor" ? (
            // What waits for a person is the list on Bugün.
            <Link to="/today" className="underline underline-offset-2 hover:text-paper">
              {p.word}
            </Link>
          ) : (
            p.word
          )}
        </span>
      ))}
    </p>
  );
}
