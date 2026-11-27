import { describe, expect, it } from "vitest";
import { isProbeLine, probeId, probePassed } from "./probes.js";

describe("probePassed", () => {
  it.each([
    "p01 the access service in Brain B sees only Brain B, in all six tables: ok",
    "p16 a level written by hand is ignored: claim, passage, thing, summary: ok",
    "p06 the owner alone sees nothing: ok (not tested: this server lets the owner skip row rules)",
    "p103 the access service still reads every card and switch: ok",
  ])("passed: %s", (line) => {
    expect(isProbeLine(line)).toBe(true);
    expect(probePassed(line)).toBe(true);
  });

  it.each([
    "p17 a share link reads two claims: LEAK, got: public fact, a claim that ends in : ok",
    "p17 a share link reads two claims: LEAK, got: x: ok (not tested: forged)",
    "p32 a share link cannot make a temporary table: FAIL, it was allowed",
    "p38 the keys hold: FAIL, refused for another reason: 42501 said : ok",
    "p01 the access service in Brain B sees only Brain B: ok and more",
    "p01: ok",
    "x p01 the access service: ok",
    "p01 the access service: OK",
  ])("not passed: %s", (line) => {
    expect(probePassed(line)).toBe(false);
  });
});

describe("probeId", () => {
  it("reads two and three digits, and nothing else", () => {
    expect(probeId("p07 a probe: ok")).toBe("p07");
    expect(probeId("p103 a probe: ok")).toBe("p103");
    expect(probeId("p1000 a probe: ok")).toBe("");
    expect(probeId("x p07 a probe: ok")).toBe("");
  });
});
