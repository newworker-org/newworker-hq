// Task P9: whose paper it is, for old-against-new links. Judged by O1's code (load/owner.ts): `tierOf` against the
// Brain's own keys (`brainKeys`: its name, and the name and aliases of its own company or org thing), reading
// `record.meta.owner`. This file only turns that verdict into "may these two papers be linked". Pure.

import { type OwnerMeta, partyKey, type Tier, tierOf } from "../load/owner.js";

export type Owner = Tier;
/** `parties`: the party keys of the companies the paper names (O1's `names`), for "the same issuer". */
export type Judged = { owner: Owner; parties: string[] };

/** The record's verdict: O1's tier, and the parties it names. `meta` is the whole `record.meta`. */
export function judgeOwner(meta: unknown, own: ReadonlySet<string>): Judged {
  const o = ((meta as { owner?: OwnerMeta | null } | null)?.owner ?? null) as OwnerMeta | null;
  const parties = (o?.names ?? []).map((n) => partyKey(n)).filter((k): k is string => k !== null);
  return { owner: tierOf(o, own as Set<string>), parties };
}

/**
 * May these two papers be linked as old and new? own+own; own+unknown; unknown+unknown only with a version mark or
 * replace words; other+other only for the same party (a key both name). Never other with own or unknown.
 */
export function pairAllowed(a: Judged, b: Judged, hasMarkOrWords: boolean): boolean {
  if (a.owner === "other" || b.owner === "other") {
    if (a.owner !== "other" || b.owner !== "other") return false;
    const ka = new Set(a.parties);
    return b.parties.some((x) => ka.has(x));
  }
  if (a.owner === "unknown" && b.owner === "unknown") return hasMarkOrWords;
  return true;
}
