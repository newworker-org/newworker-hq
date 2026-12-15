// Where the person is, for the bar: two levels (work area, designs/work-area.md parts 11a and 12).
//   HQ        newworker's own seat over every Brain: Bugün (/today), Beyinler (/brains), Sohbetler (/sor), Dosyalar and
//             Raporlar once they have a page, Geçmiş (/live), Kurallar (/rules); Ekipler joins when its page ships.
//             The mark opens Bugün. One tab order at every level (sheet 01 of 14 Dec).
//   a public Brain  Bugün, Harita, Dosyalar (when built), Raporlar, Geçmiş, Ayarlar: no Ekipler, no Kurallar.
//   a Brain   every Brain, ours too, at /brains/<slug>: its own Bugün, Harita, Raporlar, then Ekipler,
//             Geçmiş, Kurallar, Ayarlar as their pages ship.
//   Onlar     a customer's Brain seen through the customer's eyes: Bugün, Beyin (the Map), Raporlar, then
//             Ekipler, Geçmiş, Kurallar.
// A place with no page is not drawn: frame/built.ts says which are built (the routes stay, so a typed
// address still answers; nothing links to them).

import { BUILT } from "./built.js";
import type { FrameKind } from "./kind.js";

export type View = "our" | "their";

export type Scope = { type: "hq" } | { type: "brain"; slug: string; kind: FrameKind };

/** A tab, and the count it shows in grey after its name ("Raporlar 12"). */
export type Tab = { name: string; to: string; count?: number };

/** The places a Brain's tabs can open besides its Map: each is "/brains/<slug>/<one of these>". */
export const BRAIN_PLACES = ["today", "teams", "live", "rules", "settings"] as const;
export type BrainPlaceKey = (typeof BRAIN_PLACES)[number];
export const PLACE_NAME: Record<BrainPlaceKey, string> = {
  today: "Bugün",
  teams: "Ekipler",
  live: "Geçmiş",
  rules: "Kurallar",
  settings: "Ayarlar",
};

const SLUG = /^\/brains\/([a-z0-9]+(?:-[a-z0-9]+)*)(?:\/|$)/;

/**
 * The Brain an address is in, by the slug in it, or null at the HQ. Our own Brain is a Brain like any
 * other. The kind of a Brain is read from the Brain (frameKind) once it has come.
 */
export function scopeSlug(path: string, _ownSlug?: string | null): string | null {
  return SLUG.exec(path)?.[1] ?? null;
}

/**
 * The tabs of a scope. "view" matters only for a customer's Brain. A place not built is left out. `reports` is the
 * count of Raporlar once it has come (P.2): for Onlar it is what the customer sees.
 */
export function tabsFor(
  scope: Scope,
  view: View,
  built: typeof BUILT = BUILT,
  counts: { reports?: number } = {},
): Tab[] {
  if (scope.type === "hq") {
    return [
      { name: "Bugün", to: "/today" },
      { name: "Beyinler", to: "/brains" },
      { name: "Sohbetler", to: "/sor" },
      ...(built.hqFiles ? [{ name: "Dosyalar", to: "/files" }] : []),
      ...(built.hqReports ? [{ name: "Raporlar", to: "/reports" }] : []),
      ...(built.hqTeams ? [{ name: "Ekipler", to: "/teams" }] : []),
      ...(built.brainHistory ? [{ name: "Geçmiş", to: "/live" }] : []),
      ...(built.rules ? [{ name: "Kurallar", to: "/rules" }] : []),
    ];
  }
  const at = (key: BrainPlaceKey) => `/brains/${scope.slug}/${key}`;
  const map = `/brains/${scope.slug}`;
  // A public Brain follows the house rules: no Ekipler and no Kurallar (sheet 07).
  const pub = scope.kind === "public";
  const teams = built.teams && !pub ? [{ name: "Ekipler", to: at("teams") }] : [];
  const history = built.brainHistory ? [{ name: "Geçmiş", to: at("live") }] : [];
  const rules = built.rules && !pub ? [{ name: "Kurallar", to: at("rules") }] : [];
  const reports: Tab = {
    name: "Raporlar",
    to: `/brains/${scope.slug}/reports`,
    ...(counts.reports === undefined ? {} : { count: counts.reports }),
  };
  if (view === "their" && scope.kind === "customer") {
    return [
      { name: "Bugün", to: at("today") },
      { name: "Beyin", to: map },
      // Plan 4's pick: their guest edition and first report, never Bizim görüşümüz.
      reports,
      ...teams,
      ...history,
      ...rules,
    ];
  }
  return [
    { name: "Bugün", to: at("today") },
    { name: "Harita", to: map },
    { name: "Sohbetler", to: `/brains/${scope.slug}/sor` },
    ...(built.files ? [{ name: "Dosyalar", to: `/brains/${scope.slug}/files` }] : []),
    reports,
    ...teams,
    ...history,
    ...rules,
    ...(built.settings ? [{ name: "Ayarlar", to: at("settings") }] : []),
  ];
}

