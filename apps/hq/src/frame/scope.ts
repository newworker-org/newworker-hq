// Where the person is, for the bar (B1a): the scope, and the tabs that scope has.
//   newworker        our own Brain and everything of ours: Bugün, Beyinler, Harita, then Ekipler, Geçmiş, Kurallar
//                    ("/" Harita, and the mark, open Bugün)
//   a customer, Biz  Bugün, Beyinler, Harita, then Ekipler, a Brain's Geçmiş, Kurallar
//   a customer, Onlar  Bugün, Beyin, then Ekipler, Geçmiş, Kurallar ("Beyin" is the Map)
//   a public Brain   Bugün, Beyinler, Harita, then Ekipler, a Brain's Geçmiş, Kurallar
// Ekipler, Kurallar and a Brain's Geçmiş have no page yet: they are drawn only once frame/built.ts says
// the place is built (the routes stay, so a typed address still answers; nothing links to them).
// Our own Geçmiş (/live) is built and stays.

import { BUILT } from "./built.js";
import type { FrameKind } from "./kind.js";

export type View = "our" | "their";

export type Scope = { type: "newworker" } | { type: "brain"; slug: string; kind: FrameKind };

export type Tab = { name: string; to: string };

/** The places a Brain's tabs can open besides its Map: each is "/brains/<slug>/<one of these>". */
export const BRAIN_PLACES = ["today", "teams", "live", "rules"] as const;
export type BrainPlaceKey = (typeof BRAIN_PLACES)[number];
export const PLACE_NAME: Record<BrainPlaceKey, string> = {
  today: "Bugün",
  teams: "Ekipler",
  live: "Geçmiş",
  rules: "Kurallar",
};

const SLUG = /^\/brains\/([a-z0-9]+(?:-[a-z0-9]+)*)(?:\/|$)/;

/**
 * The scope of an address, by the slug in it. Our own Brain, wherever it is opened, is the newworker
 * scope. The kind of a Brain is read from the Brain (frameKind) once it has come: until then "pending".
 */
export function scopeSlug(path: string, ownSlug: string | null | undefined): string | null {
  const slug = SLUG.exec(path)?.[1];
  return slug && slug !== ownSlug ? slug : null;
}

/** The tabs of a scope. "view" matters only for a customer's Brain. A place not built is left out. */
export function tabsFor(scope: Scope, view: View, built: typeof BUILT = BUILT): Tab[] {
  if (scope.type === "newworker") {
    return [
      { name: "Bugün", to: "/today" },
      { name: "Beyinler", to: "/brains" },
      { name: "Harita", to: "/map" },
      { name: "Rapor", to: "/report" },
      ...(built.teams ? [{ name: "Ekipler", to: "/teams" }] : []),
      { name: "Geçmiş", to: "/live" },
      ...(built.rules ? [{ name: "Kurallar", to: "/rules" }] : []),
    ];
  }
  const at = (key: BrainPlaceKey) => `/brains/${scope.slug}/${key}`;
  const map = `/brains/${scope.slug}`;
  const history = built.brainHistory ? [{ name: "Geçmiş", to: at("live") }] : [];
  const teams = built.teams ? [{ name: "Ekipler", to: at("teams") }] : [];
  const rules = built.rules ? [{ name: "Kurallar", to: at("rules") }] : [];
  if (view === "their") {
    return [
      { name: "Bugün", to: at("today") },
      { name: "Beyin", to: map },
      ...teams,
      ...history,
      ...rules,
    ];
  }
  return [
    { name: "Bugün", to: "/today" },
    { name: "Beyinler", to: "/brains" },
    { name: "Harita", to: map },
    { name: "Rapor", to: `/brains/${scope.slug}/reports` },
    ...teams,
    ...history,
    ...rules,
  ];
}

/** The tab an address is on, or -1. The Ask page is a part of Beyinler: asking happens in a Brain. */
export function activeTab(tabs: readonly Tab[], path: string): number {
  const clean = path.length > 1 ? path.replace(/\/+$/, "") : path;
  const at = tabs.findIndex((t) => t.to === clean);
  if (at >= 0) return at;
  // "/" is our own Brain's Map: the tab Harita, until Bugün has a page of its own.
  if (clean === "/") return tabs.findIndex((t) => t.to === "/map");
  // A group's or a thing's report belongs to the tab Rapor.
  const reports = tabs.findIndex((t) => t.name === "Rapor");
  if (reports >= 0 && /\/reports(\/|$)/.test(clean)) return reports;
  if (clean === "/ask") return tabs.findIndex((t) => t.to === "/brains");
  return -1;
}
