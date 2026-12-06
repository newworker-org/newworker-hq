// What is read again after a decision: the open lists' groups, the Brain's own counts, Map and card,
// and what the teams hold for a person. The loaded list itself is only marked old: a line leaves it by
// itself (Bekleyen.tsx), and a refetch would move the lines under the person's hand.

import type { QueryClient } from "@tanstack/react-query";

export function refreshAfterDecision(queries: QueryClient, slug: string | null): void {
  void queries.invalidateQueries({ queryKey: ["queue", "list"], refetchType: "none" });
  void queries.invalidateQueries({ queryKey: ["queue", "group"] });
  if (slug !== null) void queries.invalidateQueries({ queryKey: ["brains", slug] });
  void queries.invalidateQueries({ queryKey: ["teams"] });
}
