import { describe, expect, it } from "vitest";
import { BUILT } from "./built.js";
import { activeTab, type Scope, scopeSlug, tabsFor } from "./scope.js";

const names = (scope: Scope, view: "our" | "their", built = BUILT) =>
  tabsFor(scope, view, built).map((t) => t.name);
const off = {
  teams: false,
  railTeams: false,
  rules: false,
  brainHistory: false,
  settings: false,
  measure: false,
};
const all = {
  teams: true,
  railTeams: true,
  rules: true,
  brainHistory: true,
  settings: true,
  measure: true,
};
const brain = (kind: "customer" | "public" | "own"): Scope => ({
  type: "brain",
  slug: "ornek-x",
  kind,
});
const HQ: Scope = { type: "hq" };

describe("the two levels: the tabs of the HQ and of a Brain", () => {
  it("built today: the HQ has Bugün, Beyinler, Geçmiş; a Brain Bugün, Harita, Raporlar, Ekipler, Geçmiş, Kurallar, Ayarlar", () => {
    expect(BUILT).toEqual({ ...off, teams: true, rules: true, settings: true, brainHistory: true });
    expect(names(HQ, "our")).toEqual(["Bugün", "Beyinler", "Geçmiş"]);
    expect(tabsFor(HQ, "our").map((t) => t.to)).toEqual(["/today", "/brains", "/live"]);
    for (const kind of ["own", "customer", "public"] as const) {
      expect(names(brain(kind), "our")).toEqual([
        "Bugün",
        "Harita",
        "Raporlar",
        "Ekipler",
        "Geçmiş",
        "Kurallar",
        "Ayarlar",
      ]);
    }
    expect(names(brain("customer"), "their")).toEqual([
      "Bugün",
      "Beyin",
      "Raporlar",
      "Ekipler",
      "Geçmiş",
      "Kurallar",
    ]);
    expect(names(brain("customer"), "their", off)).toEqual(["Bugün", "Beyin", "Raporlar"]);
  });

  it("with every place built: Ölçüm at the HQ; Ekipler, Geçmiş, Kurallar, Ayarlar in a Brain", () => {
    expect(names(HQ, "our", all)).toEqual(["Bugün", "Beyinler", "Geçmiş", "Ölçüm"]);
    expect(names(brain("own"), "our", all)).toEqual([
      "Bugün",
      "Harita",
      "Raporlar",
      "Ekipler",
      "Geçmiş",
      "Kurallar",
      "Ayarlar",
    ]);
    // A customer sees no Ayarlar.
    expect(names(brain("customer"), "their", all)).toEqual([
      "Bugün",
      "Beyin",
      "Raporlar",
      "Ekipler",
      "Geçmiş",
      "Kurallar",
    ]);
  });

  it("each place comes back with its own line", () => {
    expect(names(HQ, "our", { ...off, measure: true })).toContain("Ölçüm");
    expect(names(brain("customer"), "our", { ...off, brainHistory: true })).toContain("Geçmiş");
    expect(names(brain("public"), "our", { ...off, teams: true })).toContain("Ekipler");
    expect(names(brain("public"), "our", { ...off, rules: true })).toContain("Kurallar");
    expect(names(brain("own"), "our", { ...off, settings: true })).toContain("Ayarlar");
    expect(names(HQ, "our", { ...off, teams: true, rules: true })).toEqual([
      "Bugün",
      "Beyinler",
      "Geçmiş",
    ]);
  });

  it("a Brain's tabs stay inside the Brain; its Bugün is its own", () => {
    const tabs = tabsFor(brain("customer"), "our");
    expect(tabs.map((t) => t.to)).toEqual([
      "/brains/ornek-x/today",
      "/brains/ornek-x",
      "/brains/ornek-x/reports",
      "/brains/ornek-x/teams",
      "/brains/ornek-x/live",
      "/brains/ornek-x/rules",
      "/brains/ornek-x/settings",
    ]);
    expect(tabsFor(brain("customer"), "their")[0]?.to).toBe("/brains/ornek-x/today");
  });

  it("the Onlar view is a customer's only: our own and a public Brain keep their tabs", () => {
    const ours = ["Bugün", "Harita", "Raporlar", "Ekipler", "Geçmiş", "Kurallar", "Ayarlar"];
    expect(names(brain("own"), "their")).toEqual(ours);
    expect(names(brain("public"), "their")).toEqual(ours);
  });

  it("the line: Harita on the Map, Raporlar on any report, Beyinler on Ask", () => {
    const tabs = tabsFor(brain("public"), "our");
    expect(tabs[activeTab(tabs, "/brains/ornek-x")]?.name).toBe("Harita");
    expect(tabs[activeTab(tabs, "/brains/ornek-x/reports/group/kisi")]?.name).toBe("Raporlar");
    const hq = tabsFor(HQ, "our");
    expect(hq[activeTab(hq, "/ask")]?.name).toBe("Beyinler");
    expect(activeTab(hq, "/brains/ornek-x")).toBe(-1);
  });

  it("every /brains/<slug> address is a Brain, our own too; the HQ has none", () => {
    expect(scopeSlug("/brains/newworker")).toBe("newworker");
    expect(scopeSlug("/brains/ornek-x/reports")).toBe("ornek-x");
    expect(scopeSlug("/brains")).toBeNull();
    expect(scopeSlug("/today")).toBeNull();
    expect(scopeSlug("/live")).toBeNull();
  });
});
