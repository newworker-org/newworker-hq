import { describe, expect, it } from "vitest";
import { BUILT } from "./built.js";
import { activeTab, type Scope, tabsFor } from "./scope.js";

const names = (scope: Scope, view: "our" | "their", built = BUILT) =>
  tabsFor(scope, view, built).map((t) => t.name);
const all = { teams: true, rules: true, brainHistory: true };
const brain = (kind: "customer" | "public"): Scope => ({ type: "brain", slug: "ornek-x", kind });

describe("the tabs of a scope", () => {
  it("nothing is built yet: Ekipler, Kurallar and a Brain's Geçmiş are left out", () => {
    expect(BUILT).toEqual({ teams: false, rules: false, brainHistory: false });
    expect(names({ type: "newworker" }, "our")).toEqual([
      "Bugün",
      "Beyinler",
      "Harita",
      "Rapor",
      "Geçmiş",
    ]);
    expect(names(brain("customer"), "our")).toEqual(["Bugün", "Beyinler", "Harita", "Rapor"]);
    expect(names(brain("public"), "our")).toEqual(["Bugün", "Beyinler", "Harita", "Rapor"]);
    expect(names(brain("customer"), "their")).toEqual(["Bugün", "Beyin"]);
  });

  it("each place comes back with its own line", () => {
    const off = { teams: false, rules: false, brainHistory: false };
    expect(names({ type: "newworker" }, "our", { ...off, teams: true })).toContain("Ekipler");
    expect(names({ type: "newworker" }, "our", { ...off, rules: true })).toContain("Kurallar");
    expect(names(brain("customer"), "our", { ...off, brainHistory: true })).toEqual([
      "Bugün",
      "Beyinler",
      "Harita",
      "Rapor",
      "Geçmiş",
    ]);
    expect(names(brain("customer"), "our", { ...off, teams: true })).toContain("Ekipler");
    expect(names(brain("public"), "our", { ...off, rules: true })).toContain("Kurallar");
    expect(names({ type: "newworker" }, "our", all)).toEqual([
      "Bugün",
      "Beyinler",
      "Harita",
      "Rapor",
      "Ekipler",
      "Geçmiş",
      "Kurallar",
    ]);
    expect(names(brain("customer"), "our", all)).toEqual([
      "Bugün",
      "Beyinler",
      "Harita",
      "Rapor",
      "Ekipler",
      "Geçmiş",
      "Kurallar",
    ]);
  });

  it("Bugün and Beyinler lead out of a Brain in Biz; Onlar keeps the customer's own Bugün", () => {
    const biz = tabsFor(brain("customer"), "our");
    expect(biz.slice(0, 3).map((t) => t.to)).toEqual(["/today", "/brains", "/brains/ornek-x"]);
    expect(tabsFor(brain("customer"), "their")[0]?.to).toBe("/brains/ornek-x/today");
  });

  it("on a Brain's Map the line stays under Harita", () => {
    const tabs = tabsFor(brain("public"), "our");
    expect(tabs[activeTab(tabs, "/brains/ornek-x")]?.name).toBe("Harita");
  });
});
