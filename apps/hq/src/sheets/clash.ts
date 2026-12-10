// The open clash a fact stands in, from the Brain's waiting list (GET /api/queue, the first 50 open
// clashes, as the Map's quick card reads it), and the fact on its other side.

import { useQuery } from "@tanstack/react-query";
import { queueQuery } from "../api/queries.js";
import type { QueueLine } from "../waiting/types.js";

export type ClashOf = { line: QueueLine; otherId: string | null };

/** Which side of a clash line a fact stands on, and the fact on the other side. Null: not in this line. */
export function clashOf(line: QueueLine, id: string): ClashOf | null {
  const own = line.points_at?.type === "claim" ? line.points_at.id : null;
  const older = line.other_claim_ids ?? [];
  if (own === id) return { line, otherId: older[0] ?? null };
  if (older.includes(id)) return { line, otherId: own };
  return null;
}

export function useClash(slug: string, id: string, enabled = true): ClashOf | null {
  const read = useQuery({ ...queueQuery({ brain: slug, kind: "clash", limit: 50 }), enabled });
  for (const line of read.data?.items ?? []) {
    const found = clashOf(line, id);
    if (found !== null) return found;
  }
  return null;
}
