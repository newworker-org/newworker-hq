// What is read again after a decision: the open lists' groups, the bar's count of open items, the Brain's own counts, Map and card,
// what the teams hold for a person, and the jobs (a decided wait moves its job on). The loaded list itself is only marked old: a line leaves it by
// itself (Bekleyen.tsx), and a refetch would move the lines under the person's hand.

import type { QueryClient } from "@tanstack/react-query";

export function refreshAfterDecision(queries: QueryClient, slug: string | null): void {
  void queries.invalidateQueries({ queryKey: ["queue", "list"], refetchType: "none" });
  void queries.invalidateQueries({ queryKey: ["queue", "group"] });
  // The bar's own count (queueQuery with no kind): read again, so a decision shows in "bekliyor" at once.
  void queries.invalidateQueries({
    queryKey: ["queue"],
    predicate: (q) => {
      const which = q.queryKey[1];
      return (
        q.queryKey.length === 2 && typeof which === "object" && which !== null && !("kind" in which)
      );
    },
  });
  if (slug !== null) void queries.invalidateQueries({ queryKey: ["brains", slug] });
  // The Brains list's waiting numbers (Beyinler).
  void queries.invalidateQueries({ queryKey: ["brains"], exact: true });
  void queries.invalidateQueries({ queryKey: ["teams"] });
  // A2.3: the step that waited on it moves on, so its job's tile and page are read again.
  void queries.invalidateQueries({ queryKey: ["jobs"] });
}
