// What a decision reads again (waiting/refresh.ts): the bar's count too (A3B, finding 3).

import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { refreshAfterDecision } from "./refresh.js";

const stale = (queries: QueryClient, key: unknown[]) => queries.getQueryState(key)?.isInvalidated;

describe("refreshAfterDecision", () => {
  it("marks the bar's count, in both scopes, to be read again; a kind-filtered read is left alone", () => {
    const queries = new QueryClient();
    const keys = [
      ["queue", {}],
      ["queue", { brain: "ornek-lojistik" }],
      ["queue", { kind: "clash", limit: 5 }],
    ];
    for (const key of keys) queries.setQueryData(key, { items: [], next: null });
    queries.setQueryData(["brains"], { brains: [] });
    refreshAfterDecision(queries, "ornek-lojistik");
    expect(stale(queries, ["brains"])).toBe(true);
    expect(stale(queries, keys[0] as unknown[])).toBe(true);
    expect(stale(queries, keys[1] as unknown[])).toBe(true);
    expect(stale(queries, keys[2] as unknown[])).toBeFalsy();
  });
});
