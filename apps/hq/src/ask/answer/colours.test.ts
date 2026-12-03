// The colour rule: one data colour per document, in order of first appearance, claims first;
// a fifth document wraps to data-1.

import { describe, expect, it } from "vitest";
import type { Answer } from "../types.js";
import { documents, inkOf } from "./colours.js";

const src = (n: number, record: string) => ({
  n,
  record_id: record,
  passage_id: null,
  title: `Örnek ${record}`,
  kind: "file" as const,
  quote: null,
});

function answer(sources: [number, string][], claims: number[][]): Answer {
  return {
    sources: sources.map(([n, r]) => src(n, r)),
    known: claims.map((s, i) => ({ n: i, sentence: `Cümle ${i}.`, facts: ["f"], sources: s })),
  } as unknown as Answer;
}

describe("colours.ts", () => {
  it("gives two sources of one record the same colour, the next record data-2, a fifth data-1", () => {
    const a = answer(
      [
        [1, "a"],
        [2, "a"],
        [3, "b"],
        [4, "c"],
        [5, "d"],
        [6, "e"],
      ],
      [[1, 2], [3], [4], [5], [6]],
    );
    expect(inkOf(a, 1).fill).toBe("fill-data-1");
    expect(inkOf(a, 2).fill).toBe("fill-data-1");
    expect(inkOf(a, 3).fill).toBe("fill-data-2");
    expect(inkOf(a, 4).fill).toBe("fill-data-3");
    expect(inkOf(a, 5).fill).toBe("fill-data-4");
    expect(inkOf(a, 6).fill).toBe("fill-data-1");
  });

  it("orders by the claims first, then the sources not in the answer", () => {
    // Source 1 is listed first but only source 2's record is named by a claim.
    const a = answer(
      [
        [1, "x"],
        [2, "y"],
      ],
      [[2]],
    );
    expect(documents(a)).toEqual(["y", "x"]);
    expect(inkOf(a, 2).fill).toBe("fill-data-1");
    expect(inkOf(a, 1).fill).toBe("fill-data-2");
  });
});
