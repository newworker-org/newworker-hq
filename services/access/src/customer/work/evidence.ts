// How well a case is known, counted and never felt, and which place of the team's list a page belongs to. Pure.
//
// The rule (docs/contracts/workspace.md, "How evidence is counted"):
//   read     the needed places that were opened, of all that are needed. A place that let nobody in was not opened.
//   holds    the findings that hold in their check, of all that were checked.
//   strong   read 70 % or more and holds 90 % or more
//   fair     read 45 % or more and holds 75 % or more
//   thin     everything below, and a case where nothing was checked yet

import type { WORK_EVIDENCE, WORK_PLACE_STATES } from "@hq/contracts";
import type { TeamFile } from "../forms.js";
import { hostOf } from "./host.js";

export type Place = NonNullable<TeamFile["places"]>[number]["places"][number];
export type Family = { key: string; name: string; places: Place[] };
export type PlaceState = (typeof WORK_PLACE_STATES)[number];
export type PageSeen = { address: string; opened: string; why: string | null; on: string };

/** A team that lists no places looks into its kinds of sources: each is one place, needed when a must question names it. */
export function familiesOf(team: TeamFile): Family[] {
  if (team.places) return team.places;
  const needed = new Set(team.questions.filter((q) => q.must).flatMap((q) => q.sources));
  const places = team.sources.map((s) => ({
    ...{ key: s.key, name: s.name, source: s.key, hosts: [], own: [], access: "open" as const },
    required: needed.has(s.key),
  }));
  return [{ key: "sources", name: "Kaynaklar", places }];
}

const isUnder = (host: string, site: string) => host === site || host.endsWith(`.${site}`);

/** The place a page belongs to: the longest path of the case's own site, or the longest host that fits. */
export function placeOf(
  address: string,
  families: readonly Family[],
  own: string | null,
): Place | null {
  const host = hostOf(address);
  if (host === null) return null;
  let path = "/";
  try {
    path = new URL(address).pathname;
  } catch {
    return null;
  }
  let best: { place: Place; fits: number } | null = null;
  for (const place of families.flatMap((f) => f.places)) {
    const fits = [
      ...(own !== null && isUnder(host, own)
        ? place.own.filter((p) => path.startsWith(p)).map((p) => p.length)
        : []),
      // A site of its own is a closer fit than a path, so it counts as longer.
      ...place.hosts.filter((h) => isUnder(host, h)).map((h) => 1000 + h.length),
    ];
    const most = Math.max(...fits, 0);
    if (most > 0 && most > (best?.fits ?? 0)) best = { place, fits: most };
  }
  return best?.place ?? null;
}

/** What became of a place in one case, from the pages that were opened there. */
export function stateOfPlace(
  place: Place,
  pages: readonly PageSeen[],
  found: { claims: number; absent: boolean },
): PlaceState {
  const opened = (...words: string[]) => pages.some((p) => words.includes(p.opened));
  if (opened("content", "part")) return found.claims === 0 && found.absent ? "not_there" : "read";
  if (place.access === "person") return "person";
  if (opened("shut") || place.access !== "open") return "shut";
  if (opened("failed", "empty", "refused")) return "did_not_open";
  return place.required && place.on !== false ? "not_reached" : "not_needed";
}

const share = (part: number, whole: number) => (whole === 0 ? 0 : part / whole);

export function evidenceOf(n: { read: number; required: number; held: number; checked: number }): {
  level: (typeof WORK_EVIDENCE)[number];
  read: number;
  required: number;
} {
  const read = share(n.read, n.required);
  const holds = share(n.held, n.checked);
  const level =
    read >= 0.7 && holds >= 0.9 ? "strong" : read >= 0.45 && holds >= 0.75 ? "fair" : "thin";
  return { level, read: n.read, required: n.required };
}
