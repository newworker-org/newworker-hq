// What is read again after a change action: Bekleyen, the Brain's own reads, and every change read.

import type { QueryClient } from "@tanstack/react-query";

export function refreshAfterChange(queries: QueryClient, slug: string): void {
  void queries.invalidateQueries({ queryKey: ["queue"] });
  void queries.invalidateQueries({ queryKey: ["brains", slug] });
  void queries.invalidateQueries({ queryKey: ["changes", slug] });
}
