// Contract line C4: the card a share link shows names no fact (CardField.claims is ours to read).

import { describe, expect, it } from "vitest";
import { withoutClaims } from "../src/data/guest.js";

describe("withoutClaims", () => {
  it("takes the fact ids off every field and leaves the rest", () => {
    const card = {
      title: "Örnek",
      tags: ["x"],
      groups: [
        {
          key: "shape",
          fields: [{ label: "Ciro", value: "Örnek", state: "found", claims: ["a"] }],
        },
        { key: "what", fields: [{ label: "Ürün", value: null, state: null }] },
      ],
    };
    expect(withoutClaims(card)).toEqual({
      title: "Örnek",
      tags: ["x"],
      groups: [
        { key: "shape", fields: [{ label: "Ciro", value: "Örnek", state: "found" }] },
        { key: "what", fields: [{ label: "Ürün", value: null, state: null }] },
      ],
    });
    expect(withoutClaims(null)).toBeNull();
    expect(withoutClaims("x")).toBe("x");
  });
});
