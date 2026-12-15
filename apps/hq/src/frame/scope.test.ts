import { describe, expect, it } from "vitest";
import { BUILT } from "./built.js";
import { activeTab, keepTab, type Scope, scopeSlug, tabsFor } from "./scope.js";

const names = (scope: Scope, view: "our" | "their", built = BUILT) =>
  tabsFor(scope, view, built).map((t) => t.name);
const off = {
  teams: false,
  hqTeams: false,
  railTeams: false,
  rules: false,
  brainHistory: false,
  settings: false,
  files: false,
  hqFiles: false,
  hqReports: false,
};
const all = {
  teams: true,
  hqTeams: true,
  railTeams: true,
  rules: true,
  brainHistory: true,
  settings: true,
  files: true,
  hqFiles: true,
  hqReports: true,
};
const brain = (kind: "customer" | "public" | "own"): Scope => ({
  type: "brain",
  slug: "ornek-x",
  kind,
});
const HQ: Scope = { type: "hq" };

describe("the two levels: the tabs of the HQ and of a Brain", () => {
  it("built today: the HQ has Bugün, Beyinler, Geçmiş, Kurallar; a Brain Bugün, Harita, Raporlar, Ekipler, Geçmiş, Kurallar, Ayarlar", () => {
    expect(BUILT).toEqual({
      ...off,
      teams: true,
      rules: true,
      settings: true,
      brainHistory: true,
      files: true,
    });
    expect(names(HQ, "our")).toEqual(["Bugün", "Beyinler", "Sohbetler", "Geçmiş", "Kurallar"]);
    expect(tabsFor(HQ, "our").map((t) => t.to)).toEqual([
      "/today",
      "/brains",
      "/sor",
      "/live",
      "/rules",
    ]);
    expect(names(brain("public"), "our")).toEqual([
      "Bugün",
      "Harita",
      "Sohbetler",
      "Dosyalar",
      "Raporlar",
      "Geçmiş",
      "Ayarlar",
    ]);
    for (const kind of ["own", "customer"] as const) {
      expect(names(brain(kind), "our")).toEqual([
        "Bugün",
        "Harita",
        "Sohbetler",
        "Dosyalar",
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

  it("with every place built: one order, Dosyalar and Raporlar slot in at both levels", () => {
    expect(names(HQ, "our", all)).toEqual([
      "Bugün",
      "Beyinler",
      "Sohbetler",
      "Dosyalar",
      "Raporlar",
      "Ekipler",
      "Geçmiş",
      "Kurallar",
    ]);
    expect(names(brain("own"), "our", all)).toEqual([
      "Bugün",
      "Harita",
      "Sohbetler",
      "Dosyalar",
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
    expect(names(HQ, "our", { ...off, hqFiles: true })).toContain("Dosyalar");
    expect(names(HQ, "our", { ...off, files: true })).not.toContain("Dosyalar");
    expect(names(brain("own"), "our", { ...off, files: true })).toContain("Dosyalar");
    expect(names(HQ, "our", { ...off, hqReports: true })).toContain("Raporlar");
    expect(names(brain("customer"), "our", { ...off, brainHistory: true })).toContain("Geçmiş");
    expect(names(brain("customer"), "our", { ...off, teams: true })).toContain("Ekipler");
    expect(names(brain("customer"), "our", { ...off, rules: true })).toContain("Kurallar");
    expect(names(brain("own"), "our", { ...off, settings: true })).toContain("Ayarlar");
    expect(names(HQ, "our", { ...off, hqTeams: true, rules: true })).toEqual([
      "Bugün",
      "Beyinler",
      "Sohbetler",
      "Ekipler",
      "Kurallar",
    ]);
  });

  it("a Brain's tabs stay inside the Brain; its Bugün is its own", () => {
    const tabs = tabsFor(brain("customer"), "our");
    expect(tabs.map((t) => t.to)).toEqual([
      "/brains/ornek-x/today",
      "/brains/ornek-x",
      "/brains/ornek-x/sor",
      "/brains/ornek-x/files",
      "/brains/ornek-x/reports",
      "/brains/ornek-x/teams",
      "/brains/ornek-x/live",
      "/brains/ornek-x/rules",
      "/brains/ornek-x/settings",
    ]);
    expect(tabsFor(brain("customer"), "their")[0]?.to).toBe("/brains/ornek-x/today");
  });

  it("the Onlar view is a customer's only: our own and a public Brain keep their tabs", () => {
    const ours = [
      "Bugün",
      "Harita",
      "Sohbetler",
      "Dosyalar",
      "Raporlar",
      "Ekipler",
      "Geçmiş",
      "Kurallar",
      "Ayarlar",
    ];
    expect(names(brain("own"), "their")).toEqual(ours);
    expect(names(brain("public"), "their")).toEqual(
      ours.filter((n) => n !== "Ekipler" && n !== "Kurallar"),
    );
  });

  it("a public Brain: Bugün, Harita, Raporlar, Geçmiş, Ayarlar; Dosyalar once built; never Ekipler or Kurallar", () => {
    expect(names(brain("public"), "our")).toEqual([
      "Bugün",
      "Harita",
      "Sohbetler",
      "Dosyalar",
      "Raporlar",
      "Geçmiş",
      "Ayarlar",
    ]);
    expect(names(brain("public"), "our", all)).toEqual([
      "Bugün",
      "Harita",
      "Sohbetler",
      "Dosyalar",
      "Raporlar",
      "Geçmiş",
      "Ayarlar",
    ]);
  });

  it("the line: Harita on the Map, Raporlar on any report, Sohbetler on the chat page", () => {
    const tabs = tabsFor(brain("public"), "our");
    expect(tabs[activeTab(tabs, "/brains/ornek-x")]?.name).toBe("Harita");
    expect(tabs[activeTab(tabs, "/brains/ornek-x/reports/group/kisi")]?.name).toBe("Raporlar");
    const hq = tabsFor(HQ, "our");
    expect(activeTab(hq, "/ask")).toBe(-1);
    expect(hq[activeTab(hq, "/sor")]?.name).toBe("Sohbetler");
    expect(hq[activeTab(hq, "/sor?c=abc")]?.name).toBe("Sohbetler");
    expect(tabs[activeTab(tabs, "/brains/ornek-x/sor")]?.name).toBe("Sohbetler");
    expect(tabs[activeTab(tabs, "/brains/ornek-x/sor?c=abc")]?.name).toBe("Sohbetler");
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

describe("a level change keeps the tab (keepTab)", () => {
  const to = (slug: string, kind: "own" | "customer" | "public" = "customer"): Scope => ({
    type: "brain",
    slug,
    kind,
  });
  it("HQ to a Brain", () => {
    expect(keepTab("/today", to("ornek-x"))).toBe("/brains/ornek-x/today");
    expect(keepTab("/brains", to("ornek-x"))).toBe("/brains/ornek-x");
    expect(keepTab("/teams", to("ornek-x"))).toBe("/brains/ornek-x/teams");
    expect(keepTab("/live", to("ornek-x"))).toBe("/brains/ornek-x/live");
    expect(keepTab("/rules", to("ornek-x"))).toBe("/brains/ornek-x/rules");
    expect(keepTab("/sor", to("ornek-x"))).toBe("/brains/ornek-x/sor");
    expect(keepTab("/sor?c=abc", to("ornek-x"))).toBe("/brains/ornek-x/sor");
    expect(keepTab("/ask", to("ornek-x"))).toBe("/brains/ornek-x/today");
    expect(keepTab("/jobs/abc", to("ornek-x"))).toBe("/brains/ornek-x/today");
  });
  it("a Brain to another Brain", () => {
    const from = (tab: string) => `/brains/ornek-a${tab}`;
    expect(keepTab(from("/today"), to("ornek-b"))).toBe("/brains/ornek-b/today");
    expect(keepTab(from(""), to("ornek-b"))).toBe("/brains/ornek-b");
    expect(keepTab(from("/reports"), to("ornek-b"))).toBe("/brains/ornek-b/reports");
    expect(keepTab(from("/teams"), to("ornek-b"))).toBe("/brains/ornek-b/teams");
    expect(keepTab(from("/live"), to("ornek-b"))).toBe("/brains/ornek-b/live");
    expect(keepTab(from("/sor?c=abc"), to("ornek-b"))).toBe("/brains/ornek-b/sor");
    expect(keepTab(from("/rules"), to("ornek-b"))).toBe("/brains/ornek-b/rules");
    expect(keepTab(from("/settings"), to("ornek-b"))).toBe("/brains/ornek-b/settings");
    // A team page and a report's subpages land on their tab's root.
    expect(keepTab(from("/teams/satis"), to("ornek-b"))).toBe("/brains/ornek-b/teams");
    expect(keepTab(from("/reports/group/kisi"), to("ornek-b"))).toBe("/brains/ornek-b/reports");
    // Search params are dropped.
    expect(keepTab(from("/live?gorus=hepsi"), to("ornek-b"))).toBe("/brains/ornek-b/live");
  });
  it("a Brain to another Brain whose kind lacks the tab: Bugün", () => {
    const noTeams = { ...BUILT, teams: false };
    expect(keepTab("/brains/ornek-a/teams", to("ornek-b", "public"), noTeams)).toBe(
      "/brains/ornek-b/today",
    );
  });
  it("a public Brain has no Ekipler or Kurallar: those tabs land on Bugün", () => {
    expect(keepTab("/brains/ornek-a/teams", to("ornek-b", "public"))).toBe("/brains/ornek-b/today");
    expect(keepTab("/brains/ornek-a/teams/satis", to("ornek-b", "public"))).toBe(
      "/brains/ornek-b/today",
    );
    expect(keepTab("/brains/ornek-a/rules", to("ornek-b", "public"))).toBe("/brains/ornek-b/today");
    expect(keepTab("/brains/ornek-a/live", to("ornek-b", "public"))).toBe("/brains/ornek-b/live");
  });
  it("a Brain to the HQ", () => {
    expect(keepTab("/brains/ornek-a/today", { type: "hq" })).toBe("/today");
    expect(keepTab("/brains/ornek-a", { type: "hq" })).toBe("/brains");
    expect(keepTab("/brains/ornek-a/sor?c=abc", { type: "hq" })).toBe("/sor");
    // The HQ has no Ekipler tab until its page ships: the teams tab lands on Bugün.
    expect(keepTab("/brains/ornek-a/teams", { type: "hq" })).toBe("/today");
    expect(keepTab("/brains/ornek-a/teams/satis", { type: "hq" })).toBe("/today");
    expect(keepTab("/brains/ornek-a/live", { type: "hq" })).toBe("/live");
    expect(keepTab("/brains/ornek-a/rules", { type: "hq" })).toBe("/rules");
    expect(keepTab("/brains/ornek-a/reports", { type: "hq" })).toBe("/today");
    expect(keepTab("/brains/ornek-a/settings", { type: "hq" })).toBe("/today");
  });
  it("HQ to HQ keeps its place", () => {
    expect(keepTab("/live", { type: "hq" })).toBe("/live");
  });
});
