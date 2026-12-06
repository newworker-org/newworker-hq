import { describe, expect, it } from "vitest";
import { VERBS } from "./keys.js";
import { suggest } from "./suggest.js";

describe("verbs in the command list", () => {
  it("are offered only when a page handles them", () => {
    const keep = VERBS.find((v) => v.id === "keep");
    expect(keep).toBeDefined();
    expect(suggest(">", [], new Set()).length).toBe(0);
    const some = suggest(">", [], new Set(["keep"]));
    expect(some.map((s) => s.id)).toEqual(["keep"]);
    // Without a set (no keyboard context) the whole list is offered, as before.
    expect(suggest(">").length).toBeGreaterThan(1);
  });
});
