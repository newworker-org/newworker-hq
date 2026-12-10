// The order a topic's facts are walked in: the topic sheet's own order (by kind, as KIND_GROUP lists the
// kinds, then as the service sent them), so the arrows of a fact's sheet go where the eye went.

import type { ClaimKind, ClaimRef } from "./types.js";
import { KIND_GROUP } from "./words.js";

const KIND_ORDER = Object.keys(KIND_GROUP) as ClaimKind[];

/** The facts in the topic sheet's order. */
export function walkOrder<T extends Pick<ClaimRef, "kind">>(claims: readonly T[]): T[] {
  return KIND_ORDER.flatMap((kind) => claims.filter((c) => c.kind === kind));
}

/** Where one fact stands in a walk: its place counted from 1, and the ids before and after it. */
export type Step = { at: number; of: number; prev: string | null; next: string | null };

export function stepOf(ids: readonly string[], id: string): Step | null {
  const i = ids.indexOf(id);
  if (i < 0) return null;
  return {
    at: i + 1,
    of: ids.length,
    prev: i > 0 ? (ids[i - 1] ?? null) : null,
    next: i < ids.length - 1 ? (ids[i + 1] ?? null) : null,
  };
}