/**
 * C2.3: a customer's own frame (door/, under /c). One Brain, the one of their membership: no HQ, no picker. Bugün,
 * Beyin (the Map), Sor (C2.4: their questions, design page 5 "Beyin (Map and Sor)"), Ekipler (their teams), Geçmiş (their side), Kurallar, Raporlar (plan 4's pick). The addresses are
 * the HQ's own, under the door's /c (door/routes.tsx), so the places are the HQ's own places. Built places only.
 */
export function customerTabs(slug: string, built: typeof BUILT = BUILT): Tab[] {
  const at = (key: BrainPlaceKey) => `/brains/${slug}/${key}`;
  return [
    { name: "Bugün", to: at("today") },
    { name: "Beyin", to: `/brains/${slug}` },
    { name: "Sor", to: `/brains/${slug}/sor` },
    ...(built.teams ? [{ name: "Ekipler", to: at("teams") }] : []),
    ...(built.brainHistory ? [{ name: "Geçmiş", to: at("live") }] : []),
    ...(built.rules ? [{ name: "Kurallar", to: at("rules") }] : []),
    { name: "Raporlar", to: `/brains/${slug}/reports` },
  ];
}

/** The tab an address is on, or -1. The chat page (/sor) has its own tab, Sohbetler. */
export function activeTab(tabs: readonly Tab[], path: string): number {
  const bare = path.split(/[?#]/)[0] ?? "";
  const clean = bare.length > 1 ? bare.replace(/\/+$/, "") : bare;
  const at = tabs.findIndex((t) => t.to === clean);
  if (at >= 0) return at;
  // A team's page belongs to the tab Ekipler.
  const teams = tabs.findIndex((t) => t.name === "Ekipler");
  if (teams >= 0 && /^\/brains\/[^/]+\/teams\/[^/]+$/.test(clean)) return teams;
  // A group's or a thing's report belongs to the tab Raporlar.
  const reports = tabs.findIndex((t) => t.name === "Raporlar");
  if (reports >= 0 && /\/reports(\/|$)/.test(clean)) return reports;
  return -1;
}

/** The places a level change can keep, by name. */
type Place =
  | "today"
  | "map"
  | "sor"
  | "files"
  | "reports"
  | "teams"
  | "live"
  | "rules"
  | "settings";

const HQ_PLACE: Record<string, Place> = {
  "/today": "today",
  "/brains": "map",
  "/sor": "sor",
  "/teams": "teams",
  "/live": "live",
  "/rules": "rules",
};
const BRAIN_TAB: Record<string, Place> = {
  today: "today",
  sor: "sor",
  files: "files",
  reports: "reports",
  teams: "teams",
  live: "live",
  rules: "rules",
  settings: "settings",
};

/** The place an address is in, at either level; null where it is no tab (a job, a review). */
function placeOf(path: string): Place | null {
  const clean = path.split(/[?#]/)[0] ?? "";
  const bare = clean.length > 1 ? clean.replace(/\/+$/, "") : clean;
  if (HQ_PLACE[bare]) return HQ_PLACE[bare] ?? null;
  const m = /^\/brains\/[^/]+(?:\/([^/]+))?/.exec(bare);
  if (!m) return null;
  if (m[1] === undefined) return "map";
  return BRAIN_TAB[m[1]] ?? null;
}

/**
 * Where a level change lands (sheet 01): the same tab at the other level, else Bugün. Search params are
 * dropped. A team page or a report's subpage lands on its tab's root. A level that has not the tab
 * (a public Brain without Ekipler, a place not built) gets Bugün.
 */
export function keepTab(path: string, to: Scope, built: typeof BUILT = BUILT): string {
  const place = placeOf(path) ?? "today";
  const tabs = tabsFor(to, "our", built);
  const want =
    to.type === "hq"
      ? (
          {
            today: "/today",
            map: "/brains",
            sor: "/sor",
            teams: "/teams",
            live: "/live",
            rules: "/rules",
          } as Partial<Record<Place, string>>
        )[place]
      : place === "today" || place === "map"
        ? place === "today"
          ? `/brains/${to.slug}/today`
          : `/brains/${to.slug}`
        : `/brains/${to.slug}/${place}`;
  const home = to.type === "hq" ? "/today" : `/brains/${to.slug}/today`;
  return want && tabs.some((t) => t.to === want) ? want : home;
}
