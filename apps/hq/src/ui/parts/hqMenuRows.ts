// The rows of the HQ menu (screen book sitting 1, A2), worked out from what the frame read. Pure, so
// the menu, the bench and the tests share it.
//   HQ                 the HQ's pages (Bugün with what waits, Beyinler with how many, Geçmiş, Ölçüm once built)
//   Son açılan         up to four Brains opened last; left out while typing
//   Bütün beyinler · N our own Brain first, then the rest by phase and name; over twelve, grouped under
//                      the phase's word with its count (the phase word then leaves the rows)
// Typing filters every row, folding Turkish letters. Nothing found: no row (the menu says "Bulunamadı").

import { foldName } from "../fold.js";
import type { Colour } from "./Swatch.js";

export type MenuIcon = "today" | "brains" | "history" | "measure";

export type MenuPage = {
  name: string;
  to: string;
  icon: MenuIcon;
  /** Bugün: what waits, at the HQ. */
  waiting?: number | string | null;
  /** Beyinler: how many Brains. */
  count?: number;
};

export type MenuBrain = {
  id: string;
  slug: string;
  name: string;
  ours: boolean;
  /** Null for our own Brain: a paper square. */
  colour: Colour | null;
  /** 0 to 5 on the road, null for a Brain with no phase. */
  phase: number | null;
  /** The phase's word ("Sınanıyor"), or "Bizim Beyin". */
  word: string;
  /** İzle or Zayıf: a small yellow or risk square. */
  health?: "izle" | "zayif" | null;
  /**
   * F3: a public Brain (a Dış Beyin with a live share link) carries a clearly visible tag. The read
   * that says so is a contract line not built yet (S3.3); the flag is here, drawn nowhere yet.
   */
  public?: boolean;
};

export type MenuRow =
  | { type: "label"; id: string; text: string }
  | { type: "group"; id: string; text: string; n: number }
  | { type: "page"; id: string; page: MenuPage; current: boolean }
  | { type: "brain"; id: string; brain: MenuBrain; current: boolean; grouped: boolean };

/** Over this many Brains the list is grouped by phase. */
export const GROUP_OVER = 12;
/** Son açılan holds this many. */
export const RECENT_MAX = 4;
/** The group of the Brains with no phase. */
export const NO_PHASE = "Ortak ve sektör";

export function menuRows({
  pages,
  brains,
  recent,
  text,
  here,
  phaseWords,
}: {
  pages: readonly MenuPage[];
  brains: readonly MenuBrain[];
  /** Slugs, newest first. */
  recent: readonly string[];
  text: string;
  /** Where the person is: a page's address at the HQ, or a Brain's slug. */
  here: { page: string } | { brain: string };
  /** The six phase words, for the group labels. */
  phaseWords: readonly string[];
}): MenuRow[] {
  const asked = foldName(text.trim());
  const hit = (s: string) => asked === "" || foldName(s).includes(asked);
  const inBrain = "brain" in here ? here.brain : null;
  const rows: MenuRow[] = [];

  const shownPages = pages.filter((p) => hit(p.name));
  if (shownPages.length) {
    rows.push({ type: "label", id: "l-hq", text: "HQ" });
    for (const page of shownPages)
      rows.push({
        type: "page",
        id: `p-${page.to}`,
        page,
        current: "page" in here && here.page === page.to,
      });
  }

  const brainRow = (brain: MenuBrain, prefix: string, grouped = false): MenuRow => ({
    type: "brain",
    id: `${prefix}-${brain.slug}`,
    brain,
    current: brain.slug === inBrain,
    grouped,
  });

  if (asked === "") {
    const bySlug = new Map(brains.map((b) => [b.slug, b]));
    const last = recent
      .map((s) => bySlug.get(s))
      .filter((b): b is MenuBrain => b !== undefined)
      .slice(0, RECENT_MAX);
    if (last.length) {
      rows.push({ type: "label", id: "l-recent", text: "Son açılan" });
      for (const b of last) rows.push(brainRow(b, "r"));
    }
  }

  const named = (b: MenuBrain) => hit(b.ours ? `newworker ${b.name}` : b.name);
  const ours = brains.filter((b) => b.ours && named(b));
  const rest = brains
    .filter((b) => !b.ours && named(b))
    .sort(
      (a, b) =>
        (a.phase ?? 99) - (b.phase ?? 99) ||
        a.name.localeCompare(b.name, "tr", { sensitivity: "base" }),
    );
  const n = ours.length + rest.length;
  if (n) {
    rows.push({
      type: "label",
      id: "l-all",
      text: `Bütün beyinler · ${n.toLocaleString("tr-TR")}`,
    });
    for (const b of ours) rows.push(brainRow(b, "a"));
    if (brains.length > GROUP_OVER) {
      const phases = [0, 1, 2, 3, 4, 5, null] as const;
      for (const phase of phases) {
        const group = rest.filter((b) => b.phase === phase);
        if (!group.length) continue;
        rows.push({
          type: "group",
          id: `g-${phase ?? "none"}`,
          text: phase === null ? NO_PHASE : (phaseWords[phase] ?? ""),
          n: group.length,
        });
        for (const b of group) rows.push(brainRow(b, "a", true));
      }
    } else for (const b of rest) rows.push(brainRow(b, "a"));
  }
  return rows;
}

/** The rows a key or a press can choose. */
export const choosable = (r: MenuRow) => r.type === "page" || r.type === "brain";
