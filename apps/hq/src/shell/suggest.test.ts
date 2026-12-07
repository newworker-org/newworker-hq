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

describe("things of the Brain in scope", () => {
  const things = [
    { id: "t1", name: "Örnek Bursa Deposu", slug: "ornek-yapi" },
    { id: "t2", name: "Örnek Ankara Ofisi", slug: "ornek-yapi" },
    ...Array.from({ length: 12 }, (_, i) => ({
      id: `x${i}`,
      name: `Örnek Bursa ${i}`,
      slug: "ornek-yapi",
    })),
  ];
  it("are found by name before the ask row, at most 8, starts-with first", () => {
    const found = suggest("Örnek Bursa", [], undefined, things).filter((s) => s.type === "thing");
    expect(found).toHaveLength(8);
    expect(found.some((s) => s.name === "Örnek Ankara Ofisi")).toBe(false);
  });
  it("need two letters, and a command is never a thing", () => {
    expect(suggest("ö", [], undefined, things).some((s) => s.type === "thing")).toBe(false);
    expect(suggest("> Örnek", [], undefined, things).some((s) => s.type === "thing")).toBe(false);
  });
});
