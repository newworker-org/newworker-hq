// Where the person is, for the bar (B1a): the scope, and the tabs that scope has.
//   newworker        our own Brain and everything of ours: Bugün, Beyinler, Harita, Ekipler, Geçmiş, Kurallar
//                    (Bugün has no page yet and says what will be there; "/" and the mark are Harita)
//   a customer, Biz  Harita, Ekipler, Geçmiş, Kurallar
//   a customer, Onlar  Bugün, Beyin, Ekipler, Geçmiş, Kurallar ("Beyin" is the Map)
//   a public Brain   Harita, Geçmiş
// A tab with no page yet opens the "soon" place at its own address, never a dead link.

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

/** The tabs of a scope. "view" matters only for a customer's Brain. */
export function tabsFor(scope: Scope, view: View): Tab[] {
  if (scope.type === "newworker") {
    return [
      { name: "Bugün", to: "/today" },
      { name: "Beyinler", to: "/brains" },
      { name: "Harita", to: "/map" },
      { name: "Ekipler", to: "/teams" },
      { name: "Geçmiş", to: "/live" },
      { name: "Kurallar", to: "/rules" },
    ];
  }
  const at = (key: BrainPlaceKey) => `/brains/${scope.slug}/${key}`;
  const map = `/brains/${scope.slug}`;
  if (scope.kind === "public") {
    return [
      { name: "Harita", to: map },
      { name: "Geçmiş", to: at("live") },
    ];
  }
  if (view === "their") {
    return [
      { name: "Bugün", to: at("today") },
      { name: "Beyin", to: map },
      { name: "Ekipler", to: at("teams") },
      { name: "Geçmiş", to: at("live") },
      { name: "Kurallar", to: at("rules") },
    ];
  }
  return [
    { name: "Harita", to: map },
    { name: "Ekipler", to: at("teams") },
    { name: "Geçmiş", to: at("live") },
    { name: "Kurallar", to: at("rules") },
  ];
}

/** The tab an address is on, or -1. The Ask page is a part of Beyinler: asking happens in a Brain. */
export function activeTab(tabs: readonly Tab[], path: string): number {
  const clean = path.length > 1 ? path.replace(/\/+$/, "") : path;
  const at = tabs.findIndex((t) => t.to === clean);
  if (at >= 0) return at;
  // "/" is our own Brain's Map: the tab Harita, until Bugün has a page of its own.
  if (clean === "/") return tabs.findIndex((t) => t.to === "/map");
  if (clean === "/ask") return tabs.findIndex((t) => t.to === "/brains");
  return -1;
}
